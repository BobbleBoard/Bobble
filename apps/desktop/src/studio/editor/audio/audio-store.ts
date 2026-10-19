/**
 * THE AUDIO EDITOR'S MEMORY — what it made itself, what it knows about each
 * take, which one is on the card, and whether History and Clips is open.
 *
 * A store rather than component state for the image editor's two reasons
 * (../editor-store.ts): the room is unmounted when you step out of the
 * workspace, and the top bar — Send To, Export, the panel toggle — is the
 * app's chrome and needs the same answers.
 *
 * Generated takes are the workspace's runs, shared with the Simple layout.
 * This holds what the editor adds on top: its own versions (a trim, a join, a
 * split, a pause, a clip moved), and `meta` — what kind each take is, its
 * words and where each sentence is, its voice and pace, its clips — keyed by
 * the take's file, because every edit is a file of its own.
 */
import { create } from 'zustand';
import { useStudioRuns } from '../../../state/studio-runs';
import {
  type CurrentSound,
  currentSoundOf,
  type OwnSound,
  type SoundMeta,
  type SoundVersion,
  soundVersionsOf,
} from './audio-model';
import type { Line } from './sentences';

/**
 * What the job in flight is, for the card: a new take plays the loader in the
 * take's place; a sentence read again keeps the take up and sweeps only that
 * sentence.
 */
export type AudioRunning =
  | { readonly kind: 'card'; readonly sentences: number; readonly takes: number }
  | { readonly kind: 'reread'; readonly line: number; readonly on: string };

interface AudioEditorState {
  readonly own: readonly OwnSound[];
  readonly meta: Readonly<Record<string, SoundMeta>>;
  readonly chosen: string | null;
  readonly startedFresh: number | null;
  readonly panelOpen: boolean;
  readonly running: AudioRunning | null;
  /** The model's name, for the top bar's engine chip. */
  readonly engine: string;
  readonly addVersion: (v: OwnSound, meta: SoundMeta) => void;
  readonly setMeta: (path: string, meta: SoundMeta) => void;
  /** Sentences measured on a take that had none placed yet. */
  readonly setLines: (path: string, lines: readonly Line[], fallback: SoundMeta) => void;
  readonly choose: (path: string | null) => void;
  readonly startFresh: () => void;
  readonly setPanelOpen: (open: boolean) => void;
  readonly setRunning: (running: AudioRunning | null) => void;
  readonly setEngine: (engine: string) => void;
}

export const useAudioEditor = create<AudioEditorState>((set) => ({
  own: [],
  meta: {},
  chosen: null,
  startedFresh: null,
  panelOpen: false,
  running: null,
  engine: '',
  addVersion: (v, meta) =>
    set((s) => ({
      own: [...s.own, v],
      meta: { ...s.meta, [v.path]: meta },
      chosen: v.path,
      startedFresh: null,
    })),
  setMeta: (path, meta) => set((s) => ({ meta: { ...s.meta, [path]: meta } })),
  setLines: (path, lines, fallback) =>
    set((s) => ({ meta: { ...s.meta, [path]: { ...(s.meta[path] ?? fallback), lines } } })),
  choose: (path) => set({ chosen: path, startedFresh: null }),
  startFresh: () => set({ chosen: null, startedFresh: Date.now() }),
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setRunning: (running) => set({ running }),
  setEngine: (engine) => set({ engine }),
}));

/** Every version and the take on the card — the room's and the top bar's one answer. */
export function useEditorSound(): {
  readonly versions: readonly SoundVersion[];
  readonly current: CurrentSound | null;
} {
  const runs = useStudioRuns((s) => s.runs.audio);
  const own = useAudioEditor((s) => s.own);
  const chosen = useAudioEditor((s) => s.chosen);
  const startedFresh = useAudioEditor((s) => s.startedFresh);
  const versions = soundVersionsOf(runs, own);
  return { versions, current: currentSoundOf(versions, chosen, startedFresh) };
}

// E2E hook, on the same `?piE2E` opt-in as the other stores.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  (window as unknown as { __audio_editor?: () => typeof useAudioEditor }).__audio_editor = () =>
    useAudioEditor;
}
