/**
 * FILE INPUTS LIKE PASTES, LOOKED AT (the user, 2026-11-23: every attachment a small
 * card with a tiny preview — a screenshot shows the picture, audio a waveform —
 * opening full screen on a click like other visuals, with "filename / filesize /
 * tokens" at the bottom right of the expanded view).
 *
 * Attaches, through the composer's own file input: a picture, a WAV clip, a
 * Markdown note and a PDF; then pastes a long block (the paste card). Shot:
 *   1-composer       — the row of attachments in the input bar;
 *   2-open-picture   — the picture opened;
 *   3-open-audio     — the clip opened;
 *   4-open-text      — the note opened;
 *   5-sent           — sent: the same cards on the user's message.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/attach-cards-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { launchApp, probeHome } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'attach-cards-look');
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

/** A mono 16-bit WAV: a few seconds of a swelling chord, so a waveform has a shape. */
function wav(seconds = 3, rate = 16000) {
  const n = seconds * rate;
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = Math.sin(Math.PI * (t / seconds)) * (0.4 + 0.6 * Math.abs(Math.sin(t * 3.1)));
    const v = env * (Math.sin(2 * Math.PI * 220 * t) * 0.6 + Math.sin(2 * Math.PI * 330 * t) * 0.3);
    data.writeInt16LE(Math.round(v * 30000), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const home = probeHome('attach-cards-look');
const dir = path.join(home, 'Desktop', 'brief');
mkdirSync(dir, { recursive: true });
const files = {
  picture: path.join(dir, 'storefront-mockup.png'),
  audio: path.join(dir, 'voice-note.wav'),
  note: path.join(dir, 'launch-notes.md'),
  pdf: path.join(dir, 'pricing.pdf'),
};
writeFileSync(
  files.picture,
  png(640, 400, (x, y) =>
    y < 60
      ? [30, 40, 60]
      : x > 40 && x < 300 && y > 100 && y < 340
        ? [230, 120, 80]
        : [245, 240, 232],
  ),
);
writeFileSync(files.audio, wav());
writeFileSync(
  files.note,
  [
    '# Launch notes',
    '',
    '- Ship the storefront on Monday',
    '- Pricing page goes live with it',
    '- Voice note has the details for the hero copy',
    '',
  ].join('\n'),
);
writeFileSync(
  files.pdf,
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);
const PASTE = Array.from(
  { length: 40 },
  (_, i) =>
    `${i + 1}. The storefront hero should say what the shop sells in one line, then the price.`,
).join('\n');

const { page, check, finish } = await launchApp('attach-cards-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const shot = async (name, clip) => {
  await sleep(500);
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-${name}.png`),
    ...(clip ? { clip } : {}),
  });
};
const composerClip = async () => {
  const r = await page.evaluate(() => {
    const el = document.querySelector('.pd-composer-root');
    const b = el?.getBoundingClientRect();
    return b ? { x: b.x - 20, y: b.y - 40, width: b.width + 40, height: b.height + 60 } : null;
  });
  return r ?? undefined;
};

try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.setInputFiles('input[type="file"]', [
    files.picture,
    files.audio,
    files.note,
    files.pdf,
  ]);
  await sleep(1200);
  // A long paste, the way the clipboard hands it over.
  await page.click('[data-testid="composer-input"]');
  await page.evaluate((text) => {
    const el = document.querySelector('[data-testid="composer-input"]');
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    el?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  }, PASTE);
  await sleep(900);
  const chips = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="composer-attachments"] > *')].map((e) => ({
      cls: e.className,
      kind: e.getAttribute('data-kind'),
      w: Math.round(e.getBoundingClientRect().width),
      h: Math.round(e.getBoundingClientRect().height),
    })),
  );
  console.log('attachments', JSON.stringify(chips));
  await shot('1-composer', await composerClip());
  check(chips.length === 5, `five attachments (${chips.length})`);

  const open = async (kind, name) => {
    const card =
      (await page.$(
        `[data-testid="composer-attachments"] [data-face="${kind}"] [data-testid="attach-open"]`,
      )) ??
      (await page.$(`[data-testid="composer-attachments"] [data-kind="${kind}"] img`)) ??
      (await page.$(`[data-testid="composer-attachments"] [data-kind="${kind}"]`));
    if (card === null) return null;
    await card.click();
    // The old chip opened a picture on a double-click only.
    if ((await page.$('[role="dialog"]')) === null) await card.dblclick().catch(() => {});
    await sleep(900);
    const info = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]');
      return d === null
        ? null
        : {
            testid: d.getAttribute('data-testid'),
            foot: d.querySelector('[data-testid="expanded-file-facts"]')?.textContent ?? null,
          };
    });
    console.log(name, JSON.stringify(info));
    await shot(name);
    await page.keyboard.press('Escape');
    await sleep(500);
    return info;
  };
  const pic = await open('image', '2-open-picture');
  const aud = await open('audio', '3-open-audio');
  const txt = await open('text', '4-open-text');
  // Sent: the same cards on the person's message.
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type('Here is the brief.');
  await page.keyboard.press('Enter');
  await sleep(2500);
  const sent = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="user-attachments"]');
    const r = row?.getBoundingClientRect();
    return {
      cards: row === null ? 0 : row.children.length,
      box: r
        ? {
            x: Math.max(0, r.x - 30),
            y: Math.max(0, r.y - 30),
            width: Math.min(1280 - Math.max(0, r.x - 30), r.width + 60),
            height: r.height + 120,
          }
        : null,
    };
  });
  console.log('sent', JSON.stringify(sent));
  await shot('5-sent', sent.box ?? undefined);
  if (LABEL === 'after') {
    check(
      pic !== null && /storefront-mockup\.png/.test(pic.foot ?? ''),
      `the picture opens with its facts (${pic?.foot})`,
    );
    check(
      aud !== null && /voice-note\.wav/.test(aud.foot ?? ''),
      `the clip opens with its facts (${aud?.foot})`,
    );
    check(
      txt !== null && /tokens/.test(txt.foot ?? ''),
      `the note opens with its facts (${txt?.foot})`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
