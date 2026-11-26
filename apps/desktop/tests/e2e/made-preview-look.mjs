/**
 * WHAT A TOOL CALL MADE, SHOWN WHEN IT IS EXPANDED (D30, the user 2026-11-26: "I see
 * text that says 'generated an image' sometimes in tool calls (and applying to all
 * calls that make something), when it generates an image, it needs to show that image
 * in small preview when expanded").
 *
 * A turn is played into the store (no model) that makes four things, each a real file
 * in the throwaway home: a picture through the image tool, a picture through
 * `media generate image` in bash, a clip and a sound. Shot: the chain collapsed, then
 * opened with every step expanded — each row's reveal measured (does it hold a
 * preview of the thing, and how big).
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/made-preview-look.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { launchApp, probeHome } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'made-preview-look');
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

const home = probeHome('made-preview');
const dir = path.join(home, 'Bobble', 'generated', 'made');
mkdirSync(dir, { recursive: true });
const fox = path.join(dir, 'fox_seed7.png');
writeFileSync(
  fox,
  png(1024, 1024, (x, y) => {
    const d = Math.hypot(x - 512, y - 560);
    if (d < 260) return [226 - d / 6, 120 - d / 8, 50];
    return [200 - y / 10, 220 - y / 12, 235 - y / 20];
  }),
);
const cliff = path.join(dir, 'cliff_seed3.png');
writeFileSync(
  cliff,
  png(1280, 720, (x, y) =>
    y < 360 - Math.sin(x / 80) * 40 ? [235 - y / 5, 160 - y / 8, 120] : [50, 56, 70],
  ),
);
const clip = path.join(dir, 'waves.mp4');
const sound = path.join(dir, 'chime.wav');
execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'gradients=s=640x360:c0=0x1d3557:c1=0xe76f51:d=2',
  '-pix_fmt',
  'yuv420p',
  clip,
]);
execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=660:duration=1.5',
  sound,
]);

const call = (id, name, args) => ({ type: 'toolCall', id, name, arguments: args });
const result = (id, toolName, text) => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  assistantId: 'a1',
  toolName,
  text,
  isError: false,
  timestamp: 11,
});
const messages = [
  { kind: 'user', id: 'u1', text: 'make a fox, a cliff, a clip and a chime', timestamp: 1 },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: 10,
    blocks: [
      call('g1', 'generate_image', { prompt: 'a fox in the sun' }),
      call('g2', 'bash', { command: 'media generate image "a basalt cliff at dusk"' }),
      call('g3', 'generate_video', { prompt: 'waves at dusk' }),
      call('g4', 'generate_sfx', { prompt: 'a soft chime' }),
    ],
  },
  result(
    'g1',
    'generate_image',
    `Generated 1 image on the canvas:\n  1. ${fox} (seed 7)\nModel: Qwen-Image 2.1`,
  ),
  result(
    'g2',
    'bash',
    `Generated 1 image on the canvas:\n  1. ${cliff} (seed 3)\nModel: Qwen-Image 2.1`,
  ),
  result('g3', 'generate_video', `Generated 1 video:\n  1. ${clip} (seed 5)\nModel: LTX 2`),
  result(
    'g4',
    'generate_sfx',
    `Generated 1 audio file:\n  1. ${sound} (seed 9)\nModel: Stable Audio`,
  ),
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 20,
    blocks: [{ type: 'text', text: 'All four are made.' }],
  },
];

const { page, check, finish } = await launchApp('made-preview-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
page.on('pageerror', (e) => console.log('pageerror', e.message));

try {
  await page.setViewportSize({ width: 1200, height: Number(process.env.TALL ?? 900) });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await sleep(1500);
  const chain = page.locator('.pd-chain').first();
  const toTop = () =>
    page.evaluate(() => document.querySelector('.pd-chain')?.scrollIntoView({ block: 'start' }));
  await toTop();
  await sleep(400);
  const cbox = await chain.boundingBox();
  if (cbox !== null) {
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-1-collapsed.png`),
      clip: {
        x: cbox.x - 20,
        y: cbox.y - 20,
        width: Math.min(760, cbox.width + 40),
        height: cbox.height + 40,
      },
    });
  }
  // Open the chain, then every step in it.
  const summary = page.locator('.pd-chain [aria-expanded="false"]').first();
  if ((await summary.count()) > 0) await summary.click();
  await sleep(500);
  for (let round = 0; round < 6; round++) {
    const closed = page.locator('.pd-chain .pd-chain-step [aria-expanded="false"]');
    if ((await closed.count()) === 0) break;
    await closed.first().click();
    await sleep(350);
  }
  await page.mouse.move(5, 5);
  await sleep(1200);
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('.pd-chain .pd-chain-step')].map((s) => {
      const label =
        s.querySelector('.pd-chain-step-label, .pd-chain-step-verb')?.textContent ??
        s.textContent?.slice(0, 40);
      const media = s.querySelector(
        '.pd-chain-reveal img, .pd-chain-reveal video, .pd-chain-reveal audio, .pd-chain-made',
      );
      const r = media?.getBoundingClientRect();
      return {
        label: (label ?? '').trim().slice(0, 40),
        expanded: s.querySelector('[aria-expanded="true"]') !== null,
        preview: media
          ? `${media.tagName.toLowerCase()} ${Math.round(r.width)}x${Math.round(r.height)}`
          : null,
        loaded:
          media instanceof HTMLImageElement
            ? media.naturalWidth > 0
            : media instanceof HTMLVideoElement
              ? media.readyState >= 1
              : null,
        note: s.querySelector('.pd-chain-note')?.textContent ?? null,
      };
    }),
  );
  for (const r of rows) console.log('step', JSON.stringify(r));
  await toTop();
  await sleep(400);
  const sbox = await chain.boundingBox();
  if (sbox !== null) {
    await page.screenshot({
      path: path.join(OUT, `${LABEL}-2-expanded.png`),
      clip: {
        x: sbox.x - 20,
        y: sbox.y - 20,
        width: Math.min(760, sbox.width + 40),
        height: Math.min(880, sbox.height + 40),
      },
    });
  }
  if (LABEL === 'after') {
    const made = rows.filter((r) => /Generat|Made|image|video|sound|audio/i.test(r.label));
    check(made.length >= 4, `four made steps in the chain (${made.length})`);
    check(
      made.every((r) => r.preview !== null && r.loaded !== false),
      `every made step shows what it made when expanded (${made.map((r) => r.preview).join(', ')})`,
    );
    check(
      rows.every((r) => !/no canvas target/.test(r.note ?? '')),
      'no "no canvas target" note',
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
