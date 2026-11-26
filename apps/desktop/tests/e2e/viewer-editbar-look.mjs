/**
 * THE EDIT-IMAGE BAR, LOOKED AT (the user, 2026-11-23: make the edit-image input bar
 * look much nicer, it is "scarringly generic").
 *
 * Opens a generated picture (a candidate's name, so the bar runs the image model) and a
 * made one (a chart, so the bar asks the chat), and shoots the bar at the bottom of the
 * viewer: empty, typed, light and dark.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/viewer-editbar-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { launchApp, probeHome } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'viewer-editbar-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function png(w, h, paint) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const home = probeHome('viewer-editbar-look');
const dir = path.join(home, 'Bobble', 'generated', 'cliff');
mkdirSync(dir, { recursive: true });
const gen = path.join(dir, 'cand0_seed7.png');
const made = path.join(dir, 'units-chart.png');
writeFileSync(
  gen,
  png(1200, 800, (x, y) =>
    y < 430 - Math.sin(x / 90) * 40 ? [235 - y / 6, 170 - y / 8, 120 + y / 10] : [42, 48, 60],
  ),
);
writeFileSync(
  made,
  png(900, 600, (x, y) =>
    x % 150 < 90 && y > 600 - ((x * 3) % 500) ? [65, 82, 245] : [250, 250, 252],
  ),
);
const result = (id, file) => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  assistantId: 'a1',
  toolName: 'bash',
  text: `Generated 1 image on the canvas:\n  1. ${file} (seed 7)\nModel: Qwen-Image 2.1`,
  isError: false,
  timestamp: 11,
});
const messages = [
  { kind: 'user', id: 'u1', text: 'a basalt cliff at dusk', timestamp: 1 },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: 10,
    blocks: [
      {
        type: 'toolCall',
        id: 'g1',
        name: 'bash',
        arguments: { command: 'media generate image "a basalt cliff at dusk"' },
      },
    ],
  },
  result('g1', gen),
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 20,
    blocks: [{ type: 'text', text: 'Here is the cliff.' }],
  },
];

const { page, check, finish } = await launchApp('viewer-editbar-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const setMode = (m) =>
  page.evaluate((mode) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', mode);
  }, m);
const barShot = async (name) => {
  await sleep(450);
  const r = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="viewer-bar"]')?.getBoundingClientRect();
    return b ? { x: b.x - 40, y: b.y - 30, width: b.width + 80, height: b.height + 50 } : null;
  });
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-${name}.png`),
    ...(r ? { clip: r } : {}),
  });
};

try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await setMode('light');
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await sleep(1500);
  const open = async () => {
    const handle = await page.evaluateHandle(() => {
      const all = [
        ...document.querySelectorAll('[data-testid="chat-scroll"] img[src^="pd-file://"]'),
      ];
      return (
        all.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] ??
        null
      );
    });
    await handle.asElement()?.click();
    await page.waitForSelector('[data-testid="image-viewer"]', { timeout: 8000 });
    await sleep(1000);
  };
  await open();
  await page.screenshot({ path: path.join(OUT, `${LABEL}-1-viewer.png`) });
  await barShot('2-bar-empty-light');
  await setMode('dark');
  await barShot('3-bar-empty-dark');
  await setMode('light');
  await page.click('[data-testid="viewer-edit-input"]');
  await page.keyboard.type('Make the sky stormier and add rain');
  await barShot('4-bar-typed-light');
  await setMode('dark');
  await barShot('5-bar-typed-dark');
  await setMode('light');
  const facts = await page.evaluate(() => ({
    input: document.querySelector('[data-testid="viewer-edit-input"]')?.getAttribute('placeholder'),
    run:
      document.querySelector('[data-testid="viewer-edit-run"]')?.getAttribute('aria-label') ??
      document.querySelector('[data-testid="viewer-edit-run"]')?.textContent,
  }));
  console.log('bar', JSON.stringify(facts));
  check(facts.input !== null && facts.input !== undefined, 'the edit bar is there');
  await page.keyboard.press('Escape');
  await sleep(500);

  // A made picture: the bar asks the chat.
  await page.evaluate(
    ({ m, made }) =>
      window.__pi_store().setState({
        messages: [
          ...m.slice(0, 2),
          {
            ...m[2],
            text: `Generated 1 image on the canvas:\n  1. ${made}\nModel: chart`,
          },
          m[3],
        ],
      }),
    { m: messages, made },
  );
  await sleep(1200);
  await open();
  await barShot('6-ask-light');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
