/**
 * THE 2026-10-14 UI NOTES, LOOKED AT — headless.
 *
 * The user's three notes: an image card that drew the browser's broken-picture
 * glyph over a caption bar ("fox-under-oak.png  IMAGE · 9 B"); a left side
 * "devoid of color and clear borders/divides"; and an accent that reads pastel
 * where it does exist (a dark-mode Switch, on).
 *
 * Two chats are seeded through the app's own stores (no model):
 *
 *   A. the overview probe's chat — its picture lives in a /tmp folder the app
 *      does not serve, so pd-file:// answers 403 "forbidden" (9 bytes, the "9 B"
 *      in the user's screenshot). Never loadable: it must leave NO card.
 *   B. a real PNG under the throwaway home's ~/Bobble/generated, which the app
 *      does serve: the picture, loaded, with no caption bar under it.
 *
 * Shots (SHOT_DIR, PREFIX — run once per build, `before` then `after`):
 *   1-window-{light,dark}      the whole window, Overview open (its switches)
 *   2-sidebar-{light,dark}     the sidebar
 *   3-switch-dark              a Switch, on, in dark mode
 *   4-broken-image-{light,dark} chat A's thread
 *   5-real-image-{light,dark}   chat B's thread
 *
 * Build first (`pnpm exec vite build` in apps/desktop) — the app runs from dist.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'ui-notes-2026-10-14');
const PREFIX = process.env.PREFIX ?? 'after';
const EXPECT_FIXED = PREFIX !== 'before';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('ui-notes');

// A few chats in the rail, so it looks like a rail people use.
const sessionsDir = path.join(home, '.pi', 'agent', 'sessions', 'look');
mkdirSync(sessionsDir, { recursive: true });
let stamp = Date.now() - 30 * 3600_000;
const mkSession = (name, text, stepMs) => {
  stamp += stepMs;
  const l = (o) => JSON.stringify(o);
  const cwd = path.join(home, '.pi/desktop/sandbox', `conv-${name}`);
  writeFileSync(
    path.join(sessionsDir, `${name}.jsonl`),
    [
      l({
        type: 'session',
        version: 3,
        id: `sess-${name}`,
        timestamp: new Date(stamp).toISOString(),
        cwd,
      }),
      l({
        type: 'message',
        id: 'u1',
        parentId: null,
        timestamp: new Date(stamp).toISOString(),
        message: { role: 'user', content: text, timestamp: stamp },
      }),
    ].join('\n'),
  );
};
mkSession('s1', 'Plan a launch checklist for the beta', 9 * 3600_000);
mkSession('s2', 'Summarise the quarterly numbers', 7 * 3600_000);
mkSession('s3', 'Draft a reply to the landlord', 5 * 3600_000);

/** A real RGB PNG: a dawn sky, a sun and two hills — it should read as a picture. */
function sunrisePng(w, h) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    row[0] = 0;
    for (let x = 0; x < w; x++) {
      const t = y / h;
      let r = 255 - 60 * t;
      let g = 196 - 70 * t;
      let b = 140 + 60 * t;
      const dx = x - w * 0.62;
      const dy = y - h * 0.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < h * 0.13) {
        r = 255;
        g = 236;
        b = 170;
      } else if (d < h * 0.3) {
        const k = 1 - (d - h * 0.13) / (h * 0.17);
        r += (255 - r) * k * 0.5;
        g += (220 - g) * k * 0.5;
        b += (160 - b) * k * 0.5;
      }
      const hill1 = h * (0.68 + 0.08 * Math.sin((x / w) * Math.PI * 1.3 + 0.4));
      const hill2 = h * (0.8 + 0.06 * Math.sin((x / w) * Math.PI * 2.1 + 2));
      if (y > hill2) {
        r = 46;
        g = 92;
        b = 70;
      } else if (y > hill1) {
        r = 84;
        g = 128;
        b = 96;
      }
      row[1 + x * 3] = Math.round(r);
      row[2 + x * 3] = Math.round(g);
      row[3 + x * 3] = Math.round(b);
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const genDir = path.join(home, 'Bobble', 'generated', 'probe');
mkdirSync(genDir, { recursive: true });
const sunrise = path.join(genDir, 'sunrise-over-hills.png');
writeFileSync(sunrise, sunrisePng(768, 512));

// Chat A: the overview probe's folder, outside every root the app serves.
const ws = mkdtempSync(path.join('/tmp', 'quarterly-report-'));
mkdirSync(path.join(ws, '.git'), { recursive: true });
writeFileSync(path.join(ws, '.git', 'HEAD'), 'ref: refs/heads/quarterly-report\n');
const fox = path.join(ws, 'fox-under-oak.png');
writeFileSync(
  fox,
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);
writeFileSync(path.join(ws, 'report.md'), '# Quarterly report\n\nRevenue grew in every region.\n');

let t = 100;
const turn = (id, blocks) => ({ kind: 'assistant', id, timestamp: ++t, blocks });
const result = (id, toolName, text) => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  toolName,
  text,
  isError: false,
  timestamp: ++t,
});
const chatA = [
  { kind: 'user', id: 'u1', text: 'Write up the quarterly report with a chart', timestamp: ++t },
  turn('a1', [
    { type: 'text', text: 'I will draft the report first.' },
    {
      type: 'toolCall',
      id: 'w1',
      name: 'write',
      arguments: { path: 'report.md', content: '# Quarterly report' },
    },
  ]),
  result('w1', 'write', 'Wrote report.md'),
  turn('a2', [
    {
      type: 'toolCall',
      id: 'g1',
      name: 'generate_image',
      arguments: { prompt: 'a fox under an oak' },
    },
  ]),
  result('g1', 'generate_image', `Generated 1 image:\n1. ${fox}`),
  turn('a3', [{ type: 'text', text: 'The report is in **report.md**, with a picture beside it.' }]),
];
const chatB = [
  { kind: 'user', id: 'u1', text: 'Make a picture of a sunrise over green hills', timestamp: ++t },
  turn('b1', [
    {
      type: 'toolCall',
      id: 'g2',
      name: 'generate_image',
      arguments: { prompt: 'a sunrise over green hills' },
    },
  ]),
  result('g2', 'generate_image', `Generated 1 image:\n1. ${sunrise}`),
  turn('b2', [{ type: 'text', text: 'Here is the sunrise, low and warm over two hills.' }]),
];

const { page, check, finish } = await launchApp('ui-notes', {
  args: ['--', '--piE2E=1'],
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  waitFor: '[data-testid="composer-input"]',
  timeout: 45_000,
});

async function setMode(mode) {
  await page.evaluate((m) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', m);
  }, mode);
  await sleep(300);
}

async function boxOf(selector, pad = 0) {
  return page.evaluate(
    ({ sel, pad }) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      if (!r) return null;
      return {
        x: Math.max(0, r.x - pad),
        y: Math.max(0, r.y - pad),
        width: r.width + pad * 2,
        height: r.height + pad * 2,
      };
    },
    { sel: selector, pad },
  );
}

async function shoot(name, selector, { modes = ['light', 'dark'], pad = 0, right = 0 } = {}) {
  for (const mode of modes) {
    await setMode(mode);
    const box = selector === undefined ? null : await boxOf(selector, pad);
    // `right`: a strip of what is beside it, so an edge between the two shows.
    const clip = box === null ? undefined : { ...box, width: box.width + right };
    writeFileSync(
      path.join(OUT, `${PREFIX}-${name}-${mode}.png`),
      await page.screenshot(clip ? { clip } : {}),
    );
  }
  await setMode('light');
}

const cardState = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="media-card"]')].map((c) => {
      const img = c.querySelector('img');
      const r = c.getBoundingClientRect();
      return {
        load: c.getAttribute('data-load'),
        presence: c.getAttribute('data-presence'),
        visible: r.width > 0 && r.height > 0 && getComputedStyle(c).display !== 'none',
        caption: c.querySelector('figcaption, .pd-media-caption') !== null,
        img: img === null ? null : { w: img.naturalWidth, opacity: getComputedStyle(img).opacity },
        text: c.innerText.replace(/\s+/g, ' ').trim(),
      };
    }),
  );

try {
  await page.waitForFunction(
    () =>
      typeof window.__pi_store === 'function' &&
      typeof window.__llm_store === 'function' &&
      typeof window.__pi_project === 'function',
    { timeout: 15_000 },
  );
  await setMode('light');
  await page.evaluate(() => {
    const llm = window.__llm_store();
    llm.setState({
      status: {
        ...llm.getState().status,
        phase: 'ready',
        serverRunning: true,
        downloadedModelIds: ['qwen3.8-27b'],
        model: {
          id: 'qwen3.8-27b',
          displayName: 'Qwen3.8 27B',
          quant: 'UD-Q3_K_XL',
          contextWindow: 12288,
        },
        profile: { engine: 'llamacpp', spec: 'none' },
        visionReady: true,
      },
    });
  });
  await page.evaluate((dir) => {
    window.__pi_project().setState({
      activeId: 'probe-project',
      activePath: dir,
      projectMissing: false,
      usingSandbox: false,
      fullAccess: false,
      loaded: true,
    });
  }, ws);
  const seed = (m) =>
    page.evaluate(
      ({ m, dir }) => {
        window.__pi_store().setState({
          messages: m,
          extensionStatus: {
            harness: JSON.stringify({ workspaceRoot: dir, contextPercent: 62, effort: 'medium' }),
          },
        });
      },
      { m, dir: ws },
    );

  // ── Chat A: the never-loadable picture ──────────────────────────────────
  await seed(chatA);
  // Long enough for the first load, the probe and one retry to settle.
  await sleep(3500);
  const closeCanvas = await page.$('[aria-label="Close canvas panel"]');
  if (closeCanvas !== null) await closeCanvas.click();
  await sleep(600);
  const a = await cardState();
  console.log('chat A cards', JSON.stringify(a));
  if (EXPECT_FIXED) {
    check(
      a.every((c) => !c.visible),
      `the never-loadable picture leaves no card (${JSON.stringify(a)})`,
    );
    // Visible text only: a folded chain keeps its steps mounted, unseen.
    const shown = await page.evaluate(() => {
      const hits = [];
      const walker = document.createTreeWalker(
        document.querySelector('.pd-main-surface') ?? document.body,
        NodeFilter.SHOW_TEXT,
      );
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!/fox-under-oak|·\s*9 B/.test(node.textContent ?? '')) continue;
        // The chain's own step line names the file it made; that is the record
        // of the work, folded away, not a card.
        if (node.parentElement?.closest('.pd-chain-step') != null) continue;
        const r = node.parentElement?.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0 && node.parentElement.checkVisibility()) {
          hits.push(node.parentElement.className);
        }
      }
      const broken = [...document.querySelectorAll('.pd-main-surface img')].filter(
        (img) => img.complete && img.naturalWidth === 0 && img.checkVisibility(),
      ).length;
      return { hits, broken };
    });
    console.log('broken file on screen', JSON.stringify(shown));
    check(shown.hits.length === 0, `no card or caption names the broken file (${shown.hits})`);
    check(shown.broken === 0, 'and no broken picture is drawn anywhere in the thread');
  }
  await shoot('4-broken-image', '.pd-main-surface');

  // The whole window, with the Overview open for its switches.
  await page.click('[data-testid="overview-toggle"]');
  await sleep(900);
  await shoot('1-window');
  await shoot('2-sidebar', '.pd-sidebar', { right: 48 });
  const switchRow = await page.evaluate(() => {
    const s = document.querySelector(
      '[data-testid="overview-panel"] .pd-switch[data-state="checked"]',
    );
    if (s === null) return null;
    s.closest('.pd-overview-row')?.setAttribute('data-probe-switch', 'true');
    return s.getAttribute('aria-label');
  });
  console.log('switch on', switchRow);
  if (switchRow !== null) {
    await shoot('3-switch', '[data-probe-switch="true"]', { modes: ['dark'], pad: 6 });
  }
  const switchColors = await page.evaluate(async () => {
    const out = {};
    for (const mode of ['light', 'dark']) {
      document.documentElement.setAttribute('data-mode', mode);
      await new Promise((r) => setTimeout(r, 150));
      const s = document.querySelector('.pd-switch[data-state="checked"]');
      const cs = getComputedStyle(document.documentElement);
      out[mode] = {
        track: s ? getComputedStyle(s).backgroundColor : null,
        accent: cs.getPropertyValue('--pd-accent-primary').trim(),
        onAccent: cs.getPropertyValue('--pd-text-on-accent').trim(),
      };
    }
    document.documentElement.setAttribute('data-mode', 'light');
    return out;
  });
  console.log('switch colours', JSON.stringify(switchColors));
  await page.click('[data-testid="overview-toggle"]');
  await sleep(700);

  // ── Chat B: a real picture ──────────────────────────────────────────────
  await seed(chatB);
  await sleep(2500);
  const b = await cardState();
  console.log('chat B cards', JSON.stringify(b));
  if (EXPECT_FIXED) {
    check(b.length === 1 && b[0].visible, 'the real picture has its card');
    check(b[0]?.img?.w === 768, `and it loaded (${b[0]?.img?.w})`);
    check(b[0]?.img?.opacity === '1', `fully shown (${b[0]?.img?.opacity})`);
    check(b[0]?.caption === false, 'with no caption bar under it');
  }
  await shoot('5-real-image', '.pd-main-surface');

  // ── Chat C: still being written, empty, not a picture ───────────────────
  // A picture whose bytes are still arriving is tried again and pops up once
  // whole; an empty file and a file of text named .png leave no card.
  if (EXPECT_FIXED) {
    const whole = sunrisePng(512, 320);
    const late = path.join(genDir, 'still-writing.png');
    const empty = path.join(genDir, 'empty.png');
    const notPicture = path.join(genDir, 'not-a-picture.png');
    // Not yet decodable: the signature and the start of a header. (Past the
    // header Chromium draws a partial PNG progressively, as it would any page.)
    writeFileSync(late, whole.subarray(0, 16));
    writeFileSync(empty, Buffer.alloc(0));
    writeFileSync(notPicture, 'this is not a picture at all\n');
    const chatC = [
      { kind: 'user', id: 'u1', text: 'Three more, please', timestamp: ++t },
      turn('c1', [
        { type: 'toolCall', id: 'g3', name: 'generate_image', arguments: { prompt: 'three' } },
      ]),
      result(
        'g3',
        'generate_image',
        `Generated 3 images:\n1. ${late}\n2. ${empty}\n3. ${notPicture}`,
      ),
    ];
    await seed(chatC);
    await sleep(400);
    const early = await cardState();
    console.log('chat C, while writing', JSON.stringify(early));
    check(
      early.every((c) => !c.visible),
      'nothing is drawn while the bytes are incomplete',
    );
    writeFileSync(late, whole);
    // The first retry is a second after the failure; then two more for the rest to settle.
    await sleep(3500);
    const settled = await cardState();
    console.log('chat C, settled', JSON.stringify(settled));
    check(
      settled.length === 1 && settled[0].visible && settled[0].img?.w === 512,
      'the picture that finished writing popped up; the empty and the non-picture left no card',
    );

    // ── Chat D: a sound that is there, a clip that is not ─────────────────
    // Neither has a picture to prove it, so main is asked first.
    const rate = 16000;
    const pcm = Buffer.alloc(rate * 2);
    for (let i = 0; i < rate; i++) {
      pcm.writeInt16LE(Math.round(Math.sin((i / rate) * Math.PI * 2 * 440) * 9000), i * 2);
    }
    const head = Buffer.alloc(44);
    head.write('RIFF', 0);
    head.writeUInt32LE(36 + pcm.length, 4);
    head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20);
    head.writeUInt16LE(1, 22);
    head.writeUInt32LE(rate, 24);
    head.writeUInt32LE(rate * 2, 28);
    head.writeUInt16LE(2, 32);
    head.writeUInt16LE(16, 34);
    head.write('data', 36);
    head.writeUInt32LE(pcm.length, 40);
    const tone = path.join(genDir, 'tone.wav');
    writeFileSync(tone, Buffer.concat([head, pcm]));
    const clip = path.join(genDir, 'never-made.mp4');
    await seed([
      { kind: 'user', id: 'u1', text: 'A tone and a clip', timestamp: ++t },
      turn('d1', [
        { type: 'toolCall', id: 'g4', name: 'generate_sfx', arguments: { prompt: 'a tone' } },
        { type: 'toolCall', id: 'g5', name: 'generate_video', arguments: { prompt: 'a clip' } },
      ]),
      result('g4', 'generate_sfx', `Generated 1 audio file:\n  1. ${tone} (seed 7)`),
      result('g5', 'generate_video', `Generated 1 video:\n  1. ${clip}`),
    ]);
    await sleep(2500);
    const d = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="media-card"]')].map((c) => ({
        kind: c.getAttribute('data-kind'),
        presence: c.getAttribute('data-presence'),
        visible: c.checkVisibility(),
      })),
    );
    console.log('chat D cards', JSON.stringify(d));
    check(
      d.length === 1 && d[0].kind === 'audio' && d[0].visible,
      'the sound has its card; the clip that was never made has none',
    );
    await shoot('6-sound-no-caption', '.pd-main-surface');
  }
} finally {
  await finish();
}
