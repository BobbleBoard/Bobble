/**
 * THE GUIDE BESIDE SYSTEM SETTINGS.
 *
 * When macOS sends the person to System Settings, a small panel sits at the
 * bottom of the screen (above the Dock, over Settings' lower edge) and stays
 * until the switch is on:
 *   - which switch, in the pane's own words, and the steps;
 *   - a live line: "Waiting for Bobble to be switched on…" → "Bobble is on";
 *   - "Not in the list?" reveals Bobble.app in Finder, to drag in or pick with +;
 *   - "On, but still not working?" resets a grant made for an older copy of
 *     Bobble (it shows as on and does nothing) so macOS asks again;
 *   - for the grants that count only after a restart, "Restart Bobble".
 *
 * A non-activating panel: clicking it never takes the keyboard from System
 * Settings, where the person may be typing their password. The page is a data
 * URL with no Node and no preload; it talks back through its title, the same
 * channel the region picker uses (quick/region-overlay.ts).
 */
import { BrowserWindow, screen } from 'electron';
import { type FlowStep, PERMISSIONS, type PermissionId, type PermissionState } from './catalog';
import { stopGuiding } from './settings-overlay';

export interface GuideActions {
  readonly revealApp: () => void;
  readonly reset: () => void;
  readonly restart: () => void;
  /** Guide me / Stop guiding: boxes over System Settings (settings-overlay.ts). */
  readonly guide: () => void;
}

interface Open {
  readonly id: PermissionId;
  readonly win: BrowserWindow;
}

let current: Open | null = null;

const W = 440;
const H = 256;

export function guideIsOpen(id?: PermissionId): boolean {
  if (current === null || current.win.isDestroyed()) return false;
  return id === undefined || current.id === id;
}

export function closeGuide(id?: PermissionId): void {
  if (current === null) return;
  if (id !== undefined && current.id !== id) return;
  // No boxes without the panel that explains them.
  stopGuiding();
  if (!current.win.isDestroyed()) current.win.destroy();
  current = null;
}

export function updateGuide(id: PermissionId, s: { state: PermissionState; step: FlowStep }): void {
  if (current === null || current.id !== id || current.win.isDestroyed()) return;
  const win = current.win;
  void win.webContents
    .executeJavaScript(`window.__pdGuide && window.__pdGuide.update(${JSON.stringify(s)})`, true)
    .then(() => fitToContent(win))
    .catch(() => undefined);
}

/** What the boxes say to do next, while guiding; `null` text puts the plain line back. */
export function guideSay(id: PermissionId, text: string | null, guiding: boolean): void {
  if (current === null || current.id !== id || current.win.isDestroyed()) return;
  const win = current.win;
  void win.webContents
    .executeJavaScript(
      `window.__pdGuide && window.__pdGuide.say(${JSON.stringify(text)}, ${guiding})`,
      true,
    )
    .then(() => fitToContent(win))
    .catch(() => undefined);
}

/**
 * Beside System Settings' window rather than across the bottom of the screen:
 * right of it when there is room, else left, below or above; with no room
 * around it, the screen corner that covers the least of it.
 */
export function placeGuideBeside(frame: { x: number; y: number; w: number; h: number }): void {
  if (current === null || current.win.isDestroyed()) return;
  const win = current.win;
  const area = screen.getDisplayMatching({
    x: Math.round(frame.x),
    y: Math.round(frame.y),
    width: Math.round(frame.w),
    height: Math.round(frame.h),
  }).workArea;
  const b = win.getBounds();
  const gap = 10;
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  // Beside it, then below, then above: anywhere but over it.
  const spots: Array<{ x: number; y: number }> = [
    { x: frame.x + frame.w + gap, y: frame.y + frame.h - b.height },
    { x: frame.x - gap - b.width, y: frame.y + frame.h - b.height },
    { x: frame.x + frame.w - b.width, y: frame.y + frame.h + gap },
    { x: frame.x + frame.w - b.width, y: frame.y - gap - b.height },
  ];
  const fits = (p: { x: number; y: number }) =>
    p.x >= area.x && p.y >= area.y && p.x + b.width <= right && p.y + b.height <= bottom;
  let spot = spots.find(fits);
  if (spot === undefined) {
    // No room around it: the screen corner farthest from it, overlapping as little as can be.
    const corners = [
      { x: area.x + gap, y: bottom - b.height - gap },
      { x: right - b.width - gap, y: bottom - b.height - gap },
      { x: area.x + gap, y: area.y + gap },
      { x: right - b.width - gap, y: area.y + gap },
    ];
    const overlap = (p: { x: number; y: number }) =>
      Math.max(0, Math.min(p.x + b.width, frame.x + frame.w) - Math.max(p.x, frame.x)) *
      Math.max(0, Math.min(p.y + b.height, frame.y + frame.h) - Math.max(p.y, frame.y));
    spot = corners.reduce((best, c) => (overlap(c) < overlap(best) ? c : best));
  }
  if (Math.abs(b.x - spot.x) > 2 || Math.abs(b.y - spot.y) > 2) {
    win.setBounds({
      x: Math.round(spot.x),
      y: Math.round(spot.y),
      width: b.width,
      height: b.height,
    });
  }
}

/** As tall as what it says (the Restart button comes and goes), its bottom edge kept. */
async function fitToContent(win: BrowserWindow): Promise<void> {
  if (win.isDestroyed()) return;
  const h = Number(
    await win.webContents
      .executeJavaScript('document.querySelector(".card").getBoundingClientRect().height', true)
      .catch(() => H),
  );
  if (!Number.isFinite(h) || h <= 0 || win.isDestroyed()) return;
  const b = win.getBounds();
  const height = Math.min(Math.ceil(h) + 12, 420);
  win.setBounds({ x: b.x, y: b.y + b.height - height, width: b.width, height });
}

export function openGuide(
  id: PermissionId,
  state: PermissionState,
  actions: GuideActions,
  paneLabel: string = PERMISSIONS[id].pane,
  step: FlowStep = state === 'granted' ? 'done' : 'settings',
): void {
  closeGuide();
  const area = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    x: Math.round(area.x + (area.width - W) / 2),
    y: Math.round(area.y + area.height - H - 12),
    width: W,
    height: H,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    acceptFirstMouse: true,
    backgroundColor: '#00000000',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('page-title-updated', (event, title) => {
    event.preventDefault();
    const act = /^act:([a-z-]+):\d+$/.exec(title)?.[1];
    if (act === 'close') closeGuide();
    else if (act === 'reveal') actions.revealApp();
    else if (act === 'reset') actions.reset();
    else if (act === 'restart') actions.restart();
    else if (act === 'guide') actions.guide();
  });
  current = { id, win };
  const info = PERMISSIONS[id];
  const setup = {
    pane: paneLabel,
    steps: info.settingsSteps,
    needsRestart: info.needsRestart,
    canReset: info.tccService !== null,
    state,
    step,
  };
  void win
    .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(GUIDE_HTML)}`)
    .then(() =>
      win.webContents.executeJavaScript(`window.__pdGuide.setup(${JSON.stringify(setup)})`, true),
    )
    .then(() => fitToContent(win))
    .then(() => {
      if (!win.isDestroyed()) win.showInactive();
    })
    .catch(() => undefined);
}

/*
 * The page. Bobble's look in miniature: the surface, hairline edge and grounded
 * shadow of its cards, Inter-or-system text, the accent for links and the
 * monochrome button for the one thing to do, as in the app's sheet. Light and dark follow the Mac.
 */
const GUIDE_HTML = `<!doctype html><html><head><meta charset="utf-8">
<style>
:root{--bg:#ffffff;--text:#1c1c1e;--muted:#6b6b70;--line:rgba(0,0,0,.09);--accent:#4152f5;--accent-soft:#e8eafe;--ok:#4152f5;--btn:#1c1c1e;--btn-text:#ffffff;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#1f1f22;--text:#ececee;--muted:#a1a1a7;--line:rgba(255,255,255,.10);--accent:#8f9aff;--accent-soft:#1b1f45;--ok:#8f9aff;--btn:#ececee;--btn-text:#1c1c1e;color-scheme:dark}}
*{box-sizing:border-box}html,body{margin:0;background:transparent;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Inter",sans-serif;color:var(--text);-webkit-font-smoothing:antialiased;user-select:none;cursor:default}
.card{position:absolute;left:6px;right:6px;top:6px;background:var(--bg);border-radius:14px;box-shadow:0 0 0 .5px var(--line),0 8px 28px rgba(0,0,0,.16),0 1px 3px rgba(0,0,0,.08);padding:14px 16px 12px;display:flex;flex-direction:column;gap:8px}
.top{display:flex;align-items:flex-start;gap:10px}
.title{font-weight:600;font-size:14px;flex:1}
.x{border:0;background:transparent;color:var(--muted);font:inherit;font-size:12px;padding:2px 4px;border-radius:6px}
.x:hover{background:var(--line);color:var(--text)}
ol{margin:0;padding-left:18px;color:var(--muted)}li{margin:1px 0}
.status{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:9px;background:var(--accent-soft);font-weight:500}
.dot{width:8px;height:8px;border-radius:50%;background:var(--accent);flex:none}
.waiting .dot{animation:pulse 1.4s ease-in-out infinite}
@keyframes pulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1)}}
.done .dot{animation:none}
.check{display:none;width:12px;height:12px;flex:none}
.done .check{display:block}.done .dot{display:none}
.row{display:flex;flex-wrap:wrap;gap:4px 6px;margin-top:2px;align-items:center}
.link,.primary{white-space:nowrap}
.link{border:0;background:transparent;color:var(--accent);font:inherit;font-size:12px;padding:3px 6px;border-radius:6px}
.link:hover{background:var(--accent-soft)}
.primary{margin-left:auto;border:0;background:var(--btn);color:var(--btn-text);font:inherit;font-weight:600;font-size:12.5px;padding:6px 12px;border-radius:8px}
.primary[hidden],.link[hidden]{display:none}
.primary.quiet{background:var(--accent-soft);color:var(--accent)}
.note{color:var(--muted);font-size:12px}
</style></head><body>
<div class="card">
  <div class="top"><div class="title" id="title"></div><button class="x" id="close">Hide</button></div>
  <ol id="steps"></ol>
  <div class="status waiting" id="status"><span class="dot"></span><svg class="check" viewBox="0 0 12 12"><path d="M2.5 6.4l2.3 2.3 4.7-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span id="statusText">Waiting for Bobble to be switched on…</span></div>
  <div class="row">
    <button class="link" id="reveal">Bobble not in the list?</button>
    <button class="link" id="reset">On, but still not working?</button>
    <button class="primary" id="guide">Guide me</button>
    <button class="primary" id="restart" hidden>Restart Bobble</button>
  </div>
</div>
<script>
(function(){
  var n=0, cfg=null;
  function act(a){ document.title='act:'+a+':'+(++n); }
  document.getElementById('close').onclick=function(){act('close')};
  document.getElementById('reveal').onclick=function(){
    act('reveal');
    document.getElementById('statusText').textContent='Bobble is selected in Finder: drag it into the list, or click + and choose it.';
  };
  document.getElementById('reset').onclick=function(){
    act('reset');
    document.getElementById('statusText').textContent='Removed the old entry. macOS will ask again; then switch Bobble on.';
  };
  document.getElementById('restart').onclick=function(){act('restart')};
  document.getElementById('guide').onclick=function(){act('guide')};
  function render(state, step){
    var s=document.getElementById('status'), t=document.getElementById('statusText');
    var on = state==='granted';
    s.className='status '+(on?'done':'waiting');
    s.style.color = on ? 'var(--ok)' : '';
    if(on && step==='restart'){ t.textContent='Bobble is on. It counts once Bobble restarts.'; }
    else if(on){ t.textContent='Bobble is on. You can close System Settings.'; }
    document.getElementById('restart').hidden = !(on && step==='restart');
    document.getElementById('reveal').hidden = on;
    document.getElementById('reset').hidden = on || !(cfg && cfg.canReset);
    document.getElementById('guide').hidden = on;
  }
  window.__pdGuide={
    setup:function(c){
      cfg=c;
      document.getElementById('title').textContent='Switch on Bobble in '+c.pane;
      var ol=document.getElementById('steps'); ol.innerHTML='';
      c.steps.forEach(function(x){var li=document.createElement('li'); li.textContent=x; ol.appendChild(li);});
      render(c.state, c.step);
    },
    update:function(u){ render(u.state, u.step); },
    say:function(text, guiding){
      var g=document.getElementById('guide');
      g.textContent = guiding ? 'Stop guiding' : 'Guide me';
      g.className = guiding ? 'primary quiet' : 'primary';
      var s=document.getElementById('status');
      if(text && s.className.indexOf('done')<0){ document.getElementById('statusText').textContent=text; }
      else if(!text && s.className.indexOf('done')<0){ document.getElementById('statusText').textContent='Waiting for Bobble to be switched on…'; }
    }
  };
})();
</script></body></html>`;
