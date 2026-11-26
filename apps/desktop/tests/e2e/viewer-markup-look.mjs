/**
 * THE IMAGE VIEWER'S MARKUP AND THE PICTURE MENU, LOOKED AT (the user, 2026-11-23:
 * quick markup on every picture; right-click a picture → Copy, Attach in chat;
 * Markup and Comment merged into one tool in the viewer's left rail).
 *
 * A turn that generated two pictures is played into the store (no model). Shot:
 *   1-menu       — a right-click on a picture in the thread;
 *   2-viewer     — the picture opened: the rail;
 *   3-markup     — Markup on, a box, an arrow, a stroke, a word and two notes drawn;
 *   4-attached   — "Attach to chat": the marked-up picture and the notes in the composer.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/viewer-markup-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { launchApp, probeHome } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'viewer-markup-look');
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

const home = probeHome('viewer-markup-look');
const dir = path.join(home, 'Bobble', 'generated', 'cliff');
mkdirSync(dir, { recursive: true });
const pic = path.join(dir, 'basalt-cliff.png');
writeFileSync(
  pic,
  png(1280, 800, (x, y) => {
    const sky = y < 420 - Math.sin(x / 90) * 40;
    if (sky) return [235 - y / 6, 170 - y / 8, 120 + y / 10];
    return [40 + (x % 70) / 3, 46 + (y % 50) / 4, 60];
  }),
);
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
  {
    kind: 'toolResult',
    id: 'tr-g1',
    toolCallId: 'g1',
    assistantId: 'a1',
    toolName: 'bash',
    text: `Generated 1 image on the canvas:\n  1. ${pic} (seed 1)\nModel: Qwen-Image 2.1`,
    isError: false,
    timestamp: 11,
  },
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 20,
    blocks: [{ type: 'text', text: 'Here is the cliff.' }],
  },
];

const { page, check, finish } = await launchApp('viewer-markup-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const shot = async (name, clip) => {
  await sleep(450);
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-${name}.png`),
    ...(clip ? { clip } : {}),
  });
};

page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('console.error', m.text().slice(0, 300));
});
try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await sleep(1500);
  // The picture's own card: the biggest picture in the thread (not the chain's thumbnail).
  const handle = await page.evaluateHandle(() => {
    const all = [
      ...document.querySelectorAll('[data-testid="chat-scroll"] img[src^="pd-file://"]'),
    ];
    return (
      all.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] ?? null
    );
  });
  const img = handle.asElement();
  check(img !== null, 'a picture in the thread');
  if (img === null) throw new Error('no picture');
  const box = await img.boundingBox();

  // 1. Right-click it.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
  await sleep(500);
  const menu = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="picture-menu"] [role="menuitem"]')].map((e) =>
      e.textContent?.trim(),
    ),
  );
  console.log('menu', JSON.stringify(menu));
  await shot('1-menu');
  if (LABEL === 'after')
    check(
      menu[0] === 'Copy' && menu[1]?.startsWith('Attach in chat') === true && menu.length === 2,
      `the menu says Copy, Attach in chat (${menu.join('|')})`,
    );
  await page.keyboard.press('Escape');
  await sleep(300);

  // 2. Open it.
  await img.click();
  await page.waitForSelector('[data-testid="image-viewer"]', { timeout: 8000 });
  await sleep(900);
  const rail = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="viewer-tools"] [aria-label]')].map((e) =>
      e.getAttribute('aria-label'),
    ),
  );
  console.log('rail', JSON.stringify(rail));
  await shot('2-viewer');

  if (LABEL === 'after') {
    // 3. Markup: one tool, then draw.
    await page.click('[data-testid="viewer-markup"]');
    await sleep(500);
    const pb = await (await page.$('[data-testid="viewer-picture"]')).boundingBox();
    const at = (fx, fy) => [pb.x + pb.width * fx, pb.y + pb.height * fy];
    const drag = async (tool, a, b, steps = 8) => {
      await page.click(`[data-testid="markup-tool-${tool}"]`);
      await page.mouse.move(...at(...a));
      await page.mouse.down();
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const [x0, y0] = at(...a);
        const [x1, y1] = at(...b);
        await page.mouse.move(
          x0 + (x1 - x0) * t,
          y0 + (y1 - y0) * t + (tool === 'pen' ? Math.sin(t * 6) * 12 : 0),
        );
      }
      await page.mouse.up();
      await sleep(150);
    };
    await drag('box', [0.08, 0.55], [0.38, 0.9]);
    await drag('arrow', [0.62, 0.15], [0.48, 0.42]);
    await page.click('[data-testid="markup-color-1"]');
    await drag('pen', [0.55, 0.7], [0.9, 0.78], 14);
    await page.click('[data-testid="markup-tool-text"]');
    await page.mouse.click(...at(0.66, 0.08));
    await page.keyboard.type('Warmer sky');
    await page.keyboard.press('Enter');
    await page.click('[data-testid="markup-tool-note"]');
    await page.mouse.click(...at(0.22, 0.48));
    await sleep(200);
    await page.keyboard.type('Make these rocks sharper');
    await page.keyboard.press('Enter');
    await page.mouse.click(...at(0.84, 0.3));
    await sleep(200);
    await page.keyboard.type('Remove the haze here');
    await page.keyboard.press('Enter');
    await sleep(400);
    const marks = await page.evaluate(() => ({
      shapes: document.querySelectorAll('[data-testid="markup-layer"] [data-mark]').length,
      notes: [...document.querySelectorAll('[data-testid="markup-note"] input')].map(
        (i) => i.value,
      ),
    }));
    console.log('marks', JSON.stringify(marks));
    await shot('3-markup');
    check(marks.shapes >= 6, `the marks are drawn (${marks.shapes})`);
    check(marks.notes.length === 2, `two numbered notes (${marks.notes.length})`);

    // 4. Attach to chat.
    await page.click('[data-testid="markup-attach"]');
    await sleep(1800);
    const composer = await page.evaluate(() => ({
      viewer: document.querySelector('[data-testid="image-viewer"]') !== null,
      chips: [
        ...document.querySelectorAll(
          '[data-testid="composer-attachments"] [data-testid="attach-chip"]',
        ),
      ].map((e) => e.getAttribute('data-kind')),
      text: document.querySelector('[data-testid="composer-input"]')?.textContent ?? '',
    }));
    console.log('attached', JSON.stringify(composer));
    const cb = await page.evaluate(() => {
      const r = document.querySelector('.pd-composer-root')?.getBoundingClientRect();
      return r ? { x: r.x - 20, y: r.y - 30, width: r.width + 40, height: r.height + 50 } : null;
    });
    await shot('4-attached', cb ?? undefined);
    check(
      !composer.viewer && composer.chips.includes('image'),
      'the marked picture is attached and the viewer closed',
    );
    check(
      /1\. Make these rocks sharper/.test(composer.text) &&
        /2\. Remove the haze/.test(composer.text),
      'the notes are in the composer',
    );

    // The picture menu's "Attach in chat" puts the picture itself in the composer too.
    const again = await page.evaluateHandle(() => {
      const all = [
        ...document.querySelectorAll('[data-testid="chat-scroll"] img[src^="pd-file://"]'),
      ];
      return (
        all.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] ??
        null
      );
    });
    const el = again.asElement();
    if (el !== null) {
      const b = await el.boundingBox();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' });
      await sleep(400);
      await page.getByRole('menuitem', { name: 'Attach in chat' }).click();
      await sleep(1500);
      const n = await page.evaluate(
        () =>
          document.querySelectorAll(
            '[data-testid="composer-attachments"] [data-testid="attach-chip"]',
          ).length,
      );
      console.log('after the menu, attachments', n);
      check(n === 2, `the menu attached the picture (${n} attachments)`);
    }
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
