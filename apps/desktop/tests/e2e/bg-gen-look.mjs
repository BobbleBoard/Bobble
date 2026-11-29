/**
 * D66, looked at (the user, 2026-11-29): "background tasks can't show first party
 * tools we have like 3d gen for example as generic terminal tools, you have to
 * handle them specially, eg. showing the latest and a % on progress if possible,
 * show models in 3d viewer (which should have right click drag pan by the way)
 * all in sequence as they're made".
 *
 * No model: a background job running `3d generate` is published as the harness
 * would, and the engine's runs (two models made, a third in progress at 42%) are
 * put in the store as main's events would. Checks the row (words, tile, %), the
 * unfolded row (stage, bar, the latest model in a viewer), the eye (every model in
 * order), and that a RIGHT-DRAG on a viewer pans it and opens no menu.
 *
 *   OUT=… node tests/e2e/bg-gen-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd66-bg-generation');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A one-mesh GLB: a box `sx × sy × sz`, one colour. Enough for a viewer to turn. */
function boxGlb(sx, sy, sz, rgb) {
  const x = sx / 2;
  const y = sy / 2;
  const z = sz / 2;
  const faces = [
    [
      [1, 0, 0],
      [
        [x, -y, -z],
        [x, y, -z],
        [x, y, z],
        [x, -y, z],
      ],
    ],
    [
      [-1, 0, 0],
      [
        [-x, -y, z],
        [-x, y, z],
        [-x, y, -z],
        [-x, -y, -z],
      ],
    ],
    [
      [0, 1, 0],
      [
        [-x, y, -z],
        [-x, y, z],
        [x, y, z],
        [x, y, -z],
      ],
    ],
    [
      [0, -1, 0],
      [
        [-x, -y, z],
        [-x, -y, -z],
        [x, -y, -z],
        [x, -y, z],
      ],
    ],
    [
      [0, 0, 1],
      [
        [-x, -y, z],
        [x, -y, z],
        [x, y, z],
        [-x, y, z],
      ],
    ],
    [
      [0, 0, -1],
      [
        [x, -y, -z],
        [-x, -y, -z],
        [-x, y, -z],
        [x, y, -z],
      ],
    ],
  ];
  const pos = [];
  const nor = [];
  const idx = [];
  faces.forEach(([n, quad], f) => {
    for (const v of quad) {
      pos.push(...v);
      nor.push(...n);
    }
    const b = f * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const posBuf = Buffer.from(new Float32Array(pos).buffer);
  const norBuf = Buffer.from(new Float32Array(nor).buffer);
  const idxBuf = Buffer.from(new Uint16Array(idx).buffer);
  const bin = Buffer.concat([posBuf, norBuf, idxBuf, Buffer.alloc((4 - (idxBuf.length % 4)) % 4)]);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], roughnessFactor: 0.7 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBuf.length },
      { buffer: 0, byteOffset: posBuf.length, byteLength: norBuf.length },
      { buffer: 0, byteOffset: posBuf.length + norBuf.length, byteLength: idxBuf.length },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: pos.length / 3,
        type: 'VEC3',
        min: [-x, -y, -z],
        max: [x, y, z],
      },
      { bufferView: 1, componentType: 5126, count: nor.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
  };
  let jsonBuf = Buffer.from(JSON.stringify(json));
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + bin.length, 8);
  const chunk = (buf, type) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(buf.length, 0);
    h.writeUInt32LE(type, 4);
    return Buffer.concat([h, buf]);
  };
  return Buffer.concat([header, chunk(jsonBuf, 0x4e4f534a), chunk(bin, 0x004e4942)]);
}

const home = probeHome('bg-gen-look');
const work = path.join(home, 'Bobble', 'tanks', 'workspace');
mkdirSync(work, { recursive: true });
const models = [
  ['tank.glb', boxGlb(1.6, 0.6, 1, [0.36, 0.45, 0.3])],
  ['jeep.glb', boxGlb(1.2, 0.7, 0.8, [0.55, 0.5, 0.35])],
  ['tower-geometry.glb', boxGlb(0.6, 1.8, 0.6, [0.7, 0.7, 0.72])],
].map(([name, buf]) => {
  const p = path.join(work, name);
  writeFileSync(p, buf);
  return p;
});

const { page, check, finish } = await launchApp('bg-gen-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const shoot = async (name, sel, pad = 8) => {
  const b = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, sel);
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(b === null
      ? {}
      : {
          clip: {
            x: Math.max(0, b.x - pad),
            y: Math.max(0, b.y - pad),
            width: b.width + pad * 2,
            height: b.height + pad * 2,
            scale: 2,
          },
        }),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
  return Buffer.from(data, 'base64');
};

try {
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.waitForFunction(
    () => typeof window.__pi_store === 'function' && typeof window.__bg_gen === 'function',
    undefined,
    { timeout: 20_000 },
  );
  const now = Date.now();
  // The mock pi settles its own session first; the runs belong to whatever chat that is.
  await sleep(1500);
  await page.evaluate(
    ({ now, models, work }) => {
      document.documentElement.setAttribute('data-mode', 'light');
      const s = window.__pi_store();
      const owner = s.getState().session?.sessionFile ?? null;
      s.setState({
        session: { ...(s.getState().session ?? {}), cwd: work },
        messages: [
          {
            kind: 'user',
            id: 'u1',
            text: 'Make the vehicles and buildings from the concept as 3D models',
            timestamp: now - 400_000,
          },
          {
            kind: 'assistant',
            id: 'a1',
            timestamp: now - 399_000,
            blocks: [{ type: 'text', text: 'Making them one at a time in the background.' }],
          },
        ],
      });
      /* The engine's runs, as main's events would leave them. */
      window.__bg_gen().setState({
        runs: {
          r1: {
            jobId: 'r1',
            engine: 'gen3d',
            what: '3d',
            owner,
            at: now - 290_000,
            prompt: 'a low-poly tank',
            percent: 100,
            artifacts: [{ path: models[0], kind: 'model', label: 'Textured model' }],
            status: 'done',
            endedAt: now - 200_000,
          },
          r2: {
            jobId: 'r2',
            engine: 'gen3d',
            what: '3d',
            owner,
            at: now - 195_000,
            prompt: 'a low-poly jeep',
            percent: 100,
            artifacts: [{ path: models[1], kind: 'model', label: 'Textured model' }],
            status: 'done',
            endedAt: now - 100_000,
          },
          r3: {
            jobId: 'r3',
            engine: 'gen3d',
            what: '3d',
            owner,
            at: now - 95_000,
            prompt: 'a low-poly watchtower',
            percent: 42,
            stage: 'Geometry done — texturing (step 12/30)…',
            artifacts: [{ path: models[2], kind: 'model', label: 'Untextured geometry' }],
            status: 'running',
          },
        },
      });
      /* The background job running them, as the harness publishes it. */
      s.setState({
        extensionStatus: {
          ...s.getState().extensionStatus,
          'harness-jobs': JSON.stringify({
            jobs: [
              {
                id: 4,
                callId: 'c4',
                state: 'running',
                reason: 'clock',
                command:
                  'for p in "a low-poly tank" "a low-poly jeep" "a low-poly watchtower"; do 3d generate --prompt="$p"; done',
                startedAt: now - 300_000,
                cwd: work,
                tail: `Generated 3D model saved at ${models[0]}\nGenerated 3D model saved at ${models[1]}\n`,
              },
            ],
          }),
        },
      });
    },
    { now, models, work },
  );
  // The rail opens itself only when the person asked it to follow work: open it, show the tab.
  await sleep(600);
  const shown = await page.evaluate(() => {
    const el = document.querySelector('.pd-canvas-tabs');
    return el !== null && el.getBoundingClientRect().width > 50;
  });
  if (!shown) {
    await page.evaluate(() => document.querySelector('[data-testid="canvas-toggle"]')?.click());
    await sleep(900);
  }
  await page.evaluate(() => {
    const c = window.__pi_canvas?.();
    const tab = c?.getState().tabs.find((t) => t.key === 'pi:subagents');
    if (tab !== undefined) c.focusTab(tab.id);
  });
  await page.waitForSelector('[data-testid="bg-task-job:4"]', { timeout: 10_000 });
  await sleep(800);
  const row = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="bg-task-job:4"]');
    return {
      kind: r?.getAttribute('data-kind'),
      title: r?.querySelector('.pd-bgt-title')?.textContent,
      code: r?.querySelector('.pd-bgt-title--code') !== null,
      pct: document.querySelector('[data-testid="bg-task-pct-job:4"]')?.textContent,
    };
  });
  console.log('row', JSON.stringify(row));
  check(
    row.kind === 'generation' && !row.code,
    `the job is a generation row, in words (${row.title})`,
  );
  check(row.pct === '42%', `the row carries the engine's percentage (${row.pct})`);
  await shoot('1-row', '[data-testid="bg-tasks"]');

  // Unfold: stage, bar, the latest model in a viewer.
  await page.click('[data-testid="bg-task-toggle-job:4"]');
  await page.waitForSelector('[data-testid="bg-task-preview-job:4"] canvas', { timeout: 10_000 });
  await sleep(1500);
  const detail = await page.evaluate(() => {
    const d = document.querySelector('[data-testid="bg-task-detail-job:4"]');
    return {
      stage: d?.querySelector('.pd-bgt-step')?.textContent ?? '',
      bar: d?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'),
      viewers: d?.querySelectorAll('canvas').length ?? 0,
      made: d?.textContent?.includes('2 made') ?? false,
    };
  });
  console.log('unfolded', JSON.stringify(detail));
  check(/texturing/.test(detail.stage) && detail.bar === '42', 'unfolded: stage and bar');
  check(detail.viewers === 1, 'unfolded: the latest model in a viewer');
  await shoot('2-unfolded', '[data-testid="bg-task-detail-job:4"]', 12);

  /* RIGHT-DRAG PANS the viewer, and no menu opens. */
  const canvasSel = '[data-testid="bg-task-preview-job:4"] canvas';
  const box = await page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r === undefined ? null : { x: r.x, y: r.y, w: r.width, h: r.height };
  }, canvasSel);
  const before = await shoot('3-viewer-before-pan', canvasSel, 0);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'right' });
  for (let i = 1; i <= 12; i++) await page.mouse.move(cx + i * 9, cy + i * 4);
  await page.mouse.up({ button: 'right' });
  await sleep(900);
  const after = await shoot('4-viewer-after-pan', canvasSel, 0);
  const menu = await page.evaluate(
    () => document.querySelector('[data-testid="media-menu"], [role="menu"]') !== null,
  );
  check(!before.equals(after), 'a right-drag moved the view');
  check(!menu, 'a right-drag opened no menu');

  // The eye: every model, in order, here.
  await page.click('[data-testid="bg-task-view-job:4"]');
  await page.waitForSelector('[data-testid="gen-task-view-job:4"]', { timeout: 10_000 });
  await sleep(2500);
  const seq = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="gen-task-view-job:4"] .pd-gen-task-name')].map(
      (n) => n.textContent,
    ),
  );
  console.log('sequence', JSON.stringify(seq));
  check(
    JSON.stringify(seq) === JSON.stringify(['tank.glb', 'jeep.glb', 'tower-geometry.glb']),
    `the eye shows every model in the order made (${seq.join(', ')})`,
  );
  await page.evaluate(() => {
    const v = document.querySelector('.pd-bgt-viewbody');
    if (v) v.scrollTop = 0;
  });
  await sleep(1200);
  await shoot('5-sequence-top', '[data-testid="bg-tasks"]');
  await page.evaluate(() => {
    const v = document.querySelector('.pd-bgt-viewbody');
    if (v) v.scrollTop = v.scrollHeight;
  });
  await sleep(1500);
  await shoot('6-sequence-latest', '[data-testid="bg-tasks"]');
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
  await sleep(600);
  await shoot('7-sequence-dark', '[data-testid="bg-tasks"]');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
