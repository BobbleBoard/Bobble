/**
 * IPC contract for the composer's attachments — what a pasted or dropped path
 * is, and a file for pixels that never had one. Composed into the app-wide maps
 * in ../ipc-contract.ts; the handlers are attachments-main.ts.
 */

/** One path, as main found it on disk. */
export interface InspectedPath {
  /** The path as it was asked about. */
  readonly path: string;
  /** Its last segment — the name a person knows it by. */
  readonly name: string;
  /** `missing`: not there, not readable, or neither a file nor a folder. */
  readonly kind: 'file' | 'folder' | 'missing';
  /** A file's size in bytes. */
  readonly bytes?: number;
  /** A folder's visible items, counted up to {@link FOLDER_COUNT_CAP}. */
  readonly entries?: number;
}

/** A folder's item count stops here, so a huge tree costs one bounded read. */
export const FOLDER_COUNT_CAP = 1000;

export type AttachmentsInvokeMap = {
  /**
   * Folder or file, and how big — for the paths of pasted and dropped Files.
   * A folder arrives in the renderer as a File like any other, and only a stat
   * tells it from an empty file.
   */
  'attachments:inspect': {
    request: { paths: readonly string[] };
    response: { items: InspectedPath[] };
  };
  /**
   * Pixels with no file behind them (a screenshot, a card's Copy, a browser's
   * "Copy Image"), written ONCE into ~/Bobble/attachments under their content
   * hash — so the same picture pasted twice is one file.
   */
  'attachments:save-image': {
    request: { dataUrl: string };
    response: { ok: boolean; path?: string; bytes?: number; error?: string };
  };
  /**
   * A picture about to open in the image viewer: its own file when it still
   * has one (handed to pd-file:// for this one file — see attachments-main), or
   * the pixels saved as above when it does not.
   */
  'attachments:view-image': {
    request: { path?: string; dataUrl?: string };
    response: { ok: boolean; path?: string; error?: string };
  };
  /** A file from a place that does not last (a temp folder), copied to ~/Bobble/attachments. */
  'attachments:stash-file': {
    request: { path: string };
    response: { ok: boolean; path?: string; error?: string };
  };
  /** A file the model presented, handed to pd-file:// so the canvas can show it. */
  'attachments:hand': {
    request: { path: string };
    response: { ok: boolean };
  };
  /**
   * Put what a message brought into the chat's workspace, where the message says it
   * is (`attachments/<name>`): a copy of what the app keeps, a link to the person's
   * own file or folder. `to` differs from `as` only when that name already holds
   * something else.
   */
  'attachments:place': {
    request: { root: string; items: readonly PlaceItem[] };
    response: { placed: PlacedItem[]; failed: { as: string; error: string }[] };
  };
};

/** One thing to place: the model's path for it and the file or folder it is. */
export interface PlaceItem {
  readonly as: string;
  readonly from: string;
}

/** Where it went (`to`, relative to the workspace, like `as`). */
export interface PlacedItem {
  readonly as: string;
  readonly to: string;
}

export const ATTACHMENTS_INVOKE_CHANNELS = [
  'attachments:inspect',
  'attachments:save-image',
  'attachments:view-image',
  'attachments:stash-file',
  'attachments:hand',
  'attachments:place',
] as const satisfies readonly (keyof AttachmentsInvokeMap)[];

/**
 * A PLACE THAT DOES NOT LAST. The user (2026-11-13) dragged a screenshot from macOS's
 * floating thumbnail; its path was screencaptureui's temp copy under
 * `…/T/TemporaryItems/NSIRD_screencaptureui_…`, which macOS removes once the screenshot
 * is saved and will not even list ("Operation not permitted"). The message named that
 * path, and the model spent the turn on a file that was gone.
 */
export function isVolatilePath(p: string): boolean {
  return /^(\/private)?\/var\/folders\/|^(\/private)?\/tmp\/|\/TemporaryItems\//.test(p);
}
