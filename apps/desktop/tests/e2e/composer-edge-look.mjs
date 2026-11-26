/**
 * THE COMPOSER'S EDGE IN LIGHT MODE, LOOKED AT AND MEASURED (D24, the user 2026-11-26:
 * "more clear border of the composer on light mode"). The card at rest and while
 * typing; the edge pixel on its left side read against the face inside it and the page
 * outside it. Dark is shot too, to show it did not move.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/composer-edge-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'composer-edge-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('composer-edge-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

/** The card's left edge at mid height: the edge pixel, one inside, one outside. */
async function edge(name) {
  const box = await page.locator('.pd-composer').first().boundingBox();
  if (box === null) throw new Error('no composer');
  const y = Math.round(box.y + box.height / 2);
  const x = Math.round(box.x);
  const shot = await page.screenshot({ clip: { x: x - 4, y: y - 1, width: 9, height: 3 } });
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-${name}.png`),
    clip: { x: box.x - 30, y: box.y - 30, width: box.width + 60, height: box.height + 80 },
  });
  return { shot, box };
}

try {
  await page.setViewportSize({ width: 1200, height: 800 });
  const results = {};
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => {
      document.documentElement.setAttribute('data-flavor', 'bobble');
      document.documentElement.setAttribute('data-mode', m);
    }, mode);
    await page.mouse.click(5, 400);
    await sleep(400);
    results[`${mode}-rest`] = await edge(`${mode}-rest`);
    await page.click('[data-testid="composer-input"]');
    await sleep(400);
    results[`${mode}-typing`] = await edge(`${mode}-typing`);
  }
  // Read the 9-pixel strips in the page (a canvas decodes the PNGs).
  const strips = await page.evaluate(
    async (bufs) => {
      const out = {};
      for (const [k, b64] of Object.entries(bufs)) {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const row = Math.floor(img.height / 2);
        const px = [];
        for (let i = 0; i < img.width; i++) {
          const d = g.getImageData(i, row, 1, 1).data;
          px.push(Math.round((d[0] + d[1] + d[2]) / 3));
        }
        out[k] = px;
      }
      return out;
    },
    Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.shot.toString('base64')])),
  );
  for (const [k, px] of Object.entries(strips)) {
    console.log(k, 'grey levels across the left edge (outside → inside):', px.join(' '));
  }
  const light = strips['light-rest'];
  const darkest = Math.min(...light);
  const face = light[light.length - 1];
  console.log('light rest: edge', darkest, 'face', face, 'contrast', face - darkest);
  if (LABEL === 'after') {
    check(
      face - darkest >= 25,
      `the light edge stands ${face - darkest} levels off the face (≥ 25)`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
