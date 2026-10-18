/**
 * THE FILE ICONS, on the real file cards, at rest and on hover.
 *
 * The user (2026-10-17), picking from the round-2 candidates: the page with a
 * small mark of its content, no extension on it, "and these should have some
 * subtle hover animation" — a second sheet behind the page, from their
 * reference. This seeds one chat with a card per kind of file and shoots:
 *   - the cards at rest, light and dark;
 *   - one card hovered (the back sheet out, the page lifted);
 *   - the hover transition frozen and stepped through (Web Animations), so the
 *     motion is judged frame by frame rather than from one still;
 *   - a 4× crop of the tile at rest and on hover.
 * And it asserts: every card draws the page glyph (no stroked letters), its mark
 * matches the file, the back sheet is hidden at rest and visible on hover.
 *
 *   OUT=… node tests/e2e/file-icons-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'file-icons-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('file-icons-look');
const dir = path.join(home, 'Bobble', 'work');
mkdirSync(dir, { recursive: true });
const FILES = [
  ['bonsai.txt', 'text'],
  ['care-notes.md', 'markdown'],
  ['field-guide.pdf', 'pdf'],
  ['watering-plan.docx', 'document'],
  ['growth-log.xlsx', 'sheet'],
  ['species.csv', 'table'],
  ['bonsai-talk.pptx', 'slides'],
  ['pruner.py', 'code'],
  ['trees.json', 'data'],
  // (Audio, video and 3D files open as their own players, not file-card rows.)
  ['bonsai-site.zip', 'archive'],
  ['weights.bin', 'none'],
];
for (const [name] of FILES) writeFileSync(path.join(dir, name), 'x');

const { page, check, finish } = await launchApp('file-icons-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
try {
  await page.setViewportSize({ width: 1100, height: 1500 });
  await page.evaluate(() => {
    const pi = window.__pi_store?.();
    pi?.getState().appendUser('Make the bonsai care kit.');
    pi?.getState().appendAssistantText('Here is everything for the kit.');
  });
  await sleep(600);
  // A turn of file edits: the activity chain lists each file with its 20px icon.
  await page.evaluate(
    (files) => {
      const st = window.__pi_store?.().getState();
      if (st === undefined) return;
      const aid = 'edits';
      const blocks = files.map((f, i) => ({
        type: 'toolCall',
        id: `${aid}:c${i}`,
        name: 'write',
        arguments: { path: f, content: 'x' },
      }));
      const results = files.map((_f, i) => ({
        kind: 'toolResult',
        id: `tr-${aid}:c${i}`,
        toolCallId: `${aid}:c${i}`,
        assistantId: aid,
        toolName: 'write',
        text: 'x',
        isError: false,
        timestamp: Date.now(),
      }));
      st.setMessagesExternal([
        ...st.messages,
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
    FILES.map(([n]) => path.join(dir, n)),
  );
  await sleep(800);
  await page.evaluate(() => {
    const head = [...document.querySelectorAll('button, [role="button"]')].find((b) =>
      /^(Edited|Wrote|Created|Made)\b/i.test((b.textContent ?? '').trim()),
    );
    head?.click();
  });
  await sleep(700);
  await page.evaluate(
    (files) => {
      const store = window.__present_store?.();
      // The thread reads cards for its own chat (the session file once saved).
      const chat = window.__pi_store?.().getState().session?.sessionFile ?? '';
      for (const f of files) store?.getState().add({ path: f, chat });
    },
    FILES.map(([n]) => path.join(dir, n)),
  );
  await page.waitForSelector('.pd-present-card .pd-file-glyph', { timeout: 15_000 });
  await sleep(800);

  // What every card draws.
  const drawn = await page.evaluate(() =>
    [...document.querySelectorAll('.pd-present-card')].map((card) => {
      const g = card.querySelector('.pd-present-thumb .pd-file-glyph');
      return {
        name: card.querySelector('.pd-present-name')?.textContent ?? '',
        mark: g?.getAttribute('data-mark') ?? null,
        back: g?.querySelector('.pd-file-page-back') !== null,
        backOpacity:
          g === null ? null : getComputedStyle(g.querySelector('.pd-file-page-back') ?? g).opacity,
        tileBg: getComputedStyle(card.querySelector('.pd-present-thumb') ?? card).backgroundColor,
      };
    }),
  );
  for (const d of drawn)
    console.log(
      `  ${d.name.padEnd(20)} mark=${d.mark} back=${d.back} restOpacity=${d.backOpacity}`,
    );
  for (const [name, mark] of FILES) {
    const d = drawn.find((x) => x.name === name);
    check(d !== undefined, `${name}: no card`);
    if (d === undefined) continue;
    check(d.mark === mark, `${name}: mark ${d.mark}, wanted ${mark}`);
    check(
      d.back && d.backOpacity === '0',
      `${name}: the back sheet should exist and be hidden at rest`,
    );
  }

  const list = '.pd-present-card';
  const clipOf = async (sel, pad = 10) => {
    const boxes = await page.$$eval(sel, (els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    );
    const x0 = Math.min(...boxes.map((b) => b.x)) - pad;
    const y0 = Math.min(...boxes.map((b) => b.y)) - pad;
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + pad;
    const y1 = Math.max(...boxes.map((b) => b.y + b.h)) + pad;
    return { x: Math.max(0, x0), y: Math.max(0, y0), width: x1 - x0, height: y1 - y0 };
  };
  await page.mouse.move(5, 5);
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(400);
    writeFileSync(
      path.join(OUT, `01-cards-${mode}.png`),
      await page.screenshot({ clip: await clipOf(list) }),
    );
  }

  // The chain's rows: the same glyph at list size.
  const chainIcons = await page.$$eval('.pd-file-glyph', (els) =>
    els
      .filter((e) => !e.closest('.pd-present-thumb'))
      .map((e) => ({ mark: e.getAttribute('data-mark'), w: e.getBoundingClientRect().width })),
  );
  console.log('  list-size glyphs:', JSON.stringify(chainIcons.slice(0, 16)));
  check(chainIcons.length > 0, 'no list-size file glyphs on screen (the chain did not open)');
  if (chainIcons.length > 0) {
    for (const mode of ['light', 'dark']) {
      await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
      await sleep(300);
      const rows = await page.evaluate(() => {
        const g = [...document.querySelectorAll('.pd-file-glyph')].filter(
          (e) => !e.closest('.pd-present-thumb'),
        );
        // From the first glyph down to the last, wide enough for the row's text.
        const boxes = g.map((e) => e.getBoundingClientRect());
        const x0 = Math.min(...boxes.map((b) => b.x));
        const y0 = Math.min(...boxes.map((b) => b.y));
        const y1 = Math.max(...boxes.map((b) => b.bottom));
        return {
          x: Math.max(0, x0 - 12),
          y: Math.max(0, y0 - 10),
          width: 460,
          height: y1 - y0 + 20,
        };
      });
      writeFileSync(
        path.join(OUT, `08-chain-${mode}.png`),
        await page.screenshot({ clip: rows, scale: 'device' }),
      );
    }
  }

  // Hover one card: settled, then the transition stepped through.
  const target = page.locator('.pd-present-card', { hasText: 'growth-log.xlsx' }).first();
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await page.mouse.move(5, 5);
    await sleep(500);
    const thumb = target.locator('.pd-present-thumb');
    const tb = await thumb.boundingBox();
    const card = await target.boundingBox();
    const zoom = { x: tb.x - 8, y: tb.y - 8, width: tb.width + 16, height: tb.height + 16 };
    writeFileSync(
      path.join(OUT, `02-rest-${mode}.png`),
      await page.screenshot({
        clip: { x: card.x - 8, y: card.y - 8, width: card.width + 16, height: card.height + 16 },
      }),
    );
    writeFileSync(
      path.join(OUT, `03-tile-rest-${mode}.png`),
      await page.screenshot({ clip: zoom, scale: 'device' }),
    );
    await target.hover({ position: { x: 200, y: 20 } });
    // Freeze the transitions the hover just started, then step through them.
    await page.evaluate(() => {
      for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.pause();
    });
    for (const t of [0, 40, 80, 120, 180, 260]) {
      await page.evaluate((ms) => {
        for (const a of document.getAnimations())
          if (a instanceof CSSTransition) a.currentTime = ms;
      }, t);
      await sleep(60);
      writeFileSync(
        path.join(OUT, `04-frame-${mode}-${String(t).padStart(3, '0')}ms.png`),
        await page.screenshot({ clip: zoom, scale: 'device' }),
      );
    }
    await page.evaluate(() => {
      for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
    });
    await sleep(300);
    const hovered = await target.evaluate((el) => {
      const back = el.querySelector('.pd-file-page-back');
      const front = el.querySelector('.pd-file-page-front');
      return {
        backOpacity: back === null ? null : getComputedStyle(back).opacity,
        backTransform: back === null ? null : getComputedStyle(back).transform,
        frontTransform: front === null ? null : getComputedStyle(front).transform,
      };
    });
    console.log(`  hover (${mode}):`, JSON.stringify(hovered));
    check(Number(hovered.backOpacity) > 0.3, `${mode}: the back sheet is not shown on hover`);
    check(hovered.backTransform !== 'none', `${mode}: the back sheet does not fan out`);
    writeFileSync(
      path.join(OUT, `05-hover-${mode}.png`),
      await page.screenshot({
        clip: { x: card.x - 8, y: card.y - 8, width: card.width + 16, height: card.height + 16 },
      }),
    );
    writeFileSync(
      path.join(OUT, `06-tile-hover-${mode}.png`),
      await page.screenshot({ clip: zoom, scale: 'device' }),
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
