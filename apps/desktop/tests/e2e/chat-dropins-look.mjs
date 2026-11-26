/**
 * THE USER'S UI DROP-INS OF 2026-11-25 (D5–D8), each looked at:
 *  D5 a code-block diff inside an opened step keeps its border (a real 1px border,
 *     not a half-pixel outer shadow its scroll box clipped);
 *  D6 a picture inside a working block shows the magnifier cursor and gives under a press;
 *  D7 the lightbox opens with a darkening backdrop and a growing picture, closes the
 *     same way backwards, and a click under the picture closes it (the picture itself
 *     does not);
 *  D8 an opened failed call with a long error is one scroll area, not one inside another.
 *
 * Usage (build first): SHOT_DIR=… node apps/desktop/tests/e2e/chat-dropins-look.mjs
 * Headless, like every look probe.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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

const home = probeHome('chat-dropins');
const dir = path.join(home, 'Bobble', 'generated', 'basalt');
mkdirSync(dir, { recursive: true });
const pics = { a: path.join(dir, 'frame-a.png'), b: path.join(dir, 'frame-b.png') };
writeFileSync(
  pics.a,
  png(1280, 720, (x, y) => (y > 500 ? [30, 40, 90] : [200 - (x % 50), 120, 90])),
);
writeFileSync(
  pics.b,
  png(1280, 720, (x) => [40, 160 - (x % 60), 200]),
);

const frames = Array.from(
  { length: 40 },
  (_, i) => `frame-${String(i).padStart(2, '0')}-at-${(i * 0.9).toFixed(1)}s.png`,
);
const longCommand = `cd motion/basalt-launch/snapshots && ls frame-*.png && magick ${frames
  .slice(0, 12)
  .map((f) => `-i ${f}`)
  .join(' ')} -filter_complex "xstack=inputs=12" sheetB.jpg`;
const messages = [
  { kind: 'user', id: 'u1', text: 'make the launch film', timestamp: 1 },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: 10,
    blocks: [
      { type: 'thinking', thinking: 'Contact sheet, then fix the title.' },
      { type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: longCommand } },
      {
        type: 'toolCall',
        id: 'c2',
        name: 'write',
        arguments: {
          path: 'motion/basalt-launch/qa/endcard.sh',
          content: [
            '#!/bin/bash',
            'set -e',
            'cd "$(dirname "$0")"',
            'for t in 34.4 35.2 36.0 36.7; do',
            '  ffmpeg -y -loglevel error -ss "$t" -i ../renders/basalt-launch.mp4 -frames:v 1 "e-$t.png"',
            'done',
            'ffmpeg -y -loglevel error -i e-34.4.png -i e-35.2.png -i e-36.0.png -i e-36.7.png \\',
            '  -filter_complex "[0]scale=940:-1[a];[1]scale=940:-1[b];[2]scale=940:-1[c];[3]scale=940:-1[d];[a][b][c][d]xstack=inputs=4" \\',
            '  eSheet.jpg',
            'ls -la eSheet.jpg',
            '',
          ].join('\n'),
        },
      },
      { type: 'toolCall', id: 'c4', name: 'read', arguments: { path: pics.a } },
      {
        type: 'toolCall',
        id: 'c3',
        name: 'bash',
        arguments: { command: 'media generate image "a basalt cliff at dusk"' },
      },
    ],
  },
  {
    kind: 'toolResult',
    id: 'tr-a1-c1',
    toolCallId: 'c1',
    assistantId: 'a1',
    toolName: 'bash',
    text: `${frames.join('\n')}\nmagick: unrecognized option '-filter_complex' @ error/convert.c/ConvertImageCommand/1234.\nCommand exited with code 1`,
    isError: true,
    timestamp: 11,
  },
  {
    kind: 'toolResult',
    id: 'tr-a1-c2',
    toolCallId: 'c2',
    assistantId: 'a1',
    toolName: 'write',
    text: 'Wrote motion/basalt-launch/qa/endcard.sh (612 bytes)',
    isError: false,
    timestamp: 12,
  },
  {
    kind: 'toolResult',
    id: 'tr-a1-c4',
    toolCallId: 'c4',
    assistantId: 'a1',
    toolName: 'read',
    text: 'Read image file [image/png]',
    isError: false,
    timestamp: 12,
  },
  {
    kind: 'toolResult',
    id: 'tr-a1-c3',
    toolCallId: 'c3',
    assistantId: 'a1',
    toolName: 'bash',
    text: `Generated 2 images on the canvas:\n  1. ${pics.a} (seed 1)\n  2. ${pics.b} (seed 2)\nModel: Qwen-Image 2.1`,
    isError: false,
    timestamp: 13,
  },
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 20,
    blocks: [{ type: 'text', text: 'Fixed the title.' }],
  },
];

/* D9 (2026-11-25): the same file read twice, re-rendered in between: first a blank page,
   then the chart. Each read carries the picture the model saw. */
const shotPath = path.join(dir, 'shot.png');
const dataUri = (paint) => `data:image/png;base64,${png(320, 180, paint).toString('base64')}`;
const blankShot = dataUri(() => [250, 249, 247]);
const chartShot = dataUri((x, y) =>
  x % 48 < 22 && y > 160 - ((x * 7) % 110) ? [110, 110, 118] : [250, 249, 247],
);
messages
  .find((m) => m.id === 'a1')
  .blocks.push(
    { type: 'toolCall', id: 'c5', name: 'read', arguments: { path: shotPath } },
    { type: 'toolCall', id: 'c6', name: 'read', arguments: { path: shotPath } },
  );
messages.splice(
  messages.findIndex((m) => m.id === 'a2'),
  0,
  ...[
    ['c5', blankShot],
    ['c6', chartShot],
  ].map(([id, img], i) => ({
    kind: 'toolResult',
    id: `tr-a1-${id}`,
    toolCallId: id,
    assistantId: 'a1',
    toolName: 'read',
    text: `${shotPath} — a picture, below.`,
    images: [img],
    isError: false,
    timestamp: 15 + i,
  })),
);

const out = process.env.SHOT_DIR ?? '.';
const { page, check, shot, finish } = await launchApp('chat-dropins', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
try {
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await page.waitForSelector('.pd-chain-summary', { timeout: 10_000 });
  await page.click('.pd-chain-summary');
  await sleep(500);
  // Open every step row.
  // (A file row is split: the row opens the canvas, its chevron opens the listing.)
  for (const row of await page.$$('.pd-chain-step [aria-expanded="false"]')) {
    await row.click().catch(() => {});
    await sleep(150);
  }
  await sleep(500);

  // D8: the failed call's box does not scroll around its own scrolling blocks.
  const d8 = await page.evaluate(() => {
    const failed = document.querySelector('.pd-chain-failed');
    const box = failed?.closest('.pd-chain-step-content');
    if (box === null || box === undefined) return null;
    const cs = getComputedStyle(box);
    const inner = [...box.querySelectorAll('*')].filter((e) => {
      const s = getComputedStyle(e);
      return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1;
    }).length;
    return {
      overflowY: cs.overflowY,
      maxHeight: cs.maxHeight,
      outerScrolls: box.scrollHeight > box.clientHeight + 1 && /(auto|scroll)/.test(cs.overflowY),
      innerScrollers: inner,
    };
  });
  console.log('D8', JSON.stringify(d8));
  check(
    d8 !== null && d8.outerScrolls === false,
    'D8: the opened failed call is not inside a second scroll area',
  );
  check(d8 !== null && d8.innerScrollers >= 1, 'D8: its long error still scrolls inside itself');
  const failedEl = await page.$('.pd-chain-failed');
  if (failedEl) await failedEl.screenshot({ path: path.join(out, 'd8-failed-call.png') });

  // D5: the diff in an opened step has a real border.
  const d5 = await page.evaluate(() => {
    const d = document.querySelector('.pd-chain-step-content .pd-diff:not(.pd-diff--flush)');
    if (d === null) return null;
    const s = getComputedStyle(d);
    return { width: s.borderTopWidth, style: s.borderTopStyle, color: s.borderTopColor };
  });
  console.log('D5', JSON.stringify(d5));
  check(
    d5 !== null && d5.width === '1px' && d5.style === 'solid',
    'D5: an opened write listing has a 1px border',
  );
  const diffEl = await page.$('.pd-chain-step-content .pd-diff:not(.pd-diff--flush)');
  const diffBox = diffEl === null ? null : await diffEl.boundingBox();
  if (diffBox !== null) {
    await page.screenshot({
      path: path.join(out, 'd5-diff-border.png'),
      clip: {
        x: Math.max(0, diffBox.x - 8),
        y: Math.max(0, diffBox.y - 8),
        width: diffBox.width + 16,
        height: diffBox.height + 16,
      },
    });
  }
  await shot('d5-d8-chain-open');

  // D6: pictures inside the working block.
  const d6 = await page.evaluate(() => {
    const t = document.querySelector('[data-testid="chain-row-thumb"]');
    if (t === null) return null;
    const s = getComputedStyle(t);
    return { cursor: s.cursor, transition: s.transitionProperty };
  });
  console.log('D6', JSON.stringify(d6));
  check(
    d6 !== null && d6.cursor === 'zoom-in',
    `D6: a picture in a working block shows the magnifier (${d6?.cursor})`,
  );
  check(
    d6 !== null && /transform/.test(d6.transition),
    'D6: it moves under a press (transform transition)',
  );

  // D7: open — the backdrop darkens and the picture grows; then a click under it closes.
  const thumb =
    (await page.$('[data-testid="chain-row-thumb"]')) ?? (await page.$('[data-testid="chain-thumb"]'));
  if (thumb === null) throw new Error('no picture thumbnail to open');
  await thumb.click();
  await sleep(70);
  const opening = await page.evaluate(() => {
    const lb = document.querySelector('[data-testid="lightbox"]');
    const img = document.querySelector('.pd-lightbox-current img');
    return {
      state: lb?.getAttribute('data-state') ?? null,
      bg: lb ? getComputedStyle(lb).backgroundColor : null,
      imgTransform: img ? getComputedStyle(img).transform : null,
    };
  });
  console.log('D7 opening', JSON.stringify(opening));
  await shot('d7-1-opening');
  check(opening.state === 'entering', 'D7: opening plays (data-state entering)');
  check(
    opening.imgTransform !== null && opening.imgTransform !== 'none',
    'D7: the picture is mid-grow',
  );
  await sleep(450);
  const open = await page.evaluate(() => ({
    state: document.querySelector('[data-testid="lightbox"]')?.getAttribute('data-state') ?? null,
    bg: getComputedStyle(document.querySelector('[data-testid="lightbox"]')).backgroundColor,
  }));
  console.log('D7 open', JSON.stringify(open));
  check(open.state === 'open', 'D7: then it settles open');
  await shot('d7-2-open');
  // The picture itself does not close it.
  await page.click('.pd-lightbox-current');
  await sleep(300);
  check((await page.$('[data-testid="lightbox"]')) !== null, 'D7: a click on the picture keeps it open');
  // Under the picture: its name, in the strip below.
  await page.click('.pd-lightbox-name');
  await sleep(60);
  const closing = await page.evaluate(
    () => document.querySelector('[data-testid="lightbox"]')?.getAttribute('data-state') ?? null,
  );
  await shot('d7-3-closing');
  check(closing === 'closing', `D7: a click under the picture starts the close (${closing})`);
  await sleep(400);
  check((await page.$('[data-testid="lightbox"]')) === null, 'D7: and it is gone after the close');

  // D9: the second read of shot.png opens the picture that read carried, not the first.
  const shots = await page.$$('[data-testid="chain-row-thumb"][title="shot.png"]');
  check(shots.length === 2, `D9: both reads of shot.png have their own thumbnail (${shots.length})`);
  const last = shots.at(-1);
  if (last !== undefined) {
    await last.click();
    await sleep(500);
    const shown = await page.evaluate(
      () => document.querySelector('.pd-lightbox-current img')?.getAttribute('src') ?? null,
    );
    await shot('d9-second-read-opened');
    check(shown === chartShot, 'D9: the lightbox shows the version that read carried (the chart)');
    await page.keyboard.press('Escape');
    await sleep(300);
  }
} finally {
  await finish();
}
