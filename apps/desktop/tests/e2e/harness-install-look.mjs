/**
 * THE ONE-CLICK INSTALL FOR CLAUDE CODE AND CODEX, LOOKED AT. Both are installed on
 * the machine this was built on, so the button had never been on screen.
 *
 * Main's `harness:detect` is made to answer as a Mac without them would (nothing
 * found), and `harness:install` is recorded and refused, so a click shows what it
 * does without installing anything. Settings → Harness is opened; shot:
 *   1-absent     — both agents not found, each with its Install button;
 *   2-installing — the click: the request main got, and the line under the row.
 * Light and dark for 1.
 *
 *   SHOT_DIR=… node tests/e2e/harness-install-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp, refuseIpc } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'harness-install-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { app, page, check, finish } = await launchApp('harness-install-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

try {
  await page.setViewportSize({ width: 1280, height: 860 });
  // A Mac with neither agent: detection finds nothing.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('harness:detect');
    ipcMain.handle('harness:detect', (_e, req) => ({
      found: (req?.probes ?? []).map((p) => ({ id: p.id, installed: false })),
    }));
  });
  const installs = await refuseIpc(app, ['harness:install']);
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.click('[data-testid="profile-button"]', { timeout: 5000 });
  await sleep(400);
  await page.click('[data-testid="open-settings"]', { timeout: 5000 });
  await sleep(800);
  await page.click('[data-testid="settings-nav-harness"]', { timeout: 5000 });
  await sleep(1200);
  const rows = await page.evaluate(() => ({
    claude:
      document.querySelector('[data-testid="harness-install-claude-code"]')?.textContent ?? null,
    codex: document.querySelector('[data-testid="harness-install-codex"]')?.textContent ?? null,
  }));
  console.log('install buttons', JSON.stringify(rows));
  check(rows.claude === 'Install' && rows.codex === 'Install', 'both agents offer Install');
  await page.evaluate(() =>
    document
      .querySelector('[data-testid="harness-install-claude-code"]')
      ?.scrollIntoView({ block: 'center' }),
  );
  await sleep(400);
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(400);
    await page.screenshot({ path: path.join(OUT, `1-absent-${mode}.png`) });
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
  await page.click('[data-testid="harness-install-claude-code"]');
  await sleep(1200);
  const calls = await installs.calls();
  const line = await page.evaluate(
    () =>
      document.querySelector('[data-testid="harness-install-error-claude-code"]')?.textContent ??
      null,
  );
  console.log('install request', JSON.stringify(calls), 'line', line);
  await page.screenshot({ path: path.join(OUT, '2-installing.png') });
  check(
    calls.length === 1 && calls[0]?.request?.npmPackage === '@anthropic-ai/claude-code',
    'the click asks main to install @anthropic-ai/claude-code',
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
