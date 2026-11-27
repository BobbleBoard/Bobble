/**
 * "GUIDE ME": BOXES OVER SYSTEM SETTINGS, WHERE TO CLICK NEXT.
 *
 * Only when the person asks (Guide me / I'm stuck in the guide panel or the
 * sheet). A transparent, click-through window over the display System Settings
 * is on draws a box and a short label around the next thing to click; the
 * helper re-reads System Settings about three times a second
 * (pi-mac SettingsGuide.swift) and settings-guide-plan.ts decides the box.
 *
 * What it never does, by design and as the user asked:
 *   - draw while a sheet, a second window or the password prompt is up: macOS's
 *     own permission dialogs are the person's to read, unmarked;
 *   - click, press or change anything in System Settings: it only reads;
 *   - take a click: the window ignores the mouse, so every click lands in
 *     System Settings exactly as if the boxes were not there.
 */
import { BrowserWindow, screen } from 'electron';
import { macHelperRequest } from '../mac/mac-agent';
import type { PermissionId } from './catalog';
import {
  type GuidePlan,
  planGuide,
  SETTINGS_PANES,
  type SettingsReading,
} from './settings-guide-plan';

const TICK_MS = 320;
const GIVE_UP_MS = 10 * 60_000;

interface Run {
  readonly id: PermissionId;
  readonly timer: NodeJS.Timeout;
  readonly until: number;
  win: BrowserWindow | null;
  displayId: number | null;
  busy: boolean;
}

let run: Run | null = null;

export function isGuiding(id?: PermissionId): boolean {
  return run !== null && (id === undefined || run.id === id);
}

export function stopGuiding(): void {
  if (run === null) return;
  clearInterval(run.timer);
  if (run.win !== null && !run.win.isDestroyed()) run.win.destroy();
  run = null;
}

/**
 * Start pointing. `onPlan` hears every step (the panel shows its words and sits
 * beside System Settings' window).
 */
export function startGuiding(
  id: PermissionId,
  granted: () => boolean,
  onPlan: (plan: GuidePlan, settingsFrame: SettingsReading['frame']) => void,
): void {
  stopGuiding();
  const timer = setInterval(() => void tick(), TICK_MS);
  timer.unref?.();
  run = { id, timer, until: Date.now() + GIVE_UP_MS, win: null, displayId: null, busy: false };

  async function tick(): Promise<void> {
    const r = run;
    if (r === null || r.busy) return;
    if (Date.now() > r.until) {
      stopGuiding();
      return;
    }
    r.busy = true;
    try {
      let reading: SettingsReading;
      try {
        reading = await macHelperRequest<SettingsReading>('settingsGuide', {
          panes: SETTINGS_PANES[id],
          app: 'Bobble',
        });
      } catch {
        reading = { ok: false, reason: 'helper' };
      }
      if (run !== r) return;
      const plan = planGuide(id, reading, granted());
      draw(r, plan, reading);
      onPlan(plan, reading.frame);
      if (plan.done) setTimeout(() => run === r && stopGuiding(), 2500);
    } finally {
      r.busy = false;
    }
  }
  void tick();
}

function draw(r: Run, plan: GuidePlan, reading: SettingsReading): void {
  const frame = reading.frame;
  if (plan.boxes.length === 0 || frame === undefined) {
    if (r.win !== null && !r.win.isDestroyed()) r.win.hide();
    return;
  }
  const display = screen.getDisplayMatching({
    x: Math.round(frame.x),
    y: Math.round(frame.y),
    width: Math.round(frame.w),
    height: Math.round(frame.h),
  });
  if (r.win === null || r.win.isDestroyed() || r.displayId !== display.id) {
    if (r.win !== null && !r.win.isDestroyed()) r.win.destroy();
    r.win = createOverlay(display.bounds);
    r.displayId = display.id;
  }
  const origin = display.bounds;
  const boxes = plan.boxes.map((b) => ({
    x: b.frame.x - origin.x,
    y: b.frame.y - origin.y,
    w: b.frame.w,
    h: b.frame.h,
    label: b.label,
  }));
  const win = r.win;
  void win.webContents
    .executeJavaScript(`window.__pdBoxes && window.__pdBoxes(${JSON.stringify(boxes)})`, true)
    .then(() => {
      if (!win.isDestroyed() && !win.isVisible()) win.showInactive();
    })
    .catch(() => undefined);
}

function createOverlay(bounds: Electron.Rectangle): BrowserWindow {
  const win = new BrowserWindow({
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    backgroundColor: '#00000000',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  // Every click goes through to System Settings.
  win.setIgnoreMouseEvents(true);
  // Above System Settings' window; macOS's own alerts and password prompts sit higher still.
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true,
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(OVERLAY_HTML)}`);
  return win;
}

/*
 * The boxes: an accent ring with a soft breathing glow, and a pill with the
 * step beside it (right of the box when it fits, else left, else below).
 */
const OVERLAY_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
:root{--accent:#4152f5;--pill:#1c1c1e;--pill-text:#fff}
@media (prefers-color-scheme:dark){:root{--accent:#8f9aff;--pill:#ececee;--pill-text:#1c1c1e}}
html,body{margin:0;background:transparent;overflow:hidden;font:600 12.5px/1.3 -apple-system,BlinkMacSystemFont,"Inter",sans-serif;-webkit-font-smoothing:antialiased}
.box{position:absolute;border:2px solid var(--accent);border-radius:9px;box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 22%,transparent);animation:breathe 1.6s ease-in-out infinite;transition:left .18s,top .18s,width .18s,height .18s}
@keyframes breathe{0%,100%{box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 16%,transparent)}50%{box-shadow:0 0 0 7px color-mix(in srgb,var(--accent) 30%,transparent)}}
.pill{position:absolute;white-space:nowrap;background:var(--pill);color:var(--pill-text);padding:5px 9px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.22)}
</style></head><body><script>
window.__pdBoxes=function(list){
  document.body.innerHTML='';
  var W=window.innerWidth;
  list.forEach(function(b){
    var d=document.createElement('div'); d.className='box';
    d.style.left=b.x+'px'; d.style.top=b.y+'px'; d.style.width=b.w+'px'; d.style.height=b.h+'px';
    document.body.appendChild(d);
    var p=document.createElement('div'); p.className='pill'; p.textContent=b.label;
    document.body.appendChild(p);
    var pw=p.offsetWidth, ph=p.offsetHeight;
    var x=b.x+b.w+10, y=b.y+b.h/2-ph/2;
    if(x+pw>W-8){ x=b.x-pw-10; }
    if(x<8){ x=Math.max(8,b.x); y=b.y+b.h+8; }
    p.style.left=x+'px'; p.style.top=y+'px';
  });
};
</script></body></html>`;
