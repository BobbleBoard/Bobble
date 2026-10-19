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
