/**
 * NEUTRAL-PALETTE CANDIDATES, worn by the real app.
 *
 * The user (2026-10-17): "our background shades of black/various greys and white
 * feel not so great to me, both oai/anthropic have their own unique styles that
 * are recognizable clean, not generic feeling (especially anthropic) and are
 * polished." The candidates are data (deliverables/palette-2026-10-17/
 * palettes.py → palettes.json); each is injected at runtime as one <style>
 * under the theme's own selector (appended later, so it wins), with no rebuild.
 * For each candidate, light and dark, this shoots:
 *   chat     — a seeded thread (reply with a code block, file cards), the sidebar
 *              with chats, the composer;
 *   models   — the Models page;
 *   settings — Settings (through the profile menu);
 *   menu     — the composer's model menu, open (a popover over the page).
 *
 *   PALETTES=…/palettes.json OUT=… node tests/e2e/palette-look.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const PALETTES = JSON.parse(readFileSync(process.env.PALETTES ?? '', 'utf8'));
const OUT = process.env.OUT ?? path.join(process.cwd(), '.corp-runs', 'palette-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('palette-look');
const sessionsDir = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(sessionsDir, { recursive: true });
const l = (o) => JSON.stringify(o);
[
  'Plan the bonsai launch',
  'Fix the watering schedule bug',
  'Draft the care guide',
  'Q3 revenue chart',
].forEach((text, i) => {
  writeFileSync(
    path.join(sessionsDir, `s${i}.jsonl`),
    [
      l({
        type: 'session',
        version: 3,
        id: `sess-${i}`,
        timestamp: 't',
        cwd: path.join(home, 'Bobble', `c${i}`),
      }),
      l({
        type: 'message',
        id: 'u1',
        parentId: null,
        timestamp: 't',
        message: { role: 'user', content: text, timestamp: 1 },
      }),
    ].join('\n'),
  );
});
const work = path.join(home, 'Bobble', 'work');
mkdirSync(work, { recursive: true });
for (const f of ['care-guide.pdf', 'growth-log.xlsx']) writeFileSync(path.join(work, f), 'x');

const REPLY = [
  '## Watering, by season',
  '',
  'Junipers want the soil to **almost** dry between waterings. The schedule below keeps that rhythm:',
  '',
  '- **Spring:** every 2–3 days, mornings',
  '- **Summer:** daily, twice in a heatwave',
  '- **Winter:** weekly; check the soil first',
  '',
  '```ts',
  'export function nextWatering(season: Season, lastMs: number): number {',
  '  const days = { spring: 2.5, summer: 1, autumn: 3, winter: 7 }[season];',
  '  return lastMs + days * 86_400_000;',
  '}',
  '```',
  '',
  'I put the full guide and the log beside this chat.',
].join('\n');

const { page, check, finish } = await launchApp('palette-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
const apply = (css) =>
  page.evaluate((text) => {
    document.getElementById('pd-palette')?.remove();
    if (text === '') return;
    const s = document.createElement('style');
    s.id = 'pd-palette';
    s.textContent = text;
    document.head.appendChild(s);
  }, css);
const cssFor = (p) =>
  ['light', 'dark']
    .filter((m) => p.css[m] !== undefined)
    .map(
      (m) =>
        `:root[data-flavor='bobble'][data-mode='${m}'] {\n${Object.entries(p.css[m])
          .map(([k, v]) => `  ${k}: ${v};`)
          .join('\n')}\n}`,
    )
    .join('\n');
const setMode = (m) =>
  page.evaluate((mode) => document.documentElement.setAttribute('data-mode', mode), m);

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The thread: a question, a reply with a code block, two files handed over.
  await page.evaluate((reply) => {
    const st = window.__pi_store?.().getState();
    st?.appendUser('How often should I water the juniper, and can you make me a care guide?');
    st?.appendAssistantText(reply);
  }, REPLY);
  await sleep(500);
  await page.evaluate(
    (files) => {
      const chat = window.__pi_store?.().getState().session?.sessionFile ?? '';
      for (const f of files) window.__present_store?.().getState().add({ path: f, chat });
    },
    ['care-guide.pdf', 'growth-log.xlsx'].map((f) => path.join(work, f)),
  );
  await sleep(1200);

  for (const p of PALETTES) {
    await apply(cssFor(p));
    for (const mode of ['light', 'dark']) {
      await setMode(mode);
      await page.mouse.move(700, 450);
      await sleep(450);
      writeFileSync(path.join(OUT, `${p.id}-chat-${mode}.png`), await page.screenshot());
    }
  }

  // The Models page.
  await page.click('[data-testid="nav-model-management"]');
  await page
    .waitForSelector('[data-testid="curated-families"]', { timeout: 20_000 })
    .catch(() => undefined);
  await sleep(1500);
  for (const p of PALETTES) {
    await apply(cssFor(p));
    for (const mode of ['light', 'dark']) {
      await setMode(mode);
      await sleep(400);
      writeFileSync(path.join(OUT, `${p.id}-models-${mode}.png`), await page.screenshot());
    }
  }

  // Settings.
  await page.click('[data-testid="profile-button"]', { timeout: 5000 });
  await sleep(500);
  const settingsOpen = await page
    .click('[data-testid="open-settings"]', { timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  check(settingsOpen, 'Settings did not open');
  await sleep(1200);
  for (const p of PALETTES) {
    await apply(cssFor(p));
    for (const mode of ['light', 'dark']) {
      await setMode(mode);
      await sleep(400);
      writeFileSync(path.join(OUT, `${p.id}-settings-${mode}.png`), await page.screenshot());
    }
  }
  await page.keyboard.press('Escape');
  await page.click('[data-testid="settings-back"]', { timeout: 3000 }).catch(() => undefined);
  await sleep(600);

  // The chat again, with the composer's model menu open over it.
  await page.click('[data-testid="nav-new-chat"]', { timeout: 3000 }).catch(() => undefined);
  await sleep(400);
  await page
    .locator('.pd-sidebar >> text=How often should I water')
    .first()
    .click({ timeout: 3000 })
    .catch(() => undefined);
  await sleep(800);
  const menuOpen = await page
    .getByText('Balanced', { exact: true })
    .first()
    .click({ timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  await sleep(700);
  if (menuOpen) {
    for (const p of PALETTES) {
      await apply(cssFor(p));
      for (const mode of ['light', 'dark']) {
        await setMode(mode);
        await sleep(400);
        writeFileSync(path.join(OUT, `${p.id}-menu-${mode}.png`), await page.screenshot());
      }
    }
  }
  check(menuOpen, 'the model menu did not open');
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await finish();
}
