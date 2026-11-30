/**
 * WHAT A PASTED OR DROPPED THING IS ON DISK — and a file for pixels that never
 * had one.
 *
 * The user (2026-09-24): "why not handle this natively so that any image(s)/files/
 * folders... can be pasted into the input box".
 *
 * The composer holds the Files of a paste or a drop and, through webUtils, the
 * path each one has. Two questions only main can answer about them:
 *
 *  - WHAT A PATH IS. A folder arrives as a File like any other, and nothing in
 *    the renderer can tell it from an empty file short of reading it — which
 *    fails. One stat each says folder or file, and how big.
 *  - WHERE PIXELS LIVE. A screenshot, a card's Copy, a browser's "Copy Image"
 *    are pixels with no file behind them, and a picture with no file cannot be
 *    opened in the viewer, edited, exported, shown in Finder or named to the
 *    model. So they are written ONCE into ~/Bobble/attachments, named by their
 *    content hash: the same picture pasted twice is one file, and an old
 *    message's picture opened a second time finds the file the first made.
 *
 * AND ONE FOR THE VIEWER. The pictures a person hands the app live where THEY
 * keep them — a Desktop, Downloads — outside the folders pd-file:// serves
 * (fs-handlers allowedWriteRoots). The viewer draws through pd-file://, so the
 * picture in your own message opened as a 403. A picture the person OPENS is
 * handed to the scheme one file at a time ({@link isHandedFile}), in answer to
 * that click and nothing else, and only if it is a picture; the fence keeps
 * refusing the rest of their disk. That fence exists for the sandboxed canvas
 * frame, which renders what a model wrote — it can reach a handed file only by
 * naming its path, and the model already had that path (it is in the message).
 *
 * Nothing here reads the pasteboard. The paths come from the paste event the
 * renderer already has (see composer/paste-files.ts for why that is enough).
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  type Dir,
  existsSync,
  constants as fsConstants,
  lstatSync,
  mkdirSync,
  opendirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { bobbleDir } from '../bobble-paths';
import {
  type AttachmentsInvokeMap,
  FOLDER_COUNT_CAP,
  type InspectedPath,
  isVolatilePath,
  type PlacedItem,
  type PlaceItem,
} from './attachments-contract';

export { isVolatilePath } from './attachments-contract';

/** Where pixels with no file of their own are kept: `~/Bobble/attachments`. */
export const ATTACHMENTS_DIR = 'attachments';

/** The picture types a data URL is accepted as, and the extension each is saved with. */
const IMAGE_EXT: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

/** What the viewer can open: pd-file:// serves these (HEIC transcoded). */
const VIEWABLE = /\.(png|jpe?g|gif|webp|bmp|tiff?|heic|heif)$/i;

/** What a presented file may be, to be handed to pd-file://: a picture, film, sound or PDF. */
const PRESENTABLE =
  /\.(png|jpe?g|gif|webp|bmp|tiff?|heic|heif|mp4|mov|m4v|webm|mp3|wav|m4a|aac|flac|ogg|pdf)$/i;

/** A pasted picture larger than this is refused rather than written. */
const MAX_IMAGE_BYTES = 64 * 1024 * 1024;

/** A paste of more paths than this is not a paste, it is a mistake. */
const MAX_PATHS = 200;

/** Visible items in a folder, counted up to the cap (a bounded read, not a walk). */
function countEntries(dir: string): number | undefined {
  let handle: Dir | undefined;
  try {
    handle = opendirSync(dir);
    let n = 0;
    for (let entry = handle.readSync(); entry !== null; entry = handle.readSync()) {
      if (entry.name.startsWith('.')) continue;
      n += 1;
      if (n >= FOLDER_COUNT_CAP) break;
    }
    return n;
  } catch {
    return undefined;
  } finally {
    try {
      handle?.closeSync();
    } catch {
      /* already closed */
    }
  }
}

/** Folder or file, and how big, for each path. Never throws. */
export function inspectPaths(paths: readonly string[]): InspectedPath[] {
  return paths.slice(0, MAX_PATHS).map((p): InspectedPath => {
    const name = typeof p === 'string' ? path.basename(p) : '';
    if (typeof p !== 'string' || !path.isAbsolute(p))
      return { path: String(p), name, kind: 'missing' };
    try {
      const st = statSync(p);
      if (st.isDirectory()) {
        const entries = countEntries(p);
        return { path: p, name, kind: 'folder', ...(entries !== undefined ? { entries } : {}) };
      }
      if (st.isFile()) return { path: p, name, kind: 'file', bytes: st.size };
    } catch {
      /* gone, or not ours to read */
    }
    // A socket, a device, a path that is not there: nothing to attach.
    return { path: p, name, kind: 'missing' };
  });
}

export type SaveImageResult =
  | { readonly ok: true; readonly path: string; readonly bytes: number }
  | { readonly ok: false; readonly error: string };

/**
 * Write a picture's pixels to `~/Bobble/attachments/image-<hash>.<ext>` — once.
 *
 * The name IS the content (the first 12 hex of its SHA-256), so a second paste
 * of the same picture, or a second look at an old message's, lands on the file
 * the first one wrote instead of making another. Written to a temp name and
 * renamed, so nothing can ever see half a picture under the real name.
 */
export function saveImage(dataUrl: string, home: string = homedir()): SaveImageResult {
  if (typeof dataUrl !== 'string') return { ok: false, error: 'not a data URL' };
  const head = /^data:([^;,]+)((?:;[^;,]*)*),/.exec(dataUrl);
  if (head === null || !(head[2] ?? '').includes(';base64')) {
    return { ok: false, error: 'not a base64 data URL' };
  }
  const mime = (head[1] ?? '').toLowerCase();
  const ext = IMAGE_EXT[mime];
  if (ext === undefined) return { ok: false, error: `not a picture (${mime})` };
  const bytes = Buffer.from(dataUrl.slice(head[0].length), 'base64');
  if (bytes.length === 0) return { ok: false, error: 'the picture is empty' };
  if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: 'the picture is too large' };
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  try {
    const dir = bobbleDir(ATTACHMENTS_DIR, home);
    const file = path.join(dir, `image-${hash}.${ext}`);
    // Same name, same size: the same picture. (A file someone edited in place
    // since is written over — the name promises these bytes.)
    const there = existsSync(file) ? statSync(file) : null;
    if (there === null || !there.isFile() || there.size !== bytes.length) {
      const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
      writeFileSync(tmp, bytes);
      renameSync(tmp, file);
    }
    return { ok: true, path: file, bytes: bytes.length };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Real paths of pictures the person opened, which pd-file:// may serve. */
const handed = new Set<string>();

/** Whether pd-file:// may serve this (realpath'd) file though it is outside every root. */
export function isHandedFile(real: string): boolean {
  return handed.has(real);
}

/**
 * The file the viewer should open for a picture: its own, when it still has
 * one, else its pixels saved (see {@link saveImage}).
 *
 * Its own file is handed to pd-file:// here — a picture, that exists, that the
 * person just clicked on. Anything else falls to the pixels, which is also how
 * a picture whose file has since been moved or deleted still opens.
 */
export function openForViewing(
  req: { path?: string; dataUrl?: string },
  home: string = homedir(),
): { ok: boolean; path?: string; error?: string } {
  const p = req.path;
  if (typeof p === 'string' && path.isAbsolute(p) && VIEWABLE.test(p)) {
    try {
      const real = realpathSync(p);
      if (statSync(real).isFile()) {
        handed.add(real);
        return { ok: true, path: p };
      }
    } catch {
      /* moved or deleted since: the pixels below still open */
    }
  }
  if (typeof req.dataUrl === 'string' && req.dataUrl !== '') {
    const saved = saveImage(req.dataUrl, home);
    return saved.ok ? { ok: true, path: saved.path } : { ok: false, error: saved.error };
  }
  return { ok: false, error: 'the picture is not on disk any more' };
}

/**
 * Copy a file into `~/Bobble/attachments`, keeping its name (a second copy of the same
 * bytes reuses the first; a different file of the same name gets ` (2)`, ` (3)`…).
 */
export function stashFile(
  src: string,
  home: string = homedir(),
): { ok: true; path: string } | { ok: false; error: string } {
  try {
    const st = statSync(src);
    if (!st.isFile()) return { ok: false, error: 'not a file' };
    const dir = bobbleDir(ATTACHMENTS_DIR, home);
    const ext = path.extname(src);
    const stem = path.basename(src, ext);
    for (let n = 1; n < 1000; n++) {
      const file = path.join(dir, n === 1 ? `${stem}${ext}` : `${stem} (${n})${ext}`);
      if (existsSync(file)) {
        if (statSync(file).size === st.size) return { ok: true, path: file };
        continue;
      }
      const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
      copyFileSync(src, tmp);
      renameSync(tmp, file);
      return { ok: true, path: file };
    }
    return { ok: false, error: 'too many files of that name' };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Hand one file the model presented to pd-file://. The user (2026-11-13): a picture the
 * model made in ~/Screenshots and presented opened in the canvas blank, since the scheme
 * serves only the app's working folders; Open with Preview was the only way to see it.
 */
export function handFile(p: string): boolean {
  // Media only: the fence still refuses the rest of the disk to the canvas frame.
  if (typeof p !== 'string' || !path.isAbsolute(p) || !PRESENTABLE.test(p)) return false;
  try {
    const real = realpathSync(p);
    if (!statSync(real).isFile()) return false;
    handed.add(real);
    return true;
  } catch {
    return false;
  }
}

/** The folder in a workspace that holds what messages brought (agent-message.ts ATTACHMENTS_FOLDER). */
const PLACE_FOLDER = 'attachments';

function inside(p: string, dir: string): boolean {
  return p === dir || p.startsWith(dir + path.sep);
}

/** Same bytes? Size first; the bytes themselves only when that cannot tell. */
function sameFile(a: string, b: string): boolean {
  try {
    const sa = statSync(a);
    const sb = statSync(b);
    if (!sa.isFile() || !sb.isFile() || sa.size !== sb.size) return false;
    if (sa.size > MAX_IMAGE_BYTES) return true;
    return readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
}

/**
 * PUT WHAT A MESSAGE BROUGHT WHERE THE MESSAGE SAYS IT IS.
 *
 * The user (2026-11-29): the model's "workspace is a folder it's in, that's its top
 * level … an attachments folder can exist in it that contains all attachments so it
 * can re access any of them, but to access that it's just cd attachments". The
 * message names each attachment `attachments/<name>` (agent-message.ts modelPaths);
 * this makes that true in the chat's workspace, at the send.
 *
 *  - What the app keeps (pixels saved under ~/Bobble/attachments, files stashed from
 *    a temp folder) is COPIED — an APFS clone, so no bytes move — and the model's
 *    folder holds a plain file, with no link to another place to trip over.
 *  - The person's own file or folder is LINKED: `cd attachments/garden` works, and
 *    an edit the person asked for lands in their file, as it did when the message
 *    named the file's own path.
 *
 * A name that already holds something else (another `report.pdf` from an earlier
 * message) is not overwritten — that message still names it — and the new one goes
 * to `report-2.pdf`, which `to` reports so the send can say that name instead.
 */
export function placeAttachments(
  root: string,
  items: readonly PlaceItem[],
  home: string = homedir(),
  /** A place that does not last (a temp folder): what is there is copied, not linked. */
  volatile: (p: string) => boolean = isVolatilePath,
): { placed: PlacedItem[]; failed: { as: string; error: string }[] } {
  const placed: PlacedItem[] = [];
  const failed: { as: string; error: string }[] = [];
  let dir: string;
  try {
    if (typeof root !== 'string' || !path.isAbsolute(root) || !statSync(root).isDirectory()) {
      throw new Error('the workspace is not a folder');
    }
    dir = path.join(root, PLACE_FOLDER);
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { placed, failed: (items ?? []).map((i) => ({ as: String(i?.as), error: why })) };
  }
  let kept: string | null = null;
  try {
    kept = realpathSync(bobbleDir(ATTACHMENTS_DIR, home));
  } catch {
    kept = null;
  }
  for (const item of Array.isArray(items) ? items.slice(0, MAX_PATHS) : []) {
    const as = typeof item?.as === 'string' ? item.as : '';
    const from = typeof item?.from === 'string' ? item.from : '';
    const name = as.startsWith(`${PLACE_FOLDER}/`) ? as.slice(PLACE_FOLDER.length + 1) : '';
    if (name === '' || name === '.' || name === '..' || /[\\/\0]/.test(name)) {
      failed.push({ as, error: 'not a name in the attachments folder' });
      continue;
    }
    try {
      if (!path.isAbsolute(from)) throw new Error('not a path on disk');
      const real = realpathSync(from);
      const st = statSync(real);
      const copy = st.isFile() && ((kept !== null && inside(real, kept)) || volatile(from));
      const ext = st.isFile() ? path.extname(name) : '';
      const stem = ext === '' ? name : name.slice(0, -ext.length);
      let done: string | null = null;
      for (let n = 1; n < 1000 && done === null; n++) {
        const cand = n === 1 ? name : `${stem}-${n}${ext}`;
        const target = path.join(dir, cand);
        let there: ReturnType<typeof lstatSync> | null = null;
        try {
          there = lstatSync(target);
        } catch {
          there = null;
        }
        if (there === null) {
          if (copy) {
            const tmp = `${target}.${process.pid}.${Date.now().toString(36)}.tmp`;
            copyFileSync(real, tmp, fsConstants.COPYFILE_FICLONE);
            renameSync(tmp, target);
          } else {
            symlinkSync(real, target);
          }
          done = cand;
          break;
        }
        // Already here — the same thing, from an earlier message or an earlier send.
        let same = false;
        try {
          same = there.isSymbolicLink()
            ? realpathSync(target) === real
            : copy && sameFile(target, real);
        } catch {
          same = false; // a link to something gone: the name is taken, use the next
        }
        if (same) done = cand;
      }
      if (done === null) throw new Error('too many files of that name');
      placed.push({ as, to: `${PLACE_FOLDER}/${done}` });
    } catch (error) {
      failed.push({ as, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { placed, failed };
}

/** The channel implementations, registered in main.ts like the fs ones. */
export const attachmentsHandlers: {
  [K in keyof AttachmentsInvokeMap]: (
    req: AttachmentsInvokeMap[K]['request'],
  ) => AttachmentsInvokeMap[K]['response'];
} = {
  'attachments:inspect': (req) => ({
    items: inspectPaths(Array.isArray(req?.paths) ? req.paths : []),
  }),
  'attachments:save-image': (req) => {
    const saved = saveImage(req?.dataUrl ?? '');
    return saved.ok ? { ok: true, path: saved.path, bytes: saved.bytes } : saved;
  },
  'attachments:view-image': (req) => openForViewing(req ?? {}),
  'attachments:stash-file': (req) => stashFile(req?.path ?? ''),
  'attachments:hand': (req) => ({ ok: handFile(req?.path ?? '') }),
  'attachments:place': (req) => placeAttachments(req?.root ?? '', req?.items ?? []),
};
