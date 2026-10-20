/**
 * SOURCES IN THE OVERVIEW RAIL, LOOKED AT — headless.
 *
 * The user (2026-10-19), of the Sources card under an answer: it "should be
 * part of the session overview rail on the right, not put outright". Seeds a
 * two-turn research chat through the app's own store (no model, no internet —
 * every page on a reserved `.example` host, as in sources-look.mjs), opens the
 * overview, and checks:
 *
 *   1. no Sources card in the thread (the answer keeps its citation chips);
 *   2. the rail has a Sources card whose count is every page the chat saw,
 *      once each (a page searched in turn 1 and fetched in turn 2 is one);
 *   3. five rows, the newest turn's first, and "Show all" lists the rest.
 *
 * One fetch result ends with the harness's unread-flag note, the text a row
 * once showed as the page's description; it must not reach the page.
 *
 * Shots, light and dark (SHOT_DIR, default deliverables/sources-rail):
 *   1-window-*     the whole window: the answer, and the rail beside it
 *   2-rail-*       the rail cropped, five rows and "Show all"
 *   3-rail-all-*   …after "Show all"
 *
 * Build first (`pnpm exec vite build` in apps/desktop) — the app runs from dist.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'sources-rail');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── the chat ───────────────────────────────────────────────────────────── */

const PAGES = [
  [
    'brainatlas.example/news/whole-fly-brain-connectome',
    'The first complete wiring diagram of an adult fly brain',
  ],
  [
    'neurojournal.example/articles/flywire-whole-brain',
    'Whole-brain annotation and cell typing of the adult Drosophila brain',
  ],
  [
    'healthresearch.example/news/complete-wiring-map',
    'Complete wiring map of an adult fruit fly brain',
  ],
  [
    'techreview.example/2026/09/how-ai-traced-a-fly-brain',
    'How AI traced fifty million synapses in a fly brain',
  ],
  [
    'medschool.example/news/fly-nerve-cord-connectome',
    'Researchers publish first complete connectome of a fly nerve cord',
  ],
  [
    'forum.example/r/askscience/fly-brain-simulation',
    'ELI5: what did the fly brain simulation actually show?',
  ],
].map(([u, title]) => ({ url: `https://${u}`, title, snippet: `About: ${title.toLowerCase()}.` }));
const LATER = {
  url: 'https://sciencenews.example/2026/proofreading-the-fly-brain',
  title: 'Hundreds of volunteers proofread the fly brain',
  snippet: 'Roughly 33 person-years of human proofreading.',
};
/** Every distinct page: the six searched, plus the one only turn 2 saw. */
const EXPECTED = PAGES.length + 1;

const NOTE =
  'Note: --out is not an argument of `web fetch`, so it did nothing. ' +
  'It takes --url — `web fetch --help` says what each does.';

/** What `web search` prints (packages/web-tools). */
const searchText = (rows) =>
  `${rows.length} result(s) via duckduckgo\n\n${rows
    .map((r, i) => `[${i + 1}] ${r.title}\n    ${r.url}\n    ${r.snippet}`)
    .join('\n\n')}`;
/** What `web fetch` prints. */
const fetchText = (p, tail = '') => `# ${p.title}\nURL: ${p.url}\n\n${tail}`;

const bash = (id, command) => ({ type: 'toolCall', id, name: 'bash', arguments: { command } });
const result = (callId, assistantId, text, t) => ({
  kind: 'toolResult',
  id: `tr-${assistantId}-${callId}`,
  toolCallId: callId,
  assistantId,
  toolName: 'bash',
  text,
  isError: false,
  timestamp: t,
});

const [atlas, journal, health, tech] = PAGES;
const MESSAGES = [
  { kind: 'user', id: 'u1', text: "What's the latest on the fruit fly connectome?", timestamp: 1 },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: 10,
    blocks: [bash('c1', 'web search "fruit fly brain connectome latest"')],
  },
  result('c1', 'a1', searchText(PAGES), 20),
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 30,
    blocks: [
      {
        type: 'toolCall',
        id: 'c2',
        name: 'bash',
        arguments: { command: `web fetch --out x ${atlas.url}` },
      },
    ],
  },
  // A page with no article text, then the harness's note: no snippet at all.
  result('c2', 'a2', `${fetchText(atlas)}\n\n${NOTE}`, 40),
  {
    kind: 'assistant',
    id: 'a3',
    timestamp: 50,
    blocks: [
      {
        type: 'text',
        text: `The adult fly brain is now fully mapped: about 139,000 neurons and 50 million synapses. [Brain Atlas Project](${atlas.url}) [Neuro Journal](${journal.url})\n\nMachine learning did the first pass and people proofread it. [Tech Review](${tech.url})`,
      },
    ],
  },
  { kind: 'user', id: 'u2', text: 'How long did the proofreading take?', timestamp: 60 },
  {
    kind: 'assistant',
    id: 'b1',
    timestamp: 70,
    blocks: [bash('d1', `web fetch ${LATER.url}`), bash('d2', `web fetch ${health.url}`)],
  },
  result('d1', 'b1', fetchText(LATER, LATER.snippet), 80),
  result('d2', 'b1', fetchText(health, 'At a glance: a synapse-by-synapse roadmap.'), 85),
  {
    kind: 'assistant',
    id: 'b2',
    timestamp: 90,
    blocks: [
      {
        type: 'text',
        text: `Roughly 33 person-years of proofreading. [Science News](${LATER.url})`,
      },
    ],
  },
];

/* ── the run ────────────────────────────────────────────────────────────── */

const { page, check, finish } = await launchApp('sources-rail', {
  args: ['--', '--piE2E=1'],
  env: { PI_E2E_NO_SERVER: '1' },
  waitFor: '[data-testid="composer-input"]',
});

async function setMode(mode) {
  await page.evaluate((m) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', m);
  }, mode);
  await sleep(250);
}

async function shoot(name, selector) {
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    let clip;
    if (selector !== undefined) {
      const box = await page.evaluate((sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      }, selector);
      if (box !== null) clip = box;
    }
    writeFileSync(
      path.join(OUT, `${name}-${mode}.png`),
      await page.screenshot(clip !== undefined ? { clip } : {}),
    );
  }
  await setMode('light');
}

const railState = () =>
  page.evaluate(() => {
    const card = document.querySelector('[data-testid="overview-sources"]');
    return {
      card: card !== null,
      count: card?.querySelector('.pd-overview-card-meta')?.textContent ?? null,
      rows: [...(card?.querySelectorAll('[data-testid="overview-source"]') ?? [])].map(
        (r) => r.querySelector('.pd-overview-row-text')?.textContent ?? '',
      ),
      more: card?.querySelector('[data-testid="overview-sources-more"]')?.textContent ?? null,
    };
  });

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 20000 });
  await sleep(800);
  await page.evaluate((m) => window.__pi_store().getState().setMessagesExternal(m), MESSAGES);
  await page.waitForSelector('.pd-markdown', { timeout: 10000 });
  await sleep(1500);

  // 1. The thread: chips, and no card.
  const thread = await page.evaluate(() => ({
    cards: document.querySelectorAll('[data-testid="sources-card"]').length,
    rows: document.querySelectorAll('.pd-main-surface [data-testid="source-row"]').length,
    chips: document.querySelectorAll('[data-testid="source-chip"]').length,
    text: document.querySelector('.pd-main-surface')?.textContent ?? '',
  }));
  console.log('thread', JSON.stringify({ ...thread, text: undefined }));
  check(thread.cards === 0 && thread.rows === 0, 'no Sources card in the thread');
  check(thread.chips > 0, `the answers keep their citation chips (${thread.chips})`);
  check(
    !thread.text.includes('is not an argument of'),
    "the harness's note is nowhere in the chat",
  );

  // 2. The rail.
  const closeCanvas = await page.$('[aria-label="Close canvas panel"]');
  if (closeCanvas !== null) await closeCanvas.click();
  await sleep(400);
  await page.click('[data-testid="overview-toggle"]');
  await sleep(900);
  const rail = await railState();
  console.log('rail', JSON.stringify(rail, null, 1));
  check(rail.card, 'the rail has a Sources card');
  check(rail.count === String(EXPECTED), `its count is every page, once (${rail.count})`);
  check(rail.rows.length === 5, `five rows before "Show all" (${rail.rows.length})`);
  check(rail.rows[0] === LATER.title, `the newest turn's page first (${rail.rows[0]})`);
  check(rail.more === 'Show all', `the rest behind "Show all" (${rail.more})`);
  const order = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="overview-panel"] section')].map((s) =>
      s.getAttribute('aria-label'),
    ),
  );
  console.log('cards', JSON.stringify(order));
  check(order.indexOf('Sources') === order.indexOf('Outputs') + 1, 'Sources sits under Outputs');

  await shoot('1-window');
  await shoot('2-rail', '[data-testid="overview-panel"]');

  // 3. "Show all".
  await page.click('[data-testid="overview-sources-more"]');
  await sleep(400);
  const all = await railState();
  check(all.rows.length === EXPECTED, `"Show all" lists every page (${all.rows.length})`);
  check(all.more === 'Show less', `and becomes "Show less" (${all.more})`);
  await shoot('3-rail-all', '[data-testid="overview-panel"]');
} finally {
  await finish();
}
