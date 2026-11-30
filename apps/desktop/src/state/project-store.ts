/**
 * Project (working-folder) store (round-8 #15). A "project" is a named working
 * folder that scopes two things:
 *   (a) the pi session cwd — switching the active project respawns pi rooted at
 *       the project folder (the only seam to change a live session's cwd), and
 *   (b) the canvas file-tree root — file tabs root their tree at the active
 *       project (see chat/canvas/file-tabs.ts, which reads `activePath`).
 *
 * The list + active id persist in main (`~/.bobble/projects.json` via the
 * `project:*` IPC). This store mirrors them for the `ProjectPicker` chip and
 * drives the working-folder side effects on change.
 */
import { create } from 'zustand';
import type { ProjectEntry } from '../../electron/project/project-contract';
import { restartPi } from './pi-connect';
import { usePiStore } from './pi-slice';

interface ProjectState {
  projects: ProjectEntry[];
  activeId: string | null;
  /** Working folder of the active project, or null when working outside one. */
  activePath: string | null;
  /**
   * True when an active project IS selected but its folder no longer exists on
   * disk. pi then roots the conversation at its per-conversation SANDBOX instead
   * of the (dead) project path — and never HOME (see electron/sandbox.ts
   * resolveSessionCwd + the file-spill fix). The composer folder-chip reads this
   * to show a "missing / using sandbox" warn state (backlog #13) rather than
   * silently presenting a deleted folder as the working directory.
   */
  projectMissing: boolean;
  /**
   * True whenever the conversation is rooted at the per-conversation SANDBOX
   * rather than a real project — no project selected OR the selected one's folder
   * is gone (main computes it from the resolved cwd). The composer folder chip
   * reads this to show "Sandbox"/"No project" (blind-test round-2 #2); distinct
   * from `projectMissing`, which is specifically the "selected but dead" warn.
   */
  usingSandbox: boolean;
  loaded: boolean;
  /**
   * FULL ACCESS is on for the active project — the model runs with no
   * sandboxing at all (the user). Derived from the active entry's `fullAccess`, so
   * it follows whichever project is selected.
   */
  fullAccess: boolean;
  /** The folders added beside the active one (Add a folder…); empty in the sandbox. */
  alsoFolders: string[];
  /** Full access for a chat with no folder — the sandbox's own switch. */
  sandboxFullAccess: boolean;
  /** Load the persisted list + active id (no working-folder side effect). */
  load: () => Promise<void>;
  /**
   * ADD A FOLDER (the user, 2026-11-29: "'add a folder' and then the user can add a
   * single or few folders that by default are the only placed the model can
   * access"). The first folder of a sandboxed chat becomes its working folder; any
   * more are added beside it. One pi restart, after everything is written.
   */
  addFolders: (paths: readonly string[]) => Promise<void>;
  /** Take a folder away: the working folder's place goes to the next, or back to the sandbox. */
  removeFolder: (path: string) => Promise<void>;
  /**
   * Turn FULL ACCESS on or off for the ACTIVE project and restart pi, because
   * the fence is decided at spawn (electron/pi-main buildPiEnv). No-op when no
   * project is selected: there is nothing to grant it to.
   */
  setFullAccess: (next: boolean) => Promise<void>;
  /** Activate an existing project by id. */
  selectProject: (id: string) => Promise<void>;
  /** Activate a project by absolute path (adds it if new). Used by "New project"
   * once a folder is chosen, and by E2E probes. */
  selectPath: (path: string) => Promise<void>;
  /** Pick a folder (native dialog) → add + activate it. */
  newProject: () => Promise<void>;
  /** "Don't work in a project" — clear the working folder (back to the default). */
  clearProject: () => Promise<void>;
}

/**
 * Switch the working folder: respawn pi rooted at `path` (undefined = the pi
 * default cwd) WHILE KEEPING the current conversation (the user: "swapping the
 * directory should just swap the directory, not open a new chat + clear the
 * input"). We mirror the model-switch graceful-restart: respawn on the SAME
 * session file so pi resumes the conversation it was already writing, and do NOT
 * reset the rendered thread — so the messages stay, and the composer (keyed on
 * `sessionEpoch`, bumped only by setMessagesExternal) never remounts, so its
 * typed input survives too. The new cwd still wins (resolveSessionCwd), so bash /
 * file ops now root at the freshly-selected folder.
 * Best-effort — a failed restart leaves the UI's project selection intact.
 */
async function applyWorkingFolder(path: string | null): Promise<void> {
  try {
    const sessionFile = usePiStore.getState().session?.sessionFile;
    await restartPi({
      cwd: path ?? undefined,
      ...(sessionFile !== undefined ? { sessionPath: sessionFile } : {}),
    });
  } catch {
    // Non-fatal: the file-tree root still follows the selection.
  }
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  activeId: null,
  activePath: null,
  projectMissing: false,
  usingSandbox: true,
  fullAccess: false,
  alsoFolders: [],
  sandboxFullAccess: false,
  loaded: false,

  load: async () => {
    const res = await window.piDesktop.invoke('project:list', undefined).catch(() => null);
    if (res === null) {
      set({ loaded: true });
      return;
    }
    // Main may have STALE-CLEARED a dead active project (round-2 #3) → activeId
    // can now be null even if it was persisted; mirror whatever main returns.
    const active = res.projects.find((p) => p.id === res.activeId) ?? null;
    set({
      projects: res.projects,
      activeId: res.activeId,
      activePath: active?.path ?? null,
      projectMissing: res.activeMissing,
      usingSandbox: res.usingSandbox,
      fullAccess:
        active === null || res.usingSandbox
          ? res.sandboxFullAccess === true
          : active.fullAccess === true,
      alsoFolders: active === null || res.usingSandbox ? [] : (active.alsoFolders ?? []),
      sandboxFullAccess: res.sandboxFullAccess === true,
      loaded: true,
    });
  },

  setFullAccess: async (next) => {
    const id = get().usingSandbox ? null : get().activeId;
    if (id === null) {
      // No folder: the sandbox's own switch (the + menu's Full Access).
      const res = await window.piDesktop
        .invoke('project:set-sandbox-full-access', { fullAccess: next })
        .catch(() => null);
      if (res === null) return;
      set({ sandboxFullAccess: res.sandboxFullAccess, fullAccess: res.sandboxFullAccess });
    } else {
      const res = await window.piDesktop
        .invoke('project:set-full-access', { id, fullAccess: next })
        .catch(() => null);
      if (res === null) return;
      set({ projects: res.projects, fullAccess: res.project?.fullAccess === true });
    }
    // The fence is installed (or not) when pi SPAWNS, so the running child has
    // to be replaced for the change to mean anything. Same session, so the
    // conversation is untouched.
    const sessionFile = usePiStore.getState().session?.sessionFile;
    await restartPi(sessionFile !== undefined ? { sessionPath: sessionFile } : undefined);
  },

  selectProject: async (id) => {
    if (id === get().activeId) return;
    const res = await window.piDesktop.invoke('project:set', { id }).catch(() => null);
    if (res === null || res.project === null) return;
    set({
      projects: res.projects,
      activeId: res.project.id,
      activePath: res.project.path,
      projectMissing: res.activeMissing,
      usingSandbox: res.usingSandbox,
    });
    await applyWorkingFolder(res.project.path);
  },

  selectPath: async (path) => {
    const res = await window.piDesktop.invoke('project:set', { path }).catch(() => null);
    if (res === null || res.project === null) return;
    const changed = res.project.path !== get().activePath;
    set({
      projects: res.projects,
      activeId: res.project.id,
      activePath: res.project.path,
      projectMissing: res.activeMissing,
      usingSandbox: res.usingSandbox,
    });
    if (changed) await applyWorkingFolder(res.project.path);
  },

  newProject: async () => {
    const res = await window.piDesktop.invoke('project:new', undefined).catch(() => null);
    if (res === null) return;
    if (res.project === null) {
      // Cancelled the folder picker — still refresh the list + flags.
      set({
        projects: res.projects,
        projectMissing: res.activeMissing,
        usingSandbox: res.usingSandbox,
      });
      return;
    }
    const changed = res.project.path !== get().activePath;
    set({
      projects: res.projects,
      activeId: res.project.id,
      activePath: res.project.path,
      projectMissing: res.activeMissing,
      usingSandbox: res.usingSandbox,
    });
    if (changed) await applyWorkingFolder(res.project.path);
  },

  addFolders: async (paths) => {
    const picked = paths.filter((p) => p !== '');
    if (picked.length === 0) return;
    const st = get();
    const inFolder = !st.usingSandbox && st.activeId !== null && st.activePath !== null;
    let id = st.activeId;
    let main = st.activePath;
    let also = inFolder ? st.alsoFolders : [];
    if (!inFolder) {
      // The first becomes the working folder — written, not yet applied.
      const res = await window.piDesktop
        .invoke('project:set', { path: picked[0] })
        .catch(() => null);
      if (res === null || res.project === null) return;
      id = res.project.id;
      main = res.project.path;
      also = res.project.alsoFolders ?? [];
      set({
        projects: res.projects,
        activeId: res.project.id,
        activePath: res.project.path,
        projectMissing: res.activeMissing,
        usingSandbox: res.usingSandbox,
        fullAccess: res.project.fullAccess === true,
      });
    }
    const next = [...new Set([...also, ...picked])].filter((p) => p !== main);
    if (id !== null) {
      const res = await window.piDesktop
        .invoke('project:set-also-folders', { id, folders: next })
        .catch(() => null);
      if (res !== null)
        set({ projects: res.projects, alsoFolders: res.project?.alsoFolders ?? [] });
    }
    await applyWorkingFolder(main);
  },

  removeFolder: async (path) => {
    const st = get();
    if (st.usingSandbox || st.activeId === null) return;
    if (path !== st.activePath) {
      const folders = st.alsoFolders.filter((p) => p !== path);
      const res = await window.piDesktop
        .invoke('project:set-also-folders', { id: st.activeId, folders })
        .catch(() => null);
      if (res !== null)
        set({ projects: res.projects, alsoFolders: res.project?.alsoFolders ?? [] });
      await applyWorkingFolder(st.activePath);
      return;
    }
    const [nextMain, ...rest] = st.alsoFolders;
    if (nextMain === undefined) {
      await get().clearProject();
      return;
    }
    // The next folder takes the working folder's place, the rest stay beside it.
    const res = await window.piDesktop.invoke('project:set', { path: nextMain }).catch(() => null);
    if (res === null || res.project === null) return;
    const also = await window.piDesktop
      .invoke('project:set-also-folders', { id: res.project.id, folders: rest })
      .catch(() => null);
    set({
      projects: also?.projects ?? res.projects,
      activeId: res.project.id,
      activePath: res.project.path,
      projectMissing: res.activeMissing,
      usingSandbox: res.usingSandbox,
      alsoFolders: also?.project?.alsoFolders ?? [],
      fullAccess: res.project.fullAccess === true,
    });
    await applyWorkingFolder(res.project.path);
  },

  clearProject: async () => {
    const res = await window.piDesktop.invoke('project:clear', undefined).catch(() => null);
    const wasActive = get().activeId !== null;
    set({
      projects: res?.projects ?? get().projects,
      activeId: null,
      activePath: null,
      // No active project → never "missing" (the chip shows the sandbox default).
      projectMissing: false,
      usingSandbox: true,
      alsoFolders: [],
      fullAccess: get().sandboxFullAccess,
    });
    if (wasActive) await applyWorkingFolder(null);
  },
}));

// E2E hook (same `?piE2E=1` opt-in as __pi_store): lets the round-8 probe drive
// the working folder without a native folder dialog.
// `typeof window` guarded like its siblings: this module is imported by
// pi-connect, which node-environment unit tests pull in.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  window.__pi_project = () => useProjectStore;
}
