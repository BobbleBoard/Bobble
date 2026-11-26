/**
 * THE VIDEO CARD, LOOKED AT (D19, the user 2026-11-26: move "Open in studio" and the
 * top-right Copy into the card's right-click menu; a slightly smaller play button).
 *
 * A copy of a chat that presented a clip (CHAT=, with its folder) is opened from the
 * sidebar. Shot:
 *   1-card   — the card, hovered (its corner controls and the play button);
 *   2-menu   — a right-click on the card: its menu.
 * Light, then dark for 2.
 *
 *   CHAT=/path/session.jsonl SHOT_DIR=… LABEL=after node tests/e2e/video-card-look.mjs
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'video-card-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A chat that presented a video, copied with its folder (CHAT=/path/to/session.jsonl;
// the folder from ~/.bobble/chat-workspaces.json). The original is only read.
const src = process.env.CHAT ?? '';
if (src === '') {
  console.error('CHAT= needs a session file that presented a video');
  process.exit(2);
}
const realMap = JSON.parse(
  readFileSync(path.join(homedir(), '.bobble', 'chat-workspaces.json'), 'utf8'),
);
const home = probeHome('video-card');
const sessions = path.join(home, '.pi', 'agent', 'sessions', '--bobble--');
mkdirSync(sessions, { recursive: true });
const copyFolder = path.join(home, 'Bobble', path.basename(realMap[src]));
cpSync(realMap[src], copyFolder, { recursive: true });
const file = path.join(sessions, path.basename(src));
const text = readFileSync(src, 'utf8');
writeFileSync(file, text);
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(
  path.join(home, '.bobble', 'chat-workspaces.json'),
  JSON.stringify({ [file]: copyFolder }),
);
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

const { page, check, finish } = await launchApp('video-card-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

try {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForSelector('[data-testid^="chat-row-"]', { timeout: 20_000 });
  const rowId = await page.evaluate((want) => {
    const rows = [...document.querySelectorAll('[data-testid^="chat-row-"]')];
    return (
      rows
        .find((r) =>
          (r.getAttribute('data-testid') ?? '')
            .slice('chat-row-'.length)
            .toLowerCase()
            .startsWith(want),
        )
        ?.getAttribute('data-testid') ?? null
    );
  }, first.slice(0, 18).toLowerCase());
  if (rowId === null) throw new Error('no sidebar row for the chat');
  await page.click(`[data-testid="${rowId}"]`);
  await page.waitForSelector('[data-testid="media-card"][data-kind="video"]', { timeout: 20_000 });
  const ready = await page
    .waitForSelector('[data-testid="media-card"][data-kind="video"][data-load="ready"]', {
      timeout: 20_000,
    })
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    const state = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="media-card"][data-kind="video"]');
      return { load: c?.getAttribute('data-load'), presence: c?.getAttribute('data-presence') };
    });
    throw new Error(`the video card never loaded (${JSON.stringify(state)})`);
  }
  await sleep(1200);
  const card = page.locator('[data-testid="media-card"][data-kind="video"]').first();
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  await sleep(500);
  const box = await card.boundingBox();
  if (box === null) throw new Error('no card box');
  const clip = { x: box.x - 16, y: box.y - 16, width: box.width + 32, height: box.height + 32 };
  await page.screenshot({ path: path.join(OUT, `${LABEL}-1-card.png`), clip });
  const seen = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="media-card"][data-kind="video"]');
    const play = c?.querySelector('[data-testid="media-play"]')?.getBoundingClientRect();
    const svg = c?.querySelector('[data-testid="media-play"] svg');
    const glyph = svg
      ? { width: getComputedStyle(svg).width, height: getComputedStyle(svg).height }
      : null;
    return {
      studioButton: c?.querySelector('[data-testid="media-open-studio"]') !== null,
      copyButton: c?.querySelector('[data-testid="media-copy"]') !== null,
      expand: c?.querySelector('[data-testid="media-expand"]') !== null,
      export: c?.querySelector('[data-testid="media-export"]') !== null,
      play: play ? `${play.width}x${play.height}` : null,
      glyph: glyph ? `${glyph.width}x${glyph.height}` : null,
    };
  });
  console.log('card', JSON.stringify(seen));

  // Right-click on the clip, off the play button.
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.3, { button: 'right' });
  await sleep(500);
  const menu = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="media-menu"] [role="menuitem"]')].map((e) =>
      (e.textContent ?? '').trim(),
    ),
  );
  console.log('menu', JSON.stringify(menu));
  const m = await (await page.$('[data-testid="media-menu"]'))?.boundingBox();
  const menuClip =
    m == null
      ? clip
      : {
          x: Math.min(box.x - 16, m.x - 16),
          y: box.y - 16,
          width: Math.max(box.x + box.width, m.x + m.width) - Math.min(box.x, m.x) + 32,
          height: Math.max(box.y + box.height, m.y + m.height) - box.y + 32,
        };
  await page.screenshot({ path: path.join(OUT, `${LABEL}-2-menu.png`), clip: menuClip });
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
  await sleep(300);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-2-menu-dark.png`), clip: menuClip });
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
  // D26: the first Play moves Play/Pause to the bottom left.
  await page.keyboard.press('Escape');
  await sleep(300);
  const playKey = () =>
    page
      .locator('[data-testid="media-card"][data-kind="video"] [data-testid="media-play"]')
      .first();
  await playKey().click();
  await sleep(1500);
  const played = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="media-card"][data-kind="video"]');
    return {
      big: c?.querySelector('.pd-media-bigplay') !== null,
      mini: c?.querySelector('.pd-media-timeline [data-testid="media-play"]') !== null,
      time: c?.querySelector('video')?.currentTime ?? 0,
    };
  });
  console.log('after the first play', JSON.stringify(played));
  await playKey().click();
  await sleep(500);
  await page.mouse.move(5, 5);
  await sleep(500);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-3-paused.png`), clip });
  const paused = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="media-card"][data-kind="video"]');
    const t = c?.querySelector('.pd-media-timeline');
    return {
      paused: c?.querySelector('video')?.paused ?? null,
      timelineShown: t ? getComputedStyle(t).opacity : null,
      big: c?.querySelector('.pd-media-bigplay') !== null,
    };
  });
  console.log('paused again, pointer away', JSON.stringify(paused));
  if (LABEL === 'after') {
    check(
      !played.big && played.mini && played.time > 0,
      'after Play the centre button is gone and Play/Pause is bottom left',
    );
    check(
      paused.paused === true && paused.timelineShown === '1' && !paused.big,
      'paused, the bottom-left control stays in view',
    );
    check(
      !seen.studioButton && !seen.copyButton,
      'the video card has no studio pill or Copy corner',
    );
    check(seen.expand && seen.export, 'Expand and Export stay in their corners');
    check(
      menu.some((t) => t.startsWith('Open in studio')) && menu.includes('Copy'),
      `the right-click menu has Open in studio and Copy (${menu.join(' | ')})`,
    );
    check(seen.glyph === '44pxx44px', `the play triangle is 44 px on the card (${seen.glyph})`);
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
