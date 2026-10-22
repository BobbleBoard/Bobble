/**
 * THE CONTEXT WINDOW, SIZED FROM THE MODEL FILE AND CHOSEN BY THE USER (the
 * user, 2026-10-20: "budgeting 12gb for model we can have a ~200k context
 * window?" and "a context override slider that allows putting it up as high
 * as possible").
 *
 * Launches Qwen3.5 4B (hybrid: 8 of 32 layers keep the whole history) pinned
 * to 32k by a saved override, and checks:
 *   - the launch read the model's real per-token cost and logged its automatic
 *     window and how far it fits;
 *   - the status carries the window, the automatic choice and the maximum;
 *   - changing the override relaunches the server with the new `-c`;
 *   - the Context card's slider, moved with the keyboard, does the same;
 * and photographs the card in light and dark.
 *
 *   OUT=… node tests/e2e/context-window-probe.mjs
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'qwen3.5-4b-mtp';
const OUT = process.env.OUT ?? path.join(tmpdir(), 'context-window');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('context-window');
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  JSON.stringify({
    userMode: 'power',
    modelSelection: { mode: 'model', modelId: MODEL },
    contextOverrides: { [MODEL]: 32_768 },
  }),
);

const { app, page, check, finish } = await launchApp('context-window', {
  realCache: true,
  env: { HOME: home, PI_BIN: undefined, HF_HOME: path.join(homedir(), '.cache', 'huggingface') },
  waitFor: '[data-testid="composer-input"]',
  timeout: 120_000,
});
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
for (const s of [app.process().stderr, app.process().stdout]) {
  s?.on('data', (c) => appendFileSync(APP_LOG, c));
}
/** The `-c` of the probe app's own llama-server (a child of its process tree). */
function serverWindow() {
  const root = app.process().pid;
  const ps = execFileSync('ps', ['-Ao', 'pid=,ppid=,args='], { encoding: 'utf8' });
  const rows = ps
    .split('\n')
    .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean);
  const kids = new Set([root]);
  for (let i = 0; i < 6; i++)
    for (const r of rows) if (kids.has(Number(r[2]))) kids.add(Number(r[1]));
  const srv = rows.find((r) => kids.has(Number(r[1])) && /llama-server/.test(r[3]));
  const m = srv?.[3].match(/ -c (\d+)/);
  return m ? Number(m[1]) : null;
}
const status = () => page.evaluate(() => window.__llm_store?.().getState().status.model ?? null);
async function waitWindow(n, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < 180_000) {
    const m = await status();
    const ready = await page.evaluate(
      () => window.__llm_store?.().getState().status.phase === 'ready',
    );
    if (ready && m?.contextWindow === n) return m;
    await sleep(1000);
  }
  check(false, `${label}: the window never became ${n}`);
  return null;
}

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => typeof window.__llm_store === 'function', undefined, {
    timeout: 60_000,
  });
  await page.evaluate(async (modelId) => {
    await window.piDesktop.invoke('llm:start-server', { modelId });
  }, MODEL);
  const first = await waitWindow(32_768, 'launch with the saved override');
  console.log('  status:', JSON.stringify(first));
  const line = readFileSync(APP_LOG, 'utf8')
    .split('\n')
    .find((l) => l.includes(`[pi-ctx] ${MODEL}:`));
  console.log('  log:', line ?? '(none)');
  check(line !== undefined, 'the launch did not log the model file cost');
  /* The automatic window follows the memory free at launch (context-cap.ts
     availableGB): past 64k on a roomy Mac, never past it on a tight or swapping
     one, never under the 32k every launch used to get. */
  const freeGB = Number(line?.match(/; ([\d.]+) GB free now/)?.[1] ?? Number.NaN);
  const swapping = /\(swapping,/.test(line ?? '');
  const autoWin = first?.contextAuto ?? 0;
  console.log(
    `  free at launch: ${freeGB} GB${swapping ? ' (swapping)' : ''}, automatic ${autoWin}`,
  );
  check(autoWin >= 32_768, `automatic window ${autoWin} is under 32k`);
  if (freeGB >= 12 && !swapping) {
    check(autoWin >= 65_536, `automatic window ${autoWin} is not past 64k with ${freeGB} GB free`);
  }
  if (freeGB < 6 || swapping) {
    check(
      autoWin <= 65_536,
      `automatic window ${autoWin} is past 64k on a tight Mac (${freeGB} GB)`,
    );
  }
  check(
    (first?.contextMax ?? 0) >= (first?.contextAuto ?? 0),
    'the maximum is below the automatic window',
  );
  check(serverWindow() === 32_768, `server -c is ${serverWindow()}, not 32768`);

  // The override changes → the server comes back with the new window.
  await page.evaluate(
    (m) =>
      window
        .__settings_store()
        .getState()
        .update({ contextOverrides: { [m]: 49_152 } }),
    MODEL,
  );
  await waitWindow(49_152, 'override to 48k');
  console.log('  after override: server -c', serverWindow());
  check(serverWindow() === 49_152, `server -c is ${serverWindow()} after the override, not 49152`);

  // The Context card's slider, one rung down with the keyboard.
  await page.evaluate(() => window.__overview_store?.().getState().setOpen?.(true));
  await sleep(800);
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(400);
    const card = await page.$('[data-testid="overview-context"]');
    if (card) writeFileSync(path.join(OUT, `context-card-${mode}.png`), await card.screenshot());
  }
  const slider = await page.$('[data-testid="overview-context-window-slider"]');
  check(slider !== null, 'no window slider in the Context card');
  if (slider !== null) {
    await slider.focus();
    await page.keyboard.press('ArrowLeft');
    await waitWindow(32_768, 'slider one rung down');
    console.log('  after slider: server -c', serverWindow());
    check(serverWindow() === 32_768, `server -c is ${serverWindow()} after the slider, not 32768`);
  }
  const saved = JSON.parse(readFileSync(path.join(home, '.bobble', 'settings.json'), 'utf8'));
  console.log('  saved override:', JSON.stringify(saved.contextOverrides));

  // "Back to automatic" clears the override: the server returns to the automatic
  // window, the thumb sits on the automatic notch, and the card says so.
  // The automatic window is chosen afresh at this launch, from what is free now.
  await page.click('.pd-ctx-window-reset');
  let back = null;
  for (const t0 = Date.now(); Date.now() - t0 < 180_000; await sleep(1000)) {
    const m = await status();
    const ready = await page.evaluate(
      () => window.__llm_store?.().getState().status.phase === 'ready',
    );
    if (ready && m !== null && m.contextOverride === undefined) {
      back = m;
      break;
    }
  }
  check(back !== null, 'back to automatic: the server never came back without the override');
  console.log('  after reset:', JSON.stringify(back), 'server -c', serverWindow());
  check(
    back?.contextWindow === back?.contextAuto,
    'after the reset the window is not the automatic one',
  );
  check(
    serverWindow() === back?.contextWindow,
    `server -c is ${serverWindow()}, status says ${back?.contextWindow}`,
  );
  await sleep(600);
  const value = await page.textContent('[data-testid="overview-context-window-value"]');
  console.log('  value:', value);
  check(/· automatic$/.test(value ?? ''), `the card does not say automatic: ${value}`);
  check((await page.$('.pd-ctx-window-reset')) === null, 'the reset link is still shown');
  const cleared = JSON.parse(readFileSync(path.join(home, '.bobble', 'settings.json'), 'utf8'));
  check(
    cleared.contextOverrides?.[MODEL] === undefined,
    `override not cleared: ${JSON.stringify(cleared.contextOverrides)}`,
  );
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(400);
    const card = await page.$('[data-testid="overview-context"]');
    if (card)
      writeFileSync(
        path.join(OUT, `context-card-auto-${mode}.png`),
        await card.screenshot({ scale: 'device' }),
      );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
