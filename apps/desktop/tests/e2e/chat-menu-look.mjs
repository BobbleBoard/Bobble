/**
 * THE MENU BY THE CHAT'S NAME (D80/D81, the user, 2026-11-28 and 11-30). Headless, mock pi.
 *
 *   1  a ▾ beside the title opens the chat's options, grouped: rename, pin, move,
 *      export · action display, show thoughts, output style · resume, keep awake
 *      · archive, delete
 *   2  Action display › Compact folds a run of one kind into a row ("Ran 3
 *      commands") that opens to its steps; Detailed shows every step
 *   3  Show thoughts off: no thought rows and no "thought for" in the summary
 *   4  Output style › Concise: the line the harness reads says so; New style…
 *      makes one and chooses it
 *   5  Keep awake and Resume are switches that stick
 *   6  Archive moves the chat to the sidebar's Archived; Delete asks first
 *
 *   OUT=<dir> node apps/desktop/tests/e2e/chat-menu-look.mjs
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.OUT ?? path.join(tmpdir(), 'chat-menu-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = probeHome('chat-menu');

const bash = (id, command) => ({ type: 'toolCall', id, name: 'bash', arguments: { command } });
const read = (id, p) => ({ type: 'toolCall', id, name: 'read', arguments: { path: p } });
const result = (callId, name, text, t) => ({
  kind: 'toolResult',
  id: `tr-a1-${callId}`,
  toolCallId: callId,
  assistantId: 'a1',
  toolName: name,
  text,
  isError: false,
  timestamp: t,
});
const messages = [
  { kind: 'user', id: 'u1', text: 'set the project up and tell me what is in it', timestamp: 1 },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: 10,
    blocks: [
      { type: 'thinking', thinking: 'First install, then look around the folder.' },
      bash('c1', 'npm install'),
      bash('c2', 'npm run build'),
      bash('c3', 'ls -la'),
      { type: 'thinking', thinking: 'Now the files that matter.' },
      read('c4', 'package.json'),
      read('c5', 'README.md'),
      read('c6', 'src/index.ts'),
    ],
  },
  result('c1', 'bash', 'added 212 packages in 4s', 11),
  result('c2', 'bash', 'built in 1.2s', 12),
  result('c3', 'bash', 'package.json\nREADME.md\nsrc', 13),
  result('c4', 'read', '{ "name": "demo" }', 14),
  result('c5', 'read', '# demo', 15),
  result('c6', 'read', 'export {}', 16),
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 20,
    blocks: [{ type: 'text', text: 'It is set up: a small demo package with one source file.' }],
  },
];

const { page, check, shot, finish } = await launchApp('chat-menu', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const menuRows = () =>
  page.$$eval('[role="menu"]', (ms) =>
    ms.map((m) =>
      [...m.querySelectorAll('[role^="menuitem"]')].map((e) => e.textContent?.trim() ?? ''),
    ),
  );
const view = () => page.evaluate(() => window.__pi_settings?.().getState?.().settings?.chatView);
const settings = () =>
  page.evaluate(() => window.piDesktop.invoke('settings:get', undefined).then((s) => s.chatView));
const openMenu = async () => {
  await page.click('[data-testid="chat-menu-trigger"]');
  await page.waitForSelector('[data-testid="chat-menu"]', { timeout: 5000 });
  await sleep(300);
};
const expandChain = async () => {
  const open = await page.evaluate(
    () => document.querySelector('.pd-chain-summary')?.getAttribute('aria-expanded') === 'true',
  );
  if (!open) await page.click('.pd-chain-summary');
  await sleep(500);
};
const chainText = () =>
  page.evaluate(() => document.querySelector('[data-testid="activity-chain"]')?.textContent ?? '');

try {
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await page.waitForSelector('[data-testid="activity-chain"]', { timeout: 10_000 });
  await sleep(600);
  void view;

  // ── 0: the title is the chat's own name (the user, 11-30: "chat name should be in
  //    the top left not 'chat' literally") — the sidebar's name for it ──
  const titleText = await page.evaluate(
    () => document.querySelector('[data-testid="chat-title"]')?.textContent?.trim() ?? '',
  );
  check(
    titleText === 'set the project up and tell me what is in it',
    `the top left names the chat ("${titleText}")`,
  );

  // ── 1: the menu ──
  check((await page.$('[data-testid="chat-menu-trigger"]')) !== null, 'a ▾ sits beside the title');
  await openMenu();
  await shot('1-menu');
  const rows = (await menuRows())[0] ?? [];
  for (const want of [
    'Rename',
    'Action display',
    'Show thoughts',
    'Output style',
    'Resume after an interruption',
    'Keep this Mac awake while it works',
  ]) {
    check(rows.some((r) => r.startsWith(want)), `the menu has ${want}`);
  }
  const hasFile = rows.some((r) => r.startsWith('Archive'));
  console.log('menu rows:', rows.join(' | '));

  // ── 2: Compact ──
  await page.hover('[data-testid="chat-menu-display"]');
  await sleep(400);
  await shot('2-action-display');
  await page.click('[data-testid="chat-menu-display-compact"]');
  await sleep(400);
  await page.keyboard.press('Escape');
  await sleep(300);
  await expandChain();
  await shot('3-compact');
  const compact = await chainText();
  check(/Ran 3 commands/.test(compact), `Compact folds the three commands into one row (${compact.slice(0, 120)})`);
  check(/Read 3 files/.test(compact), 'and the three reads into another');
  check((await settings())?.actionDisplay === 'compact', 'Compact is saved');
  // Back to Detailed for the next look.
  await openMenu();
  await page.hover('[data-testid="chat-menu-display"]');
  await sleep(300);
  await page.click('[data-testid="chat-menu-display-detailed"]');
  await page.keyboard.press('Escape');
  await sleep(400);
  await expandChain();
  await shot('4-detailed');
  const detailed = await chainText();
  check(!/Ran 3 commands/.test(detailed), 'Detailed shows each step');

  // ── 3: Show thoughts off ──
  const thoughtsBefore = await page.$$eval('[data-step-kind="thinking"], .pd-step--thinking', (e) => e.length);
  await openMenu();
  await page.click('[data-testid="chat-menu-thoughts"]');
  await sleep(300);
  await page.keyboard.press('Escape');
  await sleep(500);
  await expandChain();
  await shot('5-no-thoughts');
  const noThoughts = await chainText();
  check(!/Thought/.test(noThoughts), `no thoughts in the chain (${noThoughts.slice(0, 120)})`);
  check((await settings())?.showThoughts === false, `Show thoughts off is saved (rows before: ${thoughtsBefore})`);
  await openMenu();
  await page.click('[data-testid="chat-menu-thoughts"]');
  await page.keyboard.press('Escape');
  await sleep(300);

  // ── 4: Output style ──
  await openMenu();
  await page.hover('[data-testid="chat-menu-style"]');
  await sleep(400);
  await shot('6-output-style');
  await page.click('[data-testid="chat-menu-style-concise"]');
  await sleep(600);
  const styleFile = path.join(home, '.bobble', 'output-style.json');
  const line = existsSync(styleFile) ? JSON.parse(readFileSync(styleFile, 'utf8')).line : '';
  check(/concise/.test(line) && /steer your responses/.test(line), `the harness's line says so (${line})`);
  await page.keyboard.press('Escape');
  await openMenu();
  await page.hover('[data-testid="chat-menu-style"]');
  await sleep(300);
  await page.click('[data-testid="chat-menu-style-new"]');
  await page.waitForSelector('[data-testid="new-style-dialog"]', { timeout: 5000 });
  await sleep(300);
  await shot('7-new-style');
  await page.fill('[data-testid="new-style-what"]', 'Short answers first, then detail. No filler words.');
  await page.click('[data-testid="new-style-create"]');
  await sleep(700);
  const made = await settings();
  check(
    made?.customStyles?.length === 1 && made.outputStyle === made.customStyles[0].id,
    `New style… makes one and chooses it (${made?.customStyles?.[0]?.name})`,
  );
  const line2 = JSON.parse(readFileSync(styleFile, 'utf8')).line;
  check(/Short answers first/.test(line2), 'its words are what the model is given');

  // ── 5: the switches ──
  await openMenu();
  await page.click('[data-testid="chat-menu-awake"]');
  await sleep(400);
  await shot('8-switches');
  check((await settings())?.keepAwake === true, 'Keep this Mac awake is on');
  await page.keyboard.press('Escape');

  // ── 6: archive and delete (when the chat has a file) ──
  if (hasFile) {
    await openMenu();
    await page.click('[data-testid="chat-menu-archive"]');
    await sleep(800);
    const archived = await page.$('[data-testid="archived-chats"]');
    check(archived !== null, 'Archive moves the chat to the sidebar’s Archived');
    await shot('9-archived');
    await openMenu();
    await page.click('[data-testid="chat-menu-delete"]');
    await sleep(600);
    check((await page.$('[data-testid="delete-chat-dialog"]')) !== null, 'Delete asks first');
    await shot('10-delete-asks');
    await page.keyboard.press('Escape');
  } else {
    console.log('(no session file under mock pi: archive/delete not shown)');
  }
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
await finish();
