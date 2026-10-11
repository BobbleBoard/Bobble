/**
 * THE COMPOSER'S BUTTONS, AS THEY LOOK — idle (send), answering (pause + stop)
 * and paused (resume + discard), light and dark. Headless.
 *
 * The user (2026-10-10): the pause and stop buttons "I love that you've made
 * unique but they're feeling out of place, 'bubble' feeling". This shoots the
 * composer's foot in each state, cropped, so a change to them can be judged
 * beside the rest of the composer it sits in.
 *
 * The busy and paused states are set on the store (no model runs).
 *
 *   SHOT_DIR=… node apps/desktop/tests/e2e/composer-buttons-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'composer-buttons');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('composer-buttons');
const { page, check, finish } = await launchApp('composer-buttons', {
  env: { PI_E2E_NO_SERVER: '1', HOME: home },
  waitFor: '[data-testid="composer-input"]',
});

async function shoot(name) {
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => {
      document.documentElement.setAttribute('data-flavor', 'bobble');
      document.documentElement.setAttribute('data-mode', m);
    }, mode);
    await sleep(250);
    const box = await page.evaluate(() => {
      const el = document.querySelector('.pd-composer');
      const r = el?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    });
    check(box !== null, `${name}: no composer on screen`);
    if (box === null) continue;
    const pad = 24;
    const clip = {
      x: Math.max(0, box.x - pad),
      y: Math.max(0, box.y - pad),
      width: box.width + pad * 2,
      height: box.height + pad * 2 + 40,
    };
    writeFileSync(path.join(OUT, `${name}-${mode}.png`), await page.screenshot({ clip }));
  }
}

try {
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type('Make me a landing page for a bakery');
  await sleep(200);
  await shoot('1-idle-send');

  await page.evaluate(() => window.__pi_store().setState({ promptInFlight: true }));
  await page.waitForSelector('[data-testid="composer-stop"]', { timeout: 5000 });
  await sleep(200);
  await shoot('2-busy-pause-stop');
  const busy = await page.evaluate(() => {
    const read = (id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (el === null) return null;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        bg: s.backgroundColor,
        radius: s.borderRadius,
        shadow: s.boxShadow,
      };
    };
    return {
      pause: read('composer-pause'),
      stop: read('composer-stop'),
      send: read('composer-mic'),
    };
  });
  console.log(JSON.stringify(busy, null, 2));

  await page.evaluate(() =>
    window.__pi_store().setState({
      promptInFlight: false,
      pausedChat: { file: 'x', at: Date.now(), text: 'paused' },
    }),
  );
  await page
    .waitForSelector('[data-testid="composer-resume"]', { timeout: 5000 })
    .catch(() => undefined);
  await sleep(200);
  await shoot('3-paused-resume');
  await page.evaluate(() => window.__pi_store().setState({ pausedChat: null }));
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
console.log(`shots: ${OUT}`);
await finish();
