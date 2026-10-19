/**
 * THE 2026-10-17 QUICK-THINGS BATCH, shot and measured in the real app.
 *
 *   header    the corner buttons with the overview closed and open (x must not
 *             move); the tooltip on hover
 *   rows      the overview's Vision / Computer use rows hovered (the whole row
 *             lights) and clicked on the words (the switch flips)
 *   sidebar   scrolled to the foot: Search and New chat still at the top
 *   canvas    a JSON file open: the strip's corner, the file bar (one Copy,
 *             beside the tree and Open), no pop-out, the edge to the chat
 *   tool      a chain head at the foot of a pinned thread: a click opens it
 *             without moving it; a second click at the same point shuts it
 *   theme     the wipe and the sun → moon turn, frame by frame
 *   quant     the Models detail's file row hovered (needs the hub's listing)
 *
 *   OUT=… node tests/e2e/ui-quick-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'ui-quick-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MEASURE_ONLY = process.env.MEASURE_ONLY === '1';

const home = probeHome('ui-quick-look');
const sessionsDir = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(sessionsDir, { recursive: true });
const l = (o) => JSON.stringify(o);
for (let i = 0; i < 40; i++) {
  writeFileSync(
    path.join(sessionsDir, `s${String(i).padStart(2, '0')}.jsonl`),
    [
      l({
        type: 'session',
        version: 3,
        id: `s-${i}`,
        timestamp: 't',
        cwd: path.join(home, 'B', `c${i}`),
      }),
      l({
        type: 'message',
        id: 'u1',
        parentId: null,
        timestamp: 't',
        message: { role: 'user', content: `Chat number ${i + 1} about bonsai care`, timestamp: 1 },
      }),
    ].join('\n'),
  );
}
const work = path.join(home, 'Bobble', 'work');
mkdirSync(work, { recursive: true });
const JSON_FILE = path.join(work, 'trees.json');
writeFileSync(
  JSON_FILE,
  `${JSON.stringify({ title: 'Junipers', species: ['procumbens', 'chinensis'], water: { summer: 1, winter: 7 } }, null, 2)}\n`,
);

const { page, check, finish } = await launchApp('ui-quick-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
const shot = async (name, clip) => {
  if (MEASURE_ONLY) return;
  writeFileSync(path.join(OUT, `${name}.png`), await page.screenshot(clip ? { clip } : {}));
};
const box = (sel) =>
  page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
  }, sel);

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="profile-button"]', { timeout: 20_000 });
  // A long thread ending in a turn of file writes (a chain at the foot).
  await page.evaluate(
    (files) => {
      const st = window.__pi_store?.().getState();
      if (st === undefined) return;
      const filler = [];
      for (let i = 0; i < 8; i++) {
        filler.push({
          kind: 'user',
          id: `u${i}`,
          text: `Question ${i + 1} about watering?`,
          timestamp: Date.now(),
        });
        filler.push({
          kind: 'assistant',
          id: `a${i}`,
          blocks: [
            {
              type: 'text',
              text: 'Junipers like the soil to almost dry between waterings. '.repeat(6),
            },
          ],
          timestamp: Date.now(),
          isStreaming: false,
        });
      }
      const aid = 'edits';
      const blocks = files.map((f, i) => ({
        type: 'toolCall',
        id: `${aid}:c${i}`,
        name: 'write',
        arguments: { path: f, content: 'x' },
      }));
      const results = files.map((_f, i) => ({
        kind: 'toolResult',
        id: `tr-${i}`,
        toolCallId: `${aid}:c${i}`,
        assistantId: aid,
        toolName: 'write',
        text: 'Wrote the file.',
        isError: false,
        timestamp: Date.now(),
      }));
      st.setMessagesExternal([
        ...filler,
        { kind: 'user', id: 'ulast', text: 'Make the care kit files.', timestamp: Date.now() },
        {
          kind: 'assistant',
          id: aid,
          blocks: [...blocks, { type: 'text', text: 'Written.' }],
          timestamp: Date.now(),
          isStreaming: false,
        },
        ...results,
      ]);
    },
    ['care.md', 'log.csv', 'plan.txt', 'trees.json'].map((f) => path.join(work, f)),
  );
  await sleep(1200);
  // The writes opened the canvas (Activity); the chat-side checks want it shut.
  const closeCanvas = async () => {
    const x = page.locator('[aria-label="Close canvas panel"]');
    if ((await x.count()) > 0) await x.first().click();
    await sleep(600);
  };
  await closeCanvas();

  // ── tool: a click opens the chain without moving its head; a second shuts it.
  const headSel = await page.evaluate(() => {
    const b = [...document.querySelectorAll('[data-testid="chat-scroll"] [aria-expanded]')].filter(
      (e) => /^(Edited|Wrote|Created|Made)\b/i.test((e.textContent ?? '').trim()),
    );
    const head = b.at(-1);
    if (!head) return null;
    head.setAttribute('data-probe-head', '1');
    return '[data-probe-head="1"]';
  });
  check(headSel !== null, 'no chain head at the foot of the thread');
  if (headSel !== null) {
    const scroll = '[data-testid="chat-scroll"]';
    const before = await box(headSel);
    const gapBefore = await page.$eval(
      scroll,
      (e) => e.scrollHeight - e.scrollTop - e.clientHeight,
    );
    await shot('tool-1-before', { x: 280, y: 0, width: 1160, height: 900 });
    const cx = before.x + Math.min(60, before.w / 2);
    const cy = before.y + before.h / 2;
    await page.mouse.click(cx, cy);
    await sleep(700);
    const opened = await box(headSel);
    const expanded1 = await page.$eval(headSel, (e) => e.getAttribute('aria-expanded'));
    await shot('tool-2-opened', { x: 280, y: 0, width: 1160, height: 900 });
    console.log(
      `  tool: at foot gap=${gapBefore.toFixed(0)} head y ${before.y.toFixed(1)} → ${opened.y.toFixed(1)} expanded=${expanded1}`,
    );
    check(expanded1 === 'true', 'the chain did not open');
    check(
      Math.abs(opened.y - before.y) <= 1,
      `the head moved ${(opened.y - before.y).toFixed(1)}px when opened`,
    );
    await page.mouse.click(cx, cy);
    await sleep(700);
    const expanded2 = await page.$eval(headSel, (e) => e.getAttribute('aria-expanded'));
    const closed = await box(headSel);
    await shot('tool-3-closed-again', { x: 280, y: 0, width: 1160, height: 900 });
    console.log(
      `  tool: second click at the same point → expanded=${expanded2}, head y ${closed.y.toFixed(1)}`,
    );
    check(expanded2 === 'false', 'a second click at the same point did not shut the chain');
  }

  // ── header: the corner buttons hold their x when the overview docks.
  await closeCanvas();
  await page.evaluate(() => window.__overview_store?.().getState().setOpen(false));
  await sleep(500);
  const xClosed = await box('[data-testid="overview-toggle"]');
  await shot('header-1-overview-closed', { x: 900, y: 0, width: 540, height: 60 });
  await page.evaluate(() => window.__overview_store?.().getState().setOpen(true));
  await sleep(700);
  const xOpen = await box('[data-testid="overview-toggle"]');
  await shot('header-2-overview-open', { x: 900, y: 0, width: 540, height: 60 });
  console.log(
    `  header: overview toggle x closed ${xClosed?.x.toFixed(1)} open ${xOpen?.x.toFixed(1)}`,
  );
  check(
    xClosed !== null && xOpen !== null && Math.abs(xClosed.x - xOpen.x) <= 1,
    'the corner buttons moved when the overview opened',
  );
  // The corner buttons sit over the overview's band: its right end must not be
  // a window-drag rect, or macOS swallows their hovers and clicks.
  const holeCovers = await page.evaluate(() => {
    const hole = document.querySelector('.pd-overview-drag-hole')?.getBoundingClientRect();
    const btn = document.querySelector('[data-testid="overview-toggle"]')?.getBoundingClientRect();
    if (!hole || !btn) return false;
    const region =
      getComputedStyle(document.querySelector('.pd-overview-drag-hole')).getPropertyValue(
        '-webkit-app-region',
      ) || getComputedStyle(document.querySelector('.pd-overview-drag-hole')).webkitAppRegion;
    return (
      btn.left >= hole.left &&
      btn.right <= hole.right &&
      btn.top >= hole.top &&
      btn.bottom <= hole.bottom &&
      String(region).includes('no-drag')
    );
  });
  console.log(`  header: the band's no-drag end covers the held buttons: ${holeCovers}`);
  check(holeCovers, "the held corner buttons sit on the overview band's drag region");
  await page.mouse.move(700, 450);
  await sleep(300);
  await page.hover('[data-testid="overview-toggle"]');
  await sleep(400);
  const early = await page.evaluate(() => document.querySelector('.pd-tooltip') !== null);
  console.log(`  header: a tooltip after 0.4 s of rest: ${early}`);
  check(!early, 'the tooltip appeared before ~0.8 s');
  await sleep(700);
  // Radix repeats the label in a visually hidden copy for screen readers.
  const tip = await page.evaluate(
    () => document.querySelector('.pd-tooltip')?.firstChild?.textContent ?? null,
  );
  console.log(`  header: tooltip "${tip}"`);
  check(tip === 'Hide overview', `the overview toggle's tooltip reads ${tip}`);
  await shot('header-3-tooltip', { x: 1040, y: 0, width: 400, height: 110 });

  // ── rows: the whole Vision / Computer use row lights and toggles.
  const cu = await box('[data-testid="overview-computer-use"]');
  if (cu !== null) {
    await page.mouse.move(cu.x + 60, cu.y + cu.h / 2);
    await sleep(350);
    const bg = await page.$eval(
      '[data-testid="overview-computer-use"]',
      (e) => getComputedStyle(e).backgroundColor,
    );
    console.log(`  rows: hovered row background ${bg}`);
    check(bg !== 'rgba(0, 0, 0, 0)', 'the hovered row does not light');
    const env = await box('[data-testid="overview-vision"]');
    await shot('rows-1-hover', {
      x: cu.x - 16,
      y: (env?.y ?? cu.y) - 16,
      width: cu.w + 32,
      height: cu.y + cu.h - (env?.y ?? cu.y) + 32,
    });
    const before = await page.$eval('[data-testid="overview-computer-use-switch"]', (e) =>
      e.getAttribute('data-state'),
    );
    await page.mouse.click(cu.x + 60, cu.y + cu.h / 2);
    await sleep(400);
    const after = await page.$eval('[data-testid="overview-computer-use-switch"]', (e) =>
      e.getAttribute('data-state'),
    );
    console.log(`  rows: clicked the words: ${before} → ${after}`);
    check(before !== after, 'clicking the row (not the switch) did not flip it');
    await page.mouse.click(cu.x + 60, cu.y + cu.h / 2);
    await sleep(300);
  } else check(false, 'no Computer use row in the overview');
  await page.evaluate(() => window.__overview_store?.().getState().setOpen(false));
  await sleep(400);

  // ── sidebar: scrolled to the foot, Search and New chat stay at the top.
  await page.evaluate(() => {
    const s = document.querySelector('.pd-sidebar-scroll');
    if (s) s.scrollTop = s.scrollHeight;
  });
  await sleep(300);
  const nc = await box('[data-testid="new-chat"]');
  const search = await box('[data-testid="sidebar-search"]');
  console.log(
    `  sidebar: scrolled; search y ${search?.y.toFixed(0)} new chat y ${nc?.y.toFixed(0)}`,
  );
  check(nc !== null && nc.y > 0 && nc.y < 200, 'New chat scrolled away with the list');
  await shot('sidebar-scrolled', { x: 0, y: 0, width: 280, height: 900 });

  // ── canvas: a JSON file open.
  await page.evaluate((f) => window.__pi_canvas?.openFile?.(f), JSON_FILE);
  await sleep(300);
  const opened = await page.evaluate(
    () => document.querySelector('[data-testid="canvas-tabs-panel"]') !== null,
  );
  if (!opened) {
    // Fall back to a presented card's Open.
    await page.evaluate((f) => {
      const chat = window.__pi_store?.().getState().session?.sessionFile ?? '';
      window.__present_store?.().getState().add({ path: f, chat });
    }, JSON_FILE);
    await sleep(800);
    await page
      .locator('.pd-present-card', { hasText: 'trees.json' })
      .getByRole('button', { name: /^Open$/ })
      .first()
      .click({ timeout: 5000 });
  }
  await sleep(600);
  // The side canvas itself (not an inline card): open the rail if it is shut.
  if ((await page.locator('[data-testid="canvas-toggle"]').count()) > 0) {
    await page.click('[data-testid="canvas-toggle"]');
  }
  await page.waitForSelector('.pd-canvas-rail-handle', { timeout: 10_000 });
  await page.waitForSelector('.pd-canvas-opbar', { timeout: 10_000 });
  await sleep(900);
  const rail = await box('[data-testid="canvas-tabs-panel"]');
  const counts = await page.evaluate(() => ({
    popout: document.querySelectorAll('.pd-canvas-rail [aria-label="Pop out to a window"]').length,
    copyInBar: document.querySelectorAll('.pd-canvas-rail .pd-canvas-opbar [aria-label="Copy"]')
      .length,
    copyInStrip: document.querySelectorAll('.pd-canvas-rail .pd-canvas-tabbar [aria-label="Copy"]')
      .length,
    copyInFile: document.querySelectorAll('.pd-canvas-rail .pd-canvas-code-rail').length,
    edge: (() => {
      const h = document.querySelector('.pd-canvas-rail-handle');
      return h ? getComputedStyle(h, '::before').backgroundColor : null;
    })(),
  }));
  console.log('  canvas:', JSON.stringify(counts));
  check(counts.popout === 0, 'the canvas still offers a pop-out');
  check(
    counts.copyInBar === 1 && counts.copyInStrip === 0 && counts.copyInFile === 0,
    'Copy is not one button in the file bar',
  );
  if (rail !== null) {
    await shot('canvas-1-corner', { x: rail.x - 80, y: 0, width: 1440 - rail.x + 80, height: 120 });
    await shot('canvas-2-edge', { x: rail.x - 200, y: 0, width: 420, height: 420 });
  }

  // ── theme: the wipe and the glyph, frame by frame.
  await page.click('[data-testid="profile-button"]');
  await sleep(400);
  const mode0 = await page.evaluate(() => document.documentElement.getAttribute('data-mode'));
  await page.click('[data-testid="toggle-mode"]');
  for (const t of [40, 160, 280, 400, 700]) {
    await sleep(t === 40 ? 40 : 120);
    await shot(`theme-${String(t).padStart(3, '0')}ms`);
  }
  const mode1 = await page.evaluate(() => document.documentElement.getAttribute('data-mode'));
  console.log(`  theme: ${mode0} → ${mode1}`);
  check(mode0 !== mode1, 'the theme did not change');
  const glyph = await box('[data-testid="toggle-mode"] .pd-theme-glyph');
  check(glyph !== null, 'the theme row has no sun/moon glyph');
  await page.keyboard.press('Escape');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
