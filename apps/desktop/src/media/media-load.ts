/**
 * WHETHER A MEDIA CARD SHOULD EXIST, decided after its file failed to load.
 *
 * The user (2026-10-14), on a card that drew the browser's broken-picture glyph
 * over "fox-under-oak.png  IMAGE · 9 B": "if it will never be loadable, why
 * should it be there at all, and if it's just being weird for the moment you
 * can periodically attempt a reload so it pops up when it actually is
 * available."
 *
 * So a card is never drawn broken. It stays invisible until its media has
 * loaded; when the load fails, main is asked what is there (`probeFromResponse`
 * reads the pd-file:// answer) and this decides between trying again and
 * leaving the card out for good. Nothing is drawn in between.
 *
 * The 9 bytes were the word "forbidden": pd-file:// refuses a file outside the
 * app's folders with a 403, and the card read the refusal's length as the
 * picture's size. A refusal is final — nothing about the file will change.
 */

/** What main says is at a media path. */
export type MediaProbe =
  /** pd-file:// will not serve it — outside the app's folders, or a picture
   *  main cannot convert. It never will. */
  | { readonly kind: 'refused' }
  /** No file there. */
  | { readonly kind: 'missing' }
  /** A file of this many bytes, which the element could not load. */
  | { readonly kind: 'file'; readonly bytes: number }
  /** The check itself failed — nothing is known. */
  | { readonly kind: 'unknown' };

export type LoadVerdict =
  | { readonly next: 'retry'; readonly inMs: number }
  | { readonly next: 'drop' };

/** The first few tries come quickly, for a file still being written… */
export const RETRY_LADDER_MS: readonly number[] = [1_000, 2_000, 5_000, 10_000];
/** …then every half minute while the chat is on screen… */
export const RETRY_EVERY_MS = 30_000;
/** …for about five minutes, after which the card is left out. */
export const RETRY_CAP_MS = 5 * 60_000;

/** The wait before the next try, after `failures` failed loads (1 = the first). */
export function retryDelay(failures: number): number {
  const i = Math.max(0, Math.floor(failures) - 1);
  return RETRY_LADDER_MS[i] ?? RETRY_EVERY_MS;
}

/**
 * Try again, or drop the card.
 *
 * A refusal and a missing file are final: the card names a file that is not
 * there to show. A file that will not decode gets one more look — it may still
 * be being written — and is dropped once its size stops changing (an empty
 * file, or bytes that are not a picture). When nothing could be learned the
 * card keeps trying, on the ladder, up to the cap.
 */
export function afterFailedLoad(f: {
  readonly probe: MediaProbe;
  /** Failed loads so far, counting this one. */
  readonly failures: number;
  /** Since the first failure. */
  readonly sinceFirstMs: number;
  /** The size the previous probe saw, if there was one. */
  readonly lastBytes?: number | undefined;
}): LoadVerdict {
  const { probe } = f;
  if (probe.kind === 'refused' || probe.kind === 'missing') return { next: 'drop' };
  if (probe.kind === 'file' && f.lastBytes !== undefined && f.lastBytes === probe.bytes) {
    return { next: 'drop' };
  }
  const inMs = retryDelay(f.failures);
  if (f.sinceFirstMs + inMs > RETRY_CAP_MS) return { next: 'drop' };
  return { next: 'retry', inMs };
}

/**
 * A media file that does not need an element to prove it: the probe alone.
 * Video, sound and 3D surfaces draw their own failure states, so for them the
 * question asked up front is only "is there a file worth a card".
 */
export function probeShowsFile(probe: MediaProbe): boolean {
  return probe.kind === 'file' && probe.bytes > 0;
}

/**
 * The pd-file:// answer to a one-byte range request, as a {@link MediaProbe}.
 *
 * 403 is the fence (canvas-main.ts registerFileProtocol), 404 no file, 415 a
 * picture main could not transcode. 206 carries the whole size in
 * `Content-Range: bytes 0-0/<total>`; an empty file has no range to satisfy and
 * comes back 200 with `Content-Length: 0`.
 */
export function probeFromResponse(
  status: number,
  contentRange: string | null,
  contentLength: string | null,
): MediaProbe {
  if (status === 403 || status === 415) return { kind: 'refused' };
  if (status === 404) return { kind: 'missing' };
  if (status === 200 || status === 206) {
    const total = /\/(\d+)\s*$/.exec(contentRange ?? '')?.[1];
    const bytes = Number(total ?? contentLength ?? Number.NaN);
    if (Number.isFinite(bytes) && bytes >= 0) return { kind: 'file', bytes };
  }
  return { kind: 'unknown' };
}

/** The same file under a fresh URL, so a retry is a new request and not the cached failure. */
export function retryUrl(src: string, attempt: number): string {
  if (attempt <= 0) return src;
  return `${src}${src.includes('?') ? '&' : '?'}retry=${attempt}`;
}
