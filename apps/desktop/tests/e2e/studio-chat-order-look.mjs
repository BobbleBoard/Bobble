/**
 * WORKSPACE RESULTS IN CHAT ORDER (D44, the user via the harness session,
 * 2026-11-27): "A paper lantern…" finished first, then "A neon shop sign…" was
 * drafting — and its "Drafting…" card sat ABOVE the finished lantern, which read
 * as "second image done while first still going?". Wanted: oldest at the top,
 * the job at work last by the composer, the view following the newest, in all
 * three workspaces.
 *
 * No model: two finished runs are put in the store as the jobs store would, then
 * a third is set drafting. Pictures are the probe's own earlier screenshots.
 *
 *   TAG=before|after OUT=… node tests/e2e/studio-chat-order-look.mjs
 */
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd44-studio-order'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG !== 'before';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = mkdtempSync(path.join(tmpdir(), 'pd-home-studio-order-'));
mkdirSync(path.join(home, '.pi', 'agent', 'sessions', 'proj'), { recursive: true });
const media = path.join(home, 'Bobble', 'generated');
mkdirSync(media, { recursive: true });
const SHOTS = path.join(
  REPO_ROOT,
  'deliverables',
  'session-2026-11-25',
  'd43-background-tasks',
  'v2',
);
const lantern = path.join(media, 'lantern.png');
const neon = path.join(media, 'neon.png');
copyFileSync(path.join(SHOTS, '5-dark.png'), lantern);
copyFileSync(path.join(SHOTS, 'c-panel.png'), neon);

const { page, check, finish } = await launchApp('studio-chat-order-look', {
  env: { HOME: home },
  args: ['--', '--piE2E=1'],
});
const cdp = await page.context().newCDPSession(page);
const png = async (name) => {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};

/** The column's order, top to bottom, and whether the view sits at its foot. */
const readColumn = () =>
  page.evaluate(() => {
    const results = document.querySelector('[data-testid="studio-results"]');
    const scroller = results?.parentElement;
    const order = [...(results?.querySelectorAll(':scope > .pd-studio-run') ?? [])].map((s) =>
      s.getAttribute('data-testid') === 'studio-job'
        ? 'JOB'
        : (s.querySelector('[data-testid="studio-run-prompt"]')?.textContent ?? '?').slice(0, 24),
    );
    return {
      order,
      atFoot:
        scroller === null || scroller === undefined
          ? null
          : scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 4,
      scrolls:
        scroller === null || scroller === undefined
          ? null
          : scroller.scrollHeight > scroller.clientHeight + 4,
    };
  });

async function room(modality, items) {
  if ((await page.$(`[data-testid="modality-${modality}"]`)) === null)
    await page.click('text=Modalities');
  await page.click(`[data-testid="modality-${modality}"]`);
  await page.waitForSelector('.pd-studio', { timeout: 15_000 });
  await page.waitForFunction(() => typeof window.__studio_runs === 'function', undefined, {
    timeout: 20_000,
  });
  await page.evaluate(
    ([m, list]) => {
      const runs = window.__studio_runs().getState();
      runs.clear(m);
      const t = Date.now();
      runs.add(m, {
        prompt: 'A paper lantern glowing over a dark pond',
        at: t - 120_000,
        seed: 11,
        model: 'qwen-image-2.1',
        items: [{ path: list[0], name: 'lantern', kind: m === 'image' ? 'image' : m }],
      });
      runs.add(m, {
        prompt: 'A neon shop sign that reads BOBBLE',
        at: t - 60_000,
        seed: 12,
        model: 'qwen-image-2.1',
        items: [{ path: list[1], name: 'neon', kind: m === 'image' ? 'image' : m }],
      });
      window.__studio_jobs().setState((s) => ({
        slots: {
          ...s.slots,
          [m]: {
            busy: true,
            error: null,
            job: {
              prompt: 'A lighthouse in fog, seen from the beach',
              startedAt: t - 9_000,
              cancellable: false,
              note: 'Drafting…',
            },
          },
        },
      }));
    },
    [modality, items],
  );
  await sleep(1200);
}

try {
  await page.setViewportSize({ width: 1240, height: 860 });
  await page.waitForSelector('.pd-composer-editor', { timeout: 20_000 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });

  await room('image', [lantern, neon]);
  await page.mouse.move(5, 5);
  await png('1-image');
  const image = await readColumn();
  console.log('image', JSON.stringify(image));

  await room('video', [lantern, neon]);
  const video = await readColumn();
  await png('2-video');
  console.log('video', JSON.stringify(video));

  await room('audio', [lantern, neon]);
  const audio = await readColumn();
  await png('3-audio');
  console.log('audio', JSON.stringify(audio));

  if (AFTER) {
    for (const [name, col] of [
      ['image', image],
      ['video', video],
      ['audio', audio],
    ]) {
      check(
        col.order.length === 3 &&
          col.order[0].startsWith('A paper lantern') &&
          col.order[1].startsWith('A neon shop sign') &&
          col.order[2] === 'JOB',
        `${name}: oldest at the top, the job last by the composer (${col.order.join(' → ')})`,
      );
      check(col.atFoot === true, `${name}: the view sits at the newest (${JSON.stringify(col)})`);
    }
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await png('failure').catch(() => undefined);
} finally {
  await finish();
}
