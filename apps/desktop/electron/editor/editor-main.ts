/**
 * Editor — main-process handlers for ./editor-contract.ts.
 *
 * Registered from main.ts's registerAppIpc (sender-gated like every other app
 * channel). The type makes a missing handler a compile error.
 *
 *   editor:save-picture       PNG bytes from the window → a new file under the
 *                             generated-media root (inside the pd-file fence,
 *                             beside every other made thing).
 *   editor:remove-background  Apple Vision's foreground matte (mac-vision.ts),
 *                             copied out of the helper's scratch folder so the
 *                             cutout outlives the daily prune.
 *   editor:segment-at         the object under a point, as a mask the window
 *                             can draw and composite with.
 *   editor:render-video       the Video editor's cut as one MP4, encoded by
 *                             AVFoundation through `pi-mac --video-export`
 *                             (video-cut.ts), under the generated-media root.
 *   editor:save-sound         WAV bytes from the window (the Audio editor's
 *                             trims, joins and splices) → a new file under
 *                             audio-edits/.
 *
 * Every failure is a sentence (`reason`), never a stack: the editor shows it.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createLogger, type IpcHandlers, registerIpcHandlers } from '@bobble/shared';
import type { IpcMain } from 'electron';
import { bobbleDir, GENERATED_DIR } from '../bobble-paths';
import { piMacHelperPath } from '../mac/pi-mac-path';
import type { EditorInvokeMap } from './editor-contract';
import {
  cutProblem,
  EDITS_SUBDIR,
  isPicturePath,
  isPng,
  isWav,
  MAX_PICTURE_BYTES,
  MAX_SOUND_BYTES,
  NO_VIDEO_HELPER_REASON,
  NO_VISION_REASON,
  pictureFileName,
  SOUND_EDITS_SUBDIR,
  soundFileName,
  VIDEO_EDITS_SUBDIR,
  videoFileName,
} from './editor-files';
import { macVision } from './mac-vision-main';
import { encodeCut } from './video-cut';

const log = createLogger('editor');

function editsDir(): string {
  return path.join(bobbleDir(GENERATED_DIR), EDITS_SUBDIR);
}

const salt = (): string => randomBytes(3).toString('hex');

const GONE = 'That picture is no longer on this Mac.';

const handlers: IpcHandlers<EditorInvokeMap> = {
  'editor:save-picture': async ({ base64, name }) => {
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length > MAX_PICTURE_BYTES) {
      return { ok: false, reason: 'That picture is too large to keep.' };
    }
    if (!isPng(bytes)) return { ok: false, reason: 'The editor did not hand over a picture.' };
    try {
      const dir = editsDir();
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, pictureFileName(name, Date.now(), salt()));
      await writeFile(file, bytes);
      return { ok: true, path: file };
    } catch (error) {
      log.warn('save-picture failed', { error: error instanceof Error ? error.message : error });
      return {
        ok: false,
        reason: "Couldn't save the picture. Check there is free space and try again.",
      };
    }
  },

  'editor:remove-background': async ({ image }) => {
    if (!isPicturePath(image) || !existsSync(image)) return { ok: false, reason: GONE };
    const vision = macVision();
    if (!(await vision.available())) return { ok: false, reason: NO_VISION_REASON };
    try {
      const matte = await vision.matte(image);
      if (!matte.found || matte.cutoutPath === undefined) {
        return {
          ok: false,
          reason: "Apple Vision didn't find a subject to cut out in this picture.",
        };
      }
      const dir = editsDir();
      await mkdir(dir, { recursive: true });
      const file = path.join(
        dir,
        pictureFileName(`${path.basename(image)}-cutout`, Date.now(), salt()),
      );
      await copyFile(matte.cutoutPath, file);
      return { ok: true, path: file, width: matte.width, height: matte.height };
    } catch (error) {
      log.warn('remove-background failed', {
        error: error instanceof Error ? error.message : error,
      });
      return { ok: false, reason: "Removing the background didn't work this time. Try again." };
    }
  },

  'editor:segment-at': async ({ image, x, y }) => {
    if (!isPicturePath(image) || !existsSync(image)) return { ok: false, reason: GONE };
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return { ok: false, reason: 'That point is not on the picture.' };
    }
    const vision = macVision();
    if (!(await vision.available())) return { ok: false, reason: NO_VISION_REASON };
    try {
      const seg = await vision.segmentAt(image, { x, y });
      /* Smallest first: the thing under the pin, not "everything". */
      const best = seg.proposals.find((p) => p.kind === 'instance') ?? seg.proposals[0];
      if (!seg.hit || best === undefined) {
        return { ok: true, hit: false, width: seg.width, height: seg.height };
      }
      const mask = await readFile(best.maskPath);
      return {
        ok: true,
        hit: true,
        maskDataUrl: `data:image/png;base64,${mask.toString('base64')}`,
        bbox: best.bbox,
        width: seg.width,
        height: seg.height,
      };
    } catch (error) {
      log.warn('segment-at failed', { error: error instanceof Error ? error.message : error });
      return { ok: false, reason: "Couldn't find what's under the pin. A round region is used." };
    }
  },

  'editor:save-sound': async ({ base64, name }) => {
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length > MAX_SOUND_BYTES) {
      return { ok: false, reason: 'That sound is too long to keep in one file.' };
    }
    if (!isWav(bytes)) return { ok: false, reason: 'The editor did not hand over a sound.' };
    try {
      const dir = path.join(bobbleDir(GENERATED_DIR), SOUND_EDITS_SUBDIR);
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, soundFileName(name, Date.now(), salt()));
      await writeFile(file, bytes);
      return { ok: true, path: file };
    } catch (error) {
      log.warn('save-sound failed', { error: error instanceof Error ? error.message : error });
      return {
        ok: false,
        reason: "Couldn't save the sound. Check there is free space and try again.",
      };
    }
  },

  'editor:render-video': async ({ segments, sound, name }) => {
    const problem = cutProblem(segments);
    if (problem !== null) return { ok: false, reason: problem };
    for (const [i, s] of segments.entries()) {
      if (!existsSync(s.path)) {
        return { ok: false, reason: `Shot ${i + 1}'s clip is no longer on this Mac.` };
      }
    }
    const helper = piMacHelperPath();
    if (process.platform !== 'darwin' || !existsSync(helper)) {
      return { ok: false, reason: NO_VIDEO_HELPER_REASON };
    }
    try {
      const dir = path.join(bobbleDir(GENERATED_DIR), VIDEO_EDITS_SUBDIR);
      await mkdir(dir, { recursive: true });
      const out = path.join(dir, videoFileName(name, Date.now(), salt()));
      const res = await encodeCut(helper, { segments, out, sound: sound !== false });
      if (!res.ok) log.warn('render-video refused', { reason: res.reason });
      return res;
    } catch (error) {
      log.warn('render-video failed', { error: error instanceof Error ? error.message : error });
      return { ok: false, reason: "The video didn't finish saving. Try again." };
    }
  },
};

export function registerEditorIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
): void {
  registerIpcHandlers<EditorInvokeMap>(ipcMain, handlers, { allowSender });
}
