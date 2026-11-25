/**
 * A FREEZE LEAVES A RECORD (electron/diagnostics/stall-log.ts): stall main for
 * 900 ms and the window for 700 ms on purpose, and read both back from
 * `~/.bobble/logs/stalls.jsonl`, with the memory picture on each line.
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/stall-log-probe.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const home = probeHome('stall-log');
const { app, page, check, finish } = await launchApp('stall-log', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await sleep(1500);
  await app.evaluate(() => {
    const end = Date.now() + 900;
    while (Date.now() < end) {
      /* main busy on purpose */
    }
  });
  // From a task of the page's own (a long task run by the debugger is not reported).
  await page.evaluate(() => {
    setTimeout(() => {
      const end = Date.now() + 700;
      while (Date.now() < end) {
        /* the window busy on purpose */
      }
    }, 0);
  });
  await sleep(2000);
  const file = path.join(home, '.bobble', 'logs', 'stalls.jsonl');
  const lines = existsSync(file)
    ? readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
    : [];
  console.log(lines.map((l) => JSON.stringify(l)).join('\n'));
  const main = lines.find((l) => l.kind === 'main-stall');
  const win = lines.find((l) => l.kind === 'window-long-task');
  check(main !== undefined && main.ms >= 600, `main's stall is written down (${main?.ms} ms)`);
  check(
    win !== undefined && win.ms >= 600,
    `the window's long task is written down (${win?.ms} ms)`,
  );
  check(
    typeof main?.freeMb === 'number' && typeof main?.gpuMb === 'number',
    'with the memory picture',
  );
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
