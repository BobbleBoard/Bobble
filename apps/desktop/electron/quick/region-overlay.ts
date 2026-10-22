/**
 * THE SELECTION OVERLAY — drag out an area, or click a window.
 *
 * One overlay per display, each covering its display exactly (menu bar and Dock
 * included), the way macOS's own ⇧⌘4 works: a selection belongs to the display
 * it was drawn on, so its pixels are always one capture's pixels (the math is
 * ./region-math.ts).
 *
 * The overlay is LIVE, not a frozen screenshot: it appears the instant the key
 * is pressed, dims the screen, and the capture is taken after it has gone. It
 * is a non-activating panel (Electron's `type: 'panel'`), so the app you were
 * in stays the active app and gets the keyboard back when it closes.
 *
 * Two modes, swapped with Space exactly as in ⇧⌘4: drag an area, or click a
 * window. In window mode EVERY window on screen is outlined and named at once
 * (the user, 2026-10-09: "have all windows on screen be clickable to select
 * them for screenshot/interaction"), using the window server's frames (the
 * helper's `screenWindows`), Bobble's own never among them. Clicking a window
 * asks about it (a picture of it); the "Use" button on its label hands its app
 * to computer use instead.
 *
 * The page is plain HTML with no preload and no bridge: main hands it its setup
 * and awaits its answer through `executeJavaScript`, and the page reports a mode
 * change through its title, which main relays to the other displays.
 */
import { BrowserWindow } from 'electron';
import {
  type DisplayGeometry,
  MIN_SELECTION_POINTS,
  pickableWindowsOn,
  type Rect,
  type ScreenWindow,
} from './region-math';

export type OverlayMode = 'region' | 'pick';

export type OverlayAnswer =
  | { readonly kind: 'region'; readonly displayId: number; readonly rect: Rect }
  | { readonly kind: 'window'; readonly displayId: number; readonly windowId: number }
  /** "Use" on a window's label: Bobble should work IN that window's app. */
  | { readonly kind: 'use'; readonly displayId: number; readonly windowId: number }
  | { readonly kind: 'cancel' };

/** What one overlay is told: its display, the windows on it, and how to look. */
interface OverlaySetup {
  readonly displayId: number;
  readonly mode: OverlayMode;
  /** Windows in overlay-local points, front to back. */
  readonly windows: ReadonlyArray<{ windowId: number; app: string; rect: Rect }>;
  /** Test runs only: a picture behind the dim layer, so a screenshot shows something. */
  readonly backdrop?: string;
}

/* The accent is the app's electric blue, at its dark-mode step; the rest is neutral ink so it reads over any
   wallpaper. No brand marks, no emoji. */
const OVERLAY_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>mode:region</title>
<style>
  html,body{margin:0;height:100%;overflow:hidden;background:transparent;cursor:crosshair;
    font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;-webkit-user-select:none;user-select:none}
  body.pick{cursor:default}
  #backdrop{position:fixed;inset:0;background-size:100% 100%;background-repeat:no-repeat}
  #dim{position:fixed;inset:0;background:rgba(12,14,16,.38)}
  #sel{position:fixed;display:none;border:1px solid #fff;outline:1px solid rgba(107,120,255,.95);
    box-shadow:0 0 0 9999px rgba(12,14,16,.38);background:transparent}
  body.dragging #dim{display:none}
  #size{position:fixed;display:none;padding:3px 7px;border-radius:6px;background:rgba(20,22,24,.86);color:#fff;
    font:500 11px/1.3 -apple-system,system-ui,sans-serif;font-variant-numeric:tabular-nums;pointer-events:none}
  #hint{position:fixed;left:50%;top:40px;transform:translateX(-50%);display:flex;gap:14px;align-items:center;
    padding:9px 16px;border-radius:999px;background:rgba(20,22,24,.86);color:#fff;
    font:500 13px/1.3 -apple-system,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25);pointer-events:none;white-space:nowrap}
  #hint .dot{width:8px;height:8px;border-radius:50%;background:#6b78ff;box-shadow:0 0 0 3px rgba(107,120,255,.3)}
  #hint kbd{font:600 11px/1 -apple-system,system-ui,sans-serif;padding:3px 6px;border-radius:5px;background:rgba(255,255,255,.16)}
  #hint .sub{color:rgba(255,255,255,.72)}
  /* Window mode: every window outlined and named; the desktop between them dimmed. */
  #pick{position:fixed;inset:0;display:none;pointer-events:none}
  body.pick #pick{display:block}
  body.pick #dim{display:none}
  #pickSvg{position:absolute;inset:0;width:100%;height:100%}
  .chip{position:fixed;display:flex;align-items:center;gap:7px;height:30px;padding:0 6px 0 8px;border-radius:9px;
    background:rgba(20,22,24,.86);color:#fff;font:500 12.5px/1 -apple-system,system-ui,sans-serif;white-space:nowrap;
    box-shadow:0 4px 14px rgba(0,0,0,.28);pointer-events:auto;cursor:default;
    transition:background .12s ease,transform .18s cubic-bezier(.3,.7,.4,1)}
  .chip img{width:18px;height:18px}
  .chip .name{padding-right:2px}
  .chip .use{display:none;align-items:center;height:22px;padding:0 9px;border:0;border-radius:6px;
    background:#fff;color:#0a5e5e;font:600 12px/1 -apple-system,system-ui,sans-serif;cursor:pointer}
  .chip.on{background:rgba(51,67,230,.96);transform:translateY(-1px)}
  .chip.on .use{display:inline-flex}
  .chip .use:hover{background:#e6f4f4}
</style></head>
<body>
<div id="backdrop"></div><div id="dim"></div><div id="pick"><svg id="pickSvg" xmlns="http://www.w3.org/2000/svg"></svg><div id="chips"></div></div><div id="sel"></div><div id="size"></div>
<div id="hint"><span class="dot"></span><span id="hintText">Drag over what you want to ask about</span>
  <span class="sub"><kbd>space</kbd> <span id="hintSwap">pick a window</span></span><span class="sub"><kbd>esc</kbd> cancel</span></div>
<script>
(() => {
  let cfg = { displayId: 0, mode: 'region', windows: [] };
  let mode = 'region';
  let start = null, done = false, pressed = null, pressedUse = null, icons = {};
  let settle;
  const result = new Promise((r) => { settle = r; });
  const $ = (id) => document.getElementById(id);
  const finish = (answer) => { if (done) return; done = true; settle(answer); };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const inRect = (x, y, r) => x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;
  const rectAttrs = (r, pad) => 'x="' + (r.x - pad) + '" y="' + (r.y - pad) + '" width="' + (r.width + 2 * pad) + '" height="' + (r.height + 2 * pad) + '"';
  /*
   * Where a window's label goes: the first of its corners (then its middle)
   * that no window in front of it covers, room for the Use button included.
   * The bottom first; the top ones sit under the title bar, never on the title.
   */
  function labelSpot(w, i) {
    const front = cfg.windows.slice(0, i);
    const cw = 44 + w.app.length * 7.4 + 64, ch = 30, r = w.rect;
    // The bottom corners first (a window's foot is its emptiest part), then under
    // the title bar (never over the title), then its middle.
    const spots = [
      [r.x + 12, r.y + r.height - 12 - ch], [r.x + r.width - 12 - cw, r.y + r.height - 12 - ch],
      [r.x + 12, r.y + 40], [r.x + r.width - 12 - cw, r.y + 40],
      [r.x + r.width / 2 - cw / 2, r.y + r.height / 2 - ch / 2],
    ];
    for (const [x, y] of spots) {
      if (x < 4 || y < 4 || x + cw > innerWidth - 4 || y + ch > innerHeight - 4) continue;
      if (x < r.x || y < r.y || x + cw > r.x + r.width || y + ch > r.y + r.height) continue;
      const corners = [[x, y], [x + cw, y], [x, y + ch], [x + cw, y + ch], [x + cw / 2, y + ch / 2]];
      if (front.some((f) => corners.some(([cx, cy]) => inRect(cx, cy, f.rect)))) continue;
      return { x, y };
    }
    return null;
  }
  /* Every window at once: the desktop between them dimmed, each window's visible part outlined, its name on it. */
  function drawPick() {
    const W = innerWidth, H = innerHeight;
    const holes = (list, pad, fill) => list.map((f) => '<rect ' + rectAttrs(f.rect, pad) + ' rx="10" fill="' + fill + '"/>').join('');
    let defs = '<mask id="desk" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect x="0" y="0" width="' + W + '" height="' + H + '" fill="white"/>' + holes(cfg.windows, 0, 'black') + '</mask>';
    let body = '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="rgba(12,14,16,.46)" mask="url(#desk)"/>';
    // Back to front, each masked by the windows in front of it.
    for (let i = cfg.windows.length - 1; i >= 0; i--) {
      const w = cfg.windows[i];
      defs += '<mask id="v' + i + '" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect x="0" y="0" width="' + W + '" height="' + H + '" fill="black"/><rect ' + rectAttrs(w.rect, 2) + ' rx="12" fill="white"/>' + holes(cfg.windows.slice(0, i), 0, 'black') + '</mask>';
      body += '<rect ' + rectAttrs(w.rect, -1) + ' rx="10" fill="rgba(12,14,16,.08)" stroke="rgba(255,255,255,.88)" stroke-width="1.5" mask="url(#v' + i + ')"/>';
    }
    $('pickSvg').innerHTML = '<defs>' + defs + '</defs>' + body + '<g id="pickHover"></g>';
    $('chips').innerHTML = cfg.windows.map((w, i) => {
      const spot = labelSpot(w, i);
      if (spot === null) return '';
      const icon = icons[w.app] ? '<img alt="" src="' + icons[w.app] + '">' : '';
      return '<div class="chip" data-id="' + w.windowId + '" style="left:' + spot.x + 'px;top:' + spot.y + 'px">' + icon +
        '<span class="name">' + esc(w.app) + '</span><button class="use" data-id="' + w.windowId + '">Use ' + esc(w.app) + '</button></div>';
    }).join('');
  }
  function hoverPick(w) {
    for (const c of document.querySelectorAll('.chip')) c.classList.toggle('on', w !== null && c.dataset.id === String(w.windowId));
    const g = document.getElementById('pickHover');
    if (!g) return;
    if (w === null) { g.innerHTML = ''; return; }
    const i = cfg.windows.indexOf(w);
    g.innerHTML = '<rect ' + rectAttrs(w.rect, -1) + ' rx="10" fill="rgba(107,120,255,.16)" stroke="rgb(107,120,255)" stroke-width="3" mask="url(#v' + i + ')"/>';
  }
  function setMode(m, announce) {
    mode = m;
    document.body.classList.toggle('pick', m === 'pick');
    if (m === 'pick') drawPick();
    $('hintText').textContent = m === 'pick' ? 'Click a window to ask about it, or Use it to have Bobble work there' : 'Drag over what you want to ask about';
    $('hintSwap').textContent = m === 'pick' ? 'drag an area' : 'pick a window';
    $('sel').style.display = 'none'; $('size').style.display = 'none';
    $('dim').style.display = '';
    if (announce) document.title = 'mode:' + m;
  }
  function windowAt(x, y) {
    for (const w of cfg.windows) {
      const r = w.rect;
      if (x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height) return w;
    }
    return null;
  }
  function drawRect(r) {
    const s = $('sel');
    s.style.display = 'block';
    s.style.left = r.x + 'px'; s.style.top = r.y + 'px';
    s.style.width = r.width + 'px'; s.style.height = r.height + 'px';
    const label = $('size');
    label.textContent = Math.round(r.width) + ' × ' + Math.round(r.height);
    label.style.display = 'block';
    const below = r.y + r.height + 8;
    label.style.left = r.x + 'px';
    label.style.top = (below + 24 < innerHeight ? below : Math.max(4, r.y - 26)) + 'px';
  }
  const norm = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) });
  addEventListener('mousedown', (e) => {
    if (e.button !== 0 || done) return;
    // A window is picked on release, as a click is; the press only arms it.
    if (mode === 'pick') {
      const use = e.target.closest && e.target.closest('.use');
      pressedUse = use ? Number(use.dataset.id) : null;
      pressed = use ? null : windowAt(e.clientX, e.clientY);
      return;
    }
    start = { x: e.clientX, y: e.clientY };
    document.body.classList.add('dragging');
    drawRect({ x: start.x, y: start.y, width: 0, height: 0 });
  });
  addEventListener('mousemove', (e) => {
    if (done) return;
    if (mode === 'pick') {
      hoverPick(windowAt(e.clientX, e.clientY));
      return;
    }
    if (start) drawRect(norm(start, { x: e.clientX, y: e.clientY }));
  });
  addEventListener('mouseup', (e) => {
    if (done) return;
    if (mode === 'pick') {
      const use = e.target.closest && e.target.closest('.use');
      if (use && pressedUse !== null && Number(use.dataset.id) === pressedUse) {
        finish({ kind: 'use', displayId: cfg.displayId, windowId: pressedUse });
        return;
      }
      const w = windowAt(e.clientX, e.clientY);
      if (w && pressed && w.windowId === pressed.windowId) finish({ kind: 'window', displayId: cfg.displayId, windowId: w.windowId });
      pressed = null;
      pressedUse = null;
      return;
    }
    if (mode !== 'region' || !start) return;
    const r = norm(start, { x: e.clientX, y: e.clientY });
    start = null;
    document.body.classList.remove('dragging');
    if (r.width < ${MIN_SELECTION_POINTS} || r.height < ${MIN_SELECTION_POINTS}) { $('sel').style.display = 'none'; $('size').style.display = 'none'; return; }
    finish({ kind: 'region', displayId: cfg.displayId, rect: r });
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); finish({ kind: 'cancel' }); }
    else if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); start = null; document.body.classList.remove('dragging'); setMode(mode === 'pick' ? 'region' : 'pick', true); }
  });
  addEventListener('contextmenu', (e) => { e.preventDefault(); finish({ kind: 'cancel' }); });
  window.__pdRegion = {
    setup(next) {
      cfg = next;
      if (next.backdrop) $('backdrop').style.backgroundImage = 'url(' + next.backdrop + ')';
      setMode(next.mode, false);
      document.title = 'mode:' + next.mode;
      return true;
    },
    setMode(m) { if (!done) setMode(m, false); return true; },
    /* The apps' icons, which arrive after the overlay is already up. */
    setIcons(map) { icons = map || {}; if (mode === 'pick') drawPick(); return true; },
    cancel() { finish({ kind: 'cancel' }); return true; },
    result,
  };
})();
</script></body></html>`;

/** One display's overlay window. */
interface Overlay {
  readonly display: DisplayGeometry;
  readonly win: BrowserWindow;
}

export interface OverlayRun {
  /** The person's answer; `cancel` for Esc, a right-click, or another overlay finishing. */
  readonly answer: Promise<OverlayAnswer>;
  /** Hand every overlay the apps' icons (by app name) once they have been read. */
  setIcons(icons: Readonly<Record<string, string>>): void;
  /** Every overlay window, for a probe to drive (test runs only). */
  readonly windows: readonly BrowserWindow[];
  /** Tear the overlays down now. */
  close(): void;
}

/**
 * Put an overlay on every display and wait for one of them to answer.
 *
 * `focusDisplayId` is the display under the pointer: its overlay takes the
 * keyboard (for Esc and Space) — as a panel, without activating Bobble.
 */
export async function openRegionOverlays(input: {
  readonly displays: readonly DisplayGeometry[];
  readonly windows: readonly ScreenWindow[];
  readonly ownPids: readonly number[];
  readonly mode: OverlayMode;
  readonly focusDisplayId: number;
  /** Test runs: never shown, and a backdrop picture per display. */
  readonly background: boolean;
  readonly backdropFor?: (display: DisplayGeometry) => Promise<string | undefined>;
}): Promise<OverlayRun> {
  const overlays: Overlay[] = [];
  let closed = false;
  /*
   * Closing IS an answer — "cancel". A page torn down mid-`executeJavaScript`
   * leaves that promise pending for good, so the race below would never settle
   * on its own and the pick would stay "under way" forever.
   */
  let closedAnswer: (a: OverlayAnswer) => void = () => undefined;
  const whenClosed = new Promise<OverlayAnswer>((resolve) => {
    closedAnswer = resolve;
  });
  const close = (): void => {
    if (closed) return;
    closed = true;
    closedAnswer({ kind: 'cancel' });
    for (const o of overlays) if (!o.win.isDestroyed()) o.win.destroy();
  };

  for (const display of input.displays) {
    const win = new BrowserWindow({
      ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
      x: Math.round(display.bounds.x),
      y: Math.round(display.bounds.y),
      width: Math.round(display.bounds.width),
      height: Math.round(display.bounds.height),
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      enableLargerThanScreen: true,
      acceptFirstMouse: true,
      backgroundColor: '#00000000',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    // Above the menu bar and the Dock, over full-screen apps, on every Space.
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    overlays.push({ display, win });
  }

  const pageReady = overlays.map(async ({ display, win }) => {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(OVERLAY_HTML)}`);
    const local = pickableWindowsOn(display, input.windows, input.ownPids);
    const backdrop = input.backdropFor === undefined ? undefined : await input.backdropFor(display);
    const setup: OverlaySetup = {
      displayId: display.id,
      mode: input.mode,
      windows: local,
      ...(backdrop !== undefined ? { backdrop } : {}),
    };
    await win.webContents.executeJavaScript(
      `window.__pdRegion.setup(${JSON.stringify(setup)})`,
      true,
    );
  });
  await Promise.all(pageReady);

  // A mode switch on one display switches them all (the page says so in its title).
  for (const { win } of overlays) {
    win.on('page-title-updated', (event, title) => {
      event.preventDefault();
      const m = /^mode:(region|pick)$/.exec(title)?.[1];
      if (m === undefined) return;
      for (const other of overlays) {
        if (other.win === win || other.win.isDestroyed()) continue;
        void other.win.webContents
          .executeJavaScript(`window.__pdRegion.setMode(${JSON.stringify(m)})`, true)
          .catch(() => undefined);
      }
    });
  }

  if (!input.background) {
    for (const { win } of overlays) win.showInactive();
    const focus = overlays.find((o) => o.display.id === input.focusDisplayId) ?? overlays[0];
    // A panel takes the keyboard without making Bobble the active app.
    focus?.win.focus();
  }

  const answers = overlays.map(({ win }) =>
    win.webContents
      .executeJavaScript('window.__pdRegion.result', true)
      .then((a) => a as OverlayAnswer)
      .catch((): OverlayAnswer => ({ kind: 'cancel' })),
  );
  const answer = Promise.race([...answers, whenClosed]).then((a) => {
    close();
    return a;
  });
  const setIcons = (icons: Readonly<Record<string, string>>): void => {
    for (const { win } of overlays) {
      if (win.isDestroyed()) continue;
      void win.webContents
        .executeJavaScript(`window.__pdRegion.setIcons(${JSON.stringify(icons)})`, true)
        .catch(() => undefined);
    }
  };
  return { answer, windows: overlays.map((o) => o.win), close, setIcons };
}
