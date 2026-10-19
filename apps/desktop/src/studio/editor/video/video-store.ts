/**
 * THE VIDEO EDITOR'S MEMORY — the video being cut (its shots), which take is
 * on screen, what each clip is (its length and size, once read), the edits in
 * History, and whether the History/Shots panel is open.
 *
 * A store, like the Image editor's (../editor-store.ts), because the editor is
 * unmounted when you step out of the workspace and the top bar — Send To,
 * Export, the panel toggle — is the app's chrome, outside the editor, and needs
 * the same answers.
 *
 * Generated takes are NOT kept here: they are the workspace's runs, shared with
 * the Simple layout. This holds only what the editor adds on top — clips added
 * from this Mac, the cut, the edits — and the choice of what is on screen. In
 * memory, like the runs.
 */

import { create } from 'zustand';
import { pdFileUrl } from '../../../chat/canvas/file-preview';
import { exportFile } from '../../../media/media-actions';
import { useStudioRuns } from '../../../state/studio-runs';
import {
  type AddedClip,
  cutOf,
  docOf,
  exportProblem,
  isWholeTake,
  type Shot,
  type Take,
  takesOf,
} from './video-model';

/** One edit in History: what the video was after it, so a press goes back there. */
export interface VideoEdit {
  readonly key: string;
  readonly label: string;
  readonly at: number;
  readonly shots: readonly Shot[];
  readonly selected: number;
}

interface VideoEditorState {
  readonly added: readonly AddedClip[];
  /** The cut, once something has been trimmed, split or joined; null = the take on screen, whole. */
  readonly shots: readonly Shot[] | null;
  /** The take on screen while nothing is cut; null = the newest. */
  readonly chosen: string | null;
  /** The shot the tools act on. */
  readonly selected: number;
  readonly edits: readonly VideoEdit[];
  /** The edit the cut is at, for History's current row. */
  readonly currentEdit: string | null;
  /** "New video": show the start until something newer than this exists. */
  readonly startedFresh: number | null;
  readonly panelOpen: boolean;
  /** The video model's name, for the top bar's engine chip. */
  readonly engine: string;
  /** Sound on: a take plays, and is exported, with its track. */
  readonly sound: boolean;
  /** What each clip is, read from the file by the player. */
  readonly durations: Readonly<Record<string, number>>;
  readonly sizes: Readonly<Record<string, { readonly w: number; readonly h: number }>>;
  /** Saving the cut as one file. */
  readonly exporting: boolean;
  /** Why the last export or send did not happen, until dismissed. */
  readonly problem: string | null;
  /** The last cut saved as a file, so a second Export does not encode it again. */
  readonly rendered: { readonly key: string; readonly path: string } | null;

  readonly addClip: (clip: AddedClip) => void;
  readonly choose: (path: string | null) => void;
  /** Change the cut. With a label, it is an edit in History. */
  readonly setShots: (shots: readonly Shot[], label?: string, selected?: number) => void;
  readonly select: (index: number) => void;
  readonly restore: (key: string) => void;
  readonly startFresh: () => void;
  readonly setPanelOpen: (open: boolean) => void;
  readonly setEngine: (engine: string) => void;
  readonly setSound: (on: boolean) => void;
  readonly noteClip: (path: string, duration: number, size?: { w: number; h: number }) => void;
  readonly setProblem: (problem: string | null) => void;
}

let editSeq = 0;

export const useVideoEditor = create<VideoEditorState>((set, get) => ({
  added: [],
  shots: null,
  chosen: null,
  selected: 0,
  edits: [],
  currentEdit: null,
  startedFresh: null,
  panelOpen: false,
  engine: '',
  sound: true,
  durations: {},
  sizes: {},
  exporting: false,
  problem: null,
  rendered: null,
  addClip: (clip) =>
    set((s) => ({
      added: [...s.added, clip],
      chosen: s.shots === null ? clip.path : s.chosen,
      startedFresh: null,
    })),
  choose: (path) =>
    set({ chosen: path, shots: null, selected: 0, currentEdit: null, startedFresh: null }),
  setShots: (shots, label, selected) => {
    const sel = Math.max(0, Math.min(shots.length - 1, selected ?? get().selected));
    if (label === undefined) {
      set({ shots: [...shots], selected: sel });
      return;
    }
    editSeq += 1;
    const edit: VideoEdit = {
      key: `edit:${Date.now()}:${editSeq}`,
      label,
      at: Date.now(),
      shots: [...shots],
      selected: sel,
    };
    set((s) => ({
      shots: edit.shots,
      selected: sel,
      edits: [...s.edits, edit],
      currentEdit: edit.key,
    }));
  },
  select: (index) => set({ selected: Math.max(0, index) }),
  restore: (key) => {
    const edit = get().edits.find((e) => e.key === key);
    if (edit !== undefined) set({ shots: edit.shots, selected: edit.selected, currentEdit: key });
  },
  startFresh: () =>
    set({ shots: null, chosen: null, selected: 0, currentEdit: null, startedFresh: Date.now() }),
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setEngine: (engine) => set({ engine }),
  setSound: (sound) => set({ sound }),
  noteClip: (path, duration, size) =>
    set((s) => {
      const knownD = s.durations[path];
      const knownS = s.sizes[path];
      const sameSize = size === undefined || (knownS?.w === size.w && knownS?.h === size.h);
      if (knownD !== undefined && Math.abs(knownD - duration) < 1e-3 && sameSize) return s;
      return {
        durations: { ...s.durations, [path]: duration },
        ...(size !== undefined ? { sizes: { ...s.sizes, [path]: size } } : {}),
      };
    }),
  setProblem: (problem) => set({ problem }),
}));

/** The take on screen while nothing is cut: the one chosen, else the newest since "New video". */
export function currentTakeOf(
  takes: readonly Take[],
  chosen: string | null,
  startedFresh: number | null,
): Take | null {
  if (chosen !== null) {
    const t = takes.find((x) => x.path === chosen);
    if (t !== undefined) return t;
  }
  const pool = startedFresh === null ? takes : takes.filter((t) => t.at > startedFresh);
  return pool[pool.length - 1] ?? null;
}

export interface VideoDoc {
  readonly takes: readonly Take[];
  /** The video's shots — the take on screen, whole, while nothing is cut. */
  readonly shots: readonly Shot[];
  /** Something has been cut or joined. */
  readonly cut: boolean;
  readonly take: Take | null;
  readonly selected: number;
}

/** The video and its takes — the editor's and the top bar's one answer. */
export function useVideoDoc(): VideoDoc {
  const runs = useStudioRuns((s) => s.runs.video);
  const added = useVideoEditor((s) => s.added);
  const explicit = useVideoEditor((s) => s.shots);
  const chosen = useVideoEditor((s) => s.chosen);
  const startedFresh = useVideoEditor((s) => s.startedFresh);
  const durations = useVideoEditor((s) => s.durations);
  const selected = useVideoEditor((s) => s.selected);
  const takes = takesOf(runs, added);
  const take = currentTakeOf(takes, chosen, startedFresh);
  const shots = docOf(explicit, take, durations);
  return {
    takes,
    shots,
    cut: explicit !== null,
    take,
    selected: Math.min(selected, Math.max(0, shots.length - 1)),
  };
}

function docNow(): { takes: Take[]; shots: Shot[]; take: Take | null } {
  const st = useVideoEditor.getState();
  const takes = takesOf(useStudioRuns.getState().runs.video, st.added);
  const take = currentTakeOf(takes, st.chosen, st.startedFresh);
  return { takes, shots: docOf(st.shots, take, st.durations), take };
}

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

/**
 * THE VIDEO AS ONE FILE, for Export and Send To.
 *
 * One take, untouched and with its sound, IS its file. Anything else — a trim,
 * a join, a shot left out, sound off — is encoded by AVFoundation through the
 * Mac helper (`editor:render-video`) into a new file beside every other made
 * thing, and kept, so a second press does not encode it again. A video that
 * cannot be one file (shots of two shapes) or a Mac that cannot encode says
 * why, in the room — never a raw error.
 */
export async function videoFile(): Promise<{
  readonly path: string;
  readonly name: string;
} | null> {
  const st = useVideoEditor.getState();
  const { takes, shots, take } = docNow();
  /* An animation (HyperFrames) uncut is exported as it is; it has no frames to cut. */
  if (st.shots === null && take !== null && take.kind === 'image') {
    return { path: take.path, name: fileName(take.path) };
  }
  const problem = exportProblem(shots, takes, st.sizes);
  if (problem !== null) {
    st.setProblem(problem);
    return null;
  }
  if (isWholeTake(shots) && st.sound) {
    const path = (shots.find((s) => s.off !== true) ?? shots[0])?.path ?? take?.path;
    return path === undefined ? null : { path, name: fileName(path) };
  }
  const cut = cutOf(shots);
  const key = JSON.stringify({ cut, sound: st.sound });
  if (st.rendered !== null && st.rendered.key === key) {
    return { path: st.rendered.path, name: fileName(st.rendered.path) };
  }
  useVideoEditor.setState({ exporting: true, problem: null });
  try {
    const res = await window.piDesktop.invoke('editor:render-video', {
      segments: cut,
      sound: st.sound,
      name: take?.prompt ?? 'video',
    });
    if (!res.ok) {
      useVideoEditor.setState({ problem: res.reason });
      return null;
    }
    useVideoEditor.setState({ rendered: { key, path: res.path } });
    return { path: res.path, name: fileName(res.path) };
  } catch {
    useVideoEditor.setState({
      problem: "Couldn't save the video as one file this time. Try again.",
    });
    return null;
  } finally {
    useVideoEditor.setState({ exporting: false });
  }
}

/** Export: the video as one file, then the Save sheet. */
export async function exportVideo(): Promise<void> {
  const file = await videoFile();
  if (file !== null) exportFile(file.path, file.name);
}

/** A take's URL to draw or play it with. */
export function takeSrc(t: { readonly path: string; readonly src?: string }): string {
  return t.src ?? pdFileUrl(t.path);
}

// E2E hook, on the same `?piE2E` opt-in as the other stores.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  (window as unknown as { __video_editor?: () => typeof useVideoEditor }).__video_editor = () =>
    useVideoEditor;
}
