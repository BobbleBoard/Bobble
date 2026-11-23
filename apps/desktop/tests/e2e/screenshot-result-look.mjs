/**
 * A SCREENSHOT A COMMAND RETURNED IS SHOWN, NOT JUST NAMED.
 *
 * The user (2026-11-22): "why is [screenshot attached below] sometimes written as opposed
 * to rendering the screenshot for the user and or model to see?" MEASURED in the Wordle
 * chat: every `browser snapshot --visual` run through bash carried its picture in the
 * result (the model saw it), but the chain drew a result's picture only for `read`.
 *
 * A turn with two such calls goes into the store; the chain must show both pictures, and
 * the lightbox must open on one called "Screenshot".
 *
 *   node scripts/with-lock.mjs probe -- node apps/desktop/tests/e2e/screenshot-result-look.mjs
 */
import { deflateSync } from 'node:zlib';
import { launchApp, probeHome } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A W×H RGB PNG painted by `paint(x, y) → [r, g, b]`. */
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

const uri = (buf) => `data:image/png;base64,${buf.toString('base64')}`;
// A page-like picture: a header band and five letter tiles.
const page1 = uri(
  png(1200, 760, (x, y) =>
    y < 90
      ? [245, 245, 245]
      : y > 300 && y < 380 && x > 330 && x < 870 && (x - 330) % 110 < 96
        ? [106, 170, 100]
        : [255, 255, 255],
  ),
);
const page2 = uri(
  png(1200, 760, (x, y) =>
    y < 90
      ? [245, 245, 245]
      : y > 300 && y < 380 && x > 330 && x < 870 && (x - 330) % 110 < 96
        ? [201, 180, 88]
        : [255, 255, 255],
  ),
);

const bash = (id, command) => ({ type: 'toolCall', id, name: 'bash', arguments: { command } });
const shotResult = (callId, text, images, t) => ({
  kind: 'toolResult',
  id: `tr-a1-${callId}`,
  toolCallId: callId,
  assistantId: 'a1',
  toolName: 'bash',
  text,
  images,
  isError: false,
  timestamp: t,
});
const messages = [
  { kind: 'user', id: 'u1', text: 'solve todays wordle in the browser', timestamp: 1 },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: 10,
    blocks: [
      { type: 'thinking', thinking: 'Look at the board first.' },
      bash('c1', 'browser snapshot --visual true'),
      bash(
        'c2',
        'browser key a; browser key r; browser key o; browser key s; browser key e; browser key enter; browser snapshot --visual true',
      ),
    ],
  },
  shotResult('c1', '[screenshot attached below]', [page1], 11),
  shotResult(
    'c2',
    'Pressed a. Pressed r. Pressed o. Pressed s. Pressed e. Pressed enter.\n[screenshot attached below]',
    [page2],
    12,
  ),
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 20,
    blocks: [{ type: 'text', text: 'Two letters in place.' }],
  },
];

const home = probeHome('screenshot-result');
const { page, check, shot, finish } = await launchApp('screenshot-result', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
try {
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await page.waitForSelector('[data-testid="chain-thumbs"]', { timeout: 10_000 });
  await sleep(600);
  await shot('1-chain');
  const count = await page.evaluate(
    () => document.querySelectorAll('[data-testid="chain-thumb"]').length,
  );
  check(count === 2, `both screenshots show on the chain (${count})`);
  await page.click('[data-testid="chain-thumb"]');
  await page.waitForSelector('.pd-lightbox-name', { timeout: 5000 });
  await sleep(400);
  await shot('2-lightbox');
  const name = await page.textContent('.pd-lightbox-name');
  check(name === 'Screenshot', `the lightbox calls it "Screenshot" (got ${name})`);
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
