/**
 * THE USER'S SCREEN, MEASURED — 2026-10-27, an annotated shot of a finished
 * research chat beside its notes.md: "user can't highlight anything in right
 * side panel"; red: "overlapping text and hard cutoff even though a fading
 * exists"; green: the highlighted path, the font, the file card "trying to not
 * be floating or embedded"; "rendered raw … could be just compressed into their
 * icons"; the bottom left; "the left sidebar could use a slight translucency".
 *
 * Seeds that chat (a long reply, a path in inline code, a presented notes.md,
 * the file open in the canvas) and reads each: is canvas text selectable, does
 * any breadcrumb text overlap, does the chat fade at its top edge, how wide is
 * the Rendered/Raw switch. Shots of the whole window, light and dark. Hidden
 * window, no model.
 *
 *   TAG=before|after THEME=light|dark node tests/e2e/premium-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'premium-2026-10-31'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const home = probeHome('premium-look');
const work = path.join(home, 'Desktop', 'do-not-stop-until-confident-you');
mkdirSync(work, { recursive: true });
const notes = path.join(work, 'notes.md');
writeFileSync(
  notes,
  [
    '# Feasibility assessment: non-surgical axial-length shortening',
    '',
    '**Working folder:** `do-not-stop-until-confident-you`',
    '',
    '## Verdict (bottom line)',
    '',
    '**No such system exists, and it is not achievable with current or foreseeable science.** There are no precise compounds or a reproducible process that can shorten an adult human eye by 1.5 mm non-invasively.',
    '',
    'What actually works for an adult myope is **refractive correction** (LASIK / SMILE / PRK / ICL), which reshapes the cornea to fix the refractive error.',
  ].join('\n'),
);

const reply = [
  '## What does not work',
  '',
  ...Array.from(
    { length: 9 },
    (_, i) =>
      `- **Point ${i + 1}:** Cross-linking is the real thing under study, but it stiffens the sclera and stops progression — it does not shorten axial length by 1.5 mm, and adult axial elongation continues at about 0.05–0.1 mm/yr.`,
  ),
  '',
  '## What actually works for a –5.00 D adult myope',
  '',
  '- **Refractive surgery (LASIK/SMILE/PRK/ICL):** corrects myopia by reshaping the cornea/anterior chamber without anatomically shortening the eye.',
  '- **Monitoring** — regular refraction + axial-length measurement.',
  '',
  'So for the stated target, the only clinically available routes are refractive correction (surgical) and monitoring.',
  '',
  'Report written to: `do-not-stop-until-confident-you/notes.md`',
].join('\n');

const { page, check, finish } = await launchApp('premium-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};
try {
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await page.evaluate((text) => {
    const pi = window.__pi_store().getState();
    pi.appendUser('Can a compound system shorten an adult eye by 1.5 mm?');
    pi.appendAssistantText(text);
  }, reply);
  await sleep(800);
  report.seeded = await page.evaluate((file) => {
    const pi = window.__pi_store().getState();
    const last = pi.messages.at(-1);
    const store = window.__present_store?.();
    if (store === undefined) return 'no store';
    store.getState().add({
      path: file,
      note: 'Feasibility report',
      chat: pi.session?.sessionFile ?? '',
      afterMessageId: last?.id,
    });
    return { byChat: Object.keys(store.getState().byChat), session: pi.session?.sessionFile ?? null };
  }, notes);
  await sleep(1800);
  // The card's body opens the file in the canvas.
  const card = await page.$('.pd-present-card');
  report.card = card !== null;
  if (card !== null) {
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: path.join(OUT, `${THEME}-card.png`) });
    await page.evaluate(() => {
      const c = window.__pi_canvas?.();
      return c?.getState().tabs.length;
    });
    const body = await page.$('.pd-present-card-body, .pd-present-card-main');
    await (body ?? card).click({ position: { x: 40, y: 20 } }).catch(() => undefined);
    await sleep(1800);
  }
  await page.mouse.move(400, 400);
  // The thread scrolled so a line of text crosses the top edge.
  await page.evaluate(() => {
    const s = document.querySelector('[data-testid="chat-scroll"]');
    s.scrollTop = s.scrollHeight;
  });
  await sleep(300);
  await page.evaluate(() => {
    const s = document.querySelector('[data-testid="chat-scroll"]');
    s.scrollTop -= 13;
  });
  await sleep(500);
  await page.screenshot({ path: path.join(OUT, `${THEME}-window.png`) });

  report.chat = await page.evaluate(() => {
    const s = document.querySelector('[data-testid="chat-scroll"]');
    const fade = (el) => {
      for (let n = el, d = 0; n !== null && d < 4; n = n.parentElement, d++) {
        const m = getComputedStyle(n).maskImage;
        if (m !== 'none' && m !== '') return { depth: d, mask: m.slice(0, 120) };
      }
      return null;
    };
    const code = document.querySelector('[data-testid="chat-scroll"] .pd-prose code');
    const prose = document.querySelector('[data-testid="chat-scroll"] .pd-prose p, [data-testid="chat-scroll"] .pd-prose li');
    const cs = (el, keys) => {
      if (el === null) return null;
      const c = getComputedStyle(el);
      return Object.fromEntries(keys.map((k) => [k, c[k]]));
    };
    return {
      topFade: fade(s),
      code: cs(code, ['fontFamily', 'fontSize', 'backgroundColor', 'color', 'boxShadow', 'padding', 'borderRadius']),
      prose: cs(prose, ['fontFamily', 'fontSize', 'lineHeight', 'fontWeight', 'letterSpacing', 'webkitFontSmoothing', 'fontOpticalSizing', 'fontFeatureSettings']),
    };
  });

  // Canvas: is rendered text selectable? A real drag across a paragraph.
  report.canvas = await page.evaluate(() => {
    const panel = document.querySelector('.pd-canvas-tabpanel');
    const p = panel?.querySelector('p, li, h1');
    return {
      panel: panel !== null && panel !== undefined,
      target: p?.textContent?.slice(0, 40) ?? null,
      userSelect: p ? getComputedStyle(p).userSelect : null,
      rect: p ? p.getBoundingClientRect().toJSON() : null,
    };
  });
  if (report.canvas.rect !== null) {
    const r = report.canvas.rect;
    await page.mouse.move(r.x + 4, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + Math.min(240, r.width - 8), r.y + r.height / 2, { steps: 8 });
    await page.mouse.up();
    report.canvas.selected = await page.evaluate(() => window.getSelection()?.toString() ?? '');
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
  }

  // Breadcrumb: any two text pieces that overlap, and the view switch's width.
  report.bar = await page.evaluate(() => {
    const parts = [...document.querySelectorAll('.pd-canvas-crumb-label, .pd-canvas-crumb-sep')];
    const rects = parts.map((e) => {
      const r = e.getBoundingClientRect();
      return { t: (e.textContent ?? '›').trim() || '›', l: Math.round(r.left), r: Math.round(r.right) };
    });
    let overlapPx = 0;
    for (let i = 1; i < rects.length; i++) overlapPx = Math.max(overlapPx, rects[i - 1].r - rects[i].l);
    const toggle = document.querySelector('.pd-canvas-view-toggle');
    return {
      rects,
      overlapPx,
      toggleWidth: toggle ? Math.round(toggle.getBoundingClientRect().width) : null,
      toggleText: toggle?.textContent ?? null,
    };
  });
  const bar = await page.$('.pd-canvas-opbar, .pd-canvas-operation-bar');
  await bar?.screenshot({ path: path.join(OUT, `${THEME}-bar.png`) }).catch(() => undefined);
  const foot = await page.$('.pd-sidebar-footer, [data-testid="profile-button"]');
  await foot?.screenshot({ path: path.join(OUT, `${THEME}-foot.png`) }).catch(() => undefined);

  console.log(JSON.stringify(report, null, 1));
  writeFileSync(path.join(OUT, `${THEME}-read.json`), JSON.stringify(report, null, 1));
  check(report.canvas.panel === true, 'the file is open in the canvas');
  check((report.canvas.selected ?? '').length > 3, `canvas text selects: "${report.canvas.selected}"`);
  check(report.bar.overlapPx <= 0, `no breadcrumb text overlaps: ${report.bar.overlapPx}px`);
  check(report.chat.topFade !== null, 'the chat fades at its top edge');
  check(report.bar.toggleWidth < 70, `the view switch is icons only: ${report.bar.toggleWidth}px`);
} finally {
  await finish();
}
