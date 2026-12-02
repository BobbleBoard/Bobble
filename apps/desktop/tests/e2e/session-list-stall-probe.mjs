/**
 * WHAT A BIG CHAT HISTORY COSTS MAIN (the d57 freeze report, items 4 and 6).
 *
 * A copy of a real sessions folder (default: this Mac's own, hundreds of chats, the
 * largest tens of MB) in a throwaway home; the app launched as it opens (the sidebar
 * lists every chat), then a turn's worth of lines appended to the largest chat and
 * the listing asked for again (what every turn's start and end does), then that chat
 * read as opening it does. Main's stalls from 50 ms on are read back from the stall
 * log for each phase, with what main was doing.
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/session-list-stall-probe.mjs
 *   (SESSIONS=<a pi sessions folder> to use another)
 */
import {
  appendFileSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const SESSIONS = process.env.SESSIONS ?? path.join(homedir(), '.pi', 'agent', 'sessions');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('session-list-stall');
const into = path.join(home, '.pi', 'agent', 'sessions');
rmSync(into, { recursive: true, force: true });
cpSync(SESSIONS, into, { recursive: true });
const files = readdirSync(into, { recursive: true })
  .map((f) => path.join(into, String(f)))
  .filter((f) => f.endsWith('.jsonl'));
const largest = files.map((f) => [f, statSync(f).size]).sort((a, b) => b[1] - a[1])[0];
const STALLS = path.join(home, '.bobble', 'logs', 'stalls.jsonl');
const stallsSince = (at) =>
  (existsSync(STALLS) ? readFileSync(STALLS, 'utf8') : '')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l))
    .filter((s) => s.kind === 'main-stall' && Date.parse(s.t) >= at)
    .map((s) => ({
      ms: s.ms,
      work: (s.work ?? []).slice(0, 3).map((w) => `${w.what} ${w.blockMs}/${w.totalMs ?? '-'}ms`),
      ...(s.slowestHandler2s ? { slowest: s.slowestHandler2s } : {}),
    }));
const worst = (stalls) => Math.max(0, ...stalls.map((s) => s.ms));

const startedAt = Date.now();
const { page, check, finish } = await launchApp('session-list-stall', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1', BOBBLE_STALL_MS: '50' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
  timeout: 120_000,
});
const report = {
  chats: files.length,
  mb: Math.round(files.reduce((n, f) => n + statSync(f).size, 0) / 1e6),
  largestMb: +(largest[1] / 1e6).toFixed(1),
};
try {
  // Launch: the sidebar's own first listing, then settle.
  await sleep(10_000);
  report.launch = stallsSince(startedAt);

  // A turn in the largest chat: a question and a reply appended, then the listing a
  // turn's start and end each ask for.
  const turnAt = Date.now();
  appendFileSync(
    largest[0],
    `${JSON.stringify({ type: 'message', message: { role: 'user', content: 'one more question' } })}\n${JSON.stringify({ type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'an answer. '.repeat(200) }] } })}\n`,
  );
  report.relistMs = await page.evaluate(async () => {
    const t0 = performance.now();
    await window.piDesktop.invoke('fs:list-sessions', undefined);
    await window.piDesktop.invoke('fs:list-sessions', undefined);
    return Math.round(performance.now() - t0);
  });
  await sleep(1500);
  report.relist = stallsSince(turnAt);

  // Opening the largest chat reads its file.
  const readAt = Date.now();
  report.readMs = await page.evaluate(async (file) => {
    const t0 = performance.now();
    const r = await window.piDesktop.invoke('fs:read-session', { file });
    return { ms: Math.round(performance.now() - t0), chars: r.text?.length ?? 0 };
  }, largest[0]);
  await sleep(1500);
  report.read = stallsSince(readAt);

  console.log(JSON.stringify(report, null, 2));
  check(report.chats > 0, `${report.chats} chats, ${report.mb} MB, largest ${report.largestMb} MB`);
  check(
    true,
    `launch: ${report.launch.length} main stalls >=50 ms, worst ${worst(report.launch)} ms`,
  );
  check(
    true,
    `re-list after a turn: ${report.relist.length} stalls, worst ${worst(report.relist)} ms`,
  );
  check(true, `open the largest: ${report.read.length} stalls, worst ${worst(report.read)} ms`);
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
// The copy is the whole history: never left behind (the app may still be writing its log).
try {
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
} catch {
  /* the next run's tmp sweep */
}
