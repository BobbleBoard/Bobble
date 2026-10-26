/**
 * THE SEARCH — the user, 2026-10-25, beside Anthropic's search modal: "we
 * should have a unified search interface (anthropic for reference) rather than
 * the current inline chat search".
 *
 * Four chats (one findable only by something said in it, two in one folder so
 * they make a project) and a routine; opens the Search from the sidebar and
 * shoots it empty, with a query that only a chat's BODY matches, and on the
 * Projects and Scheduled tabs; checks the arrows change type and a result
 * opens its chat. The BEFORE build has the ⌘K palette and the sidebar's field:
 * both are shot for comparison. Hidden window, no model.
 *
 *   TAG=before|after THEME=light|dark node tests/e2e/search-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'search-2026-10-25'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const home = probeHome('search-look');
const dir = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(dir, { recursive: true });
const L = (o) => JSON.stringify(o);
const chat = (file, cwd, ask, reply, at) =>
  writeFileSync(
    path.join(dir, file),
    [
      L({ type: 'session', version: 3, id: file, timestamp: at, cwd }),
      L({
        type: 'message',
        id: 'u1',
        parentId: null,
        timestamp: at,
        message: { role: 'user', content: ask, timestamp: 1 },
      }),
      L({
        type: 'message',
        id: 'a1',
        parentId: 'u1',
        timestamp: at,
        message: { role: 'assistant', content: [{ type: 'text', text: reply }], timestamp: 2 },
      }),
    ].join('\n'),
  );
const work = path.join(home, 'Desktop', 'garden-site');
mkdirSync(work, { recursive: true });
chat(
  'a.jsonl',
  work,
  'Lay out the garden site homepage',
  'Here is a layout with a hero and three sections.',
  '2026-10-25T10:00:00Z',
);
chat(
  'b.jsonl',
  work,
  'Add a booking form to the garden site',
  'The form posts to /book and checks the date.',
  '2026-10-25T11:00:00Z',
);
chat(
  'c.jsonl',
  '/tmp',
  'Untitled thoughts',
  'We talked about the spoofdpi flags and why the proxy dropped the TLS hello.',
  '2026-10-25T12:00:00Z',
);
chat(
  'd.jsonl',
  '/tmp',
  'Units sold bar chart by year',
  'A bar chart of units sold per year, 2019 to 2025.',
  '2026-10-25T13:00:00Z',
);

const { app, page, check, finish } = await launchApp('search-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name, sel = '.pd-palette') =>
  page
    .$(sel)
    .then((el) =>
      el === null
        ? page.screenshot({ path: path.join(OUT, `${THEME}-${name}.png`) })
        : el.screenshot({ path: path.join(OUT, `${THEME}-${name}.png`) }),
    );

try {
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await page.waitForSelector('text=Units sold bar chart', { timeout: 20_000 });
  // A routine, through main's own channel.
  await page.evaluate(() =>
    window.piDesktop
      .invoke('tasks:create', {
        task: {
          name: 'Morning digest',
          prompt: 'Summarise my inbox',
          frequency: 'daily',
          hour: 8,
          minute: 0,
          weekday: 1,
          enabled: true,
        },
      })
      .catch(() => null),
  );
  await sleep(400);
  const sidebarRow = await page.$('[data-testid="sidebar-search"]');
  await sidebarRow
    ?.screenshot({ path: path.join(OUT, `${THEME}-sidebar-search.png`) })
    .catch(() => undefined);

  const unified =
    (await page.$(
      '[data-testid="sidebar-search"].pd-sidebar-row, [data-testid="sidebar-search"][role="button"], button[data-testid="sidebar-search"]',
    )) !== null;
  if (unified) await page.click('[data-testid="sidebar-search"]');
  else await page.keyboard.press('Meta+k');
  await page.waitForSelector('[data-testid="command-palette"]', { timeout: 5000 });
  await sleep(500);
  await shot('01-empty');
  const empty = await page.evaluate(() => ({
    tabs: [...document.querySelectorAll('[data-testid^="search-tab-"]')].map((t) => t.textContent),
    sections: [...document.querySelectorAll('.pd-palette-section')].map((s) => s.textContent),
    foot: document.querySelector('.pd-search-foot')?.textContent ?? null,
  }));
  console.log('empty', JSON.stringify(empty));

  await page.keyboard.type('spoofdpi');
  await sleep(900);
  await shot('02-body-match');
  const body = await page.evaluate(() =>
    [...document.querySelectorAll('[role="option"]')].map((r) => r.textContent),
  );
  console.log('body match', JSON.stringify(body));

  // The arrows change type with the caret at an end of what is typed.
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Backspace');
  await sleep(200);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await sleep(300);
  const tab2 = await page.evaluate(
    () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? null,
  );
  await shot('03-projects');
  await page.keyboard.press('ArrowRight');
  await sleep(400);
  await shot('04-scheduled');
  const tab3 = await page.evaluate(() => ({
    tab: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? null,
    rows: [...document.querySelectorAll('[role="option"]')].map((r) => r.textContent),
  }));
  console.log('tabs', JSON.stringify({ tab2, tab3 }));

  // Back to All, and open a chat with the keyboard.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('units');
  await sleep(300);
  await page.keyboard.press('Enter');
  await sleep(1200);
  const opened = await page.evaluate(() => ({
    palette: document.querySelector('[data-testid="command-palette"]') !== null,
    first: window.__pi_store?.().getState().messages[0]?.text ?? null,
  }));
  console.log('opened', JSON.stringify(opened));
  writeFileSync(
    path.join(OUT, `${THEME}-read.json`),
    JSON.stringify({ unified, empty, body, tab2, tab3, opened }, null, 1),
  );

  check(unified, 'the sidebar has a Search row that opens the search');
  check(
    empty.tabs.join(',') === 'All,Chats,Projects,Scheduled,Commands',
    `the types as tabs: ${empty.tabs}`,
  );
  check(
    empty.sections.includes('Recents') && empty.sections.includes('Actions'),
    `Recents and Actions when nothing is typed: ${empty.sections}`,
  );
  check(
    body.some((t) => /spoofdpi/.test(t)),
    `a chat is found by what was said in it: ${JSON.stringify(body)}`,
  );
  check(tab2 === 'Projects' && tab3.tab === 'Scheduled', 'the arrows change type');
  check(
    tab3.rows.some((t) => /Morning digest/.test(t)),
    'the routine is under Scheduled',
  );
  check(
    !opened.palette && /Units sold/.test(opened.first ?? ''),
    `Enter opens the chat: ${JSON.stringify(opened)}`,
  );
} finally {
  await finish();
}
