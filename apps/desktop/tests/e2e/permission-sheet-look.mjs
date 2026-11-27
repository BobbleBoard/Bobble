/**
 * THE PERMISSION SHEET, LOOKED AT — every phase, light and dark, plus
 * Settings › Permissions.
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/permission-sheet-look.mjs
 *
 * Hidden like every probe. Under a probe main never raises a macOS dialog or
 * opens System Settings (permissions-main.ts), so this drives the sheet's
 * phases through its store and checks what each one says:
 *   ask      — the question, the context, Yes and Not now lists, "Next:" naming
 *              what macOS will show, Continue / Not now;
 *   settings — waiting, the steps, "On, but still not working?";
 *   restart  — Restart Bobble / Later;
 *   Settings › Permissions — one row per permission with its state and button,
 *              states faked through PI_E2E_PERM_*.
 * Also: "Not now" on a sheet main asked for answers main ("permissions:answer").
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'permission-sheet');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('permission-sheet');
const { page, check, finish } = await launchApp('permission-sheet', {
  env: {
    PI_E2E_NO_SERVER: '1',
    HOME: home,
    PI_E2E_PERM_ACCESSIBILITY: 'denied',
    PI_E2E_PERM_SCREEN_RECORDING: 'granted',
    PI_E2E_PERM_MICROPHONE: 'not-asked',
    PI_E2E_PERM_FULL_DISK_ACCESS: 'denied',
  },
  waitFor: '[data-testid="composer-input"]',
});

async function shoot(name, selector) {
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => {
      document.documentElement.setAttribute('data-flavor', 'bobble');
      document.documentElement.setAttribute('data-mode', m);
    }, mode);
    await sleep(300);
    let clip;
    if (selector !== undefined) {
      const box = await page.evaluate((sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      }, selector);
      if (box !== null) {
        const pad = 24;
        clip = {
          x: Math.max(0, box.x - pad),
          y: Math.max(0, box.y - pad),
          width: box.width + pad * 2,
          height: box.height + pad * 2,
        };
      }
    }
    writeFileSync(
      path.join(OUT, `${name}-${mode}.png`),
      await page.screenshot(clip ? { clip } : {}),
    );
  }
}

const store = (fn, arg) =>
  page.evaluate(
    ([f, a]) => {
      const s = window.__perm_store().getState();
      // biome-ignore lint/security/noGlobalEval: probe-only, its own code
      return eval(`(${f})`)(s, a, window.__perm_store());
    },
    [fn.toString(), arg],
  );

const SHEET = '[data-testid="permission-sheet"]';

try {
  // 1. Asked by something the person did.
  await store((s, a) => s.open(a), { id: 'accessibility', context: 'click and type in Godot' });
  await page.waitForSelector(SHEET, { timeout: 6000 });
  const text = await page.textContent(SHEET);
  check(/Let Bobble click and type in other apps\?/.test(text ?? ''), 'the question');
  check(/You asked Bobble to click and type in Godot/.test(text ?? ''), 'why it comes up now');
  check((await page.$('[data-testid="permission-yes-list"] li')) !== null, 'what yes gives');
  check((await page.$('[data-testid="permission-no-list"] li')) !== null, 'what no stops');
  check(/would like to control this computer/.test(text ?? ''), 'what macOS shows next');
  check((await page.$('[data-testid="permission-continue"]')) !== null, 'Continue');
  check((await page.$('[data-testid="permission-not-now"]')) !== null, 'Not now');
  await shoot('1-ask-accessibility', SHEET);

  // 2. Screen Recording's wording.
  await store((s) => s.close());
  await store((s, a) => s.open(a), { id: 'screen-recording', context: 'look at Godot' });
  await page.waitForSelector(`${SHEET}[data-permission="screen-recording"]`, { timeout: 6000 });
  const sr = await page.textContent(SHEET);
  check(/only once/.test(sr ?? ''), 'Screen Recording says macOS asks only once');
  await shoot('2-ask-screen-recording', SHEET);

  // 3. Settings, with the guide (the guide itself is a separate window).
  await store((s) => s.setPhase('settings'));
  await page.waitForSelector(`${SHEET}[data-phase="settings"]`, { timeout: 4000 });
  const st = await page.textContent(SHEET);
  check(
    /System Settings is open at Screen & System Audio Recording/.test(st ?? ''),
    'settings phase says where',
  );
  check(/still not working/.test(st ?? ''), 'offers the reset for a stale grant');
  await shoot('3-settings', SHEET);

  // 4. Restart.
  await store((s) => s.setPhase('restart'));
  await page.waitForSelector(`${SHEET}[data-phase="restart"]`, { timeout: 4000 });
  check((await page.$('[data-testid="permission-restart"]')) !== null, 'Restart Bobble offered');
  await shoot('4-restart', SHEET);
  await store((s) => s.close());

  // 5. Full Disk Access (no macOS dialog at all).
  await store((s, a) => s.open(a), {
    id: 'full-disk-access',
    context: 'read your Messages history',
  });
  await page.waitForSelector(`${SHEET}[data-permission="full-disk-access"]`, { timeout: 6000 });
  check(
    /no dialog/.test((await page.textContent(SHEET)) ?? ''),
    'Full Disk Access says there is no macOS dialog',
  );
  await shoot('5-ask-full-disk', SHEET);
  await page.click('[data-testid="permission-not-now"]');
  await page.waitForSelector(SHEET, { state: 'detached', timeout: 4000 });
  check(true, 'Not now closes it');

  // 6. Settings › Permissions.
  await page.click('[data-testid="open-settings"], [aria-label="Settings"], .pd-rail-settings');
  await page.waitForSelector('[data-testid="settings-view"]', { timeout: 8000 });
  await page.click('[data-testid="settings-nav-permissions"]');
  await page.waitForSelector('[data-testid="settings-permissions"]', { timeout: 6000 });
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="permission-row-accessibility"]')
        ?.getAttribute('data-state') === 'denied',
    null,
    { timeout: 6000 },
  );
  const rows = await page.$$eval('[data-testid^="permission-row-"]', (els) =>
    els.map((e) => `${e.getAttribute('data-testid')}=${e.getAttribute('data-state')}`),
  );
  check(rows.length === 4, `four rows (${rows.join(', ')})`);
  check(
    (await page.$('[data-testid="permission-turn-on-accessibility"]')) !== null,
    'Turn on for an off one',
  );
  await shoot('6-settings-panel', '[data-testid="settings-view"]');
  await page.click('[data-testid="permission-turn-on-accessibility"]');
  await page.waitForSelector(`${SHEET}[data-permission="accessibility"]`, { timeout: 6000 });
  check(true, 'Turn on opens the sheet first, not macOS');
  await shoot('7-sheet-from-settings');
} finally {
  await finish();
}
