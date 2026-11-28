/**
 * VIDEO AND 3D LOADERS, LOOKED AT (D47, the user 2026-11-27): "give video and 3d
 * their own things, themed … none of these should be generic at all".
 *
 * No model: a running `generate_video`, then a running `generate_3d`, is put in
 * the thread, and its pending card is shot every FRAME_MS for SECONDS (the last
 * third dark) and recorded in real time for VIDEO seconds.
 *
 *   OUT=… SECONDS=26 VIDEO=16 node tests/e2e/themed-loader-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd47-themed-loaders', 'app');
mkdirSync(OUT, { recursive: true });
const SECONDS = Number(process.env.SECONDS ?? 26);
const FRAME_MS = Number(process.env.FRAME_MS ?? 500);
const VIDEO = Number(process.env.VIDEO ?? 16);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('themed-loader');
const { page, check, finish } = await launchApp('themed-loader', {
  env: { HOME: home },
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const set = (patch) => page.evaluate((p) => window.__pi_store().setState(p), patch);
const box = () =>
  page.evaluate(() => {
    const el = document.querySelector('.pd-media-card--pending .pd-media-frame');
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x - 20, y: r.y - 20, width: r.width + 40, height: r.height + 40 };
  });
const shoot = async (file) => {
  const b = await box();
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(b !== null ? { clip: { ...b, scale: 1 } } : {}),
  });
  writeFileSync(file, Buffer.from(data, 'base64'));
};

async function record(dir, secs) {
  mkdirSync(dir, { recursive: true });
  const frames = [];
  const onFrame = async (f) => {
    frames.push({ data: f.data, at: f.metadata.timestamp });
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
  };
  cdp.on('Page.screencastFrame', onFrame);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
  await sleep(secs * 1000);
  await cdp.send('Page.stopScreencast');
  cdp.off('Page.screencastFrame', onFrame);
  const list = [];
  frames.forEach((f, i) => {
    const name = `v${String(i).padStart(5, '0')}.jpg`;
    writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'));
    const next = frames[i + 1]?.at ?? f.at + 1 / 30;
    list.push(`file '${name}'`, `duration ${Math.max(0.005, next - f.at).toFixed(4)}`);
  });
  writeFileSync(path.join(dir, 'list.txt'), `${list.join('\n')}\n`);
  writeFileSync(
    path.join(dir, 'meta.json'),
    JSON.stringify({ box: await box(), viewport: page.viewportSize(), frames: frames.length }),
  );
  return frames.length;
}

const report = {};
try {
  await page.setViewportSize({ width: 1240, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  for (const [name, tool, prompt] of [
    ['video', 'generate_video', 'a paper boat drifting down a rainy street'],
    ['3d', 'generate_3d', 'a small ceramic teapot'],
  ]) {
    const dir = path.join(OUT, name);
    mkdirSync(dir, { recursive: true });
    await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
    await set({
      session: { cwd: '/w' },
      agent: { isStreaming: true },
      messages: [
        { kind: 'user', id: `u-${name}`, text: `Make ${prompt}`, timestamp: 1 },
        {
          kind: 'assistant',
          id: `a-${name}`,
          blocks: [{ type: 'toolCall', id: `c-${name}`, name: tool, arguments: { prompt } }],
          timestamp: 2,
          isStreaming: true,
        },
      ],
      runningToolCalls: [`c-${name}`],
    });
    await page.waitForSelector('[data-testid="pending-media-card"] [data-mode="dots"]', {
      timeout: 10_000,
    });
    await sleep(500);
    await page.mouse.move(5, 5);
    const frames = await record(path.join(dir, 'video'), VIDEO);
    const moves = [];
    const n = Math.round((SECONDS * 1000) / FRAME_MS);
    for (let i = 0; i < n; i++) {
      if (i === Math.floor(n * 0.66)) {
        await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
      }
      const at = Date.now();
      await shoot(path.join(dir, `f${String(i).padStart(3, '0')}.png`));
      moves.push(
        await page.evaluate(
          () => document.querySelector('[data-mode="dots"]')?.getAttribute('data-move') ?? '',
        ),
      );
      await sleep(Math.max(0, FRAME_MS - (Date.now() - at)));
    }
    const theme = await page.evaluate(() => {
      const host = document.querySelector('[data-mode="dots"]');
      const card = document.querySelector('.pd-media-card--pending');
      return {
        kind: card?.getAttribute('data-kind') ?? '',
        variant: host?.getAttribute('data-variant') ?? '',
      };
    });
    writeFileSync(path.join(dir, 'moves.json'), JSON.stringify(moves));
    report[name] = { frames, moves: [...new Set(moves)], ...theme };
    console.log(name, JSON.stringify(report[name]));
    await set({ messages: [], runningToolCalls: [], agent: { isStreaming: false } });
    await sleep(600);
  }
  check(
    report.video?.moves.includes('leader') && report.video.moves.length >= 4,
    `video plays its own moves (${report.video?.moves.join(', ')})`,
  );
  check(
    report['3d']?.moves.includes('cube') && report['3d'].moves.length >= 4,
    `3D plays its own moves (${report['3d']?.moves.join(', ')})`,
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
