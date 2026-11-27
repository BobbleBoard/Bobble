/**
 * STORAGE, LOOKED AT CLOSELY (the user, 2026-11-27, over a power-mode shot of
 * the page: "visually inspect, audit and fix this storage managing UI, some
 * parts look way lower quality than others").
 *
 * Read-only against the REAL library (a probe never migrates; this one opens,
 * expands, clicks a model and scrolls, nothing is removed or moved). Power mode,
 * the Bobble flavor, light, at the window size of the user's shot. Shots:
 *
 *   1-top        the page at rest
 *   2-model      a chat model picked, its pane open (the user's shot)
 *   3-scrolled   scrolled so the Models folder card meets the toolbar's edge
 *   4-open       the LLM folder open
 *   5-user       the same page in user mode
 *   2x crops: the folder rows, Free up space, the pane, the summary card
 *
 * and the numbers the audit reads: fonts, weights and colours of every text
 * kind on the page, each button's height, radius and fill.
 *
 *   TAG=before|after OUT=… node tests/e2e/storage-polish-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd41-storage'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const AFTER = TAG === 'after';
const MODE = process.env.MODE ?? 'light';

const { page, check, finish } = await launchApp('storage-polish-look', {
  realCache: true,
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const png = async (name, clip) => {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    ...(clip !== undefined ? { clip: { ...clip, scale: 2 } } : {}),
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};
const box = (sel) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, sel);
const crop = async (name, sel, pad = 12) => {
  const b = await box(sel);
  if (b === null || b.height === 0) return;
  await png(name, {
    x: Math.max(0, b.x - pad),
    y: Math.max(0, b.y - pad),
    width: b.width + pad * 2,
    height: b.height + pad * 2,
  });
};

/** Every text kind and control the audit compares, as computed style. */
const audit = () =>
  page.evaluate(() => {
    const st = (el) => {
      if (el === null) return null;
      const c = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        font: c.fontFamily.split(',')[0].replace(/"/g, '').trim(),
        size: c.fontSize,
        weight: c.fontWeight,
        color: c.color,
        bg: c.backgroundColor,
        bgImage: c.backgroundImage.slice(0, 60),
        radius: c.borderRadius,
        shadow: c.boxShadow.slice(0, 80),
        h: Math.round(r.height),
        w: Math.round(r.width),
      };
    };
    const q = (s) => document.querySelector(s);
    return {
      folderName: st(q('[data-testid="storage-library"] .pd-st-name')),
      folderSize: st(q('[data-testid="storage-library"] [data-testid="storage-size"]')),
      folderRow: st(q('[data-testid="storage-library"] .pd-st-row')),
      catHead: st(q('[data-testid="storage-library"] .pd-st-cat-head')),
      suggestTitle: st(q('.pd-st-suggest-title')),
      suggestBtns: [...document.querySelectorAll('.pd-st-suggest-row button')].map((b) => ({
        text: b.textContent,
        ...st(b),
      })),
      suggestIcon: st(
        q('.pd-st-suggest-row .pd-kind-icon, .pd-st-suggest-row [data-testid^="org-avatar"]'),
      ),
      whereLabel: st(q('.pd-st-where')),
      wherePath: st(q('[data-testid="storage-root"]')),
      whereBtns: [...document.querySelectorAll('.pd-st-where button')].map((b) => ({
        text: b.textContent,
        ...st(b),
      })),
      paneTitle: st(q('[data-testid="inspector-name"]')),
      paneSize: st(q('[data-testid="inspector-size"]')),
      paneBtns: [...document.querySelectorAll('.pd-pane-actions button')].map((b) => ({
        text: b.textContent,
        ...st(b),
      })),
      factsDt: st(q('.pd-pane-facts dt')),
      factsDd: st(q('.pd-pane-facts dd')),
      factsCode: st(q('.pd-pane-facts dd code')),
      copyBtn: st(q('.pd-pane-facts button[aria-label="Copy path"]')),
      location: q('[data-testid="inspector-location"]')?.textContent ?? null,
      path: q('.pd-pane-facts dd code')?.textContent ?? null,
      seg: st(q('.pd-st-seg-ctl')),
      select: st(q('[data-testid="storage-select-mode"]')),
      h2: st(q('.pd-models-h2')),
      headline: st(q('[data-testid="storage-free"]')),
    };
  });

try {
  await page.setViewportSize({ width: 1240, height: 860 });
  await page.waitForFunction(() => typeof window.__settings_store === 'function', undefined, {
    timeout: 15_000,
  });
  await page.evaluate((mode) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', mode);
    const s = window.__settings_store();
    s.setState((st) => ({ settings: { ...st.settings, userMode: 'power' } }));
  }, MODE);
  await page.waitForTimeout(600);
  await page.click('[data-testid="nav-model-management"]');
  await page.waitForSelector('[data-testid="models-tab-storage"]', { timeout: 15_000 });
  await page.click('[data-testid="models-tab-storage"]');
  await page.waitForSelector('[data-testid="storage-library"] [data-testid^="storage-row-"]', {
    timeout: 120_000,
  });
  await page.waitForTimeout(800);
  await page.mouse.move(2, 2);
  await png('1-top');
  await crop('c-summary', '[data-testid="storage-summary"]');
  await crop('c-suggest', '[data-testid="storage-suggestions"]');
  await crop('c-folders', '[data-testid="storage-library"]', 8);

  // A chat model under LLM, picked (the user's shot).
  const llm = page.locator('[data-testid="storage-library"] .pd-st-row[data-path$="/LLM"]');
  await llm.locator('button[aria-expanded]').first().click();
  await page.waitForTimeout(500);
  const firstModel = page
    .locator('[data-testid="storage-library"] .pd-st-row[data-depth="1"]')
    .first();
  await firstModel.locator('[data-testid="storage-name"]').click();
  await page.waitForSelector('[data-testid="storage-inspector"]', { timeout: 5000 });
  await page.waitForTimeout(900);
  await page.mouse.move(2, 2);
  await png('2-model');
  await crop('c-pane', '[data-testid="storage-pane"]', 4);
  await crop('c-open-rows', '[data-testid="storage-library"]', 8);
  const a = await audit();
  writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(a, null, 2));
  console.log(JSON.stringify(a, null, 1));

  // Scrolled so the summary card passes under the toolbar's edge.
  const scrolled = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="models-content"]');
    const card = document.querySelector('[data-testid="storage-summary"]');
    const top = el.getBoundingClientRect().top;
    el.scrollTop = card.getBoundingClientRect().height - 70;
    return new Promise((r) =>
      requestAnimationFrame(() =>
        r({
          scrollTop: el.scrollTop,
          contentTop: top,
          mask: getComputedStyle(el).maskImage,
          fade: el.getAttribute('data-fade'),
        }),
      ),
    );
  });
  console.log('scrolled', JSON.stringify(scrolled));
  await page.waitForTimeout(300);
  await png('3-scrolled');
  const ct = await box('[data-testid="models-content"]');
  if (ct !== null) await png('c-edge', { x: ct.x, y: ct.y - 60, width: ct.width, height: 180 });

  // User mode, the same page.
  await page.evaluate(() => {
    document.querySelector('[data-testid="models-content"]').scrollTop = 0;
    const s = window.__settings_store();
    s.setState((st) => ({ settings: { ...st.settings, userMode: 'user' } }));
  });
  await page.waitForTimeout(700);
  await png('5-user');
  const cat = page.locator('[data-testid="storage-cat-text"] .pd-st-cat-head');
  if ((await cat.count()) > 0) {
    await cat.click();
    await page.waitForTimeout(500);
    await page
      .locator('[data-testid="storage-cat-text"] [data-testid="storage-name"]')
      .first()
      .click();
    await page.waitForTimeout(700);
    await page.mouse.move(2, 2);
    await png('6-user-model');
  }

  if (AFTER) {
    check(
      a.folderName?.font !== undefined && !/mono/i.test(a.folderName.font),
      `folder names in the UI face (${a.folderName?.font})`,
    );
    check(
      a.folderSize !== null && !/mono/i.test(a.folderSize.font),
      `folder sizes in the UI face (${a.folderSize?.font})`,
    );
    check(
      a.paneSize !== null && !/fraunces|serif|georgia|new york/i.test(a.paneSize.font),
      `the pane's size in the UI face (${a.paneSize?.font})`,
    );
    check(
      a.location !== null && a.path !== null && !/GGUF/.test(a.location),
      `the pane's Folder line names the real folder (${a.location} for ${a.path})`,
    );
    check(
      a.suggestBtns.length < 2 || new Set(a.suggestBtns.map((b) => b.h)).size === 1,
      `Free up space's buttons share one height (${a.suggestBtns.map((b) => `${b.text} ${b.h}`).join(', ')})`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
