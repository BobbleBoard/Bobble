/**
 * THE LIGHTBOX STEPS THROUGH THE WHOLE CHAT (D34, the user 2026-11-26: "the left and
 * right arrow buttons on the bottom when expanding images should allow for flipping
 * through the entire session's images, not isolated to a specific set of what
 * happened just in that block").
 *
 * Two turns seeded into the store (no model), each a chain that makes two pictures.
 * The second chain's first picture is opened: the count reads 3 of 4, ← reaches
 * the first chain's pictures, → the end of the second. Shot: the lightbox foot
 * at each step.
 *
 *   TAG=before|after OUT=… node tests/e2e/lightbox-session-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd34-lightbox'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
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

const home = probeHome('lightboxsession');
const dir = path.join(home, 'Bobble', 'generated', 'two-turns');
mkdirSync(dir, { recursive: true });
const tint = (r, g, b) => (x, y) => (y > 500 ? [r / 2, g / 2, b / 2] : [r, g, b - (x % 50)]);
const pics = {
  a: path.join(dir, 'harbour.png'),
  b: path.join(dir, 'harbour-night.png'),
  c: path.join(dir, 'lighthouse.png'),
  d: path.join(dir, 'lighthouse-dusk.png'),
};
writeFileSync(pics.a, png(1280, 800, tint(120, 190, 230)));
writeFileSync(pics.b, png(1280, 800, tint(40, 60, 120)));
writeFileSync(pics.c, png(1280, 800, tint(230, 200, 150)));
writeFileSync(pics.d, png(1280, 800, tint(230, 120, 90)));

const bash = (id, command) => ({ type: 'toolCall', id, name: 'bash', arguments: { command } });
const result = (callId, assistantId, text, t) => ({
  kind: 'toolResult',
  id: `tr-${assistantId}-${callId}`,
  toolCallId: callId,
  assistantId,
  toolName: 'bash',
  text,
  isError: false,
  timestamp: t,
});
const turn = (n, ask, first, second, t) => [
  { kind: 'user', id: `u${n}`, text: ask, timestamp: t },
  {
    kind: 'assistant',
    id: `a${n}`,
    timestamp: t + 1,
    blocks: [
      bash(`c${n}1`, 'media generate image "a picture"'),
      bash(`c${n}2`, `media edit image "${first}" "the same, later"`),
    ],
  },
  result(
    `c${n}1`,
    `a${n}`,
    `Generated 1 image on the canvas:\n  1. ${first} (seed 7)\nModel: Qwen-Image 2.1`,
    t + 2,
  ),
  result(
    `c${n}2`,
    `a${n}`,
    `Edited the image:\n  1. ${second} (seed 8)\nModel: Qwen-Image Edit`,
    t + 3,
  ),
  {
    kind: 'assistant',
    id: `a${n}b`,
    timestamp: t + 4,
    blocks: [{ type: 'text', text: 'Here they are.' }],
  },
];
const messages = [
  ...turn(1, 'a harbour, then at night', pics.a, pics.b, 10),
  ...turn(2, 'a lighthouse, then at dusk', pics.c, pics.d, 100),
];

const { page, check, finish } = await launchApp('lightbox-session-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const foot = async (name) => {
  const box = await page.locator('.pd-lightbox-foot').boundingBox();
  if (box !== null)
    await page.screenshot({
      path: path.join(OUT, `${name}.png`),
      clip: { x: box.x - 40, y: box.y - 220, width: box.width + 80, height: box.height + 236 },
    });
  return {
    count:
      (await page.textContent('[data-testid="lightbox-count"]').catch(() => null))?.trim() ?? null,
    name: (await page.textContent('.pd-lightbox-name').catch(() => null))?.trim() ?? null,
  };
};

try {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="chain-thumbs"]').length >= 2,
    undefined,
    { timeout: 10_000 },
  );
  await sleep(800);
  // The second chain's first picture.
  const second = page.locator('[data-testid="chain-thumbs"]').nth(1);
  await second.locator('[data-testid="chain-thumb"]').first().click();
  await page.waitForSelector('[data-testid="lightbox"]', { timeout: 3000 });
  await sleep(500);
  const opened = await foot('1-opened');
  console.log('opened', JSON.stringify(opened));
  await page.keyboard.press('ArrowLeft');
  await sleep(500);
  const back1 = await foot('2-back-one');
  console.log('back one', JSON.stringify(back1));
  await page.click('[data-testid="lightbox-prev"]').catch(() => undefined);
  await sleep(500);
  const back2 = await foot('3-back-two');
  console.log('back two', JSON.stringify(back2));
  for (let i = 0; i < 3; i += 1) {
    await page.click('[data-testid="lightbox-next"]').catch(() => undefined);
    await sleep(400);
  }
  const end = await foot('4-end');
  console.log('end', JSON.stringify(end));
  if (AFTER) {
    check(
      opened.count === '3 of 4' && opened.name === 'lighthouse.png',
      `opens at its place in the chat (${opened.count})`,
    );
    check(back1.name === 'harbour-night.png', `← goes back into the first turn (${back1.name})`);
    check(
      back2.count === '1 of 4' && back2.name === 'harbour.png',
      `and on to the chat's first picture (${back2.count})`,
    );
    check(
      end.count === '4 of 4' && end.name === 'lighthouse-dusk.png',
      `→ reaches the chat's last picture (${end.count})`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
