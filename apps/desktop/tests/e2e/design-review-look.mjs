/**
 * THE CHAT WINDOW THROUGH A DESIGNER'S EYE — headless.
 *
 * The user, 2026-10-14: the colour added to the left side is "without much
 * purpose … look at this UI/UX through an Anthropic designer's lens." This
 * probe shoots the window in the states a person actually meets, and lists
 * every coloured thing on screen with what it is, so "where colour lives" is
 * a table, not an impression.
 *
 * States (light and dark each):
 *   1-rest        a finished chat with a picture, panels closed
 *   2-overview    the same, Overview open
 *   3-status      the rail with one chat finished unseen, one waiting on you
 *                 and one running in the background
 *   4-running     a turn in flight
 *   7-typing      the composer with words in it (Send appears)
 *   5-empty       a new chat
 *   6-hover       the pointer on a chat row
 *
 * Colour inventory: every visible element whose text, background, border or
 * SVG ink has OKLCH chroma above 0.04 (a neutral grey is ~0), at rest, per
 * region. Pictures, video and canvases are content and are skipped.
 *
 * SHOT_DIR, PREFIX (before | after). Build first (`pnpm exec vite build` in
 * apps/desktop) — the app runs from dist.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'design-review-2026-10-14');
const PREFIX = process.env.PREFIX ?? 'before';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('design-review');
const sessionsDir = path.join(home, '.pi', 'agent', 'sessions', 'look');
mkdirSync(sessionsDir, { recursive: true });
let stamp = Date.now() - 50 * 3600_000;
const files = {};
const mkSession = (name, text, stepMs) => {
  stamp += stepMs;
  const l = (o) => JSON.stringify(o);
  const file = path.join(sessionsDir, `${name}.jsonl`);
  files[name] = file;
  writeFileSync(
    file,
    [
      l({
        type: 'session',
        version: 3,
        id: `sess-${name}`,
        timestamp: new Date(stamp).toISOString(),
        cwd: path.join(home, '.pi/desktop/sandbox', `conv-${name}`),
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
mkSession('s1', 'Plan a launch checklist for the beta', 6 * 3600_000);
mkSession('s2', 'Summarise the quarterly numbers', 9 * 3600_000);
mkSession('s3', 'Draft a reply to the landlord', 14 * 3600_000);
mkSession('s4', 'Why does the bread not rise', 16 * 3600_000);

/** A real RGB PNG: a dawn sky, a sun and two hills. */
function sunrisePng(w, h) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) {
      const t = y / h;
      let [r, g, b] = [255 - 60 * t, 196 - 70 * t, 140 + 60 * t];
      const d = Math.hypot(x - w * 0.62, y - h * 0.5);
      if (d < h * 0.13) [r, g, b] = [255, 236, 170];
      if (y > h * (0.8 + 0.06 * Math.sin((x / w) * Math.PI * 2.1 + 2))) [r, g, b] = [46, 92, 70];
      else if (y > h * (0.68 + 0.08 * Math.sin((x / w) * Math.PI * 1.3 + 0.4)))
        [r, g, b] = [84, 128, 96];
      row[1 + x * 3] = r;
      row[2 + x * 3] = g;
      row[3 + x * 3] = b;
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
const chat = [
  {
    kind: 'user',
    id: 'u1',
    text: 'Make a picture of a sunrise over green hills for the newsletter header',
    timestamp: ++t,
  },
  turn('b1', [
    { type: 'text', text: 'A wide, warm one suits a header. Making it now.' },
    {
      type: 'toolCall',
      id: 'g2',
      name: 'generate_image',
      arguments: { prompt: 'a sunrise over green hills, wide' },
    },
  ]),
  result('g2', 'generate_image', `Generated 1 image:\n1. ${sunrise}`),
  turn('b2', [
    {
      type: 'text',
      text:
        'Here is the sunrise, low and warm over two hills. The sky leaves room on the left ' +
        'for the newsletter title.\n\nIf you want it calmer, I can cool the sky or lower the sun.',
    },
  ]),
];

const { page, finish } = await launchApp('design-review', {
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
// Between the thread column and the Overview, over nothing that hovers.
const park = () => page.mouse.move(1080, 700);

async function shoot(name, selector, { right = 0, hover } = {}) {
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    if (hover) await page.hover(hover);
    else await park();
    await sleep(250);
    let clip;
    if (selector) {
      const r = await page.evaluate((s) => {
        const b = document.querySelector(s)?.getBoundingClientRect();
        return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
      }, selector);
      if (r) clip = { ...r, width: r.width + right };
    }
    writeFileSync(
      path.join(OUT, `${PREFIX}-${name}-${mode}.png`),
      await page.screenshot(clip ? { clip } : {}),
    );
  }
  await setMode('light');
  await park();
}

/** Every coloured thing on screen: region, element, property, colour, chroma. */
const inventory = () =>
  page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    const parse = (str) => {
      if (!str || str === 'none' || str === 'transparent') return null;
      ctx.fillStyle = '#000';
      ctx.fillStyle = str;
      const s = ctx.fillStyle;
      let m = s.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
      if (m) return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16), a: 1 };
      m = s.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
      m = str.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?/);
      if (m)
        return { r: m[1] * 255, g: m[2] * 255, b: m[3] * 255, a: m[4] === undefined ? 1 : +m[4] };
      return null;
    };
    const chroma = ({ r, g, b }) => {
      const lin = (c) => {
        c /= 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      const [R, G, B] = [lin(r), lin(g), lin(b)];
      const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
      const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
      const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
      const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
      const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
      return Math.hypot(A, Bb);
    };
    const hex = ({ r, g, b, a }) =>
      `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}${a < 1 ? ` @${a.toFixed(2)}` : ''}`;
    const region = (el) =>
      el.closest('.pd-sidebar')
        ? 'sidebar'
        : el.closest('[data-testid="overview-panel"]')
          ? 'overview'
          : el.closest('.pd-composer, [data-testid="composer"], .pd-composer-ledge')
            ? 'composer'
            : el.closest('header, .pd-chat-header, .pd-topbar')
              ? 'header'
              : 'thread';
    const name = (el) => {
      const cls = [...el.classList].slice(0, 2).join('.');
      const tid = el.getAttribute('data-testid');
      const label =
        el.getAttribute('aria-label') ??
        el.closest('[aria-label]')?.getAttribute('aria-label') ??
        (el.closest('.pd-sidebar-row, .pd-overview-row, button')?.textContent ?? '')
          .trim()
          .slice(0, 28);
      return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${tid ? `[${tid}]` : ''}${label ? ` "${label}"` : ''}`;
    };
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('img, video, canvas, picture, [data-testid="media-card"] img')) continue;
      if (el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1 || !el.checkVisibility({ opacityProperty: true }))
        continue;
      if (rect.right < 0 || rect.left > innerWidth || rect.bottom < 0 || rect.top > innerHeight)
        continue;
      const cs = getComputedStyle(el);
      const props = [['background', cs.backgroundColor]];
      const ownText = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent.trim().length > 0,
      );
      if (ownText) props.push(['text', cs.color]);
      if (parseFloat(cs.borderTopWidth) > 0) props.push(['border', cs.borderTopColor]);
      if (el instanceof SVGElement && el.tagName !== 'svg') {
        props.push(['stroke', cs.stroke === 'none' ? null : cs.stroke]);
        props.push(['fill', cs.fill === 'none' ? null : cs.fill]);
      }
      if (cs.boxShadow !== 'none') {
        const m = cs.boxShadow.match(/(rgba?\([^)]+\)|color\([^)]+\))/);
        if (m) props.push(['shadow', m[1]]);
      }
      for (const [prop, val] of props) {
        const c = parse(val);
        if (!c || c.a < 0.05) continue;
        const C = chroma(c);
        if (C < 0.04) continue;
        out.push({
          region: region(el),
          el: name(el),
          prop,
          colour: hex(c),
          chroma: +(C * (prop === 'background' || prop === 'shadow' ? c.a : 1)).toFixed(3),
        });
      }
    }
    // One line per (region, element, prop, colour).
    const seen = new Set();
    return out.filter((o) => {
      const k = `${o.region}|${o.el}|${o.prop}|${o.colour}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  });

try {
  await page.waitForFunction(
    () => typeof window.__pi_store === 'function' && typeof window.__llm_store === 'function',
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
  await page.evaluate(
    (m) =>
      window.__pi_store().setState({
        messages: m,
        extensionStatus: { harness: JSON.stringify({ contextPercent: 41, effort: 'medium' }) },
      }),
    chat,
  );
  await sleep(3000);
  const closeCanvas = await page.$('[aria-label="Close canvas panel"]');
  if (closeCanvas !== null) await closeCanvas.click();
  await sleep(600);

  await shoot('1-rest');
  const inv = { rest: {} };
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await park();
    await sleep(200);
    inv.rest[mode] = await inventory();
  }
  await setMode('light');

  await page.click('[data-testid="overview-toggle"]');
  await sleep(900);
  await shoot('2-overview');
  inv.overview = {};
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await sleep(200);
    inv.overview[mode] = (await inventory()).filter((o) => o.region === 'overview');
  }
  await setMode('light');
  await page.click('[data-testid="overview-toggle"]');
  await sleep(700);

  await page.evaluate(
    (f) =>
      window.__pi_store().setState({
        unread: { [f.s2]: 'finished', [f.s3]: 'needs-input' },
        bgRun: { sessionFile: f.s4, messages: [], streaming: true, title: null },
      }),
    files,
  );
  await sleep(500);
  await shoot('3-status', '.pd-sidebar', { right: 40 });

  await page.evaluate(() => window.__pi_store().setState({ isStreaming: true }));
  await sleep(800);
  await shoot('4-running');
  inv.running = {};
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await sleep(200);
    inv.running[mode] = await inventory();
  }
  await setMode('light');
  inv.status = {};
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await sleep(200);
    inv.status[mode] = (await inventory()).filter((o) => o.region === 'sidebar');
  }
  await setMode('light');
  await page.evaluate(() =>
    window.__pi_store().setState({ isStreaming: false, unread: {}, bgRun: null }),
  );
  await sleep(400);

  await page.fill('[data-testid="composer-input"]', 'Cool the sky a little and lower the sun');
  await sleep(500);
  const composerBox = await page.evaluate(() => {
    const a = document
      .querySelector('[data-testid="composer-input"]')
      ?.closest('form, .pd-composer, [data-testid="composer"]');
    const r = (
      a ?? document.querySelector('[data-testid="composer-input"]')
    ).getBoundingClientRect();
    const l = document.querySelector('[data-testid="composer-ledge"]')?.getBoundingClientRect();
    const top = Math.min(r.y, l?.y ?? r.y) - 8;
    const bottom = Math.max(r.bottom, l?.bottom ?? r.bottom) + 8;
    return { x: r.x - 8, y: top, width: r.width + 16, height: bottom - top };
  });
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await park();
    await sleep(250);
    writeFileSync(
      path.join(OUT, `${PREFIX}-7-typing-${mode}.png`),
      await page.screenshot({ clip: composerBox }),
    );
  }
  inv.typing = {};
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await sleep(200);
    inv.typing[mode] = (await inventory()).filter(
      (o) => o.region === 'composer' || o.el.includes('composer'),
    );
  }
  await setMode('light');
  await page.fill('[data-testid="composer-input"]', '');
  await sleep(300);

  const row = await page.$('[data-testid^="chat-row-Summarise"]');
  if (row) {
    await shoot('6-hover', '.pd-sidebar', {
      right: 40,
      hover: '[data-testid^="chat-row-Summarise"]',
    });
  }

  await page.click('[data-testid="new-chat"]');
  await sleep(1200);
  await shoot('5-empty');
  inv.empty = {};
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    await park();
    await sleep(200);
    inv.empty[mode] = await inventory();
  }
  await setMode('light');

  writeFileSync(path.join(OUT, `${PREFIX}-colour-inventory.json`), JSON.stringify(inv, null, 1));
  for (const [state, byMode] of Object.entries(inv)) {
    for (const [mode, list] of Object.entries(byMode)) {
      console.log(`\n== ${state} / ${mode}: ${list.length} coloured`);
      for (const o of list)
        console.log(
          `  ${o.region.padEnd(9)} ${o.prop.padEnd(10)} ${o.colour.padEnd(14)} C=${o.chroma}  ${o.el}`,
        );
    }
  }
} finally {
  await finish();
}
