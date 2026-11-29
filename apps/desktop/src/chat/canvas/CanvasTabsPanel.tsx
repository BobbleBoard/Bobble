/**
 * The docked, resizable canvas rail (right side) hosting the TABBED
 * multi-surface `<CanvasTabs>` (THEME 1). Owns rail width (drag-resize) +
 * open/close animation and the collapse ↔ fullscreen affordances (state lives
 * in the shared CanvasController). Artifact-driven tabs are opened by
 * `useArtifactCanvasRouting`; this component only presents the container.
 *
 * ── PHASE 2b: native views (WebContentsView + PTY) ───────────────────────
 * `browser` and `terminal` tabs are LIVE surfaces: the canvas renders their
 * chrome + an empty content slot and hands the app a rect/mount contract.
 * `useNativeSurfaces` (native-surfaces.ts) fulfils that contract — it mounts a
 * per-tab WebContentsView overlay (browser) / xterm.js + PTY (terminal), keyed
 * by (tabId, kind), positioned from the reported element + viewport rect, and
 * destroyed when the tab leaves the controller. This component only presents the
 * container + exposes the controller to the E2E probes.
 */

import {
  type Artifact,
  type BackgroundTask,
  type BackgroundTaskAction,
  CanvasTabs,
  type NewTabKind,
  type SubagentItem,
  useCanvasTabs,
} from '@bobble/canvas';
import type { OrgNodeView, ProductPeek } from '@bobble/coordination';
import { IconButton, IconClose } from '@bobble/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { runsDuring, useBackgroundGen } from '../../state/background-gen';
import { openCanvasFor, useCanvasStore } from '../../state/canvas-store';
import { useChildAgentStore } from '../../state/child-agent-store';
import { useCorpStore } from '../../state/corp-store';
import { usePiStore } from '../../state/pi-slice';
import { ChildChatView } from '../ChildChatView';
import { useHarnessStatus } from '../harness-status';
import { useActivityCanvasRouting } from './activity-routing';
import { useBrowserAgent } from './browser-agent';
import { useCanvasStateReporter } from './canvas-state-report';
import {
  focusSituationTab,
  selectCorpNodeAndFocus,
  useCorpCanvasRouting,
} from './corp-canvas-routing';
import { openFileInCanvas, openProjectFileTree, useFileTabRefresh } from './file-tabs';
import { GenTaskPreview, GenTaskView } from './GenTaskView';
import { useMacMonitor } from './mac-monitor';
import { useNativeSurfaces } from './native-surfaces';

/** What covers the whole window. aria-modal="false" (a permission card) is in the chat. */
const WINDOW_DIALOGS = '[role="dialog"][aria-modal="true"], .pd-settings-enter';

import { createCanvasDragResize } from './resize-collapse';
import {
  BACKGROUND_TAB_KEY,
  backgroundTaskCommand,
  clearFinishedRows,
  jobIdOf,
  openJobTerminal,
  parseSubagentStatus,
  refreshBackgroundTab,
  toSubagentItems,
  useSubagentCanvasRouting,
} from './subagent-routing';
import { useArtifactCanvasRouting } from './tabs-routing';
import { withViewTransition } from './view-transition';

/** E2E: probes open browser/terminal tabs through the shared controller. Gated
 * on the same `?piE2E=1` opt-in as `window.__pi_store` (see pi-connect.ts). */
const IS_E2E = new URLSearchParams(window.location.search).has('piE2E');

/**
 * Build a markdown artifact showing a subagent's WORK (UI#12): its status, the
 * ordered tool/step timeline it ran, and its full output (the summary). Regular
 * subagents are headless (summary-only) — their live transcript never returns —
 * so this is the honest, complete picture of what the child produced.
 */
function subagentWorkArtifact(item: SubagentItem): Artifact {
  const statusLabel =
    item.status === 'done'
      ? 'Completed'
      : item.status === 'error'
        ? 'Failed'
        : item.status === 'running'
          ? 'Working'
          : 'Queued';
  const lines: string[] = [`# ${item.name}`, '', `**Status:** ${statusLabel}`, ''];
  if (item.activity !== undefined && item.activity.length > 0) {
    lines.push(`## Steps (${item.activity.length})`, '');
    for (const step of item.activity) lines.push(`- ${step}`);
    lines.push('');
  }
  if (item.output !== undefined && item.output.trim().length > 0) {
    lines.push('## Output', '', item.output);
  } else if (item.status === 'running' || item.status === 'queued') {
    lines.push(`_${item.step ?? 'Working'}_`);
  }
  return {
    id: `subagent-work:${item.id}`,
    title: item.name,
    content: { kind: 'markdown', text: lines.join('\n') },
  };
}

/** Escape a string for safe interpolation into the peek preview HTML. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render a {@link ProductPeek} (the REAL in-progress product tree) as a
 * self-contained HTML page: a file list + each file's content. Falls back to an
 * honest "nothing built yet" note when the peek is null/empty — never a mock stub.
 * Exported: the inline corp turn's "Build snapshot" (ChatApp.onCorpPeek) reuses it.
 */
export function renderPeekHtml(title: string, peek: ProductPeek | null): string {
  const head = `<!doctype html><meta charset="utf-8"><body style="font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;margin:0;padding:24px;color:#ddd;background:#1a1a1a">`;
  if (peek === null || peek.files.length === 0) {
    return `${head}<h2 style="font-family:system-ui">${escapeHtml(title)}</h2><p style="color:#999;font-family:system-ui">No files in the build yet.</p></body>`;
  }
  const kb = (peek.totalBytes / 1024).toFixed(1);
  const header = `<h2 style="font-family:system-ui;margin:0 0 4px">${escapeHtml(title)}</h2><p style="color:#999;font-family:system-ui;margin:0 0 20px">${peek.fileCount} file${peek.fileCount === 1 ? '' : 's'} · ${kb} KB · snapshot of the build so far.</p>`;
  const sections = peek.files
    .map((f) => {
      const body = escapeHtml(f.content) + (f.truncated ? '\n…(truncated)' : '');
      return `<section style="margin-bottom:22px"><div style="color:#7dd3fc;font-family:system-ui;margin-bottom:6px">${escapeHtml(f.path)} <span style="color:#666">· ${f.bytes} B</span></div><pre style="margin:0;padding:14px;background:#0f0f0f;border:1px solid #2a2a2a;border-radius:6px;overflow-x:auto;white-space:pre-wrap;word-break:break-word">${body}</pre></section>`;
    })
    .join('');
  return `${head}${header}${sections}</body>`;
}

export function CanvasTabsPanel({ suppressed = false }: { suppressed?: boolean } = {}) {
  const { controller, tabs, fullscreen } = useCanvasTabs();
  const rememberedWidth = useCanvasStore((s) => s.sideWidth);
  const maxWidth = useCanvasStore((s) => s.maxWidth);
  const sideWidth = Math.min(rememberedWidth, maxWidth);
  const setSideWidth = useCanvasStore((s) => s.setSideWidth);
  // Round-7: the rail's open/closed state is app-owned in the canvas store so the
  // persistent top-right toggle (ChatApp) can open/close it even with no tabs.
  // The in-rail panel-toggle + a newly-routed artifact drive it too. The rail
  // animates its width between `sideWidth` (open) and 0 (slid out).
  const canvasOpen = useCanvasStore((s) => s.canvasOpen);
  const setCanvasOpen = useCanvasStore((s) => s.setCanvasOpen);
  // The active project / session cwd — where a new terminal or the Files tree
  // surface should be rooted (round-10 #4/#5).
  const piCwd = usePiStore((s) => s.session?.cwd ?? undefined);
  /*
   * THE FOLDER THE TOOLS WRITE IN, not pi's cwd. The chat's working folder
   * (~/Bobble/<chat>) is published by the harness; pi's own cwd can be its
   * parent, or the home directory. `+ › Files` rooted there showed a tree the
   * chat's charts were not in — the user (2026-09-17): "nor in the canvas when I
   * went to files, they weren't there either". Same rule activity-routing
   * uses for where a relative path lands.
   */
  const workspaceRoot = useHarnessStatus()?.workspaceRoot ?? null;
  const cwd = workspaceRoot ?? piCwd;
  const prevTabCount = useRef(tabs.length);

  // Phase 2b: the real WebContentsView / PTY handlers for the live surfaces, plus
  // the overlay-open seam that lowers a native browser view while the `+` menu is
  // up (round-10 #2 — the view otherwise paints over the DOM menu).
  const {
    handlers: surfaceHandlers,
    setOverlayOpen,
    setPanelOpen,
    setCoveredByDialog,
  } = useNativeSurfaces(controller);
  /* Any dialog over the window: a native view would otherwise paint straight through
     it. Watched rather than wired to each dialog, because new ones keep arriving. */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = (): void => {
      timer = null;
      setCoveredByDialog(document.querySelector(WINDOW_DIALOGS) !== null);
    };
    const observer = new MutationObserver(() => {
      timer ??= setTimeout(check, 60);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    check();
    return () => {
      observer.disconnect();
      if (timer !== null) clearTimeout(timer);
    };
  }, [setCoveredByDialog]);
  // browser-use: open/focus + register the agent browser tab on request from
  // the main-process bridge, and reflect its "driving" chrome.
  useBrowserAgent(controller);
  // Mac computer-use: open/focus the live monitor tab when Pi takes control of
  // an app, and keep its title on the app being driven.
  useMacMonitor(controller);
  /*
   * NO GENERATION HOOK HERE ANY MORE. Image / video / audio generation used to
   * stream into a live `gen-image` canvas tab from this list. The user, round 21:
   * "image/video/audio/media generation tools DO NOT GET SHOWN IN THE CANVAS….
   * they get shown inline, the large card". The stream is subscribed at the app
   * root now (chat/gen-stream.ts) and read by the thread's own card, so the rail
   * never learns a generation happened. Removing the tab is also what makes the
   * rule hold: the effect below opens the rail on ANY tab-count growth, so a tab
   * that exists but must not be looked at was never a stable arrangement.
   */
  // Canvas-awareness: report a compact snapshot of what's on the canvas to main
  // on every surface / active-tab change, so the model's `context` hook always
  // knows what the user is looking at (the user's gotcha).
  useCanvasStateReporter(controller);
  // subagents: open/feed the live subagent list tab from the harness-subagents
  // extension status stream (spawn_subagent progress).
  useSubagentCanvasRouting(controller);

  // Keep the canvas in sync with the streamed-artifact detector (THEME 2). This
  // runs even while the panel renders null (no tabs yet), since it's its job to
  // open the FIRST tab.
  useArtifactCanvasRouting();
  /*
   * ONE "Activity" TAB, not a tab per action (queue item 3). The user: "can't have
   * tab spam when the model does a lot of actions, so it needs one tab,
   * 'Activity' that opens and shows what the model is doing at any given
   * moment." It replaces the two routers that used to sit here — a file tab per
   * path (`useFileWriteCanvasRouting`) and a mirror terminal per interactive
   * command (`useBashTerminalCanvasRouting`) — with a single tab that morphs.
   * Both of those are still exported and still tested; nothing in the ordinary
   * chat mounts them any more.
   */
  useActivityCanvasRouting(controller);
  // Recover a focused file tab that raced its write and rendered blank (round-
  // blindtest #10) — re-reads from disk when an EMPTY file tab gains focus.
  // Still wanted: the file tree opens files in their own tabs on a user click.
  useFileTabRefresh();
  // Corp (multi-agent) mirror of the two chat routers above: a running task's bash
  // steps → live terminal tabs, its file writes → live file tabs (+N), and a
  // delegation → the situation room. Inert unless a corp task is active.
  useCorpCanvasRouting(controller);

  useEffect(() => {
    if (IS_E2E) window.__pi_canvas = () => controller;
  }, [controller]);

  const hasTabs = tabs.length > 0;

  // A newly-opened tab (artifact routed in, a file write, etc.) opens the rail
  // only when the person asked the canvas to follow the work (openCanvasFor);
  // their own opens (a card's Open, a link, `+`) open it themselves.
  useEffect(() => {
    if (tabs.length > prevTabCount.current) openCanvasFor('work');
    prevTabCount.current = tabs.length;
  }, [tabs.length]);

  /*
   * A FULL-SURFACE ROUTE GETS THE WHOLE WINDOW.
   *
   * The user: "clicking manage models left the canvas open, showing the interface
   * all squished." The model hub, Scheduled and the studios render through
   * `contentOverride` — in the chat's slot, with this rail still beside them
   * taking its width — so a hub laid out for the window got what was left of it.
   * `canvasOpen` is deliberately NOT cleared: the canvas is hidden for the
   * duration and comes back exactly as it was when the user returns to a chat.
   */
  const open = canvasOpen && !fullscreen && !suppressed;

  // Animate the rail width between 0 (closed) and sideWidth (open) — the slide,
  // subject to the reduced-motion rules in global.css. Fullscreen sizes itself.
  const [renderWidth, setRenderWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  // Round-14 (#8): the live per-frame width during a resize drag. Tracks the
  // cursor both directions (data-dragging disables the transition) and may shrink
  // below the minimum toward 0 for a provisional-collapse preview; null when idle
  // so the `renderWidth` effect resumes ownership.
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  // Drive the slide. The subtlety (the user: "no sliding animation"): the rail returns
  // null while fully closed, so OPENING mounts the <aside> fresh. A CSS width
  // transition needs a painted "from" frame, but React 18 can batch the mount
  // render and this effect's setState into ONE paint — the browser jumps straight
  // to sideWidth with no 0-frame to transition from, so no slide. Fix: on the
  // closed→open edge, commit width 0, then grow to sideWidth on the next frame so
  // a 0-frame is guaranteed painted first. While ALREADY open (a resize changing
  // sideWidth) we set it directly — no 0-flash.
  const prevOpen = useRef(open);
  useEffect(() => {
    const wasOpen = prevOpen.current;
    prevOpen.current = open;
    if (!open) {
      setRenderWidth(0);
      return;
    }
    if (wasOpen) {
      setRenderWidth(sideWidth);
      return;
    }
    setRenderWidth(0);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setRenderWidth(sideWidth));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2 !== 0) cancelAnimationFrame(raf2);
    };
  }, [open, sideWidth]);

  // Round-14 close bug: a native browser WebContentsView paints ABOVE the DOM and
  // is NOT clipped by the aside sliding to width 0, so closing the canvas would
  // leave the browser stranded over the chat. Drive the native views' visibility
  // off the panel's open state — hide every browser view on close, re-show the
  // active one on open. (The DOM aside already animates to 0 and the chat column
  // reclaims the width; this closes the native-overlay half of the same close.)
  useEffect(() => {
    setPanelOpen(open);
  }, [open, setPanelOpen]);

  // Round-11 (#2): keep the rail MOUNTED through its slide-OUT so closing an
  // EMPTY canvas animates (width → 0) instead of vanishing. A closed-but-tabbed
  // rail already stays mounted (`hasTabs`, so its tabs survive — the round-8
  // slide). For the empty case we hold an `exiting` flag for the exit duration
  // (> the width transition; reduced-motion safe) so the node lingers while it
  // slides, then unmounts. Reopening mid-exit clears it. The width transition
  // itself (both directions) is driven by `renderWidth` above.
  const shown = open || hasTabs;
  const [exiting, setExiting] = useState(false);
  const prevShown = useRef(shown);
  useEffect(() => {
    const wasShown = prevShown.current;
    prevShown.current = shown;
    if (shown) {
      setExiting(false);
      return;
    }
    if (wasShown) {
      setExiting(true);
      const t = window.setTimeout(() => setExiting(false), 400);
      return () => window.clearTimeout(t);
    }
  }, [shown]);

  const dragActive = useRef(false);
  const onHandleDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragActive.current = true;
      setDragging(true);
      const cleanup = () => {
        dragActive.current = false;
        setDragging(false);
        setDragWidth(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      // Round-14 (#8): the gesture PREVIEWS on move (live `dragWidth`, persisting
      // only above min) and COMMITS the close ONCE on release — the panel is no
      // longer torn down mid-drag, so dragging back past the threshold un-collapses.
      const drag = createCanvasDragResize(
        e.clientX,
        sideWidth,
        {
          setSideWidth,
          // Mirror the live preview into `renderWidth` so that when the drag ends
          // the animated width picks up from the RELEASE position instead of a
          // stale open width. Without this, a drag-close first snaps the rail back
          // to its (still-open) width for a frame before sliding shut — the panel
          // now animates smoothly from where the cursor left it down to 0.
          setDragWidth: (w) => {
            setDragWidth(w);
            if (w !== null) setRenderWidth(w);
          },
          setCanvasOpen,
          cleanup,
        },
        maxWidth,
      );
      const onMove = (ev: MouseEvent) => {
        if (!dragActive.current) return;
        drag.move(ev.clientX);
      };
      const onUp = () => drag.up();
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [sideWidth, maxWidth, setSideWidth, setCanvasOpen],
  );

  // Canvas `+` menu (round-8 #10): open a new browser / terminal / subagent tab,
  // reusing the existing native-surface mount paths (browser:create, PTY spawn).
  // `filetree` (round-10 #4) opens the full-canvas project file tree — NOT a
  // blank "untitled" file (the previous bug).
  const onNewTab = useCallback(
    (kind: NewTabKind) => {
      // During an ACTIVE corp run the "Subagents" affordance means the situation
      // room (the real team view), not the empty chat-subagent surface.
      if (kind === 'subagent' && focusSituationTab(controller, useCorpStore.getState().taskId)) {
        return;
      }
      if (kind === 'terminal') controller.openTab({ kind: 'terminal', title: 'Terminal' });
      else if (kind === 'browser') controller.openTab({ kind: 'browser', title: 'New tab' });
      else if (kind === 'subagent')
        controller.upsertTab(BACKGROUND_TAB_KEY, { kind: 'subagent', title: 'Background tasks' });
      else if (kind === 'filetree') void openProjectFileTree(controller, cwd);
      setCanvasOpen(true);
    },
    [controller, cwd, setCanvasOpen],
  );

  /*
   * ⌘P AND ⌘T, WHICH THE MENU HAS BEEN PRINTING ALL ALONG.
   *
   * The canvas `+` menu shows "Files ⌘P" and "Browser ⌘T"; neither was bound
   * anywhere, so the hint was decoration. A printed shortcut that does nothing
   * is the same failure as a menu row that does nothing — it teaches the user
   * the app is broken rather than that the feature is elsewhere.
   *
   * `preventDefault` for the same reason ⌘N needs it: Chromium's own ⌘P is
   * Print, which this app has no use for. Routed through `onNewTab` so the
   * keyboard and the menu cannot drift — the corp situation-room special case
   * and the panel-open side effect come along for free.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'p' && key !== 't') return;
      e.preventDefault();
      onNewTab(key === 'p' ? 'filetree' : 'browser');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNewTab]);

  // "Show in chat" on a tab lifted from an inline card: close it inside a view
  // transition so the panel folds back into the card (PresentedInline is the
  // other half — the card returns the moment its tab is gone).
  const onShowInline = useCallback(
    (tabId: string) => {
      withViewTransition(() => controller.closeTab(tabId));
    },
    [controller],
  );

  // Clicking a subagent row opens (or refreshes) a per-subagent "work" tab — a
  // markdown view of what that child did: its activity timeline + its full output
  // (the summary that also returns to chat). The child's live transcript never
  // crosses back, so this is a snapshot on click (re-click to refresh a running
  // one). During an active corp run, route to the situation room instead (the
  // chat-subagent surface is empty then).
  const onSubagentSelect = useCallback(
    (tabId: string, subagentId: string) => {
      if (focusSituationTab(controller, useCorpStore.getState().taskId)) return;
      // Prefer the REAL child instance: a subagent spawned via the app bridge runs
      // as its own pi and is keyed in the child-agent-store by the SAME id. Show
      // its live transcript in the chat area, exactly like the sidebar dropdown —
      // not a markdown snapshot. (The user: "show it like it does when I click it in
      // the left sidebar".)
      if (useChildAgentStore.getState().children[subagentId] !== undefined) {
        useChildAgentStore.getState().setViewedChild(subagentId);
        return;
      }
      // Fallback (in-process runner / no live child): the markdown work snapshot.
      // The Background tasks tab carries rows, not the subagent items, so the
      // item comes from the harness's own payload when the tab has none.
      const tab = controller.getState().tabs.find((t) => t.id === tabId);
      const item =
        tab?.subagents?.find((s) => s.id === subagentId) ??
        toSubagentItems(
          parseSubagentStatus(usePiStore.getState().extensionStatus['harness-subagents']) ?? {
            subagents: [],
          },
        ).find((s) => s.id === subagentId);
      if (item === undefined) {
        controller.focusTab(tabId);
        setCanvasOpen(true);
        return;
      }
      const key = `subagent-work:${subagentId}`;
      const artifact = subagentWorkArtifact(item);
      const existing = controller.getState().tabs.find((t) => t.key === key);
      if (existing !== undefined) {
        controller.updateTab(existing.id, { artifact });
        controller.focusTab(existing.id);
      } else {
        controller.upsertTab(key, { kind: 'markdown', key, title: item.name, artifact });
        const opened = controller.getState().tabs.find((t) => t.key === key);
        if (opened !== undefined) controller.focusTab(opened.id);
      }
      setCanvasOpen(true);
    },
    [controller, setCanvasOpen],
  );

  /*
   * A Background tasks row's buttons. A command's Stop and reply go to the
   * harness as `/harness job …` (pi runs an extension command at once, even
   * mid-turn); a subagent's Stop goes to the app, which owns its pi; View on a
   * subagent opens its chat; Open log opens the job's log as a file tab.
   */
  const onBackgroundTask = useCallback(
    (tabId: string, taskId: string, action: BackgroundTaskAction, text?: string) => {
      const tab = controller.getState().tabs.find((t) => t.id === tabId);
      const task = tab?.backgroundTasks?.find((t) => t.id === taskId);
      if (action === 'view') {
        // A command's eye: a terminal tab with it running (the user, 2026-11-27).
        if (task?.kind === 'command') openJobTerminal(controller, task);
        else onSubagentSelect(tabId, taskId);
        return;
      }
      if (action === 'open-log') {
        if (task?.logPath !== undefined) void openFileInCanvas(controller, task.logPath, cwd);
        return;
      }
      if (action === 'clear-finished') {
        clearFinishedRows(tab?.backgroundTasks ?? []);
        refreshBackgroundTab(controller);
      }
      /* A generation's Stop also stops the engine run inside it: killing the
         command ends the call, and the engine must not go on for minutes after. */
      if (action === 'stop' && task?.kind === 'generation' && task.startedAt !== undefined) {
        const running = runsDuring(
          useBackgroundGen.getState().runs,
          { startedAt: task.startedAt },
          usePiStore.getState().session?.sessionFile ?? null,
        ).filter((r) => r.status === 'running');
        for (const r of running) {
          const channel = r.engine === 'gen3d' ? 'gen3d:cancel' : 'gen:cancel';
          void window.piDesktop?.invoke(channel, { jobId: r.jobId }).catch(() => undefined);
        }
      }
      if (action === 'stop' && jobIdOf(taskId) === null) {
        void window.piDesktop?.invoke('pi:child-stop', { childId: taskId }).catch(() => undefined);
        return;
      }
      const command = backgroundTaskCommand(taskId, action, text);
      if (command !== null) {
        void window.piDesktop?.invoke('pi:prompt', { message: command }).catch(() => undefined);
      }
    },
    [controller, cwd, onSubagentSelect],
  );

  /* A subagent's chat, compact, in the panel under its Back bar (the eye). */
  /* …and a generation's: everything it has made, in order (GenTaskView). */
  const renderBackgroundTaskView = useCallback(
    (_tabId: string, task: BackgroundTask) =>
      task.kind === 'subagent' ? (
        <ChildChatView childId={task.id} embedded />
      ) : task.kind === 'generation' ? (
        <GenTaskView task={task} />
      ) : null,
    [],
  );
  /* A generation's latest output, small, in its unfolded row. */
  const renderBackgroundTaskPreview = useCallback(
    (_tabId: string, task: BackgroundTask) =>
      task.kind === 'generation' ? <GenTaskPreview task={task} /> : null,
    [],
  );

  // EXPERIMENTAL production harness: clicking a worker node in the situation room
  // PINS it — its real live stream routes into the LEFT chat area (via the corp
  // store, read by ChatApp) — AND brings the situation room forward (STEP 4);
  // clicking the pinned node again resumes follow-live. Inert unless a corp run is on.
  const onSituationNodeSelect = useCallback(
    (_tabId: string, node: OrgNodeView) => {
      selectCorpNodeAndFocus(controller, useCorpStore.getState().taskId, node);
    },
    [controller],
  );

  // Keep the room's highlight on the node the left pane is SHOWING — pinned or
  // live-followed — so the lit card in the tree is always the one streaming.
  const corpTaskId = useCorpStore((s) => s.taskId);
  const corpShownId = useCorpStore((s) => (s.pinnedNode ?? s.liveNode)?.id);
  useEffect(() => {
    if (corpTaskId === null) return;
    const tab = controller.getState().tabs.find((t) => t.key === `situation:${corpTaskId}`);
    if (tab !== undefined) controller.updateTab(tab.id, { situationSelectedNodeId: corpShownId });
  }, [controller, corpTaskId, corpShownId]);

  // Thread per-node timing (STEP 2) into the situation tab so its rows show a
  // live timer + "finished in Nm Ns". `nodeTiming` gets a NEW ref only when a
  // node transitions (corp store's trackChart), so this fires on transitions, not
  // on every chart burst; the surface's own 1s tick animates the live seconds.
  const corpNodeTiming = useCorpStore((s) => s.nodeTiming);
  useEffect(() => {
    if (corpTaskId === null) return;
    const tab = controller.getState().tabs.find((t) => t.key === `situation:${corpTaskId}`);
    if (tab !== undefined) controller.updateTab(tab.id, { situationNodeTiming: corpNodeTiming });
  }, [controller, corpTaskId, corpNodeTiming]);

  // Render nothing only once the closed rail has finished sliding out AND has no
  // tabs to preserve (`exiting` holds it through the exit transition above).
  // When the user opens it with no tabs (top-right toggle), the rail shows
  // CanvasTabs' empty state — the 4 new-tab options (Files / Browser / Terminal /
  // Subagents) presented directly, each routed through `onNewTab`; a routed-in
  // surface fills it.
  //
  // CLOSE-SLIDE FIX (the user): the `exiting` flag is set by an effect that runs AFTER
  // this render, so on the FIRST render where an EMPTY canvas closes (shown just
  // went false, no tabs holding it), `exiting` is still false and this guard would
  // return null — the rail unmounts instantly, with no slide-out. `justClosed`
  // catches that one closing-edge render (shown was true last render, false now —
  // read from the effect-updated `prevShown` ref, which still holds last render's
  // value here) and keeps the rail mounted at its open width; the width-0
  // transition then paints from that frame and `exiting` takes over from render 2.
  // (A tabbed canvas never hit this — `hasTabs` keeps `shown` true through close.)
  const justClosed = !shown && prevShown.current;
  if (suppressed) return null;
  if (!shown && !exiting && !justClosed && !fullscreen) return null;

  // `onCollapse` closes THIS panel (the app slides it out). `onCopy` defaults to
  // the clipboard inside CanvasTabs; the tab-bar Copy button appears for any
  // surface with copyable content (round-5 #20/#21).
  const surface = (
    <CanvasTabs
      handlers={{
        ...surfaceHandlers,
        onSubagentSelect,
        onBackgroundTask,
        renderBackgroundTaskView,
        renderBackgroundTaskPreview,
        onSituationNodeSelect,
        onShowInline,
      }}
      onNewTab={onNewTab}
      onMenuOpenChange={setOverlayOpen}
      // No pop-out button: the user (2026-10-17) found no reason for one, and
      // the window it opened is still reachable by code (canvas:popout).
      onCollapse={() => setCanvasOpen(false)}
      // Round-8 #11/#16: the canvas is only rendered while open, so its top-right
      // toggle shows the X (close). The chat top-bar carries the panel icon that
      // re-opens it when closed — never both at once.
      panelOpen={open}
    />
  );

  // Fullscreen: cover the whole app surface with the tabbed canvas (canvas media
  // "expand"). A close control restores the docked rail.
  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-40 bg-bg-base p-2" data-testid="canvas-tabs-panel">
        <div className="pd-canvas-fullscreen-exit">
          <IconButton
            size="sm"
            aria-label="Exit fullscreen"
            data-testid="canvas-fullscreen-exit"
            onClick={() => controller.setFullscreen(false)}
          >
            <IconClose size={16} />
          </IconButton>
        </div>
        {surface}
      </div>
    );
  }

  // While dragging, track the live preview width (both directions, below min
  // toward 0); otherwise the animated `renderWidth` owns it. data-dragging
  // disables the transition so the drag tracks the cursor 1:1.
  /*
   * INSIDE A VIEW TRANSITION THE RAIL IS AT ITS WIDTH AT ONCE. The 0-frame-then-
   * grow above exists so the CSS slide has a frame to start from — but a view
   * transition captures the page as it stands after the update, so the rail was
   * captured CLOSED and the morph aimed an inline card at x 1440, off the window
   * (MEASURED, inline-move-film.mjs), with the panel sliding in after it. While
   * one runs (`data-vt`, view-transition.ts) the open rail renders at its width
   * and the morph does the sliding.
   */
  const inViewTransition =
    typeof document !== 'undefined' && document.documentElement.dataset.vt === '1';
  const shownWidth =
    dragging && dragWidth !== null ? dragWidth : open && inViewTransition ? sideWidth : renderWidth;

  return (
    <aside
      className="pd-canvas-rail relative flex h-full shrink-0 flex-col overflow-hidden bg-bg-raised"
      data-dragging={dragging ? 'true' : undefined}
      data-open={open ? 'true' : 'false'}
      // Where the width is going, read by the overview to dock or float on the
      // layout as it will be (OverviewPanel railStillToSlide).
      data-target-width={dragging && dragWidth !== null ? dragWidth : open ? sideWidth : 0}
      style={{ width: shownWidth }}
      data-testid="canvas-tabs-panel"
    >
      {open ? (
        // Resize grip (round-11 #4a, refined round-16, dots dropped 2026-09-13):
        // a thin divider line that steps up to a subtle neutral tone on
        // hover/drag. The hit area is wider than the visible line for a
        // comfortable col-resize grab. Styling lives in `.pd-canvas-rail-handle`
        // (canvas styles.css).
        // biome-ignore lint/a11y/noStaticElementInteractions: pointer-only resize affordance
        <div
          className="pd-canvas-rail-handle"
          data-dragging={dragging ? 'true' : undefined}
          data-testid="canvas-rail-handle"
          onMouseDown={onHandleDown}
        />
      ) : null}
      {/* Fixed inner width so the surface doesn't reflow while the rail slides. */}
      <div className="min-h-0 flex-1" style={{ width: sideWidth }}>
        {surface}
      </div>
    </aside>
  );
}
