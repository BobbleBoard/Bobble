/**
 * THE QUICK PANEL'S TOOL CHAIN: ITS ICONS AND ITS EXPAND / COLLAPSE — headless.
 *
 * The user (2026-10-17), trying ⌘;: "a lot of black square containers visible on
 * icons for tool calls", and expanding a tool call is awkward — "the upward
 * movement and then the 2 step contract then resize down isn't very clean".
 *
 * A thread with a four-step chain is seeded through the panel's own store (no
 * model). Then, in light and dark:
 *   - icons: every chain icon's backing colour against the card's own colour
 *     (a backing that differs is a visible square);
 *   - motion: a rAF recorder logs, every frame for 900 ms after the click, the
 *     card's height and top, the chain's height and the summary row's top,
 *     first on expand, then on collapse; frames are shot along the way.
 *
 * The timeline is the evidence for "one motion or two": it says when the
 * chain stopped moving and when the card did.
 *
 * SHOT_DIR, PREFIX (before | after). Build first (`pnpm exec vite build` in apps/desktop).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'quick-panel.json');
const OUT =
  process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'quick-panel-polish-2026-10-17');
const PREFIX = process.env.PREFIX ?? 'before';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('quick-chain-motion');
writeFileSync(
  path.join(home, '.pi', 'desktop', 'settings.json'),
  `${JSON.stringify({ modelSelection: { mode: 'tier', tier: 'balanced' }, loadVision: false }, null, 2)}\n`,
);

const { app, page, check, finish } = await launchApp('quick-chain-motion', {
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
  await sleep(250);
}

let t = 100;
const turn = (id, blocks) => ({ kind: 'assistant', id, timestamp: ++t, blocks });
const result = (id, toolName, text) => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  toolName,
  text,
  isError: false,
  timestamp: ++t,
});
const thread = [
  { kind: 'user', id: 'u1', text: 'Make the title of my TextEdit document bold', timestamp: ++t },
  turn('a1', [
    { type: 'thinking', thinking: 'Look at the window first, then find the title.' },
    { type: 'toolCall', id: 'c1', name: 'mac_snapshot', arguments: { app: 'TextEdit' } },
  ]),
  result('c1', 'mac_snapshot', 'TextEdit — Untitled: a text area with "Quarterly plan" on line 1.'),
  turn('a2', [{ type: 'toolCall', id: 'c2', name: 'read', arguments: { path: 'notes/plan.md' } }]),
  result('c2', 'read', '# Quarterly plan\nShip the panel.'),
  turn('a3', [
    { type: 'toolCall', id: 'c3', name: 'bash', arguments: { command: 'ls ~/Documents | head' } },
  ]),
  result('c3', 'bash', 'plan.rtf\nnotes.md'),
  turn('a4', [
    {
      type: 'toolCall',
      id: 'c4',
      name: 'web_search',
      arguments: { query: 'TextEdit bold shortcut' },
    },
  ]),
  result('c4', 'web_search', '1. Format › Font › Bold (⌘B)'),
  turn('a5', [
    { type: 'text', text: 'Done — the title "Quarterly plan" is bold now (⌘B on the first line).' },
  ]),
];

/** Every chain icon's backing against the card: a different colour is a visible square. */
const iconBackings = () =>
  panel.evaluate(() => {
    const card = document.querySelector('.qp-card-wrap');
    const cardBg = card ? getComputedStyle(card).backgroundColor : null;
    return {
      cardBg,
      icons: [...document.querySelectorAll('.qp-card-wrap .pd-chain-step-icon')]
        .filter((e) => e.checkVisibility())
        .map((e) => getComputedStyle(e).backgroundColor),
    };
  });

/** rAF timeline for `ms` after `act()`: card height/top, chain height, summary top. */
async function timeline(act, ms = 900) {
  await panel.evaluate((dur) => {
    window.__tl = [];
    const t0 = performance.now();
    const tick = () => {
      const now = performance.now() - t0;
      const card = document.querySelector('.qp-card-wrap')?.getBoundingClientRect();
      const chain = document.querySelector('.qp-card-wrap .pd-chain')?.getBoundingClientRect();
      const head = document
        .querySelector('.qp-card-wrap .pd-chain-summary')
        ?.getBoundingClientRect();
      const field = document.querySelector('.qp-composer')?.getBoundingClientRect();
      window.__tl.push({
        t: Math.round(now),
        cardH: card ? Math.round(card.height * 10) / 10 : null,
        cardTop: card ? Math.round(card.top * 10) / 10 : null,
        chainH: chain ? Math.round(chain.height * 10) / 10 : null,
        headTop: head ? Math.round(head.top * 10) / 10 : null,
        fieldTop: field ? Math.round(field.top * 10) / 10 : null,
      });
      if (now < dur) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ms);
  const shots = [];
  const t0 = Date.now();
  await act();
  // A filmstrip alongside: as fast as screenshots go (each ~40–80 ms).
  while (Date.now() - t0 < ms) {
    shots.push({ t: Date.now() - t0, buf: await panel.screenshot() });
  }
  await sleep(150);
  return { tl: await panel.evaluate(() => window.__tl), shots };
}

/** When each measure last changed (settled), and how many separate moving spans it had. */
function analyse(tl, key) {
  const v = tl.map((r) => r[key]);
  let lastChange = 0;
  const spans = [];
  let moving = false;
  for (let i = 1; i < v.length; i++) {
    const d = v[i] !== v[i - 1];
    if (d) lastChange = tl[i].t;
    if (d && !moving) {
      spans.push({ from: tl[i - 1].t });
      moving = true;
    } else if (!d && moving) {
      // a pause of 2+ frames ends a span
      if (i + 1 < v.length && v[i + 1] === v[i]) {
        spans[spans.length - 1].to = tl[i].t;
        moving = false;
      }
    }
  }
  if (moving) spans[spans.length - 1].to = tl[tl.length - 1].t;
  const start = v[0];
  const end = v[v.length - 1];
  const peak =
    key === 'cardTop' || key === 'headTop'
      ? Math.min(...v.filter((x) => x !== null))
      : Math.max(...v.filter((x) => x !== null));
  return {
    start,
    end,
    settledAt: lastChange,
    spans: spans.length,
    overshoot: key.endsWith('H') ? Math.round((peak - Math.max(start, end)) * 10) / 10 : null,
  };
}

const report = {};
try {
  await panel.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 10_000 });
  await panel.evaluate((m) => window.__pi_store().setState({ messages: m }), thread);
  await sleep(1200);
  check(
    (await panel.$('.qp-card-wrap .pd-chain-summary')) !== null,
    'the seeded thread shows its tool chain in the card',
  );
  for (const mode of ['light', 'dark']) {
    await backdrop(mode);
    // Collapsed first.
    const exp = await panel.evaluate(() =>
      document.querySelector('.qp-card-wrap .pd-chain-summary')?.getAttribute('aria-expanded'),
    );
    if (exp === 'true') {
      await panel.click('.qp-card-wrap .pd-chain-summary');
      await sleep(900);
    }
    writeFileSync(path.join(OUT, `${PREFIX}-collapsed-${mode}.png`), await panel.screenshot());
    const ex = await timeline(() => panel.click('.qp-card-wrap .pd-chain-summary'));
    writeFileSync(path.join(OUT, `${PREFIX}-expanded-${mode}.png`), await panel.screenshot());
    const icons = await iconBackings();
    const co = await timeline(() => panel.click('.qp-card-wrap .pd-chain-summary'));
    for (const [name, run] of [
      ['expand', ex],
      ['collapse', co],
    ]) {
      for (const [i, s] of run.shots.entries()) {
        writeFileSync(
          path.join(OUT, `${PREFIX}-${name}-${mode}-f${String(i).padStart(2, '0')}-${s.t}ms.png`),
          s.buf,
        );
      }
      writeFileSync(
        path.join(OUT, `${PREFIX}-${name}-${mode}-timeline.json`),
        JSON.stringify(run.tl),
      );
      report[`${name}/${mode}`] = {
        card: analyse(run.tl, 'cardH'),
        chain: analyse(run.tl, 'chainH'),
        head: analyse(run.tl, 'headTop'),
        field: analyse(run.tl, 'fieldTop'),
      };
    }
    const squares = icons.icons.filter(
      (c) => c !== icons.cardBg && c !== 'rgba(0, 0, 0, 0)',
    ).length;
    report[`icons/${mode}`] = {
      cardBg: icons.cardBg,
      icons: icons.icons.length,
      squares,
      sample: icons.icons.slice(0, 2),
    };
    console.log(mode, 'icons', JSON.stringify(report[`icons/${mode}`]));
    for (const k of ['expand', 'collapse'])
      console.log(mode, k, JSON.stringify(report[`${k}/${mode}`]));
  }
  writeFileSync(path.join(OUT, `${PREFIX}-report.json`), JSON.stringify(report, null, 1));
} catch (e) {
  check(false, `probe ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
