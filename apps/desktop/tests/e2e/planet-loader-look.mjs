/**
 * THE PLANET LOADER, LOOKED AT (D58, the user 2026-11-28): "replacing current
 * icon and loading animation anywhere they appear, don't have it completely
 * stop, just change speed but always having the rotary 'motion'".
 *
 * No model. Two places, each on the dark and the light theme:
 *  - the working row's mark (WorkingMark, 12 px), with a reply streaming;
 *  - an audio take being made (BobbleLoader, filled card: the planet path).
 * Each is sampled every 90 ms for two loops: every sample must differ from
 * the one before (it never rests), the ink must follow the theme, and a strip
 * of frames is written for a person to look at.
 *
 *   OUT=… node tests/e2e/planet-loader-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd58-mark-and-loader', 'in-app');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('planet-loader');
const { page, check, finish } = await launchApp('planet-loader', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const cdp = await page.context().newCDPSession(page);
const shoot = async (name, sel, pad, scale = 2) => {
  const b = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, sel);
  if (b === null) return false;
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: {
      x: Math.max(0, b.x - pad),
      y: Math.max(0, b.y - pad),
      width: b.width + pad * 2,
      height: b.height + pad * 2,
      scale,
    },
  });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
  return true;
};
const setTheme = (mode) =>
  page.evaluate((m) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', m);
  }, mode);

/** Sample a canvas `n` times, `ms` apart: how many samples differ from the
 * one before, how many pixels are inked, and the ink's colour. */
const sample = (sel, n, ms) =>
  page.evaluate(
    async ([sel, n, ms]) => {
      const c = document.querySelector(sel);
      if (!(c instanceof HTMLCanvasElement)) return null;
      const ctx = c.getContext('2d');
      let prev = null;
      let changed = 0;
      let inked = 0;
      for (let k = 0; k < n; k++) {
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let sum = 0;
        let lit = 0;
        for (let i = 3; i < d.length; i += 4) {
          sum = (sum * 31 + d[i] + d[i - 1]) >>> 0;
          if (d[i] > 0) lit++;
        }
        if (prev !== null && sum !== prev) changed++;
        prev = sum;
        inked = Math.max(inked, lit);
        await new Promise((r) => setTimeout(r, ms));
      }
      return {
        changed,
        of: n - 1,
        inked,
        px: c.width,
        ink: getComputedStyle(c).color,
      };
    },
    [sel, n, ms],
  );

try {
  await page.setViewportSize({ width: 1280, height: 800 });
  // A Retina screen (the hidden test window is 1x): the canvases size by it.
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 20_000,
  });

  /* ── the working row ── */
  await page.evaluate(() => {
    const store = window.__pi_store();
    store.setState((s) => ({
      agent: { ...s.agent, isStreaming: true, agentStartedAt: Date.now() },
      messages: [
        { kind: 'user', id: 'u1', text: 'make a motion graphic', timestamp: 1 },
        {
          kind: 'assistant',
          id: 'a1',
          timestamp: 2,
          isStreaming: true,
          blocks: [
            { type: 'thinking', thinking: 'Planning the scenes.' },
            { type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'motion render' } },
          ],
        },
      ],
      runningToolCalls: ['c1'],
    }));
  });
  const inks = {};
  for (const mode of ['dark', 'light']) {
    await setTheme(mode);
    await sleep(900);
    const s = await sample('canvas.pd-working-mark', 41, 90);
    console.log('working', mode, JSON.stringify(s));
    check(s !== null, `[${mode}] the working row has the planet canvas`);
    if (s === null) continue;
    inks[mode] = s.ink;
    check(s.changed === s.of, `[${mode}] it never rests: ${s.changed} of ${s.of} samples moved`);
    check(s.inked > 20, `[${mode}] it is drawn (${s.inked} inked pixels of ${s.px}²)`);
    await shoot(`working-row-${mode}`, '.pd-working-mark', 60);
    for (let k = 0; k < 12; k++) {
      await shoot(`working-mark-${mode}-${String(k).padStart(2, '0')}`, '.pd-working-mark', 2, 8);
      await sleep(150);
    }
  }
  check(
    inks.dark !== undefined && inks.dark !== inks.light,
    `the ink follows the theme (${inks.dark} on dark, ${inks.light} on light)`,
  );
  await page.evaluate(() => {
    window.__pi_store().setState((s) => ({
      agent: { ...s.agent, isStreaming: false },
      messages: [],
      runningToolCalls: [],
    }));
  });

  /* ── an audio take being made (BobbleLoader, the planet path) ── */
  await page.waitForFunction(
    () =>
      typeof window.__workspace_layout === 'function' &&
      typeof window.__modality_store === 'function' &&
      typeof window.__studio_jobs === 'function',
    undefined,
    { timeout: 20_000 },
  );
  await page.evaluate(() => window.__workspace_layout().getState().setLayout('audio', 'editor'));
  await page.evaluate(() => window.__modality_store().getState().setView('audio'));
  await page.waitForSelector('[data-testid="audio-editor"]', { timeout: 15_000 });
  await page.waitForFunction(() => typeof window.__audio_editor === 'function', undefined, {
    timeout: 10_000,
  });
  await page.evaluate(() => {
    window.__studio_jobs().setState((s) => ({
      slots: {
        ...s.slots,
        audio: {
          busy: true,
          error: null,
          job: { cancellable: true, prompt: 'a short reading', startedAt: Date.now() - 6000 },
        },
      },
    }));
    window.__audio_editor().setState({ running: { kind: 'card', sentences: 3, takes: 3 } });
  });
  await page.waitForSelector('[data-testid="audio-pending"]', { timeout: 5000 });
  for (const mode of ['dark', 'light']) {
    await setTheme(mode);
    await page.mouse.move(1000, 60);
    await sleep(900);
    const s = await sample('[data-testid="audio-pending"] canvas.pd-bobble-canvas', 41, 90);
    console.log('audio', mode, JSON.stringify(s));
    check(s !== null, `[${mode}] the audio card has its loader canvas`);
    if (s === null) continue;
    check(s.changed === s.of, `[${mode}] the audio loader never rests: ${s.changed} of ${s.of}`);
    check(s.inked > 200, `[${mode}] the planet is drawn (${s.inked} inked pixels)`);
    await shoot(`audio-card-${mode}`, '[data-testid="audio-pending"]', 16, 1);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
