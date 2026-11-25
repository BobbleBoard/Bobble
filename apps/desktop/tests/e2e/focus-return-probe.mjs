/**
 * COMING BACK TO THE APP, ON THE PERSON'S OWN CHATS.
 *
 * The user (2026-11-23): "significant lag/ performance issues in the app
 * unresponsiveness and such specifically noticed after swapping back between
 * different apps", and earlier "leaving and going back to lag in the sliding squares
 * animation" and "a few complete app freezes".
 *
 * Their chat history and settings, COPIED into a throwaway home (the originals are
 * only read). Opens their heaviest recent chats one after another and, on each, leaves
 * the window and comes back (blur → visibility hidden → visible → focus), recording
 * for the few seconds after each return:
 *   window   long tasks (>50 ms) and a 50 ms timer's lateness
 *   main     a 50 ms timer's lateness in the main process
 *   ipc      the round trip of `app:get-info`
 * No model runs (headless, the standing rule).
 *
 *   SOURCE_HOME=~ CHATS=6 OUT=… node tests/e2e/focus-return-probe.mjs
 */
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'focus-return');
const SOURCE = process.env.SOURCE_HOME ?? homedir();
const CHATS = Number(process.env.CHATS ?? 6);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('focus-return');
for (const rel of [
  '.pi/agent/sessions',
  '.bobble/settings.json',
  '.bobble/chat-workspaces.json',
  '.bobble/projects.json',
  '.bobble/onboarding.json',
  '.bobble/deleted-sessions.json',
]) {
  const from = path.join(SOURCE, rel);
  if (existsSync(from)) {
    mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
    cpSync(from, path.join(home, rel), { recursive: true });
  }
}
// The biggest recent chats: the heavy ones are where a stall would show.
const sessionsDir = path.join(home, '.pi', 'agent', 'sessions');
const files = readdirSync(sessionsDir, { recursive: true })
  .map((f) => path.join(sessionsDir, String(f)))
  .filter((f) => f.endsWith('.jsonl'))
  .map((f) => ({ f, st: statSync(f) }))
  .filter(({ st }) => Date.now() - st.mtimeMs < 7 * 86_400_000)
  .sort((a, b) => b.st.size - a.st.size)
  .slice(0, CHATS);

const { app, page, check, finish } = await launchApp('focus-return', {
  realCache: true,
  env: { HOME: home, PI_BIN: undefined, PI_E2E_NO_SERVER: '1' },
  waitFor: '.pd-composer-editor',
  timeout: 120_000,
});
await page.setViewportSize({ width: 1440, height: 900 });

await app.evaluate(() => {
  const g = globalThis;
  g.__lag = [];
  let last = Date.now();
  g.__lagTimer = setInterval(() => {
    const now = Date.now();
    g.__lag.push([now, now - last - 50]);
    last = now;
  }, 50);
});
await page.evaluate(() => {
  const w = window;
  w.__long = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      w.__long.push([Math.round(performance.timeOrigin + e.startTime), Math.round(e.duration)]);
  }).observe({ type: 'longtask', buffered: true });
  w.__rlag = [];
  let last = Date.now();
  setInterval(() => {
    const now = Date.now();
    w.__rlag.push([now, now - last - 50]);
    last = now;
  }, 50);
  w.__ipc = [];
  setInterval(() => {
    const t = Date.now();
    w.piDesktop
      ?.invoke('app:get-info')
      .then(() => w.__ipc.push([t, Date.now() - t]))
      .catch(() => w.__ipc.push([t, -1]));
  }, 100);
});

/** Leave the app and come back, the way macOS tells the window. */
async function leaveAndReturn() {
  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) w.emit('blur');
  });
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('blur'));
  });
  await sleep(4000);
  const back = Date.now();
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.emit('focus');
      w.emit('show');
    }
  });
  await sleep(3000);
  return back;
}

const rows = [];
for (const { f, st } of files) {
  const opened = Date.now();
  await page.evaluate((p) => window.__pi_switch_session?.(p), f);
  await sleep(2500);
  const back = await leaveAndReturn();
  const { long, rlag, ipc } = await page.evaluate(() => ({
    long: window.__long.splice(0),
    rlag: window.__rlag.splice(0),
    ipc: window.__ipc.splice(0),
  }));
  const main = await app.evaluate(() => globalThis.__lag.splice(0));
  const after = (r) => r.filter(([t]) => t >= back);
  const open = (r) => r.filter(([t]) => t >= opened && t < back);
  const worst = (r) => Math.max(0, ...r.map(([, d]) => d));
  const total = (r) => r.reduce((s, [, d]) => s + Math.max(0, d), 0);
  const row = {
    chat: path.basename(f).slice(0, 34),
    kb: Math.round(st.size / 1024),
    openLongMs: total(open(long)),
    openWorstMs: worst(open(long)),
    backLongMs: total(after(long)),
    backWorstMs: worst(after(long)),
    backTimerWorst: worst(after(rlag)),
    backMainWorst: worst(after(main)),
    backIpcWorst: worst(after(ipc)),
  };
  rows.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync(path.join(OUT, 'focus-return.json'), JSON.stringify(rows, null, 2));
check(rows.length > 0, 'opened the heavy chats');
await finish();
