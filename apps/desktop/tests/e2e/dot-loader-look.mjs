/**
 * THE IMAGE LOADER'S DOT FIELD, LOOKED AT (D46, the user 2026-11-27): "more
 * simple, more dots, doing things with the sizing … be creative!", with a much
 * subtler edge fade and shadow and a ground of its own.
 *
 * No model: a job is put in the Image workspace's slot as the jobs store would,
 * and the card is shot every FRAME_MS for SECONDS, light then dark, then a
 * finished picture is handed to it and the reveal is shot as it sweeps.
 *
 *   OUT=… SECONDS=30 node tests/e2e/dot-loader-look.mjs
 */
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd46-dot-loader', 'frames');
mkdirSync(OUT, { recursive: true });
const SECONDS = Number(process.env.SECONDS ?? 30);
const FRAME_MS = Number(process.env.FRAME_MS ?? 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = mkdtempSync(path.join(tmpdir(), 'pd-home-dot-loader-'));
mkdirSync(path.join(home, '.pi', 'agent', 'sessions', 'proj'), { recursive: true });
const media = path.join(home, 'Bobble', 'generated');
mkdirSync(media, { recursive: true });
const picture = path.join(media, 'finished.png');
copyFileSync(
  path.join(
    REPO_ROOT,
    'deliverables',
    'session-2026-11-25',
    'd43-background-tasks',
    'v2',
    '5-dark.png',
  ),
  picture,
);

const { page, check, finish } = await launchApp('dot-loader-look', {
  env: { HOME: home },
  args: ['--', '--piE2E=1'],
});
const cdp = await page.context().newCDPSession(page);
const frameBox = () =>
  page.evaluate(() => {
    const el = document.querySelector('.pd-media-card--pending .pd-media-frame');
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x - 24, y: r.y - 24, width: r.width + 48, height: r.height + 48 };
  });
const shoot = async (name) => {
  const b = await frameBox();
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(b !== null ? { clip: { ...b, scale: 1 } } : {}),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};
const setJob = (job) =>
  page.evaluate((j) => {
    window.__studio_jobs().setState((s) => ({
      slots: { ...s.slots, image: { busy: j !== null, error: null, job: j } },
    }));
  }, job);

try {
  await page.setViewportSize({ width: 1240, height: 860 });
  await page.waitForSelector('.pd-composer-editor', { timeout: 20_000 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  if ((await page.$('[data-testid="modality-image"]')) === null)
    await page.click('text=Modalities');
  await page.click('[data-testid="modality-image"]');
  await page.waitForSelector('.pd-studio', { timeout: 15_000 });
  await page.waitForFunction(() => typeof window.__studio_jobs === 'function', undefined, {
    timeout: 20_000,
  });
  const job = {
    prompt: 'A lighthouse in fog, seen from the beach',
    startedAt: Date.now(),
    cancellable: false,
    size: '1024x768',
  };
  await setJob(job);
  await page.waitForSelector('[data-mode="dots"]', { timeout: 10_000 });
  await sleep(600);
  await page.mouse.move(5, 5);

  /*
   * VIDEO=<seconds>: a real-time recording of the card (CDP screencast, then
   * ffmpeg), for judging the motion — stills cannot show feel.
   */
  if (process.env.VIDEO !== undefined) {
    const secs = Number(process.env.VIDEO);
    const b = await frameBox();
    const frames = [];
    cdp.on('Page.screencastFrame', async (f) => {
      frames.push({ data: f.data, at: f.metadata.timestamp });
      await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
    await sleep(secs * 1000);
    await cdp.send('Page.stopScreencast');
    const dir = path.join(OUT, 'video');
    mkdirSync(dir, { recursive: true });
    const list = [];
    frames.forEach((f, i) => {
      const name = `v${String(i).padStart(5, '0')}.jpg`;
      writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'));
      const next = frames[i + 1]?.at ?? f.at + 1 / 30;
      list.push(`file '${name}'`, `duration ${Math.max(0.005, next - f.at).toFixed(4)}`);
    });
    writeFileSync(path.join(dir, 'list.txt'), `${list.join('\n')}\n`);
    const vp = page.viewportSize();
    writeFileSync(
      path.join(dir, 'meta.json'),
      JSON.stringify({ box: b, viewport: vp, frames: frames.length }),
    );
    console.log('video frames', frames.length, 'fps', (frames.length / secs).toFixed(1));
  }

  const moves = [];
  const half = Math.round((SECONDS * 1000) / FRAME_MS);
  for (let i = 0; i < half; i++) {
    if (i === Math.floor(half * 0.7)) {
      await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
    }
    const at = Date.now();
    await shoot(`f${String(i).padStart(3, '0')}`);
    moves.push(
      await page.evaluate(
        () => document.querySelector('[data-mode="dots"]')?.getAttribute('data-move') ?? '',
      ),
    );
    await sleep(Math.max(0, FRAME_MS - (Date.now() - at)));
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
  const look = await page.evaluate(() => {
    const host = document.querySelector('[data-mode="dots"]');
    const frame = document.querySelector('.pd-media-card--pending .pd-media-frame');
    const cs = frame === null ? null : getComputedStyle(frame);
    return {
      ink: host === null ? '' : getComputedStyle(host).getPropertyValue('--pd-bobble-ink').trim(),
      ground: cs?.backgroundColor ?? '',
      shadow: cs?.boxShadow ?? '',
      mask: host === null ? '' : getComputedStyle(host).maskImage,
    };
  });
  console.log('look', JSON.stringify(look));
  console.log('moves', [...new Set(moves)].join(' '));
  writeFileSync(path.join(OUT, 'moves.json'), JSON.stringify(moves));

  /* The handover: the picture arrives, the dots clear along the diagonal. */
  await setJob({ ...job, items: [{ path: picture, name: 'finished.png', kind: 'image' }] });
  for (let i = 0; i < 14; i++) {
    await shoot(`x${String(i).padStart(2, '0')}`);
    await sleep(90);
  }
  const distinct = new Set(moves.filter(Boolean));
  check(
    distinct.size >= 5,
    `the field plays several moves in ${SECONDS}s (${[...distinct].join(', ')})`,
  );
  check(
    look.ground !== '' && look.ground !== 'rgb(255, 255, 255)',
    `the ground is its own (${look.ground})`,
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
