/**
 * HOW RESPONSIVE THE APP IS WHILE IT OPENS (the user, 2026-10-22: "opening the
 * app causes some initial unresponsiveness").
 *
 * A launch the way the user's goes: their chat history and settings (COPIED
 * into a throwaway home; the originals are only read), the real model library,
 * the real pi. For the first WINDOW_S seconds it records:
 *
 *   window   long tasks (PerformanceObserver, buffered from navigation) and a
 *            50 ms timer's lateness — the window's main thread, which is what a
 *            click waits on;
 *   main     a 50 ms timer's lateness in the main process — every IPC answer
 *            waits on it;
 *   ipc      the round trip of `app:get-info` every 100 ms from the window — a
 *            click that asks main for anything feels this.
 *
 * Writes timeline.json and prints the worst stretches.
 *
 *   SOURCE_HOME=~ WINDOW_S=25 OUT=… node tests/e2e/startup-responsiveness-probe.mjs
 */
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'startup-2026-10-22', 'probe');
const WINDOW_S = Number(process.env.WINDOW_S ?? 25);
const SOURCE = process.env.SOURCE_HOME ?? homedir();
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('startup-responsiveness');
// The user's history and settings, copied. Nothing is written back.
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

const tLaunch = Date.now();
const { app, page, check, finish } = await launchApp('startup-responsiveness', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    // PROFILE=<file> profiles main's first seconds (electron/startup-profile.ts).
    ...(process.env.PROFILE
      ? { PI_PROFILE_STARTUP: process.env.PROFILE, PI_PROFILE_MS: '6000' }
      : {}),
  },
  waitFor: null,
  timeout: 120_000,
});
const tWindow = Date.now();

// Main's own event loop, from as early as we can reach it.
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

// The window's: long tasks since navigation, a timer, and IPC round trips.
await page.evaluate(() => {
  const w = window;
  w.__long = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        w.__long.push([Math.round(performance.timeOrigin + e.startTime), Math.round(e.duration)]);
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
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

const marks = [];
const t0 = Date.now();
while (Date.now() - t0 < WINDOW_S * 1000) {
  const m = await page
    .evaluate(() => ({
      composer: document.querySelector('.pd-composer-editor') !== null,
      chats: document.querySelectorAll('[data-testid^="session-row"], .pd-sidebar-row').length,
      llm: window.__llm_store?.().getState().status.phase ?? null,
    }))
    .catch(() => null);
  marks.push([Date.now(), m]);
  await sleep(250);
}

const mainLag = await app.evaluate(() => {
  clearInterval(globalThis.__lagTimer);
  return globalThis.__lag;
});
const { long, rlag, ipc } = await page.evaluate(() => ({
  long: window.__long,
  rlag: window.__rlag,
  ipc: window.__ipc,
}));

const rel = (t) => ((t - tLaunch) / 1000).toFixed(1);
const worst = (rows, n = 8) => [...rows].sort((a, b) => b[1] - a[1]).slice(0, n);
const firstComposer = marks.find(([, m]) => m?.composer)?.[0];
console.log(
  `  window shown ${rel(tWindow)}s after launch; composer ${firstComposer ? `${rel(firstComposer)}s` : 'never'}`,
);
console.log(`  llm phases: ${[...new Set(marks.map(([, m]) => `${m?.llm}`))].join(' → ')}`);
const totalLong = long.reduce((s, [, d]) => s + d, 0);
console.log(
  `  window long tasks: ${long.length}, ${totalLong} ms in all; worst: ${worst(long)
    .map(([t, d]) => `${d}ms@${rel(t)}s`)
    .join(', ')}`,
);
console.log(
  `  window timer late: worst ${worst(rlag, 5)
    .map(([t, d]) => `${d}ms@${rel(t)}s`)
    .join(', ')}`,
);
console.log(
  `  main timer late: worst ${worst(mainLag, 8)
    .map(([t, d]) => `${d}ms@${rel(t)}s`)
    .join(', ')}`,
);
const slowIpc = ipc.filter(([, d]) => d > 100);
console.log(
  `  ipc round trips: ${ipc.length}, ${slowIpc.length} over 100 ms; worst ${worst(ipc, 6)
    .map(([t, d]) => `${d}ms@${rel(t)}s`)
    .join(', ')}`,
);
writeFileSync(
  path.join(OUT, 'timeline.json'),
  JSON.stringify({ tLaunch, tWindow, marks, long, rlag, mainLag, ipc }, null, 1),
);
check(firstComposer !== undefined, 'the composer never appeared');
await finish();
