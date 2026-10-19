/**
 * Editor IPC contract — the studios as editors: documents, the version tree and editor ops.
 *
 * SKELETON from the W0-A pre-wire (deliverables/research/PLAN.md §2.3). It is
 * already composed into the app-wide maps in ../ipc-contract.ts, so the EDIT
 * lane adds its `editor:*` channels HERE and their handlers in
 * ./editor-main.ts, and never edits the composition file (PLAN.md R1).
 *
 * Add a channel in three places, all in this file: the map, the channel list
 * (a compile error in ipc-contract.ts if one is missing), and — for a push from
 * main — the event map.
 *
 * FIRST CHANNELS (the Image workspace's Editor layout):
 *   - `editor:save-picture` keeps a picture the editor composed in the window
 *     (a crop, a scale, a region edit put back, text set on the picture) as a
 *     new file beside every other made thing, so it is a real version with a
 *     real path the engines and Send To can read;
 *   - `editor:remove-background` and `editor:segment-at` are Apple Vision on
 *     this Mac (mac-vision.ts): the cutout, and the object under a pin.
 *
 * THE VIDEO WORKSPACE'S EDITOR:
 *   - `editor:render-video` saves the editor's cut — its shots, each a clip and
 *     the range of it that plays — as ONE new MP4, encoded by AVFoundation
 *     through the Mac helper (`pi-mac --video-export`). Trim, split and join
 *     need no encoder to PLAY (the window plays the ranges in order); this is
 *     only for Export and Send To.
 *
 * THE AUDIO WORKSPACE'S EDITOR:
 *   - `editor:save-sound` is save-picture's twin: a trim, a join, a sentence
 *     read again and spliced in — PCM edited in the window and written as a
 *     WAV — kept as a new file beside every other made thing.
 *
 * A Vision answer that cannot happen is `{ ok: false, reason }` with a sentence
 * a person can read — never a stack trace — because the editor shows it as is.
 */

/** A box in picture pixels, top-left origin. */
export interface EditorBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type EditorFailure = { readonly ok: false; readonly reason: string };

/** Renderer → main request/response channels (`editor:<action>`). */
export type EditorInvokeMap = {
  'editor:save-picture': {
    /** `base64`: a PNG's bytes. `name`: a hint for the file name (sanitised). */
    request: { base64: string; name: string };
    response: { readonly ok: true; readonly path: string } | EditorFailure;
  };
  'editor:remove-background': {
    request: { image: string };
    response:
      | {
          readonly ok: true;
          /** The subject on transparency, the picture's own size. */
          readonly path: string;
          readonly width: number;
          readonly height: number;
        }
      | EditorFailure;
  };
  'editor:segment-at': {
    /** A point in picture pixels. */
    request: { image: string; x: number; y: number };
    response:
      | {
          readonly ok: true;
          /** False when the point is on the background: the editor falls back to a disc. */
          readonly hit: boolean;
          /** The object's mask (white = the object), as a PNG data URL. */
          readonly maskDataUrl?: string;
          readonly bbox?: EditorBox;
          readonly width: number;
          readonly height: number;
        }
      | EditorFailure;
  };
  'editor:save-sound': {
    /** `base64`: a WAV's bytes. `name`: a hint for the file name (sanitised). */
    request: { base64: string; name: string };
    response: { readonly ok: true; readonly path: string } | EditorFailure;
  };
  'editor:render-video': {
    /** `sound: false` leaves every shot's track out. `name`: a hint for the file name. */
    request: { segments: readonly EditorCutSegment[]; sound: boolean; name: string };
    response:
      | { readonly ok: true; readonly path: string; readonly duration: number }
      | EditorFailure;
  };
};

/** One shot of a cut: a clip and the range of it, in the clip's own seconds. */
export interface EditorCutSegment {
  readonly path: string;
  readonly start: number;
  readonly end: number;
}

/** Main → renderer pushes. */
export type EditorEventMap = Record<never, never>;

export const EDITOR_INVOKE_CHANNELS = [
  'editor:save-picture',
  'editor:remove-background',
  'editor:segment-at',
  'editor:render-video',
  'editor:save-sound',
] as const satisfies readonly (keyof EditorInvokeMap)[];

export const EDITOR_EVENT_CHANNELS = [] as const satisfies readonly (keyof EditorEventMap)[];
