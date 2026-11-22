/**
 * Native browser-tab manager: one `WebContentsView` per browser canvas tab,
 * added to the sender window's `contentView`, positioned from the renderer's
 * reported content-slot rect, shown on mount / hidden on tab-switch, and
 * destroyed when the tab closes.
 *
 * ── W7 isolation invariant (docs/architecture.md, binding) ──────────────────
 * These views host arbitrary, untrusted web content, so the app preload is
 * NEVER attached (a fresh minimal WebPreferences with contextIsolation +
 * sandbox and no preload). They also run in a dedicated `persist:pi-browser`
 * session so their cookies/storage never mingle with the app. A view can reach
 * ipc/app channels only through a preload it does not have — the trusted-sender
 * registry (which only knows app windows) is the second line.
 *
 * ── "Model drives the browser" seam ─────────────────────────────────────────
 * `navigate` / `capture` / `snapshotDom` / `click` are exported on
 * {@link browserManager} so the future browser-use tool set can drive a tab
 * directly (the renderer flips `driving` on via controller.updateTab). Manual
 * browsing is fully wired today; the tool set is the later feature.
 */

import { createIpcEventSender, createLogger } from '@bobble/shared';
import {
  app,
  BaseWindow,
  BrowserWindow,
  type IpcMainInvokeEvent,
  ipcMain,
  session,
  type WebContents,
  WebContentsView,
} from 'electron';
import type { AppEventMap } from '../ipc-contract';
import { isTrustedIpcEvent } from '../trusted-senders';
import { addressToUrl } from './address';
import type { BrowserBounds, BrowserStateEvent } from './browser-contract';

const log = createLogger('desktop:browser');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const events = createIpcEventSender<AppEventMap>();

/** Dedicated session so browser-tab cookies/storage stay off the app origin. */
const BROWSER_PARTITION = 'persist:pi-browser';

/**
 * WHAT THIS BROWSER CALLS ITSELF.
 *
 * Electron's default user agent advertises the app and the framework —
 * "… Chrome/140.0.0.0 Bobble/0.1.0 Electron/43.1.0 Safari/537.36". Google's
 * sign-in refuses embedded user agents by policy and looks for exactly those
 * markers, which is why the user's Google sign-in white-screens on
 * `accounts.google.com/gsi/*` while the identical flow completes in Safari and
 * Chrome. The user found a suggestion to blocklist that URL; that only makes the
 * script fail early so the page falls back, and it would rot the moment Google
 * changed a path.
 *
 * So the browser tab presents the Chromium it actually is, with the app and
 * framework tokens removed. This is not a disguise: the engine, the version and
 * the rendering behaviour are exactly what the string now claims. It applies ONLY
 * to the canvas browser's own partition — the app's own windows are untouched.
 */
export function stripEmbedderTokens(userAgent: string): string {
  return userAgent
    .split(' ')
    .filter((token) => !/^(Electron|Bobble|pi-desktop)\//i.test(token))
    .join(' ');
}

function webUserAgent(): string {
  return stripEmbedderTokens(app.userAgentFallback);
}

/** Applied once, the first time a browser view is created. */
let userAgentApplied = false;
function ensureWebUserAgent(): void {
  if (userAgentApplied) return;
  userAgentApplied = true;
  try {
    session.fromPartition(BROWSER_PARTITION).setUserAgent(webUserAgent());
    log.info('browser user agent set', { userAgent: webUserAgent() });
  } catch (err) {
    log.warn('could not set the browser user agent', { err: String(err) });
  }
}

interface Entry {
  view: WebContentsView;
  owner: WebContents;
  visible: boolean;
  /** Epoch ms of the last auto-reload after a renderer crash — breaks a
   * crash-reload storm for a page that reliably dies on load. */
  lastCrashReload?: number;
}

/** tabId → view. Ids are the CanvasController tab ids (renderer-owned). */
const entries = new Map<string, Entry>();
/** Owner windows we've wired teardown + blank-frame-repaint listeners on
 * (avoid double-binding). */
const wiredOwners = new Set<number>();

/**
 * Whether a `window.open` may become a real popup window.
 *
 * Only http(s). A `mailto:`, `tel:`, `itms-apps:` or custom-scheme open is a
 * request to hand the URL to ANOTHER application, not to show a page — honouring
 * it as a popup would launch something outside the app from untrusted web
 * content, so it is refused. Junk that does not parse is refused too.
 */
export function popupAllowed(url: string): boolean {
  try {
    const scheme = new URL(url).protocol;
    return scheme === 'https:' || scheme === 'http:';
  } catch {
    return false;
  }
}

function emitState(owner: WebContents, patch: BrowserStateEvent): void {
  if (!owner.isDestroyed()) events.send(owner, 'browser:state', patch);
}

/** A page to open, or a search — see address.ts. */
function normalizeUrl(raw: string): string {
  return addressToUrl(raw);
}

function navState(wc: WebContents): Pick<BrowserStateEvent, 'url' | 'canGoBack' | 'canGoForward'> {
  return {
    url: wc.getURL(),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
  };
}

function attachListeners(tabId: string, view: WebContentsView, owner: WebContents): void {
  const wc = view.webContents;
  const pushNav = (): void => emitState(owner, { tabId, ...navState(wc) });
  wc.on('did-navigate', pushNav);
  wc.on('did-navigate-in-page', pushNav);
  wc.on('did-start-loading', () => emitState(owner, { tabId, loading: true }));
  wc.on('did-stop-loading', () => emitState(owner, { tabId, loading: false, ...navState(wc) }));
  wc.on('page-title-updated', (_e, title) => emitState(owner, { tabId, title }));
  /*
   * A PAGE MAY NOT HOLD THE TAB. A `beforeunload` handler that returns a value
   * ("Leave site? Changes you made may not be saved") is a request to ASK the
   * user; this browser has no dialog for it, and without one Electron answers
   * the request by CANCELLING the navigation — silently. SEEN 2026-09-21, a
   * Desmos graph the model had edited: every `browser navigate` to GeoGebra
   * after that reported "Navigated to https://www.desmos.com/calculator" — the
   * page had refused to unload and nothing said so. The user: "try geogebra" went
   * nowhere seven times. Whoever asked for the navigation — the model, or the
   * user typing in the bar — asked to leave; leaving is what happens.
   */
  wc.on('will-prevent-unload', (e) => e.preventDefault());
  wc.on('page-favicon-updated', (_e, favicons) => {
    if (favicons[0]) emitState(owner, { tabId, faviconUrl: favicons[0] });
  });
  /*
   * A POPUP IS A REAL WINDOW. This used to deny every `window.open` and navigate
   * the SAME view to the popup's URL instead — "one tab, one view", which is tidy
   * and breaks every sign-in flow on the web.
   *
   * MEASURED, from the user signing into a site with Google: the consent screen is a
   * popup. Flattened into the opener's own view it has no `window.opener`, so
   * after "Allow" it posts its result to nothing and calls `window.close()` on a
   * window that is not a popup — and the page goes blank. The user tried the identical
   * flow in Safari and Chrome, where it completes, because they open the real
   * popup. It also explains why the agent's cursor could not be seen clicking
   * those buttons: there was no separate window for it to appear over.
   *
   * So a popup opens as a genuine child window, with the opener relationship
   * intact. `outlivesOpener: false` ties it to the tab that opened it, so closing
   * the tab cannot leave an orphan sign-in window behind. A NON-http scheme is
   * still denied — that is a request to hand the URL to another application, not
   * to show a page.
   */
  wc.setWindowOpenHandler(({ url, frameName }) => {
    if (!popupAllowed(url)) return { action: 'deny' };
    return {
      action: 'allow',
      outlivesOpener: false,
      overrideBrowserWindowOptions: {
        // Sized like a real auth popup, and it must not be a child of the canvas
        // layout — it is its own window, as it is in every other browser.
        width: 520,
        height: 640,
        title: frameName.length > 0 ? frameName : 'Sign in',
        autoHideMenuBar: true,
        webPreferences: {
          // The SAME partition as the tab that opened it, or the session it
          // establishes is invisible to the page that asked for it.
          partition: BROWSER_PARTITION,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
        },
      },
    };
  });
  // ── Blank-pane recovery (root cause: dead renderer) ───────────────────────
  // These views host arbitrary, untrusted web content, so their renderer/GPU
  // process can die on its own — OOM, a GPU reset, a memory-eviction, or a
  // hostile page. When it does, the WebContentsView keeps painting a flat
  // background and STAYS blank until a manual reload — exactly the reported
  // "browser tab sometimes goes blank, reloading fixes it every time" symptom.
  // Nothing recreates the renderer for us, so catch the crash and reload once to
  // restore the page transparently. The 10s guard breaks a reload storm for a
  // page that reliably dies on load. (The app renderer has the same recovery in
  // pi/pi-sessions.ts.) A deliberate teardown removes the entry before closing
  // the WebContents, so this never fires on normal close.
  wc.on('render-process-gone', (_event, details) => {
    const entry = entries.get(tabId);
    if (entry === undefined || wc.isDestroyed()) return; // torn down, not a crash
    if (details.reason === 'clean-exit') return; // orderly shutdown, not a blank
    const now = Date.now();
    if (entry.lastCrashReload !== undefined && now - entry.lastCrashReload < 10_000) {
      log.warn('browser view crashed again right after recovery; leaving it', {
        tabId,
        reason: details.reason,
      });
      return;
    }
    entry.lastCrashReload = now;
    log.warn('browser view render process gone; auto-reloading to recover', {
      tabId,
      reason: details.reason,
    });
    wc.reload();
  });
}

/**
 * A view's webContents, but only when it is genuinely usable.
 *
 * A destroyed WebContentsView can leave `view.webContents` UNDEFINED, not merely
 * destroyed — and every call site here assumed the property was always an object.
 * MEASURED, from the user's crash dialog: "Cannot read properties of undefined
 * (reading 'isDestroyed')", thrown out of a BrowserWindow event listener, i.e.
 * the focus/show repaint below walking an entry whose view had already gone. That
 * is an uncaught exception in the MAIN process, so it is a modal error dialog in
 * the user's face rather than a bad frame.
 *
 * A dead entry is also pruned on the way past: it can never come back, and
 * leaving it in the map means every future window event trips over it again.
 */
function liveContents(tabId: string, entry: Entry): WebContents | undefined {
  const wc = entry.view.webContents as WebContents | undefined;
  if (wc === undefined || wc.isDestroyed()) {
    entries.delete(tabId);
    return undefined;
  }
  return wc;
}

/** Force a repaint of every VISIBLE view owned by `owner`. */
function invalidateOwned(owner: WebContents): void {
  for (const [tabId, entry] of [...entries]) {
    if (entry.owner !== owner || !entry.visible) continue;
    liveContents(tabId, entry)?.invalidate();
  }
}

/**
 * Wire a view's owning window ONCE: tear down its views when it closes, and
 * force a repaint of its visible browser view(s) when the window is re-shown /
 * restored / refocused.
 *
 * ── Blank-pane recovery (root cause: occlusion) ──────────────────────────────
 * A native WebContentsView overlay can come back as a BLANK/flat-colour frame
 * after its host window was occluded — another window covered it, the app was
 * hidden (Cmd+H), the display slept — because the compositor surface was dropped
 * and no paint is scheduled on restore. These window edges are precisely when
 * that happens and are low-frequency + user-driven, so a cheap invalidate() here
 * keeps the user from ever seeing the stale frame. This is the unpredictable
 * "can't tell when it goes blank" path that a tab-switch/panel toggle can't
 * explain. Pairs with `backgroundThrottling:false` on the view (which keeps most
 * frames alive while backgrounded) and the show-edge invalidate in `setBounds`.
 */
function wireOwner(owner: WebContents, win: BrowserWindow): void {
  if (wiredOwners.has(owner.id)) return;
  wiredOwners.add(owner.id);
  owner.once('destroyed', () => {
    wiredOwners.delete(owner.id);
    for (const [tabId, entry] of [...entries]) {
      if (entry.owner === owner) destroyView(tabId);
    }
  });
  const repaint = (): void => invalidateOwned(owner);
  win.on('show', repaint);
  win.on('restore', repaint);
  win.on('focus', repaint);
}

/** Create the tab's view (idempotent), attached to the owner window's contentView. */
function ensureView(tabId: string, owner: WebContents): Entry | undefined {
  const existing = entries.get(tabId);
  if (existing) return existing;
  // Before the first page loads — the partition's UA must be right from the very
  // first request, or a sign-in that sniffs it on load has already decided.
  ensureWebUserAgent();
  const win = BrowserWindow.fromWebContents(owner);
  if (win === null) {
    log.warn('browser:create with no owning window', { tabId });
    return undefined;
  }
  const view = new WebContentsView({
    webPreferences: {
      // NO app preload — untrusted web content (W7). Fresh, minimal, sandboxed.
      partition: BROWSER_PARTITION,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Blank-pane recovery (root cause: background throttling). By default a
      // backgrounded/occluded webContents throttles and can release its frame,
      // then present a BLANK/flat-colour frame when it becomes visible again
      // (tab-switch, canvas reopen, alt-tabbing back). Keep this view's
      // compositor producing frames so there is a live frame to show — Electron
      // draws/swaps for the whole window when any of its webContents opts out.
      backgroundThrottling: false,
    },
  });
  view.setVisible(false);
  win.contentView.addChildView(view);
  const entry: Entry = { view, owner, visible: false };
  entries.set(tabId, entry);
  attachListeners(tabId, view, owner);
  wireOwner(owner, win);
  log.info('browser view created', { tabId, wcId: view.webContents.id });
  return entry;
}

function setBounds(tabId: string, bounds: BrowserBounds, visible: boolean): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  entry.view.setBounds({
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.max(0, Math.round(bounds.width)),
    height: Math.max(0, Math.round(bounds.height)),
  });
  if (entry.visible !== visible) {
    entry.view.setVisible(visible);
    entry.visible = visible;
    // Blank-pane recovery (show edge). Even with backgroundThrottling off, the
    // hidden→visible transition itself can present one stale frame before the
    // next paint lands. Force a full repaint the moment we reveal the view so a
    // tab-switch or canvas reopen shows the live page, never a flat colour.
    if (visible) entry.view.webContents.invalidate();
  }
}

function destroyView(tabId: string): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  entries.delete(tabId);
  try {
    BrowserWindow.fromWebContents(entry.owner)?.contentView.removeChildView(entry.view);
  } catch {
    // Owner window already gone — nothing to detach from.
  }
  const wc = entry.view.webContents as WebContents | undefined;
  if (wc !== undefined && !wc.isDestroyed()) wc.close();
  log.info('browser view destroyed', { tabId });
}

function navigate(tabId: string, url: string): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  const target = normalizeUrl(url);
  if (target !== '') void entry.view.webContents.loadURL(target);
}

async function capture(tabId: string, opts: { css?: boolean } = {}): Promise<string | null> {
  const entry = entries.get(tabId);
  if (entry === undefined) return null;
  // The view's bounds are DIP = the page's CSS pixels (1280 when it has none:
  // the off-screen reveal below lays a hidden view out at that width).
  const cssWidth = entry.view.getBounds().width > 0 ? entry.view.getBounds().width : 1280;
  let image = await entry.view.webContents.capturePage();
  const toCss = (img: Electron.NativeImage): Electron.NativeImage => {
    if (opts.css !== true || img.isEmpty()) return img;
    // The capture is at the display's backing scale; downscaled once here.
    return img.getSize().width > cssWidth ? img.resize({ width: cssWidth, quality: 'good' }) : img;
  };
  /*
   * THE AGENT'S VIEW IS HIDDEN, AND A HIDDEN VIEW CAPTURES NOTHING.
   *
   * `ensureAgentView` attaches the agent's browser to the window but calls
   * setVisible(false), and Chromium returns an EMPTY image for a view that is not
   * being composited. So every screenshot the model asked for came back null and
   * was then silently dropped by the tool — the model requested one, received a
   * text snapshot with no image and no explanation, and asked again. Measured:
   * four attempts in a row, ending in "I don't see an actual screenshot attached".
   * The comment on ensureAgentView called this a graceful degrade to DOM; it is
   * only graceful if something SAYS so, and nothing did.
   *
   * The first fix revealed it OFF-SCREEN, outside the window's bounds; MEASURED
   * 2026-11-22 that draws nothing either (see captureInHost, which replaced it).
   */
  /*
   * ...AND A HIDDEN WINDOW CAPTURES NOTHING EITHER.
   *
   * This branch was gated on the VIEW being invisible, which covered the agent's
   * headless browser and nothing else. A visible view inside a window that is
   * itself hidden — every background/E2E run, and the app while it is behind
   * another app — also returns an empty image, and that returned null with no
   * second attempt. Found when the `+` menu's freeze-frame came back blank in a
   * probe: the still was never the problem, the capture was.
   *
   * So the fallback is about the IMAGE, not about who was hiding: an empty one is
   * captured again inside a window nobody sees (captureInHost).
   */
  if (image.isEmpty()) image = await captureInHost(entry);
  return image.isEmpty() ? null : toCss(image).toDataURL();
}

/**
 * A VIEW IS DRAWN ONLY INSIDE A WINDOW'S BOUNDS — SO LEND IT ONE NOBODY SEES.
 *
 * MEASURED 2026-11-22 (browser-use-probe, the canvas closed, the app default since
 * that morning): the agent's view sat just outside the window (x 1441 in a 1440-wide
 * window) and had never been drawn. Plain capture 0 bytes, `stayHidden` 0, the
 * DevTools screenshot never returned, and the old off-screen reveal (moved further
 * out, shown) 0 — so every `browser snapshot --screenshot` and `--visual` came back
 * "an empty picture" and a model could not look at its own page (Inkling, headed:
 * eight calls hunting for another renderer). Shown INSIDE a window's bounds it drew
 * at once — 54,639 bytes — even with that window hidden.
 *
 * Inside the person's window that would flash the page over the chat. So the view
 * is moved, for the capture only, into a window of its own that is never shown,
 * drawn there, and put back where it was (same parent, same place in the stack,
 * same bounds and visibility).
 */
let captureHost: BaseWindow | null = null;

function hostWindow(width: number, height: number): BaseWindow {
  if (captureHost === null || captureHost.isDestroyed()) {
    captureHost = new BaseWindow({
      show: false,
      width,
      height,
      focusable: false,
      skipTaskbar: true,
    });
  } else {
    captureHost.setContentSize(width, height);
  }
  return captureHost;
}

async function captureInHost(entry: Entry): Promise<Electron.NativeImage> {
  const { view } = entry;
  const prev = view.getBounds();
  const width = prev.width > 0 ? prev.width : 1280;
  const height = prev.height > 0 ? prev.height : 800;
  const home = BrowserWindow.fromWebContents(entry.owner);
  const at = home === null ? -1 : home.contentView.children.indexOf(view);
  const host = hostWindow(width, height);
  try {
    host.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, width, height });
    view.setVisible(true);
    view.webContents.invalidate();
    // A frame or two to paint before the grab.
    await new Promise((resolve) => setTimeout(resolve, 150));
    return await view.webContents.capturePage();
  } finally {
    view.setVisible(entry.visible);
    if (home !== null && !home.isDestroyed()) {
      if (at >= 0) home.contentView.addChildView(view, at);
      else home.contentView.addChildView(view);
    }
    view.setBounds(prev);
  }
}

async function snapshotDom(tabId: string): Promise<string | null> {
  const entry = entries.get(tabId);
  if (entry === undefined) return null;
  return (await inPage(
    entry.view.webContents,
    'document.documentElement.outerHTML',
    SCRIPT_TIMEOUT_MS,
  )) as string;
}

/*
 * A FROZEN PAGE MUST NOT WEDGE THE TOOL. The user (2026-10-19): playing the NYT
 * Wordle, one click froze the page's renderer (a script that never yields), and
 * from then on every `browser` call, even a navigate to example.com, waited on
 * a script in that page and timed out at the bridge (30 s), for the rest of
 * the chat. `executeJavaScript` into a frozen renderer never settles. So every
 * script into the page has a deadline, and a navigation first checks the page
 * still answers; if it does not, its renderer is restarted so the new page loads
 * in a fresh one (browser-wedge-probe.mjs).
 */
const SCRIPT_TIMEOUT_MS = 15_000;
/** How long a page may take to answer `1` before it counts as frozen. */
const ALIVE_MS = 1_500;

class PageNotResponding extends Error {
  constructor(ms: number) {
    super(
      `The page is not responding (busy for over ${Math.round(ms / 1000)} s). Opening another address with browser navigate resets it.`,
    );
    this.name = 'PageNotResponding';
  }
}

function inPage(wc: WebContents, script: string, ms: number, gesture = false): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new PageNotResponding(ms)), ms);
    timer.unref?.();
    wc.executeJavaScript(script, gesture).then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** True when the page answers a trivial script quickly; false when it is frozen. */
async function responds(wc: WebContents): Promise<boolean> {
  if (wc.isDestroyed() || wc.isCrashed()) return false;
  try {
    await inPage(wc, '1', ALIVE_MS);
    return true;
  } catch (e) {
    return !(e instanceof PageNotResponding);
  }
}

/** Restart a frozen page's renderer, so the next load gets a fresh one. */
async function unfreeze(tabId: string, wc: WebContents): Promise<boolean> {
  if (wc.isDestroyed()) return false;
  /* A VIEW WITH NO PAGE YET HAS NOTHING TO UNFREEZE. A script into a view that has
     never loaded can go unanswered simply because there is no document, and that
     read as "frozen". Force-crashing its renderer then took the WHOLE APP down:
     MEASURED 2026-11-21, Inkling opened the browser to test its page, the brand-new
     view (url '') was "restarted" a second later, and the main process wrote nothing
     after that line. The navigation that follows loads it fresh anyway. */
  const url = wc.getURL();
  if (url === '' || url === 'about:blank' || wc.getOSProcessId() === 0) return false;
  if (await responds(wc)) return false;
  log.warn('browser page frozen; restarting its renderer', { tabId, url: wc.getURL() });
  try {
    wc.forcefullyCrashRenderer();
  } catch {
    /* already gone */
  }
  return true;
}

function click(tabId: string, x: number, y: number): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  const wc = entry.view.webContents;
  wc.sendInputEvent({ type: 'mouseMove', x, y });
  wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
}

// ── browser-use agent surface (driven by the browser-agent bridge) ──────────
// These are the low-level primitives the browser-use extension reaches through
// the local socket bridge (electron/canvas/browser-agent.ts): run a script,
// press a key, navigate + await load, and read basic state. All are no-ops /
// null for an unknown tab so the bridge can call them without racing lifecycle.

/** Basic live state of an agent-driven tab. */
export interface AgentTabState {
  tabId: string;
  url: string;
  title: string;
  /** After a navigation: whether the main frame actually went anywhere. A tab
   * that stayed put is reported as such rather than as "navigated to" the page
   * it was already on. */
  navigated?: boolean;
  /** The load's failure, when it failed outright (`ERR_NAME_NOT_RESOLVED`…). */
  loadError?: string;
  /** The page before was frozen and its renderer was restarted for this load. */
  restartedFrozenPage?: boolean;
}

/** Named keys → Electron `sendInputEvent` keyCodes. */
const KEY_MAP: Record<string, string> = {
  enter: 'Return',
  return: 'Return',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  space: 'Space',
  arrowup: 'Up',
  up: 'Up',
  arrowdown: 'Down',
  down: 'Down',
  arrowleft: 'Left',
  left: 'Left',
  arrowright: 'Right',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
};

function has(tabId: string): boolean {
  const entry = entries.get(tabId);
  if (entry === undefined) return false;
  const wc = entry.view.webContents as WebContents | undefined;
  return wc !== undefined && !wc.isDestroyed();
}

function stateOf(tabId: string): AgentTabState | null {
  const entry = entries.get(tabId);
  if (entry === undefined) return null;
  const wc = entry.view.webContents;
  return { tabId, url: wc.getURL(), title: wc.getTitle() };
}

/** Run a script in the page and return its (JSON-cloneable) value. `true` marks
 * it as a user gesture so gesture-gated actions (some submits) go through. */
async function evaluate(
  tabId: string,
  script: string,
  timeoutMs = SCRIPT_TIMEOUT_MS,
): Promise<unknown> {
  const entry = entries.get(tabId);
  if (entry === undefined) return null;
  return inPage(entry.view.webContents, script, timeoutMs, true);
}

function sendKey(tabId: string, key: string): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  const wc = entry.view.webContents;
  const code = KEY_MAP[key.toLowerCase()] ?? key;
  wc.sendInputEvent({ type: 'keyDown', keyCode: code });
  if (code === 'Return' || code === 'Space') wc.sendInputEvent({ type: 'char', keyCode: code });
  wc.sendInputEvent({ type: 'keyUp', keyCode: code });
}

/**
 * Type `text` as keystrokes into whatever has focus — a keyDown, the character,
 * a keyUp per glyph, the events a keyboard sends. This is how a field that is
 * not a native input gets its text (see browser-scripts `focusByIndex`): a
 * maths editor, a code editor, a document that listens for keys.
 */
function typeKeys(tabId: string, text: string): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  const wc = entry.view.webContents;
  for (const ch of text) {
    if (ch === '\n') {
      sendKey(tabId, 'enter');
      continue;
    }
    wc.sendInputEvent({ type: 'keyDown', keyCode: ch });
    wc.sendInputEvent({ type: 'char', keyCode: ch });
    wc.sendInputEvent({ type: 'keyUp', keyCode: ch });
  }
}

/** Resolve after the next `did-stop-loading`, or `timeoutMs` — whichever first. */
function waitForStop(wc: WebContents, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      wc.removeListener('did-stop-loading', finish);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    timer.unref?.();
    wc.on('did-stop-loading', finish);
  });
}

async function navigateAndWait(
  tabId: string,
  url: string,
  timeoutMs: number,
): Promise<AgentTabState | null> {
  const entry = entries.get(tabId);
  if (entry === undefined) return null;
  const wc = entry.view.webContents;
  const target = normalizeUrl(url);
  if (target === '') return stateOf(tabId);
  /*
   * SAY WHETHER IT WENT. The state came back as whatever the tab showed once
   * loading stopped, and a navigation that never started (the page refused to
   * unload, the URL was junk) read as "navigated to" the OLD page. Watch for
   * the main frame actually setting off, and keep a load failure's code.
   */
  // A frozen page would hold the load (and every script) hostage: restart it.
  const restarted = await unfreeze(tabId, wc);
  let navigated = false;
  const onNav = (details: { isMainFrame?: boolean }, ...legacy: unknown[]): void => {
    const main =
      typeof details.isMainFrame === 'boolean' ? details.isMainFrame : legacy[2] === true;
    if (main) navigated = true;
  };
  wc.on('did-start-navigation', onNav);
  let loadError: string | undefined;
  const stopped = waitForStop(wc, timeoutMs);
  // loadURL rejects on redirects/aborts (ERR_ABORTED) but did-stop-loading
  // still fires — lean on the event, not the promise. Any OTHER rejection is a
  // real failure worth naming.
  const loading = wc.loadURL(target).catch((err: unknown) => {
    const code = (err as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && code !== 'ERR_ABORTED') loadError = code;
  });
  // Whichever comes last of the load and the page settling, but never past the
  // deadline: a load that never settles must not hold the tool.
  await Promise.race([Promise.all([loading, stopped]), stopped.then(() => sleep(500))]);
  wc.removeListener('did-start-navigation', onNav);
  const state = stateOf(tabId);
  if (state === null) return null;
  return {
    ...state,
    navigated,
    ...(restarted ? { restartedFrozenPage: true } : {}),
    ...(loadError === undefined ? {} : { loadError }),
  };
}

async function waitForLoad(tabId: string, timeoutMs: number): Promise<AgentTabState | null> {
  const entry = entries.get(tabId);
  if (entry === undefined) return null;
  if (entry.view.webContents.isLoading()) await waitForStop(entry.view.webContents, timeoutMs);
  return stateOf(tabId);
}

async function historyAndWait(
  tabId: string,
  op: 'back' | 'forward' | 'reload',
  timeoutMs: number,
): Promise<AgentTabState | null> {
  const entry = entries.get(tabId);
  if (entry === undefined) return null;
  const wc = entry.view.webContents;
  await unfreeze(tabId, wc);
  const stopped = waitForStop(wc, timeoutMs);
  if (op === 'back') wc.navigationHistory.goBack();
  else if (op === 'forward') wc.navigationHistory.goForward();
  else wc.reload();
  await stopped;
  return stateOf(tabId);
}

/**
 * Internal API the future browser-use tools call to drive a tab
 * programmatically (the seam referenced above). All are no-ops for an
 * unknown/closed tab, so a tool can call them without racing tab lifecycle.
 */
export const browserManager = {
  navigate,
  typeKeys,
  capture,
  snapshotDom,
  click,
  back: (tabId: string) => entries.get(tabId)?.view.webContents.navigationHistory.goBack(),
  forward: (tabId: string) => entries.get(tabId)?.view.webContents.navigationHistory.goForward(),
  reload: (tabId: string) => entries.get(tabId)?.view.webContents.reload(),
  stop: (tabId: string) => entries.get(tabId)?.view.webContents.stop(),
  // browser-use agent surface (see electron/canvas/browser-agent.ts):
  has,
  stateOf,
  evaluate,
  sendKey,
  navigateAndWait,
  waitForLoad,
  historyAndWait,
  ensureAgentView,
  ensureLookView,
};

/**
 * Create (or reuse) a HEADLESS agent view: attached to the window but hidden, at a
 * fixed non-zero size so the page still lays out (DOM perception drops zero-rect
 * elements). Lets a chat browse in the background without a visible canvas tab.
 * `capturePage` returns an empty image (→ null) while hidden, so screenshots
 * gracefully degrade to DOM snapshots — the model's default perception path.
 */
function ensureAgentView(tabId: string, owner: WebContents): boolean {
  const entry = ensureView(tabId, owner);
  if (entry === undefined) return false;
  setBounds(tabId, { x: 0, y: 0, width: 1280, height: 800 }, false);
  return true;
}

/**
 * Create (or reuse) the view `see` renders in: hidden, at the width and height it
 * asked for. MEASURED 2026-11-21: `see` drove the agent's own canvas tab, so every
 * page was judged at whatever width the canvas pane had (439 px), `--width` did
 * nothing, and the user's visible browser was navigated away to the file. Its own
 * view keeps the measurement at the size the tool promises and the user's tab alone.
 */
function ensureLookView(tabId: string, owner: WebContents, width: number, height: number): boolean {
  const entry = ensureView(tabId, owner);
  if (entry === undefined) return false;
  setBounds(tabId, { x: 0, y: 0, width, height }, false);
  return true;
}

/** Register the trusted-sender-gated `browser:*` channels. */
export function registerBrowserIpc(): void {
  const handle = (
    channel: string,
    handler: (owner: WebContents, req: { tabId: string } & Record<string, unknown>) => unknown,
  ): void => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, req) => {
      if (!isTrustedIpcEvent(event)) {
        log.warn('rejected invoke from untrusted sender', { channel });
        throw new Error(`[browser] rejected "${channel}": untrusted sender`);
      }
      return handler(event.sender, req as { tabId: string } & Record<string, unknown>);
    });
  };

  handle('browser:create', (owner, req) => {
    const existed = entries.has(req.tabId);
    const ok = ensureView(req.tabId, owner) !== undefined;
    // `created` distinguishes a fresh view from an idempotent re-mount, so the
    // renderer only re-navigates a restored tab to its saved URL on first creation.
    return { ok, created: ok && !existed };
  });
  handle('browser:destroy', (_owner, req) => {
    destroyView(req.tabId);
    return { ok: true };
  });
  handle('browser:set-bounds', (owner, req) => {
    ensureView(req.tabId, owner);
    setBounds(req.tabId, req.bounds as BrowserBounds, req.visible as boolean);
    return { ok: true };
  });
  handle('browser:navigate', (owner, req) => {
    ensureView(req.tabId, owner);
    navigate(req.tabId, req.url as string);
    return { ok: true };
  });
  handle('browser:back', (_owner, req) => {
    browserManager.back(req.tabId);
    return { ok: true };
  });
  handle('browser:forward', (_owner, req) => {
    browserManager.forward(req.tabId);
    return { ok: true };
  });
  handle('browser:reload', (_owner, req) => {
    browserManager.reload(req.tabId);
    return { ok: true };
  });
  handle('browser:stop', (_owner, req) => {
    browserManager.stop(req.tabId);
    return { ok: true };
  });
  handle('browser:capture', async (_owner, req) => ({ dataUrl: await capture(req.tabId) }));
  /* A probe's window into the native view: hidden windows and headless runs
     have no other way to ask whether a WebContentsView was ever shown. */
  handle('browser:debug-view', (_owner, req) => {
    if (process.env.PI_E2E !== '1') return { exists: false, visible: false, bounds: null, url: '' };
    const entry = entries.get(req.tabId);
    if (entry === undefined) return { exists: false, visible: false, bounds: null, url: '' };
    return {
      exists: true,
      visible: entry.visible,
      bounds: entry.view.getBounds(),
      url: entry.view.webContents.getURL(),
    };
  });
  handle('browser:snapshot-dom', async (_owner, req) => ({ html: await snapshotDom(req.tabId) }));
  handle('browser:click', (_owner, req) => {
    click(req.tabId, req.x as number, req.y as number);
    return { ok: true };
  });
}
