/**
 * PAUSE, RESUME AND STOP, LOOKED AT (D23, the user 2026-11-26: "resize/style the
 * pause resume and stop buttons they feel awkward, some are possibly too small given
 * their hover highlight"). And D22's switch that hides Pause.
 *
 * A reply is played into the store as running (no model). Shot, each hovered and
 * measured (the button's box, the glyph inside it, the hover ground):
 *   1-running   — the composer's Pause and Stop beside the mic, hovered in turn;
 *   2-stopped   — the "Session stopped" card: Cancel (counting down), Resume, ×;
 *   3-no-pause  — Settings → Agent → Pause button: Hide, a reply running.
 *
 *   SHOT_DIR=… LABEL=after node tests/e2e/run-buttons-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'run-buttons-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('run-buttons-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

/** A button's box, its glyph's box, and its ground (hovered when `hover`). */
async function measure(sel, hover) {
  const el = page.locator(sel).first();
  if ((await el.count()) === 0) return null;
  if (hover) {
    await el.hover();
    await sleep(250);
  }
  return el.evaluate((b) => {
    const r = b.getBoundingClientRect();
    const g = b.querySelector('svg')?.getBoundingClientRect();
    const cs = getComputedStyle(b);
    return {
      box: `${Math.round(r.width)}x${Math.round(r.height)}`,
      glyph: g ? `${Math.round(g.width)}x${Math.round(g.height)}` : null,
      bg: cs.backgroundColor,
      radius: cs.borderRadius,
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
    };
  });
}

async function zoomShot(name, sel, pad = 36) {
  const box = await page.locator(sel).first().boundingBox();
  if (box === null) return;
  await page.screenshot({
    path: path.join(OUT, `${LABEL}-${name}.png`),
    clip: {
      x: box.x - pad * 3,
      y: box.y - pad,
      width: box.width + pad * 4,
      height: box.height + pad * 2,
    },
  });
}

try {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 15_000,
  });
  const running = async () =>
    page.evaluate(() => {
      const s = window.__pi_store();
      const t = Date.now() - 5000;
      s.setState({
        messages: [
          { kind: 'user', id: 'u1', text: 'Write the release notes', timestamp: t },
          {
            kind: 'assistant',
            id: 'a1',
            timestamp: t + 500,
            blocks: [{ type: 'text', text: 'Here are the notes for this release: the composer' }],
            isStreaming: true,
          },
        ],
        agent: { ...s.getState().agent, isStreaming: true },
        // Held up by the dispatch flag too: the mock pi's own state answers can
        // lower isStreaming under a played-in turn.
        promptInFlight: true,
        pausedChat: null,
      });
    });
  await running();
  await sleep(600);
  const rows = {};
  for (const [name, sel] of [
    ['pause', '[data-testid="composer-pause"]'],
    ['stop', '[data-testid="composer-stop"]'],
    ['mic', '[data-testid="composer-mic"]'],
  ]) {
    rows[name] = { rest: await measure(sel, false) };
  }
  await zoomShot('1-running', '[data-testid="composer-stop"]');
  for (const [name, sel] of [
    ['pause', '[data-testid="composer-pause"]'],
    ['stop', '[data-testid="composer-stop"]'],
  ]) {
    rows[name].hover = await measure(sel, true);
    await zoomShot(`1-running-hover-${name}`, '[data-testid="composer-stop"]');
  }
  console.log('composer keys', JSON.stringify(rows));

  // 2. The stopped card, counting down to carry on.
  await page.mouse.move(10, 10);
  await page.evaluate(() => {
    const s = window.__pi_store();
    s.setState({
      messages: s
        .getState()
        .messages.map((m) => (m.kind === 'assistant' ? { ...m, isStreaming: false } : m)),
      agent: { ...s.getState().agent, isStreaming: false },
      promptInFlight: false,
      pausedChat: {
        sessionFile: s.getState().session?.sessionFile ?? null,
        userText: 'Write the release notes',
        reason: 'interrupted',
        why: 'Bobble was closed during this reply.',
        autoAt: Date.now() + 60_000,
      },
    });
  });
  await sleep(600);
  const card = {};
  for (const [name, sel] of [
    ['cancel', '[data-testid="auto-resume-cancel"]'],
    ['resume', '[data-testid="composer-resume"]'],
    ['dismiss', '[data-testid="composer-discard"]'],
  ]) {
    card[name] = { rest: await measure(sel, false) };
  }
  await zoomShot('2-stopped', '[data-testid="session-stopped"]', 16);
  for (const [name, sel] of [
    ['resume', '[data-testid="composer-resume"]'],
    ['dismiss', '[data-testid="composer-discard"]'],
  ]) {
    card[name].hover = await measure(sel, true);
    await zoomShot(`2-stopped-hover-${name}`, '[data-testid="session-stopped"]', 16);
  }
  console.log('stopped card', JSON.stringify(card));
  await page.mouse.move(10, 10);

  // 3. Pause hidden (Settings → Agent → Pause button: Hide).
  await page.evaluate(() =>
    window.__settings_store?.().getState().update({ showPauseButton: false }),
  );
  await running();
  await sleep(600);
  const hidden = await page.evaluate(() => ({
    pause: document.querySelector('[data-testid="composer-pause"]') !== null,
    stop: document.querySelector('[data-testid="composer-stop"]') !== null,
  }));
  console.log('pause hidden', JSON.stringify(hidden));
  await zoomShot('3-no-pause', '[data-testid="composer-stop"]');
  if (LABEL === 'after') {
    check(!hidden.pause && hidden.stop, 'with Pause hidden, Stop stands alone');
    const p = rows.pause.hover;
    const s = rows.stop.hover;
    check(
      p !== null && s !== null && p.box === s.box,
      `Pause and Stop are the same key (${p?.box} / ${s?.box})`,
    );
  }
  await page.evaluate(() =>
    window.__settings_store?.().getState().update({ showPauseButton: true }),
  );
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
