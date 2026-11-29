/**
 * D60, looked at (the user, 2026-11-29: "coordinate present is not working").
 * A diagram (or any card that shows inline) presented with `present` must OPEN
 * beside the chat — it only added a second card before. The `diagram` tool's
 * own show (no `open`) still stays inline.
 *
 *   node tests/e2e/present-open-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd60-present');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('present-open');
const { app, page, check, finish } = await launchApp('present-open', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80"><rect x="10" y="10" width="80" height="40" fill="#eee"/><text x="20" y="35">Order</text></svg>';
const send = (payload) =>
  app.evaluate(
    ({ BrowserWindow }, p) =>
      BrowserWindow.getAllWindows()[0]?.webContents.send('pi-desktop:event', {
        channel: 'present:show',
        payload: p,
      }),
    payload,
  );
/* The top bar's "Open canvas" slot marks itself hidden while the canvas is open. */
const canvasOpen = () =>
  page.evaluate(
    () => document.querySelector('[data-canvas-toggle-slot]')?.getAttribute('aria-hidden') === 'true',
  );

try {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });
  const file = path.join(home, 'flow.svg');
  writeFileSync(file, SVG);
  await page.evaluate(() =>
    window.__pi_store().setState({
      session: { cwd: '/w' },
      messages: [{ kind: 'user', id: 'u1', text: 'draw it', timestamp: Date.now() }],
    }),
  );

  // the tool's own show: inline, the canvas stays shut
  await send({ path: file, svg: { width: 200, height: 80, bytes: SVG.length, text: SVG } });
  await sleep(1200);
  const inlineOnly = await canvasOpen();
  console.log('inline show → canvas open:', inlineOnly);
  check(!inlineOnly, 'a card shown inline by its own tool does not open the canvas');

  // `present` on it: opens beside the chat
  await send({ path: file, open: true, svg: { width: 200, height: 80, bytes: SVG.length, text: SVG } });
  await sleep(1500);
  const opened = await canvasOpen();
  console.log('present (open) → canvas open:', opened);
  check(opened, 'present opens it beside the chat');
  const cdp = await page.context().newCDPSession(page);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(OUT, 'present-opens-canvas.png'), Buffer.from(data, 'base64'));
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
