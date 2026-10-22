/**
 * BLENDER IN ONE CLICK (the user, 2026-10-22: "one click stuffs maybe,
 * connectors and all").
 *
 * The real app, hidden. Blender's settings folder is a throwaway one
 * (BOBBLE_BLENDER_CONFIG_ROOT), so the click never writes into the person's own
 * Blender. On the Blender card:
 *
 *   1. before: "Not connected · one click…", a Connect Blender button;
 *   2. Connect: the bridge is in <root>/5.2/scripts/startup, the card says so;
 *   3. a real Blender, headless, started on that folder, picks the bridge up by
 *      itself and the card turns to "open and answering";
 *   4. Blender quits: "whenever it is open";
 *   5. Disconnect (the ··· menu): the file is gone, the card is back to 1.
 *
 * Step 3 is skipped when the person's own Blender is running (its port is theirs).
 *
 *   SHOT_DIR=… node tests/e2e/blender-connect-probe.mjs
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender';
const root = mkdtempSync(path.join(tmpdir(), 'blender-config-'));
mkdirSync(path.join(root, '5.2', 'config'), { recursive: true });
const bridgeFile = path.join(root, '5.2', 'scripts', 'startup', 'bobble_blender_bridge.py');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const theirsRunning = (() => {
  try {
    execFileSync('/usr/bin/pgrep', ['-x', 'Blender']);
    return true;
  } catch {
    return false;
  }
})();

const { page, check, shot, finish } = await launchApp('blender-connect', {
  env: { PI_E2E_NO_SERVER: '1', BOBBLE_BLENDER_CONFIG_ROOT: root },
});
const status = () =>
  page
    .textContent('[data-testid="connector-detail-status"]')
    .then((t) => (t ?? '').replace(/\s+/g, ' ').trim());
async function waitStatus(re, label, ms = 20_000) {
  const t0 = Date.now();
  let s = '';
  while (Date.now() - t0 < ms) {
    s = await status();
    if (re.test(s)) return s;
    await sleep(400);
  }
  check(false, `${label}: the card said "${s}"`);
  return s;
}
const both = async (name) => {
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(300);
    await shot(`${name}-${mode}`);
  }
};

let blender = null;
try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.click('[data-testid="nav-connectors"]');
  await page.waitForSelector('[data-testid="connectors-search"]', { timeout: 10_000 });
  await page.fill('[data-testid="connectors-search"]', 'Blender');
  await sleep(800);
  await page.click('[data-testid="connector-card-blender"]');
  await page.waitForSelector('[data-testid="connector-detail-status"]', { timeout: 10_000 });

  // 1. Before.
  const before = await waitStatus(/Not connected/, 'before');
  console.log('  before:', before);
  check(await page.isVisible('[data-testid="blender-connect"]'), 'no Connect Blender button');
  await both('1-before');

  // 2. Connect.
  await page.click('[data-testid="blender-connect"]');
  const after = await waitStatus(/^Connected/, 'after Connect');
  console.log('  after Connect:', after);
  check(existsSync(bridgeFile), 'the bridge was not written into the startup folder');
  check(!(await page.isVisible('[data-testid="blender-connect"]')), 'Connect is still offered');
  await both('2-connected');

  // 3. A real Blender on that folder picks it up by itself.
  if (theirsRunning) {
    console.log('  (the person’s Blender is running: step 3 skipped)');
  } else if (existsSync(BLENDER)) {
    blender = spawn(
      BLENDER,
      [
        '-b',
        '--python-expr',
        "import sys, time\nm = sys.modules.get('bobble_blender_bridge')\nend = time.time() + 60\nwhile m and time.time() < end:\n    time.sleep(m.pump() and 0.02)",
      ],
      { env: { ...process.env, BLENDER_USER_RESOURCES: path.join(root, '5.2') }, stdio: 'ignore' },
    );
    const open = await waitStatus(/open and answering/, 'with Blender open', 40_000);
    console.log('  Blender open:', open);
    await both('3-answering');
    blender.kill();
    blender = null;
    const closed = await waitStatus(/whenever it is open/, 'after Blender quit');
    console.log('  Blender closed:', closed);
  }

  // 5. Disconnect.
  await page.click('[data-testid="connector-detail-menu"]');
  await page.click('[data-testid="blender-disconnect"]');
  const gone = await waitStatus(/Not connected/, 'after Disconnect');
  console.log('  after Disconnect:', gone);
  check(!existsSync(bridgeFile), 'Disconnect left the bridge file');
  check(await page.isVisible('[data-testid="blender-connect"]'), 'Connect is not offered again');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  blender?.kill();
  await finish();
}
