/**
 * HOW THE QUICK PANEL'S FIELD FLOATS OVER ANYTHING — candidate looks, headless.
 *
 * The user (2026-10-17): "something to help just the input bar float a bit
 * better over anything, it maybe seems a little out of place, show some
 * candidate designs". Each candidate is a block of CSS laid over the shipping
 * sheet at runtime (one injected <style>), shot over four stand-in desktops — a
 * light app, a dark app, a photo, a bright gradient — in light and dark.
 *
 *   A  current    the field and its ledge as shipped
 *   B  lifted     same shapes; a deeper, softer shadow, a crisp 0.5px edge, a top highlight
 *   C  one piece  the ledge joins the field as its footer row: one surface floats, with B's lift
 *   D  pill       the field alone (the app and ⌘K move into + / the tools row), rounder, B's lift
 *
 * Shots: deliverables/quick-panel-polish-2026-10-17/float-<cand>-<bg>-<mode>.png and
 * a sheet per mode. BACKDROPS=dir with light-app.png, dark-app.png, photo.png, gradient.png.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'quick-panel.json');
const OUT =
  process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'quick-panel-polish-2026-10-17');
const BACK = process.env.BACKDROPS ?? path.join(OUT, 'backdrops');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LIFT_LIGHT =
  '0 0 0 0.5px rgba(0,0,0,0.10), 0 1px 1px rgba(0,0,0,0.04), 0 6px 14px -4px rgba(0,0,0,0.14), 0 18px 36px -10px rgba(0,0,0,0.26), 0 34px 52px -20px rgba(0,0,0,0.30)';
const LIFT_DARK =
  'inset 0 0.5px 0 rgba(255,255,255,0.10), 0 0 0 0.5px rgba(255,255,255,0.11), 0 2px 4px rgba(0,0,0,0.5), 0 14px 30px -8px rgba(0,0,0,0.62), 0 34px 52px -20px rgba(0,0,0,0.7)';
const lift = `.qp{--qp-shadow:${LIFT_LIGHT}} html[data-mode="dark"] .qp{--qp-shadow:${LIFT_DARK}}`;
/* D′ (the user, 2026-10-17): "D with the 'commands ⌘K' and the app shown in the
   bar itself, with the drop down to A upon pressing command K" — A's own radius
   (18px) and shadow; while the card is closed the app and ⌘K sit in the tools
   row and the ledge is away; once the card opens (⌘K, a thread) A's ledge drops
   back down under the field. */
const PRIME = `.qp[data-face="compact"] .qp-ledge{display:none}
  .qp-inline-ctx{display:none;align-items:center;flex:none;color:var(--pd-text-muted);font-size:12px;line-height:16px}
  .qp[data-face="compact"] .qp-inline-ctx{display:inline-flex}
  .qp-inline-ctx .qp-ledge-app{padding:0 6px}
  .qp-inline-ctx .qp-ic-sep{width:1px;height:14px;background:var(--pd-border-default);margin:0 4px}
  .qp-inline-ctx .qp-ledge-btn{margin-left:0}`;
const PRIME_JS = () => {
  if (document.querySelector('.qp-inline-ctx') !== null) return;
  const ledge = document.querySelector('.qp-ledge');
  const spacer = document.querySelector('.qp-tools-spacer');
  if (ledge === null || spacer === null) return;
  const box = document.createElement('span');
  box.className = 'qp-inline-ctx';
  const appEl = ledge.querySelector('.qp-ledge-app')?.cloneNode(true);
  const btn = ledge.querySelector('.qp-ledge-btn')?.cloneNode(true);
  const sep = document.createElement('span');
  sep.className = 'qp-ic-sep';
  if (appEl) box.append(appEl);
  box.append(sep);
  if (btn) box.append(btn);
  spacer.after(box);
};
const ONLY = process.env.CANDS ? new Set(process.env.CANDS.split(',')) : null;
const ALL = process.env.ONLY_SHIPPED
  ? { S: '' }
  : {
      A: '',
      B: `${lift} .qp-ledge{box-shadow:0 0 0 0.5px rgba(0,0,0,0.08),0 4px 10px -4px rgba(0,0,0,0.18)} html[data-mode="dark"] .qp-ledge{box-shadow:0 0 0 0.5px rgba(255,255,255,0.09),0 4px 10px -4px rgba(0,0,0,0.5)}`,
      C: `${lift}
    .qp-composer{border-radius:var(--pd-radius-surface);box-shadow:var(--qp-shadow);background:var(--pd-bg-raised)}
    .qp-bar{box-shadow:none;border-radius:var(--pd-radius-surface) var(--pd-radius-surface) 0 0;background:transparent}
    .qp-ledge{margin:0;padding:7px 10px 8px 16px;background:transparent;border-radius:0 0 var(--pd-radius-surface) var(--pd-radius-surface);box-shadow:inset 0 0.5px 0 var(--pd-border-subtle)}`,
      D: `${lift} .qp-ledge{display:none} .qp-bar{border-radius:26px}`,
      P: PRIME,
    };
const CANDIDATES = Object.fromEntries(
  Object.entries(ALL).filter(([k]) => ONLY === null || ONLY.has(k)),
);

const home = probeHome('quick-float');
writeFileSync(
  path.join(home, '.pi', 'desktop', 'settings.json'),
  `${JSON.stringify({ modelSelection: { mode: 'tier', tier: 'balanced' }, loadVision: false }, null, 2)}\n`,
);
const { app, page, check, finish } = await launchApp('quick-float', {
  fixture: FIXTURE,
  env: { PI_E2E_NO_SERVER: '1', HOME: home },
  waitFor: '[data-testid="composer-input"]',
});
async function findPanel() {
  for (let i = 0; i < 150; i++) {
    const w = app.windows().find((x) => x.url().includes('quickPanel=1'));
    if (w !== undefined) return w;
    await sleep(100);
  }
  throw new Error('no quick panel window');
}
await page.evaluate(() =>
  window.piDesktop.invoke('quick:debug', { op: 'press', params: { action: 'summon' } }),
);
const panel = await findPanel();
await panel.waitForSelector('[data-testid="quick-panel"][data-shown="true"]', { timeout: 20_000 });
await sleep(700);

const BGS = ['light-app', 'dark-app', 'photo', 'gradient'];
const data = Object.fromEntries(
  BGS.map((b) => [
    b,
    `data:image/png;base64,${readFileSync(path.join(BACK, `${b}.png`)).toString('base64')}`,
  ]),
);

try {
  for (const [cand, css] of Object.entries(CANDIDATES)) {
    for (const mode of ['light', 'dark']) {
      for (const bg of BGS) {
        await panel.evaluate(
          ({ m, url, css }) => {
            document.documentElement.setAttribute('data-flavor', 'bobble');
            document.documentElement.setAttribute('data-mode', m);
            let el = document.getElementById('probe-desktop');
            if (el === null) {
              el = document.createElement('div');
              el.id = 'probe-desktop';
              document.body.prepend(el);
            }
            el.setAttribute(
              'style',
              `position:fixed;inset:0;z-index:-1;pointer-events:none;background:url(${url}) center bottom / cover no-repeat`,
            );
            let st = document.getElementById('qp-candidate');
            if (st === null) {
              st = document.createElement('style');
              st.id = 'qp-candidate';
              document.head.append(st);
            }
            st.textContent = css;
          },
          { m: mode, url: data[bg], css },
        );
        if (cand === 'P') await panel.evaluate(PRIME_JS);
        await panel.mouse.move(2, 2);
        await sleep(350);
        writeFileSync(path.join(OUT, `float-${cand}-${bg}-${mode}.png`), await panel.screenshot());
        if (cand === 'P' && (bg === 'photo' || bg === 'gradient')) {
          // ⌘K: the card opens with Commands and A's ledge drops back down.
          await panel.keyboard.press('Meta+k');
          await sleep(700);
          writeFileSync(path.join(OUT, `float-Pk-${bg}-${mode}.png`), await panel.screenshot());
          await panel.keyboard.press('Escape');
          await sleep(500);
          const shown = await panel.$('[data-testid="quick-panel"][data-shown="true"]');
          if (shown === null) {
            await page.evaluate(() =>
              window.piDesktop.invoke('quick:debug', { op: 'press', params: { action: 'summon' } }),
            );
            await panel.waitForSelector('[data-testid="quick-panel"][data-shown="true"]');
            await sleep(500);
          }
        }
      }
    }
  }
  check(true, 'shot every candidate over every backdrop');
} catch (e) {
  check(false, `probe ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
