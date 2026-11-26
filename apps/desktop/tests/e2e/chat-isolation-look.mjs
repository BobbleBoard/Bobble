/**
 * EACH CHAT SHOWS ONLY ITS OWN CARDS (D18, the user 2026-11-26: "videos leak between
 * chats … swapping between chats should have total isolation"). Seen in the grid
 * transitions chat: its own video, then a second one from another chat.
 *
 * Copies of real chats that each presented a video — their session files and their
 * folders, copied into a throwaway home with main's chat → folder map — are opened one
 * after another from the sidebar, back and forth. After every switch: the cards the
 * present store holds for EVERY chat must sit in that chat's own folder, and the cards
 * on screen must be the viewed chat's. Shot per switch, scrolled to the last card.
 *
 *   CHATS=/path/a.jsonl,/path/b.jsonl,/path/c.jsonl SHOT_DIR=… LABEL=after \
 *     node tests/e2e/chat-isolation-look.mjs
 *
 * The chats are only read; their folders come from ~/.bobble/chat-workspaces.json.
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'chat-isolation-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sources = (process.env.CHATS ?? '').split(',').filter(Boolean);
if (sources.length < 2) {
  console.error('CHATS= needs two or more session files (comma separated)');
  process.exit(2);
}
const realMap = JSON.parse(
  readFileSync(path.join(homedir(), '.bobble', 'chat-workspaces.json'), 'utf8'),
);

const home = probeHome('chat-isolation');
const sessions = path.join(home, '.pi', 'agent', 'sessions', '--bobble--');
mkdirSync(sessions, { recursive: true });
const map = {};
/** @type {Array<{ file: string; folder: string; title: string }>} */
const chats = [];
for (const src of sources) {
  const folder = realMap[src];
  if (typeof folder !== 'string') throw new Error(`no folder for ${path.basename(src)}`);
  const copyFolder = path.join(home, 'Bobble', path.basename(folder));
  cpSync(folder, copyFolder, { recursive: true });
  const file = path.join(sessions, path.basename(src));
  const text = readFileSync(src, 'utf8');
  writeFileSync(file, text);
  map[file] = copyFolder;
  // The row's title starts like the first thing the person asked.
  let first = '';
  for (const line of text.split('\n')) {
    try {
      const row = JSON.parse(line);
      if (row?.type === 'message' && row.message?.role === 'user') {
        const c = row.message.content;
        first = typeof c === 'string' ? c : (c?.find?.((b) => b.type === 'text')?.text ?? '');
        break;
      }
    } catch {
      /* not a row */
    }
  }
  chats.push({ file, folder: copyFolder, title: first.slice(0, 18).toLowerCase() });
}
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(path.join(home, '.bobble', 'chat-workspaces.json'), JSON.stringify(map, null, 2));

const { page, check, finish } = await launchApp('chat-isolation-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

try {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForSelector('[data-testid^="chat-row-"]', { timeout: 20_000 });
  await sleep(800);

  const rowFor = async (chat) => {
    const id = await page.evaluate((want) => {
      const rows = [...document.querySelectorAll('[data-testid^="chat-row-"]')];
      const row = rows.find((r) =>
        (r.getAttribute('data-testid') ?? '').slice('chat-row-'.length).toLowerCase().startsWith(want),
      );
      return row?.getAttribute('data-testid') ?? null;
    }, chat.title);
    if (id === null) throw new Error(`no sidebar row for "${chat.title}"`);
    return page.locator(`[data-testid="${id}"]`).first();
  };

  // Back and forth, the way the user moved between them.
  const order = [0, 1, 0, 2, 0, 1, 2, 0].filter((i) => i < chats.length);
  let step = 0;
  for (const i of order) {
    const chat = chats[i];
    step += 1;
    await (await rowFor(chat)).click();
    await page.waitForFunction(
      (want) => window.__pi_store?.().getState().session?.sessionFile === want,
      chat.file,
      { timeout: 15_000 },
    );
    await sleep(2500);
    const seen = await page.evaluate((want) => {
      const byChat = window.__present_store?.().getState().byChat ?? {};
      const cards = [...document.querySelectorAll('[data-testid="presented"]')];
      const media = cards.flatMap((c) =>
        [...c.querySelectorAll('video, img, source')].map((v) =>
          decodeURIComponent(v.getAttribute('src') ?? ''),
        ),
      );
      const last = cards.at(-1);
      last?.scrollIntoView({ block: 'center' });
      return {
        viewed: want,
        cardsOnScreen: cards.length,
        media: media.filter((m) => m !== ''),
        byChat: Object.fromEntries(
          Object.entries(byChat).map(([k, v]) => [k, v.map((r) => r.path)]),
        ),
      };
    }, chat.file);
    await sleep(400);
    const name = path.basename(chat.folder);
    console.log(
      `${step}. ${name}: ${seen.cardsOnScreen} card(s) on screen`,
      JSON.stringify(seen.media.map((m) => m.split('/').slice(-1)[0])),
    );
    await page.screenshot({ path: path.join(OUT, `${LABEL}-${step}-${name}.png`) });
    for (const c of chats) {
      const paths = seen.byChat[c.file] ?? [];
      const strays = paths.filter((p) => !p.startsWith(`${c.folder}/`));
      check(
        strays.length === 0,
        `step ${step}: ${path.basename(c.folder)} holds only its own cards (${strays.length === 0 ? paths.length : `strays: ${strays.join(', ')}`})`,
      );
    }
    const foreign = seen.media.filter(
      (m) => chats.some((c) => c !== chat && m.includes(`${c.folder}/`)),
    );
    check(
      foreign.length === 0,
      `step ${step}: ${name} shows no other chat's media on screen${foreign.length === 0 ? '' : ` (${foreign.join(', ')})`}`,
    );
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
