/**
 * Renderer half of the browser-agent bridge. Tabs are CanvasController-owned, so
 * when the model starts browsing the main-process bridge
 * (electron/canvas/browser-agent.ts) asks us — over `browser:agent-open-tab` —
 * to open/focus a browser tab; we adopt one (the user's, or the Activity tab —
 * via the same `upsertTab`/native-surface path a user browser tab uses, so the
 * WebContentsView mounts), mark it "driving", and report its id back over
 * `browser:agent-register`. The bridge then drives that tab and toggles the
 * `driving` state via `browser:agent-driving`.
 *
 * The adopted id is published (browser-agent-tab.ts) so the Activity router
 * can keep the page in view; closing the tab releases the registration.
 */
import type { CanvasController } from '@bobble/canvas';
import { useEffect, useRef } from 'react';
import { openCanvasFor, useCanvasStore } from '../../state/canvas-store';
import { usePiStore } from '../../state/pi-slice';
import { ACTIVITY_TAB_KEY, ACTIVITY_TITLE } from './activity-tab';
import { setDrivenBrowserTab } from './browser-agent-tab';

/** Fixed id of the main-owned headless agent view (must match the main bridge). */
const HEADLESS_AGENT_TAB_ID = 'pi:agent-headless';

/**
 * The browser tab the agent should drive: the one the user is looking at if it is
 * a browser, else the newest browser tab, else none (open our own).
 *
 * Exported for the test — the preference order is the whole behaviour.
 */
export function pickAgentBrowserTab(
  tabs: readonly { id: string; kind: string; key?: string }[],
  activeTabId: string | null,
): string | undefined {
  const active = tabs.find((t) => t.id === activeTabId);
  if (active?.kind === 'browser') return active.id;
  const browsers = tabs.filter((t) => t.kind === 'browser');
  if (browsers.length > 0) return browsers[browsers.length - 1]?.id;
  /*
   * THE ACTIVITY TAB IS WHERE BROWSING GOES (queue item 3). The user: "doing
   * something in the browser, this tab shows that." When there is no browser
   * tab to adopt, morphing the one Activity tab into the browser is what keeps
   * this from being the third tab a single turn opens — and because the tab id
   * is preserved, the WebContentsView survives the tab morphing away to a
   * terminal and back, page and history intact.
   */
  return tabs.find((t) => t.key === ACTIVITY_TAB_KEY)?.id;
}

function adoptOrOpenBrowserTab(controller: CanvasController): string {
  const state = controller.getState();
  const existing = pickAgentBrowserTab(state.tabs, state.activeTabId);
  if (existing !== undefined) {
    // `kind` matters as much as `driving`: an Activity tab still showing a
    // terminal has no browser surface to mount the native view into.
    controller.updateTab(existing, { kind: 'browser', driving: true });
    return existing;
  }
  /*
   * No browser anywhere, and no Activity tab yet either: the page goes in the
   * Activity tab, CREATED here as a browser. It used to open a separate "Pi
   * Browser" tab, which left the thread's one tab to be created a moment later
   * by the router — two tabs for one turn, the very spam the Activity tab
   * exists to end. Keyed as the Activity tab, the router finds it and morphs it
   * as the model moves on, and the bridge keeps driving the same id.
   */
  return controller.upsertTab(ACTIVITY_TAB_KEY, {
    kind: 'browser',
    title: ACTIVITY_TITLE,
    driving: true,
  });
}

export function useBrowserAgent(controller: CanvasController): void {
  const agentTabId = useRef<string | null>(null);

  // When a background browse ends, release the headless view so the NEXT browse
  // re-opens fresh — a visible canvas tab if the chat is now viewed (otherwise the
  // hidden view would be reused and the browsing would stay invisible).
  const bgStreaming = usePiStore((s) => s.bgRun?.streaming === true);
  const prevBgStreaming = useRef(false);
  useEffect(() => {
    if (prevBgStreaming.current && !bgStreaming) {
      void window.piDesktop.invoke('browser:agent-release', { tabId: HEADLESS_AGENT_TAB_ID });
    }
    prevBgStreaming.current = bgStreaming;
  }, [bgStreaming]);

  useEffect(() => {
    const openTab = (): void => {
      // A chat browsing in the BACKGROUND must not open its "Pi is browsing" tab
      // in the chat the user is currently VIEWING (the reported canvas leak). Tell
      // main to browse HEADLESSLY instead (a hidden main-owned view) — the model
      // keeps browsing via DOM snapshots; nothing surfaces in the viewed canvas.
      if (usePiStore.getState().bgRun?.streaming === true) {
        void window.piDesktop.invoke('browser:agent-headless', {});
        return;
      }
      /*
       * DRIVE THE TAB THE USER IS ALREADY LOOKING AT.
       *
       * This always created its own "Pi Browser" tab, keyed AGENT_TAB_KEY. With a
       * page already open in the canvas browser that meant a SECOND, blank tab —
       * and the agent registered against that one, so `browser_snapshot` read
       * about:blank and reported no interactive elements. The user: "it knows what tab
       * I have open but the read call is reading the about blank???" It did know;
       * it was reading somewhere else.
       *
       * So: adopt the browser tab in front of the user — the active one if it is a
       * browser, else the most recently opened browser tab — and only open a tab
       * of our own when there is no browser open at all.
       */
      const id = adoptOrOpenBrowserTab(controller);
      agentTabId.current = id;
      setDrivenBrowserTab(id);
      /*
       * THE RAIL FOLLOWS THE WORK ONLY WHEN ASKED (openCanvasFor) — and a closed
       * rail mounts no browser surface, so the view would never exist and the
       * bridge would time out waiting for it. `hidden` has main create the tab's
       * view itself, off screen; when the person opens the canvas the surface
       * adopts that same view (browser:create reports it existed, so the page
       * the model is on is what they see, not a reload).
       */
      openCanvasFor('work');
      const hidden = !useCanvasStore.getState().canvasOpen;
      void window.piDesktop.invoke('browser:agent-register', { tabId: id, hidden });
    };

    const applyDriving = (payload: { driving: boolean }): void => {
      if (usePiStore.getState().bgRun?.streaming === true) return;
      const id = agentTabId.current;
      if (id !== null) controller.updateTab(id, { driving: payload.driving });
    };

    const unsubOpen = window.piDesktop.onEvent('browser:agent-open-tab', openTab);
    const unsubDriving = window.piDesktop.onEvent('browser:agent-driving', applyDriving);
    // Release the registration if the user closes the agent tab.
    const unsubController = controller.subscribe(() => {
      const id = agentTabId.current;
      if (id !== null && !controller.getState().tabs.some((t) => t.id === id)) {
        agentTabId.current = null;
        setDrivenBrowserTab(null);
        void window.piDesktop.invoke('browser:agent-release', { tabId: id });
      }
    });

    return () => {
      unsubOpen();
      unsubDriving();
      unsubController();
    };
  }, [controller]);
}
