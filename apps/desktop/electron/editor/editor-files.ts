/**
 * The editor's file rules, Electron-free so they can be unit tested: what a
 * saved picture is called, what counts as one, and which paths Vision may read.
 */
import path from 'node:path';

/** The folder under the generated-media root that edits land in. */
export const EDITS_SUBDIR = 'image-edits';

/** A saved picture is at most this big — a 16-bit 8K PNG is ~200 MB; nothing here is. */
export const MAX_PICTURE_BYTES = 96 * 1024 * 1024;

/**
 * A file name for a picture the editor made: the hint, made safe (letters,
 * digits and dashes, at most 40), then a stamp so two edits never share a
 * name. Always `.png`, because that is all the editor writes.
 */
export function pictureFileName(hint: string, now: number, salt: string): string {
  const base =
    hint
      .normalize('NFKD')
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'picture';
  const stamp = `${now.toString(36)}${salt.replace(/[^a-z0-9]/gi, '').slice(0, 6)}`;
  return `${base}-${stamp}.png`;
}

/** A kept sound is at most this big — ten minutes of 16-bit stereo at 48 kHz is ~110 MB. */
export const MAX_SOUND_BYTES = 160 * 1024 * 1024;

/** The folder under the generated-media root that the Audio editor's edits land in. */
export const SOUND_EDITS_SUBDIR = 'audio-edits';

/** A file name for a sound the editor made: the same rules, always `.wav`. */
export function soundFileName(hint: string, now: number, salt: string): string {
  return pictureFileName(hint, now, salt)
    .replace(/^picture-/, 'sound-')
    .replace(/\.png$/, '.wav');
}

/** "RIFF....WAVE", so a sound save can only ever write a WAV. */
export function isWav(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const tag = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
  return tag(0) === 'RIFF' && tag(8) === 'WAVE';
}

/** The PNG signature, so a save can only ever write a picture. */
export function isPng(bytes: Uint8Array): boolean {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < sig.length) return false;
  return sig.every((b, i) => bytes[i] === b);
}

const PICTURE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.heic', '.tif', '.tiff', '.bmp']);

/** An absolute path to a picture file — the only thing Vision is asked to read. */
export function isPicturePath(file: string): boolean {
  return path.isAbsolute(file) && PICTURE_EXT.has(path.extname(file).toLowerCase());
}

/** The words for a Vision helper that is not there, kept in one place. */
export const NO_VISION_REASON =
  "Remove background uses Apple Vision on this Mac, and this build of Bobble doesn't include its Vision helper yet.";

// ── the Video editor's cut ────────────────────────────────────────────────

/** The folder under the generated-media root that saved cuts land in. */
export const VIDEO_EDITS_SUBDIR = 'video-edits';

/** A cut is at most this many shots — far past anything the shot bar can show. */
export const MAX_CUT_SHOTS = 64;

/** The containers AVFoundation reads (a webm does not open there). */
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v']);

/** An absolute path to a video file AVFoundation can read. */
export function isVideoPath(file: string): boolean {
  return path.isAbsolute(file) && VIDEO_EXT.has(path.extname(file).toLowerCase());
}

/** A saved cut's file name: the hint made safe, stamped so two never collide. */
export function videoFileName(hint: string, now: number, salt: string): string {
  return pictureFileName(hint, now, salt)
    .replace(/\.png$/, '.mp4')
    .replace(/^picture-/, 'video-');
}

/** The words for a Mac that cannot encode the cut, kept in one place. */
export const NO_VIDEO_HELPER_REASON =
  "Saving a trimmed or joined video uses this Mac's own video encoder through Bobble's Mac helper, and this build doesn't include it. A take that isn't cut can still be exported as it is.";

/**
 * What is wrong with a cut, as a sentence the editor shows — or null when it
 * can be encoded. Only the shape is checked here; that each file is still on
 * this Mac is the handler's question.
 */
export function cutProblem(
  segments: readonly { readonly path: string; readonly start: number; readonly end: number }[],
): string | null {
  if (segments.length === 0) return 'There is nothing to export yet.';
  if (segments.length > MAX_CUT_SHOTS) return 'That video has too many shots to save at once.';
  for (const [i, s] of segments.entries()) {
    if (!isVideoPath(s.path)) {
      return `Shot ${i + 1} isn't a clip this Mac can encode (MP4 or MOV).`;
    }
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end <= s.start) {
      return `Shot ${i + 1} has no length to save.`;
    }
  }
  return null;
}
