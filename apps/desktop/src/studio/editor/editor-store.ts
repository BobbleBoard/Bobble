/**
 * THE IMAGE EDITOR'S MEMORY — what it made itself, which picture is on the
 * canvas, and whether the History/Layers panel is open.
 *
 * A store rather than component state for the same two reasons the studio's
 * runs are one (state/studio-runs.ts): the editor is unmounted when you step
 * out of the workspace, and the top bar — Send To, Export, the panel toggle —
 * is the app's chrome, outside the editor, and needs the same answers.
 *
 * Generated pictures are NOT kept here: they are the workspace's runs, shared
 * with the Simple layout, so switching layouts keeps what you made. This holds
 * only what the editor adds on top — a crop, a cutout, a picture you dropped
 * in — and the choice of which one is on the canvas. In memory, like the runs.
 */
import { create } from 'zustand';
import { useStudioRuns } from '../../state/studio-runs';
import { type Current, currentOf, type OwnVersion, type Version, versionsOf } from './editor-model';

/**
 * What the job in flight is, as far as the canvas is concerned: a new picture
 * or a whole-picture edit plays the waiting card in the picture's place; a pin
 * edit keeps the picture up and sweeps only its region; a scene (a background
 * made for a cutout) keeps the cutout up.
 */
export type RunningKind =
  | { readonly kind: 'card' }
  | { readonly kind: 'region'; readonly pin: PinOnPicture }
  | { readonly kind: 'scene' };

/** A pin as the canvas draws it, in picture pixels. */
export interface PinOnPicture {
  readonly n: number;
  readonly x: number;
  readonly y: number;
  /** The box the engine is handed. */
  readonly region: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /** The object under the pin (Apple Vision), when one was found. */
  readonly maskDataUrl?: string;
  /** No object: a disc of this radius. */
  readonly r?: number;
  /** What the composer chip calls it. */
  readonly label: string;
  /** The picture it was dropped on. */
  readonly on: string;
}

interface EditorState {
  readonly own: readonly OwnVersion[];
  /** The take on the canvas, by path; null = the newest. */
  readonly chosen: string | null;
  /** "New picture": show the start until something newer than this exists. */
  readonly startedFresh: number | null;
  /** History and Layers — closed by default, and closed again on leaving. */
  readonly panelOpen: boolean;
  readonly running: RunningKind | null;
  /** The picture model's name, for the top bar's engine chip. */
  readonly engine: string;
  readonly addVersion: (v: OwnVersion) => void;
  readonly choose: (path: string | null) => void;
  readonly startFresh: () => void;
  readonly setPanelOpen: (open: boolean) => void;
  readonly setRunning: (running: RunningKind | null) => void;
  readonly setEngine: (engine: string) => void;
}

export const useImageEditor = create<EditorState>((set) => ({
  own: [],
  chosen: null,
  startedFresh: null,
  panelOpen: false,
  running: null,
  engine: '',
  addVersion: (v) => set((s) => ({ own: [...s.own, v], chosen: v.path, startedFresh: null })),
  choose: (path) => set({ chosen: path, startedFresh: null }),
  startFresh: () => set({ chosen: null, startedFresh: Date.now() }),
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setRunning: (running) => set({ running }),
  setEngine: (engine) => set({ engine }),
}));

/** Every version and the one on the canvas — the editor's and the top bar's one answer. */
export function useEditorPicture(): {
  readonly versions: readonly Version[];
  readonly current: Current | null;
} {
  const runs = useStudioRuns((s) => s.runs.image);
  const own = useImageEditor((s) => s.own);
  const chosen = useImageEditor((s) => s.chosen);
  const startedFresh = useImageEditor((s) => s.startedFresh);
  const versions = versionsOf(runs, own);
  return { versions, current: currentOf(versions, chosen, startedFresh) };
}

// E2E hook, on the same `?piE2E` opt-in as the other stores.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  (window as unknown as { __image_editor?: () => typeof useImageEditor }).__image_editor = () =>
    useImageEditor;
}
