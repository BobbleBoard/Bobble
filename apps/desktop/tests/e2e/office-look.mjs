/**
 * THE OFFICE VIEWER, LOOKED AT. A deck, a doc and a sheet opened as canvas tabs: a shot
 * of each native view and of the whole window, the guest's toolbar as DOM, light and
 * dark. Hidden window, no model.
 *
 *   TAG=before|after DECK=<pptx> DOC=<docx> OUT=<dir> node tests/e2e/office-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = path.join(process.env.OUT ?? '/tmp/office-look', process.env.TAG ?? 'after');
mkdirSync(OUT, { recursive: true });
const DECK = process.env.DECK;
const DOC = process.env.DOC;
const { app, page, finish } = await launchApp('office-look', {
  env: { HOME: probeHome('office-look'), PI_E2E_NO_SERVER: '1' },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const png = (d) => Buffer.from(String(d).replace(/^data:image\/png;base64,/, ''), 'base64');
const guest = (js) =>
  app.evaluate(async ({ webContents }, code) => {
    const g = webContents.getAllWebContents().find((w) => /slides|docs|sheets|office/.test(w.getURL()));
    return g ? g.executeJavaScript(code) : { error: 'no guest' };
  }, js);
const DUMP = `(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; };
  const box = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
  const names = (sel) => [...document.querySelectorAll(sel)].filter(vis).map((e) => (e.getAttribute('title') || e.textContent || e.className).trim().slice(0, 28));
  return {
    ribbon: document.querySelector('.ribbon') ? box(document.querySelector('.ribbon')) : null,
    ribbonVisible: !!document.querySelector('.ribbon') && vis(document.querySelector('.ribbon')),
    tabs: names('.ribbon-tab'),
    qa: names('.qa-btn, .autosave-toggle, .file-tab-wrap'),
    list: document.querySelector('.slide-list') ? box(document.querySelector('.slide-list')) : null,
    thumbs: document.querySelectorAll('.thumb').length,
    toggle: !!document.getElementById('pd-toolbar-toggle'),
    advanced: !!document.getElementById('pd-advanced-toggle'),
    tray: document.documentElement.getAttribute('data-pd-tray'),
    handle: document.getElementById('pd-tray-handle') ? box(document.getElementById('pd-tray-handle')) : null,
    win: [innerWidth, innerHeight],
  };
})()`;
try {
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_canvas === 'function', { timeout: 30_000 });
  await sleep(2500);
  const report = {};
  for (const [name, file, kind] of [['deck', DECK, 'slides'], ['doc', DOC, 'docs']]) {
    if (file === undefined) continue;
    const tabId = await page.evaluate(
      ({ filePath, title }) => window.__pi_canvas().openTab({ kind: 'office', title, filePath }),
      { filePath: file, title: path.basename(file) },
    );
    await sleep(1200);
    await page.evaluate(
      ({ tabId, filePath, kind }) => window.piDesktop.invoke('office:create', { tabId, kind, filePath }),
      { tabId, filePath: file, kind },
    );
    await sleep(7000);
    report[name] = await guest(DUMP);
    const shot = await page.evaluate(({ tabId }) => window.piDesktop.invoke('office:capture', { tabId }), { tabId });
    if (shot?.dataUrl) writeFileSync(path.join(OUT, `${name}-view.png`), png(shot.dataUrl));
    await page.screenshot({ path: path.join(OUT, `${name}-window.png`) });
    if (process.env.REVEAL === '1') {
      report[`${name}Shown`] = await guest(`(() => {
        document.documentElement.setAttribute('data-pd-toolbar', 'shown');
        window.dispatchEvent(new Event('resize'));
        const box = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
        const out = [];
        const walk = (e, d) => {
          if (d > 3) return;
          for (const c of e.children) {
            const r = c.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            out.push(' '.repeat(d) + c.tagName.toLowerCase() + '.' + String(c.className).split(' ').slice(0, 3).join('.') + ' ' + box(c).join(',') + ' ' + (c.children.length === 0 ? (c.getAttribute('title') || c.textContent || '').trim().slice(0, 20) : ''));
            walk(c, d + 1);
          }
        };
        const r = document.querySelector('.ribbon') || document.querySelector('.ribbon-tabs');
        walk(r, 0);
        return out.slice(0, 70).join('\\n');
      })()`);
      await sleep(1200);
      const again = await page.evaluate(({ tabId }) => window.piDesktop.invoke('office:capture', { tabId }), { tabId });
      if (again?.dataUrl) writeFileSync(path.join(OUT, `${name}-shown.png`), png(again.dataUrl));
    }
  }
  console.log(JSON.stringify(report, null, 1));
  writeFileSync(path.join(OUT, 'read.json'), JSON.stringify(report, null, 1));
} finally {
  await finish();
}
