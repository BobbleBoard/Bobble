/**
 * THE ACCOUNT BUTTON, CENTRED IN ITS BAND (the user, 2026-11-27, over the Storage
 * shots: "center bottom left button vertically").
 *
 * The sidebar's bottom-left account row sits under a hairline. Read: where the
 * line is, the account button's box and the sidebar's bottom edge, so the space
 * over the button (line to button top) and under it (button bottom to the
 * sidebar's edge) can be compared. Shots at 2x: the sidebar's foot, and the same
 * with the pointer on the button so its hover wash shows the box.
 *
 *   TAG=before|after OUT=… node tests/e2e/sidebar-footer-center-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ??
    path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd42-sidebar-footer'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
const MODE = process.env.MODE ?? 'light';

const { page, check, finish } = await launchApp('sidebar-footer-center-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const png = async (name, clip) => {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(clip !== undefined ? { clip: { ...clip, scale: 2 } } : {}),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};

const read = () =>
  page.evaluate(() => {
    const row = document.querySelector('.pd-sidebar-footer-row');
    const btn = document.querySelector('[data-testid="profile-button"]');
    const side = row?.closest('.pd-sidebar') ?? row?.parentElement ?? null;
    if (row === null || btn === null || side === null) return null;
    const r = row.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const s = side.getBoundingClientRect();
    const line = r.top + Number.parseFloat(getComputedStyle(row, '::before').top);
    return {
      line,
      btnTop: b.top,
      btnBottom: b.bottom,
      sideBottom: s.bottom,
      sideLeft: s.left,
      sideWidth: s.width,
      over: Math.round((b.top - (line + 1)) * 10) / 10,
      under: Math.round((s.bottom - b.bottom) * 10) / 10,
    };
  });

try {
  await page.setViewportSize({ width: 1240, height: 860 });
  await page.evaluate((mode) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', mode);
  }, MODE);
  await page.waitForTimeout(800);
  await page.mouse.move(620, 400);
  const m = await read();
  console.log(JSON.stringify(m));
  writeFileSync(path.join(OUT, 'measure.json'), JSON.stringify(m, null, 2));
  if (m !== null) {
    const clip = {
      x: m.sideLeft,
      y: m.line - 40,
      width: m.sideWidth,
      height: m.sideBottom - m.line + 40,
    };
    await png('foot', clip);
    await page.hover('[data-testid="profile-button"]');
    await page.waitForTimeout(300);
    await png('foot-hover', clip);
  }
  await page.mouse.move(620, 400);
  await png('window');
  if (AFTER) {
    check(
      m !== null && Math.abs(m.over - m.under) <= 0.5,
      `the account button is centred between the line and the sidebar's foot (${m?.over}px over, ${m?.under}px under)`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
