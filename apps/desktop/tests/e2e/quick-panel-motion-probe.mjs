/**
 * THE QUICK PANEL'S MOTION, FRAME BY FRAME — headless.
 *
 * The user (2026-10-09): opening Commands "shows the whole window as white and
 * then fills it in statically", and the top-right ✕ "flashes white rather than
 * pressing esc which does a clean animation". Both were the window: an opaque
 * frame resized (or hidden) by macOS before the page caught up. Now the window
 * is transparent and never resized to its content; every grow and fade is a
 * CSS transition or animation — which a probe can PAUSE and SEEK, so each
 * frame of it is a picture, deterministically:
 *
 *   0. the summon: the panel springs in (grows past its size, settles back —
 *      the user asked for "a little wobble in or a sizing", not a plain fade);
 *   1. ⌘K from the compact field: the card unfolding under it;
 *   2. an answer's card growing as it arrives;
 *   3. Esc on a thread: the panel shrinking as it fades (main hides the window after).
 *
 * Every frame is checked for a white flash: no pixel row of the frame may be
 * an unbroken run of near-white across the panel's width where the stand-in
 * desktop should show (the old failure was a whole white window).
 *
 * Frames go to deliverables/hotkey-ui/motion/motion-*.png (not kept in git; the
 * strip-*.png beside them are those frames side by side).
 *
 * Usage (build first): node apps/desktop/tests/e2e/quick-panel-motion-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'quick-panel.json');
const OUT = process.env.QUICK_SHOTS ?? path.join(REPO_ROOT, 'deliverables', 'hotkey-ui', 'motion');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('quick-panel-motion');
writeFileSync(
  path.join(home, '.pi', 'desktop', 'settings.json'),
  `${JSON.stringify({ modelSelection: { mode: 'tier', tier: 'balanced' }, loadVision: false }, null, 2)}\n`,
);

const { app, page, check, finish } = await launchApp('quick-panel-motion', {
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
await sleep(600);

/* The same stand-in desktop the main probe paints behind the transparent window. */
async function backdrop(mode) {
  await panel.evaluate((m) => {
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
      `position:fixed;inset:0;z-index:-1;pointer-events:none;background:${
        m === 'dark'
          ? 'linear-gradient(140deg,#1c2733 0%,#2a2537 55%,#38291f 100%)'
          : 'linear-gradient(140deg,#9fb8d3 0%,#cbbfdc 55%,#efd6c0 100%)'
      }`,
    );
  }, mode);
}

/**
 * Catch every transition the moment it starts and hold it at its first frame.
 * (They start a frame or two apart — the card's height follows a measurement —
 * so a loop watches until the action's last one has begun.)
 */
async function arm() {
  await panel.evaluate(() => {
    window.__held = new Set();
    window.__arm = setInterval(() => {
      for (const a of document.getAnimations()) {
        // Transitions only: a shimmer or a spinner loops forever and has no frames to step.
        if (window.__held.has(a) || !Number.isFinite(a.effect?.getComputedTiming().endTime ?? NaN))
          continue;
        a.pause();
        a.currentTime = 0;
        window.__held.add(a);
      }
    }, 4);
  });
}

/** Stop watching; how long the longest held transition runs. */
async function freeze() {
  await sleep(250);
  return panel.evaluate(() => {
    clearInterval(window.__arm);
    const all = [...window.__held];
    return Math.max(0, ...all.map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0)));
  });
}

async function seek(ms) {
  await panel.evaluate((t) => {
    for (const a of window.__held) a.currentTime = t;
  }, ms);
  await sleep(40);
}

async function release() {
  await panel.evaluate(() => {
    for (const a of window.__held) a.finish();
  });
  await sleep(100);
}

/**
 * A white flash: the panel's window painting white where the desktop belongs.
 * Sample the far right of the frame — always outside the panel (the window's
 * transparent inset) — and require it to be the stand-in desktop, not white.
 */
async function whiteFlash(buf) {
  return panel.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const x = img.width - 6;
    let white = 0;
    for (let y = 0; y < img.height; y += 8) {
      const [r, gg, bb] = g.getImageData(x, y, 1, 1).data;
      if (r > 245 && gg > 245 && bb > 245) white++;
    }
    return white;
  }, buf.toString('base64'));
}

/** Frames of whatever transition `act` sets off (after `prepare`), at even steps across it. */
async function film(name, { prepare = async () => {}, act }, steps = 6) {
  for (const mode of ['light', 'dark']) {
    await backdrop(mode);
    await prepare(mode);
    await sleep(150);
    await arm();
    await act(mode);
    // Held from their first frame: the frames below are the transitions' own.
    const total = await freeze();
    const frames = [];
    for (let i = 0; i < steps; i++) {
      const t = Math.round((total * i) / (steps - 1));
      await seek(t);
      const buf = await panel.screenshot();
      const file = path.join(OUT, `motion-${name}-${mode}-${String(i).padStart(2, '0')}.png`);
      writeFileSync(file, buf);
      const white = await whiteFlash(buf);
      check(white === 0, `${name} ${mode} frame ${i} (${t}ms) shows white where the desktop is`);
      frames.push({ t, white });
    }
    await release();
    console.log(
      `${name} ${mode}: ${total}ms, frames ${frames.map((f) => `${f.t}ms${f.white ? ' WHITE' : ''}`).join(' · ')}`,
    );
  }
}

const reset = async () => {
  const s = await panel.evaluate(() => window.piDesktop.invoke('quick:debug', { op: 'state' }));
  if (!s.result.visible) {
    await panel.evaluate(() =>
      window.piDesktop.invoke('quick:debug', { op: 'press', params: { action: 'summon' } }),
    );
    await panel.waitForSelector('[data-testid="quick-panel"][data-shown="true"]');
  }
  // Home, whatever the last film left open.
  await panel.evaluate(() => window.__quick_store?.getState().set({ view: 'home' }));
  if ((await panel.$('[data-testid="quick-palette"]')) !== null)
    await panel.keyboard.press('Escape');
  await sleep(500);
};

try {
  // 0. The summon: the panel springs in.
  await film(
    'summon',
    {
      prepare: async () => {
        await reset();
        await panel.keyboard.press('Escape');
        await panel.waitForSelector('[data-testid="quick-panel"][data-shown="false"]');
        await sleep(400);
      },
      act: async () => {
        await panel.evaluate(() =>
          window.piDesktop.invoke('quick:debug', { op: 'press', params: { action: 'summon' } }),
        );
        await panel.waitForSelector('[data-testid="quick-panel"][data-shown="true"]');
      },
    },
    8,
  );

  // 1. ⌘K from the compact field: the card unfolds; the window does not move.
  await film('commands', {
    prepare: async () => {
      await reset();
    },
    act: async () => {
      await panel.keyboard.press('Meta+k');
    },
  });
  // 2. An answer arriving: the card unfolds under the field as it streams.
  await film('answer', {
    prepare: async () => {
      await reset();
      await panel.keyboard.press('Meta+n');
      await panel.waitForSelector('[data-testid="quick-panel"][data-face="compact"]');
      await sleep(400);
      await panel.fill('[data-testid="quick-input"]', 'What is the capital of Portugal?');
    },
    act: async () => {
      await panel.press('[data-testid="quick-input"]', 'Enter');
      await panel.waitForSelector('[data-testid="quick-reply-actions"]', { timeout: 15_000 });
    },
  });

  // 3. Esc on the thread: it shrinks as it fades, then the window goes.
  await film('close', {
    prepare: async () => {
      await reset();
    },
    act: async () => {
      await panel.keyboard.press('Escape');
      await panel.waitForSelector('[data-testid="quick-panel"][data-shown="false"]');
    },
  });
  const s = await panel.evaluate(() => window.piDesktop.invoke('quick:debug', { op: 'state' }));
  check(s.result.visible === false, 'Esc put the panel away');
  check(s.result.panelShownOnScreen === false, 'the panel was shown on screen');
} catch (e) {
  check(false, `motion probe ran to the end — ${String(e).slice(0, 400)}`);
}

await finish();
