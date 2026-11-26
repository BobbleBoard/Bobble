/**
 * Canvas rail width (drag-resize) state — the only chat-owned canvas UI state
 * left after the tabbed rework (THEME 1): open/collapse/fullscreen/active-tab
 * now live in the shared `CanvasController` (@bobble/canvas), and inline-vs-
 * canvas routing is derived per-artifact via `shouldGoToCanvas`. Width is kept
 * here so the rail persists a user's drag independent of the tab set.
 */
import type { CanvasController, CanvasState } from '@bobble/canvas';
import { useCallback, useSyncExternalStore } from 'react';
import { create } from 'zustand';

export const CANVAS_MIN_WIDTH = 320;
export const CANVAS_MAX_WIDTH = 760;
const CANVAS_DEFAULT_WIDTH = 440;

interface CanvasUiState {
  sideWidth: number;
  setSideWidth: (width: number) => void;
  maxWidth: number;
  setMaxWidth: (width: number) => void;
  /**
   * App-owned desired open/closed state of the canvas rail. The persistent
   * top-right toggle (round-7) drives this so the canvas can be opened/closed
   * even when no artifact is showing; the panel-toggle inside the rail and a new
   * routed-in artifact drive it too. Starts closed (no rail until there's
   * something to show, or the user opens it).
   */
  canvasOpen: boolean;
  setCanvasOpen: (open: boolean) => void;
  toggleCanvasOpen: () => void;
  /**
   * Bumped whenever the WHOLE tab set is swapped for another chat's
   * (restore / reset on a chat switch). A router watching for "my tab is
   * gone" reads it to tell a swap from the user closing the tab — the two
   * look identical from the controller.
   */
  swapEpoch: number;
}

/**
 * How wide the canvas may go. The user (2026-11-01): "when the left sidebar is collapsed
 * you can make the canvas area drag out distance able to be further than it is right now
 * (then: "maybe go for 70/30 split instead actually 80/20 looks a bit cramped"). With the sidebar open, the chat is already sharing the window.
 */
export function canvasMaxWidth(
  sidebarOpen: boolean,
  windowWidth: number,
  sidebarWidth = 272,
): number {
  const wanted = sidebarOpen
    ? CANVAS_MAX_WIDTH
    : Math.max(CANVAS_MAX_WIDTH, Math.round(windowWidth * 0.7));
  /*
   * AND NEVER WIDER THAN THE WINDOW LEAVES IT. The user (2026-11-25): "resizing … with
   * session overview open can sometimes push the X button offscreen to the right".
   * MEASURED: a canvas dragged to 760 px stayed 760 px as the window narrowed, and
   * at 980 px the rail ran to 1032 with its close button at 1028, off the edge. The
   * cap now leaves the sidebar and a chat column of CANVAS_CHAT_FLOOR; the shown
   * width follows it live (CanvasTabsPanel takes the smaller of the two).
   */
  const room = windowWidth - (sidebarOpen ? sidebarWidth : 0) - CANVAS_CHAT_FLOOR;
  return Math.max(CANVAS_MIN_WIDTH, Math.min(wanted, room));
}

/** The narrowest the chat column is left by a wide canvas. */
export const CANVAS_CHAT_FLOOR = 360;

export const useCanvasStore = create<CanvasUiState>((set) => ({
  sideWidth: CANVAS_DEFAULT_WIDTH,
  /* Remembered as dragged, and only ever shown up to the limit of the moment
     (CanvasTabsPanel): opening the sidebar and closing it again gets the width back. */
  setSideWidth: (width) =>
    set((s) => ({ sideWidth: Math.max(CANVAS_MIN_WIDTH, Math.min(s.maxWidth, width)) })),
  maxWidth: CANVAS_MAX_WIDTH,
  setMaxWidth: (maxWidth) => set({ maxWidth }),
  canvasOpen: false,
  setCanvasOpen: (open) => set({ canvasOpen: open }),
  toggleCanvasOpen: () => set((s) => ({ canvasOpen: !s.canvasOpen })),
  swapEpoch: 0,
}));

/*
 * WHO IS ASKING FOR THE CANVAS. The user (2026-11-22): "by default don't open the
 * canvas when tools are run anymore." The model's work still lands in the canvas's
 * tabs (the Activity tab morphs, a page loads, a picture is there), but the rail
 * slides open only for the person (a card's Open, a link, the toggle) unless
 * Settings > Appearance turns "Open the canvas as Bobble works" on.
 *
 * The setting is handed in by settings-store rather than read from it here, so
 * this module stays a leaf that anything can import.
 */
let canvasFollowsWork: () => boolean = () => false;
export function setCanvasFollowsWorkSource(source: () => boolean): void {
  canvasFollowsWork = source;
}
/** Open the rail: always for the person, for the model's work only when they asked. */
export function openCanvasFor(reason: 'user' | 'work'): void {
  if (reason === 'work' && !canvasFollowsWork()) return;
  useCanvasStore.getState().setCanvasOpen(true);
}

/** A whole-canvas swap is about to happen (see `swapEpoch`). */
function noteSwap(): void {
  useCanvasStore.setState((s) => ({ swapEpoch: s.swapEpoch + 1 }));
}

// ── Canvas controller bridge (per-session isolation) ───────────────────────
// The canvas TAB set lives in the React-owned CanvasController (@bobble/
// canvas), which the non-React session lifecycle (pi-connect's newSession /
// switchSession) can't reach directly. The app shell registers the live
// controller here on mount, so the session lifecycle can reset / SNAPSHOT /
// RESTORE the canvas — each chat keeps its OWN canvas (its tabs are saved on
// switch-away and restored on switch-back) instead of leaking across chats.

let controller: CanvasController | null = null;
/**
 * The tab set as it was when the last controller went away.
 *
 * A render throw unmounts the whole tree, which unregisters the controller —
 * so by the time anything asks "what was open?", the answer is gone. That is
 * exactly when the question matters: the crash card's Reload puts the canvas
 * back, and without this it came back empty (MEASURED by
 * tests/e2e/crash-recovery-probe.mjs). Kept here rather than in app-reload
 * because here is the only place that sees the controller leave.
 */
let lastKnown: CanvasState | null = null;

/**
 * A canvas waiting for a controller to put it back into.
 *
 * The app re-mounts from the ROOT on a safe reload, and `ChatApp` — which owns
 * the controller — is behind the first-run gate, an async IPC round trip. So the
 * restore is asked for before there is anywhere to restore INTO, and a plain
 * `controller?.restore()` silently did nothing (MEASURED: the canvas came back
 * empty from the crash card's Reload). Held here until the controller arrives.
 */
let pendingRestore: CanvasState | null = null;

/** App shell → register (or, with `null`, unregister) the live CanvasController.
 * Idempotent; the latest registration wins. */
export function registerCanvasController(c: CanvasController | null): void {
  if (c === null && controller !== null) lastKnown = controller.getState();
  controller = c;
  if (c !== null && pendingRestore !== null) {
    const state = pendingRestore;
    pendingRestore = null;
    restoreCanvas(state);
  }
}

/** The live canvas state, or the last one there was — see {@link lastKnown}. */
export function lastKnownCanvas(): CanvasState | null {
  return controller?.getState() ?? lastKnown;
}

/** The app's canvas controller, for code that runs outside React (event wiring). */
export function getCanvasController(): CanvasController | null {
  return controller;
}

/**
 * Subscribe a component to the REGISTERED controller, without needing to be
 * inside `<CanvasProvider>`.
 *
 * `useCanvasTabs` throws when there is no provider above it, which makes it the
 * wrong tool for a component that must also render in a unit test or before the
 * shell mounts. This returns an empty tab list in those cases instead — the
 * caller is asking "is the panel busy?", and "there is no panel" is a perfectly
 * good answer to that.
 */
export function useCanvasTabsSafe(): CanvasState['tabs'] {
  const subscribe = useCallback((listener: () => void) => {
    // The controller can be registered AFTER this subscribes (shell mount
    // order), so re-check on every store change as well as on its own updates.
    const off = controller?.subscribe(listener);
    return () => off?.();
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => controller?.getState().tabs ?? EMPTY_TABS,
    () => EMPTY_TABS,
  );
}

/** One frozen array so the no-controller snapshot is referentially stable —
 * a fresh `[]` each call makes useSyncExternalStore loop forever. */
const EMPTY_TABS: CanvasState['tabs'] = [];

/**
 * Reset the canvas for a conversation with no saved state: drop every tab and
 * slide the rail closed so it starts empty. Safe before the shell mounts (no-op).
 */
export function resetCanvasForNewSession(): void {
  noteSwap();
  controller?.reset();
  useCanvasStore.getState().setCanvasOpen(false);
}

/** Snapshot the live canvas state (tabs/active/collapsed/fullscreen) so the
 * current chat's canvas can be restored on return. Null before the shell mounts. */
export function snapshotCanvas(): CanvasState | null {
  return controller?.getState() ?? null;
}

/** Restore a previously-snapshotted canvas for a returned-to chat, opening the
 * rail only when the snapshot actually had tabs (else it stays closed). */
export function restoreCanvas(state: CanvasState): void {
  noteSwap();
  controller?.restore(state);
  useCanvasStore.getState().setCanvasOpen(state.tabs.length > 0);
}

/**
 * Restore a canvas as soon as there is one to restore into.
 *
 * The same as {@link restoreCanvas} when the shell is up; when it is not — the
 * frames after a safe reload, before `ChatApp` clears the first-run gate — the
 * state is held and applied by the next {@link registerCanvasController}.
 */
export function restoreCanvasWhenReady(state: CanvasState): void {
  if (controller !== null) {
    restoreCanvas(state);
    return;
  }
  pendingRestore = state;
}
