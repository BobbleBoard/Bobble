/**
 * WHICH LAYOUT EACH WORKSPACE IS IN — Simple or Editor — remembered per workspace.
 *
 * The user asked for "a little sliding highlight button" at the top left of
 * each workspace that switches between the simple chat-shaped layout and the
 * new editor. Each workspace keeps its own choice: someone who edits pictures
 * in the Editor may still want the Video workspace simple.
 *
 * Remembered across launches in localStorage, the same way the app keeps its
 * other small UI habits (the overview panel, the enhancer switch): which
 * layout you work in is a habit, not a property of one sitting, and a blocked
 * or full storage costs only the memory, never the layout.
 *
 * A workspace without an editor has no choice to make, so it is always
 * Simple and shows no switch (`hasEditor`). Image, Video and Audio have editors
 * (studio/editor/ImageEditor, studio/editor/video/VideoEditor,
 * studio/editor/audio/AudioEditor); 3D takes the same switch the day its own
 * lands, by adding its id to EDITOR_WORKSPACES.
 */
import { create } from 'zustand';

export type WorkspaceId = '3d' | 'image' | 'video' | 'audio';
export type WorkspaceLayout = 'simple' | 'editor';

/** The workspaces that have an Editor layout to switch to. */
export const EDITOR_WORKSPACES: readonly WorkspaceId[] = ['image', 'video', 'audio'];

/**
 * What the Editor side of the switch says on hover, per workspace: the thing
 * you work on is a picture, a clip or a sound.
 */
export const EDITOR_HINT: Readonly<Partial<Record<WorkspaceId, string>>> = {
  image: 'Work on one picture with tools',
  video: 'Work on one clip with tools',
  audio: 'Work on one sound with tools',
};

export function hasEditor(id: string): id is WorkspaceId {
  return (EDITOR_WORKSPACES as readonly string[]).includes(id);
}

export const LAYOUT_KEY = 'pd-workspace-layout-v1';

/** The slice of `Storage` this needs — a fake in the tests. */
export interface LayoutStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type LayoutMap = Partial<Record<WorkspaceId, WorkspaceLayout>>;

/**
 * Parse what was stored. Anything unreadable — no value, bad JSON, an unknown
 * workspace, a layout name from a future build — is dropped rather than
 * trusted, so a bad entry can only ever cost the memory, never the room.
 */
export function parseLayouts(raw: string | null): LayoutMap {
  if (raw === null || raw === '') return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return {};
  const out: LayoutMap = {};
  for (const [id, layout] of Object.entries(data as Record<string, unknown>)) {
    if (!hasEditor(id)) continue;
    if (layout === 'simple' || layout === 'editor') out[id] = layout;
  }
  return out;
}

export function readLayouts(storage: LayoutStorage | null): LayoutMap {
  if (storage === null) return {};
  try {
    return parseLayouts(storage.getItem(LAYOUT_KEY));
  } catch {
    return {};
  }
}

export function writeLayouts(storage: LayoutStorage | null, layouts: LayoutMap): void {
  if (storage === null) return;
  try {
    storage.setItem(LAYOUT_KEY, JSON.stringify(layouts));
  } catch {
    // A full or blocked storage costs the remembered layout, nothing more.
  }
}

/** The layout a workspace opens in: its remembered choice, else Simple. */
export function layoutOf(layouts: LayoutMap, id: string): WorkspaceLayout {
  if (!hasEditor(id)) return 'simple';
  return layouts[id] ?? 'simple';
}

function browserStorage(): LayoutStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

interface WorkspaceLayoutState {
  readonly layouts: LayoutMap;
  readonly setLayout: (id: WorkspaceId, layout: WorkspaceLayout) => void;
}

export const useWorkspaceLayout = create<WorkspaceLayoutState>((set, get) => ({
  layouts: readLayouts(browserStorage()),
  setLayout: (id, layout) => {
    if (!hasEditor(id)) return;
    const layouts = { ...get().layouts, [id]: layout };
    writeLayouts(browserStorage(), layouts);
    set({ layouts });
  },
}));

/** One workspace's layout, as a hook. */
export function useLayoutOf(id: string): WorkspaceLayout {
  return useWorkspaceLayout((s) => layoutOf(s.layouts, id));
}

// E2E hook, on the same `?piE2E` opt-in as the other stores.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  (
    window as unknown as { __workspace_layout?: () => typeof useWorkspaceLayout }
  ).__workspace_layout = () => useWorkspaceLayout;
}
