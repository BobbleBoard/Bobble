/**
 * THE ONE WAY BOBBLE ASKS macOS FOR A PERMISSION.
 *
 * Every surface that needs a permission (computer use, the quick panel, the
 * Apple apps, dictation) comes here, so a missing grant is never a silent
 * failure and never a system popup out of nowhere:
 *
 *   1. Bobble's own sheet first (src/permissions/PermissionSheet.tsx): what yes
 *      lets Bobble do, what no stops, and what macOS will show next.
 *   2. On yes, macOS's own dialog, raised by the person's click.
 *   3. When macOS sends them to System Settings (or the dialog is spent), the
 *      pane opens with a small guide beside it (guide-window.ts) that watches
 *      the switch, says when it took, and offers the restart Screen Recording
 *      needs.
 *
 * Main code asks with {@link askPermission}; the renderer drives the rest over
 * permissions-contract.ts.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, release } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  createIpcEventSender,
  createLogger,
  type IpcHandlers,
  registerIpcHandlers,
} from '@bobble/shared';
import {
  app,
  type BrowserWindow,
  desktopCapturer,
  type IpcMain,
  shell,
  systemPreferences,
} from 'electron';
import {
  type FlowStep,
  firstMove,
  PERMISSION_IDS,
  PERMISSIONS,
  type PermissionId,
  type PermissionState,
} from './catalog';
import {
  closeGuide,
  guideIsOpen,
  guideSay,
  openGuide,
  placeGuideBeside,
  updateGuide,
} from './guide-window';
import type {
  PermissionStatus,
  PermissionsEventMap,
  PermissionsInvokeMap,
} from './permissions-contract';
import { SETTINGS_PANES } from './settings-guide-plan';
import { isGuiding, startGuiding, stopGuiding } from './settings-overlay';

const log = createLogger('desktop:permissions');
const execFileAsync = promisify(execFile);
const events = createIpcEventSender<PermissionsEventMap>();

const isMac = process.platform === 'darwin';

/** Darwin's major version: 27 is macOS 27. */
const DARWIN_MAJOR = Number.parseInt(release().split('.')[0] ?? '0', 10);

/**
 * The pane's name as System Settings shows it on this Mac. MEASURED on macOS 27:
 * Accessibility's apps live under "System & App Protection Override".
 */
export function paneLabel(id: PermissionId): string {
  if (DARWIN_MAJOR >= 27) return SETTINGS_PANES[id][0] ?? PERMISSIONS[id].pane;
  return PERMISSIONS[id].pane;
}
/** Probes never raise a real macOS dialog or open System Settings. */
const underProbe = (): boolean => process.env.PI_E2E === '1';

let getWindow: () => BrowserWindow | null = () => null;

// ── state ───────────────────────────────────────────────────────────────────

/*
 * WHICH DIALOGS BOBBLE HAS ALREADY RAISED. Screen Recording's dialog shows once
 * per app, and macOS reports "never asked" the same as "denied", so this file
 * is the only way to know whether the dialog is still there to show.
 */
const ASKED_FILE = path.join(homedir(), '.bobble', 'permissions-asked.json');

function readAsked(): Partial<Record<PermissionId, number>> {
  try {
    return JSON.parse(readFileSync(ASKED_FILE, 'utf8')) as Partial<Record<PermissionId, number>>;
  } catch {
    return {};
  }
}

function markAsked(id: PermissionId, asked: boolean): void {
  const all = readAsked();
  if (asked) all[id] = Date.now();
  else delete all[id];
  try {
    mkdirSync(path.dirname(ASKED_FILE), { recursive: true });
    writeFileSync(ASKED_FILE, `${JSON.stringify(all, null, 2)}\n`);
  } catch (error) {
    log.warn('could not record a permission ask', { error: String(error) });
  }
}

/** Where each permission stood when Bobble started: a grant made since needs a restart to count. */
const atLaunch = new Map<PermissionId, PermissionState>();

/** The person's "not now", per permission, for this run of Bobble. */
const declinedAt = new Map<PermissionId, number>();
/** A "not now" holds this long before something the person asks for may ask again. */
const DECLINE_HOLD_MS = 20 * 60_000;

// ── reading ─────────────────────────────────────────────────────────────────

function mediaState(kind: 'screen' | 'microphone'): PermissionState {
  try {
    const s = systemPreferences.getMediaAccessStatus(kind);
    if (s === 'granted') return 'granted';
    if (s === 'not-determined') return 'not-asked';
    if (s === 'restricted') return 'restricted';
    return 'denied';
  } catch {
    return 'unknown';
  }
}

/**
 * Full Disk Access: read one of the places it guards — Messages' history first
 * (what Bobble needs it for), then Safari's and Mail's folders.
 *
 * Not macOS's own privacy database: MEASURED on macOS 27, Bobble's switch was
 * ON in Full Disk Access and that file still refused to open (it is behind
 * "System & App Protection Override" now), so the old check said off.
 */
function fullDiskState(): PermissionState {
  const home = homedir();
  const probes: Array<() => void> = [
    () => closeSync(openSync(path.join(home, 'Library', 'Messages', 'chat.db'), 'r')),
    () => readdirSync(path.join(home, 'Library', 'Safari')),
    () => readdirSync(path.join(home, 'Library', 'Mail')),
  ];
  for (const probe of probes) {
    try {
      probe();
      return 'granted';
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EPERM' || code === 'EACCES') return 'denied';
      // ENOENT: that place does not exist on this Mac; ask the next one.
    }
  }
  return 'unknown';
}

export function permissionState(id: PermissionId): PermissionState {
  if (!isMac) return 'unknown';
  const fake = process.env[`PI_E2E_PERM_${id.toUpperCase().replaceAll('-', '_')}`];
  if (underProbe() && fake !== undefined) return fake as PermissionState;
  switch (id) {
    case 'accessibility':
      try {
        return systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'denied';
      } catch {
        return 'unknown';
      }
    case 'screen-recording':
      return mediaState('screen');
    case 'microphone':
      return mediaState('microphone');
    case 'full-disk-access':
      return fullDiskState();
    case 'automation':
      // Per app, and macOS has no question to ask it without asking the person.
      return 'unknown';
  }
}

function statusOf(id: PermissionId): PermissionStatus {
  const state = permissionState(id);
  const restartPending =
    PERMISSIONS[id].needsRestart && state === 'granted' && atLaunch.get(id) !== 'granted';
  return { state, restartPending };
}

function stepOf(id: PermissionId): FlowStep {
  const s = statusOf(id);
  if (s.restartPending) return 'restart';
  if (s.state === 'granted') return 'done';
  return guideIsOpen(id) ? 'settings' : 'macos-dialog';
}

// ── watching ────────────────────────────────────────────────────────────────

const watched = new Map<PermissionId, PermissionState>();
let watchTimer: NodeJS.Timeout | null = null;
const WATCH_MS = 800;
const WATCH_FOR_MS = 10 * 60_000;
let watchUntil = 0;

/** Look at the switches every 0.8 s for a while, and say when one moves. */
function watch(id: PermissionId): void {
  watched.set(id, permissionState(id));
  watchUntil = Date.now() + WATCH_FOR_MS;
  if (watchTimer !== null) return;
  watchTimer = setInterval(() => {
    if (Date.now() > watchUntil && !guideIsOpen()) {
      if (watchTimer !== null) clearInterval(watchTimer);
      watchTimer = null;
      watched.clear();
      return;
    }
    for (const [wid, before] of watched) {
      const now = permissionState(wid);
      if (now === before) continue;
      watched.set(wid, now);
      const step = stepOf(wid);
      log.info('permission changed', { id: wid, from: before, to: now, step });
      emitChanged(wid, now, step);
      updateGuide(wid, { state: now, step });
      if (step === 'done') setTimeout(() => closeGuide(wid), 2400);
    }
  }, WATCH_MS);
  watchTimer.unref?.();
}

function emitChanged(id: PermissionId, state: PermissionState, step: FlowStep): void {
  const win = getWindow();
  if (win !== null && !win.isDestroyed()) {
    events.send(win.webContents, 'permissions:changed', { id, state, step });
  }
  for (const fn of listeners) fn(id, state);
}

const listeners = new Set<(id: PermissionId, state: PermissionState) => void>();

// ── acting ──────────────────────────────────────────────────────────────────

/** Raise macOS's own dialog for a permission. Resolves once it has been asked. */
async function raiseDialog(id: PermissionId, appName?: string): Promise<void> {
  markAsked(id, true);
  switch (id) {
    case 'accessibility':
      // The dialog with "Open System Settings", and Bobble put in the list.
      systemPreferences.isTrustedAccessibilityClient(true);
      return;
    case 'screen-recording':
      // Asking for a source is the request: macOS shows its dialog the first
      // time, and puts Bobble in the Screen Recording list.
      await desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
        .catch(() => undefined);
      return;
    case 'microphone':
      await systemPreferences.askForMediaAccess('microphone').catch(() => false);
      return;
    case 'automation': {
      if (appName === undefined) return;
      // One harmless event to the app is the request; macOS asks Allow / Don't Allow.
      const script = `tell application ${JSON.stringify(appName)} to get name`;
      await execFileAsync('osascript', ['-e', script], { timeout: 120_000 }).catch(() => undefined);
      return;
    }
    case 'full-disk-access':
      return;
  }
}

/** System Settings at the pane, with the guide beside it. */
async function openSettings(id: PermissionId): Promise<boolean> {
  watch(id);
  if (underProbe()) {
    log.info('permissions: open-settings skipped under a probe', { id });
    return true;
  }
  try {
    await shell.openExternal(PERMISSIONS[id].settingsUrl);
  } catch (error) {
    log.warn('could not open System Settings', { id, error: String(error) });
    return false;
  }
  openGuide(
    id,
    statusOf(id).state,
    {
      revealApp: () => shell.showItemInFolder(appBundlePath()),
      reset: () => void resetPermission(id),
      restart: () => restartBobble(),
      guide: () => toggleGuiding(id),
    },
    paneLabel(id),
    stepOf(id),
  );
  return true;
}

/** The person said yes. */
export async function startPermission(
  id: PermissionId,
  appName?: string,
): Promise<{ step: FlowStep; state: PermissionState }> {
  declinedAt.delete(id);
  const before = permissionState(id);
  if (before === 'granted' && id !== 'automation') {
    const step = stepOf(id);
    return { step, state: before };
  }
  if (underProbe()) {
    log.info('permissions: start skipped under a probe', { id });
    watch(id);
    return { step: 'macos-dialog', state: before };
  }
  const move = firstMove(id, before, readAsked()[id] !== undefined);
  watch(id);
  if (move === 'dialog') {
    await raiseDialog(id, appName);
    const after = permissionState(id);
    if (after === 'granted') {
      const step = stepOf(id);
      emitChanged(id, after, step);
      return { step, state: after };
    }
    /*
     * Accessibility's dialog only points at System Settings, and an Allow
     * dialog that came back without a grant was answered no or spent. Either
     * way the switch is in System Settings now: open it with the guide, so the
     * person is never left looking for it.
     */
    if (id === 'accessibility' || id === 'screen-recording') {
      // Give macOS's dialog its moment first; the guide opens beside Settings.
      setTimeout(
        () => {
          if (permissionState(id) !== 'granted') void openSettings(id);
        },
        id === 'accessibility' ? 1200 : 600,
      );
      return { step: 'macos-dialog', state: after };
    }
    await openSettings(id);
    return { step: 'settings', state: after };
  }
  await openSettings(id);
  return { step: 'settings', state: before };
}

function appBundlePath(): string {
  // …/Bobble.app/Contents/MacOS/Bobble → …/Bobble.app
  const exe = app.getPath('exe');
  const i = exe.indexOf('.app/');
  return i >= 0 ? exe.slice(0, i + 4) : exe;
}

function bundleId(): string {
  try {
    const plist = readFileSync(path.join(appBundlePath(), 'Contents', 'Info.plist'), 'utf8');
    const m = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
    if (m?.[1] !== undefined) return m[1];
  } catch {
    /* fall through */
  }
  return 'app.bobble.desktop';
}

/**
 * Forget Bobble's entry for a permission, so macOS asks again. The fix for a
 * grant made to an older copy of Bobble: it shows as on and does nothing.
 */
export async function resetPermission(id: PermissionId): Promise<{ ok: boolean; error?: string }> {
  const service = PERMISSIONS[id].tccService;
  if (service === null) return { ok: false, error: 'nothing to reset' };
  if (underProbe()) return { ok: true };
  try {
    await execFileAsync('/usr/bin/tccutil', ['reset', service, bundleId()], { timeout: 10_000 });
    markAsked(id, false);
    log.info('permission reset', { id, bundle: bundleId() });
    // Asked again at once, while the person is here to answer.
    void startPermission(id);
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    log.warn('permission reset failed', { id, error: msg });
    return {
      ok: false,
      error: 'macOS would not reset it. Remove Bobble from the list with −, then add it again.',
    };
  }
}

/** Guide me / Stop guiding: boxes over System Settings on the next click. */
export function toggleGuiding(id: PermissionId, on = !isGuiding(id)): void {
  if (!on) {
    stopGuiding();
    guideSay(id, null, false);
    return;
  }
  watch(id);
  startGuiding(
    id,
    () => permissionState(id) === 'granted',
    (plan, frame) => {
      guideSay(id, plan.say, true);
      if (frame !== undefined) placeGuideBeside(frame);
    },
  );
}

export function restartBobble(): void {
  stopGuiding();
  closeGuide();
  app.relaunch();
  app.quit();
}

// ── asking from main ────────────────────────────────────────────────────────

export type AskOutcome = 'granted' | 'declined' | 'restart' | 'pending';

const pending = new Map<string, (answer: 'yes' | 'no') => void>();

/**
 * Something the person asked for needs a permission. Puts Bobble's sheet up in
 * the main window and, on yes, waits up to `waitMs` for the grant.
 *
 *   granted  — it is on and in effect: go ahead.
 *   restart  — it is on, and counts once Bobble reopens (the sheet offers it).
 *   declined — the person said not now (held for a while: no nagging).
 *   pending  — no window to ask in, or no answer in time.
 */
export async function askPermission(
  id: PermissionId,
  opts: { context?: string; app?: string; waitMs?: number } = {},
): Promise<AskOutcome> {
  const now = statusOf(id);
  if (now.state === 'granted' && id !== 'automation') {
    return now.restartPending ? 'restart' : 'granted';
  }
  const no = declinedAt.get(id);
  if (no !== undefined && Date.now() - no < DECLINE_HOLD_MS) return 'declined';
  const win = getWindow();
  if (win === null || win.isDestroyed()) return 'pending';
  const requestId = randomUUID();
  const answer = await new Promise<'yes' | 'no' | 'timeout'>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      resolve('timeout');
    }, opts.waitMs ?? 180_000);
    timer.unref?.();
    pending.set(requestId, (a) => {
      clearTimeout(timer);
      pending.delete(requestId);
      resolve(a);
    });
    events.send(win.webContents, 'permissions:ask', {
      requestId,
      id,
      ...(opts.context !== undefined ? { context: opts.context } : {}),
      ...(opts.app !== undefined ? { app: opts.app } : {}),
    });
    // A window behind other apps still gets the sheet; the Dock says something waits.
    if (!win.isFocused()) app.dock?.bounce('informational');
  });
  if (answer === 'no') {
    declinedAt.set(id, Date.now());
    return 'declined';
  }
  if (answer === 'timeout') return 'pending';
  // Yes: the sheet has started the flow. Wait for the switch.
  return waitForGrant(id, opts.waitMs ?? 180_000);
}

function waitForGrant(id: PermissionId, waitMs: number): Promise<AskOutcome> {
  return new Promise((resolve) => {
    const done = (o: AskOutcome): void => {
      listeners.delete(on);
      clearTimeout(timer);
      resolve(o);
    };
    const on = (changed: PermissionId, state: PermissionState): void => {
      if (changed !== id || state !== 'granted') return;
      done(statusOf(id).restartPending ? 'restart' : 'granted');
    };
    listeners.add(on);
    const timer = setTimeout(() => done('pending'), waitMs);
    timer.unref?.();
    watch(id);
  });
}

/** Run `fn` when a permission changes. Returns the unsubscribe. */
export function onPermissionChange(
  fn: (id: PermissionId, state: PermissionState) => void,
): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ── IPC ─────────────────────────────────────────────────────────────────────

function allPanes(): Record<PermissionId, string> {
  const out = {} as Record<PermissionId, string>;
  for (const id of PERMISSION_IDS) out[id] = paneLabel(id);
  return out;
}

function allStates(): Record<PermissionId, PermissionStatus> {
  const out = {} as Record<PermissionId, PermissionStatus>;
  for (const id of PERMISSION_IDS) out[id] = statusOf(id);
  return out;
}

const handlers: IpcHandlers<PermissionsInvokeMap> = {
  'permissions:status': () => ({ mac: isMac, states: allStates(), panes: allPanes() }),
  'permissions:guide': async (req) => {
    if (underProbe()) return { ok: true };
    // I'm stuck: make sure System Settings and the panel are up, then point.
    if (!guideIsOpen(req.id)) await openSettings(req.id);
    toggleGuiding(req.id, req.on ?? true);
    return { ok: true };
  },
  'permissions:start': (req) => startPermission(req.id, req.app),
  'permissions:open-settings': async (req) => ({ ok: await openSettings(req.id) }),
  'permissions:reset': (req) => resetPermission(req.id),
  'permissions:restart': () => {
    if (underProbe()) return { ok: true };
    restartBobble();
    return { ok: true };
  },
  'permissions:answer': (req) => {
    const resolve = pending.get(req.requestId);
    if (resolve === undefined) return { ok: false };
    resolve(req.answer);
    return { ok: true };
  },
};

export function registerPermissionsIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
  opts: { getWindow: () => BrowserWindow | null },
): void {
  getWindow = opts.getWindow;
  for (const id of PERMISSION_IDS) atLaunch.set(id, permissionState(id));
  registerIpcHandlers<PermissionsInvokeMap>(ipcMain, handlers, { allowSender });
}
