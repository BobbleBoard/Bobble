/**
 * THE INPUT BAR AND NEW-CHAT HANDLING, 2026-11-13, MEASURED. Seeded chats, hidden
 * window, mock pi, no model.
 *
 * Shots (TAG=before|after): the empty composer, the composer in a chat with its context
 * ring, send hovered, Stop and Pause, the ring hovered, the ring clicked, and a chat
 * row's menu (the user's side-by-side with Claude's). The info button these shots once
 * covered was removed 2026-11-14.
 *
 * Measures (report.json): every control on the card and the ledge, hovered — size,
 * the corner of the shape that lights up, its tint, the glyph's size and stroke — and
 * the strip between the last line of text and the buttons.
 *
 * Checks (CHECKS=1, the after build): New chat adds no row; a new chat's text survives
 * going to another chat and back, and a reload; a chat's row appears on Enter; a sent
 * draft does not come back; a row's letter (P) acts on it.
 *
 *   TAG=after THEME=light|dark OUT=<dir> CHECKS=1 node tests/e2e/composer-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const TAG = process.env.TAG ?? 'after';
const CHECKS = process.env.CHECKS === '1';
const OUT = path.join(process.env.OUT ?? '/tmp/composer-look', TAG);
mkdirSync(OUT, { recursive: true });

const home = probeHome(`composer-look-${TAG}-${THEME}`);
const sessionsDir = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(sessionsDir, { recursive: true });
const line = (o) => JSON.stringify(o);
function seed(name, userText, asstText) {
  const file = path.join(sessionsDir, `${name}.jsonl`);
  writeFileSync(
    file,
    [
      line({ type: 'session', version: 3, id: `sess-${name}`, timestamp: 't', cwd: '/tmp' }),
      line({
        type: 'message',
        id: 'u1',
        parentId: null,
        timestamp: 't',
        message: { role: 'user', content: userText, timestamp: 1 },
      }),
      line({
        type: 'message',
        id: 'a1',
        parentId: 'u1',
        timestamp: 't',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: asstText }],
          usage: { input: 5200, output: 900, totalTokens: 6100 },
          timestamp: 1,
        },
      }),
    ].join('\n'),
  );
  return file;
}
seed('apples', 'chat about apples', 'Apples are great.');
seed('bananas', 'chat about bananas', 'Bananas are great.');

const { page, check, finish } = await launchApp(`composer-look-${TAG}`, {
  // A new chat is a new session file, as in real pi (the mock reuses one by default).
  env: { HOME: home, PI_E2E_NO_SERVER: '1', MOCK_PI_NEW_SESSION_FILES: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name, clip) =>
  page.screenshot({ path: path.join(OUT, `${THEME}-${name}.png`), ...(clip ? { clip } : {}) });
/** The composer card and what hangs off it, with room above for a popover. */
async function composerClip(above = 0) {
  const box = await page.locator('.pd-composer-root').first().boundingBox();
  if (box === null) return undefined;
  const top = Math.max(0, box.y - above - 16);
  return {
    x: Math.max(0, box.x - 24),
    y: top,
    width: box.width + 48,
    height: box.y + box.height + 64 - top,
  };
}
const report = {};
const rows = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="chat-row-"]')].map((e) =>
      e.getAttribute('data-testid'),
    ),
  );
const composerText = () =>
  page.evaluate(() => document.querySelector('[data-testid="composer-input"]')?.textContent ?? '');

try {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await page.waitForSelector('text=chat about apples', { timeout: 15_000 });
  // The theme switch plays a wipe; let it finish before the first shot.
  await sleep(1800);

  // 1. The empty composer of a new chat.
  await shot('1-new-chat-composer', await composerClip());
  await shot('1-new-chat-window');

  // 2. A chat with a context reading: the ring beside Effort.
  await page.click('text=chat about apples');
  await page.waitForSelector('text=Apples are great.', { timeout: 10_000 });
  // The user's bubble: its corner (the user, 2026-11-14: "a very slightly sharper edge").
  const bubble = page.locator('.pd-msg-bubble').first();
  if ((await bubble.count()) > 0) {
    report.bubbleRadius = await bubble.evaluate((el) => getComputedStyle(el).borderRadius);
    const b = await bubble.boundingBox();
    if (b !== null) {
      await shot('0-user-bubble', {
        x: Math.max(0, b.x - 24),
        y: Math.max(0, b.y - 16),
        width: b.width + 48,
        height: b.height + 32,
      });
    }
  }
  await page.evaluate(() => {
    const llm = window.__llm_store?.();
    const s = llm?.getState?.();
    if (s !== undefined) {
      llm.setState({
        status: {
          ...s.status,
          model: { ...(s.status?.model ?? {}), displayName: 'Spark X2.6 4B', contextWindow: 16384 },
        },
      });
    }
  });
  await sleep(500);
  report.gaugeInputs = await page.evaluate(() => {
    const msgs = window.__pi_store().getState().messages;
    const last = [...msgs].reverse().find((m) => m.kind === 'assistant');
    return {
      usage: last?.usage ?? null,
      window: window.__llm_store?.().getState().status?.model?.contextWindow ?? null,
    };
  });
  await page.locator('[data-testid="composer-input"]').click();
  await page.keyboard.type('Resize the screenshot to 448 by 448');
  await sleep(300);
  await shot('2-chat-composer', await composerClip());
  await page.locator('[data-testid="composer-send"]').hover();
  await sleep(400);
  report.sendHover = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="composer-send"]');
    const before = getComputedStyle(b, '::before');
    return {
      bg: before.backgroundColor,
      image: before.backgroundImage,
      radius: before.borderRadius,
    };
  });
  await shot('2b-send-hover', await composerClip());
  await page.mouse.move(10, 10);

  /* Every control on the card and the ledge, hovered: its size and the corner of the
     shape that lights up (the user, 2026-11-14: "pill circle and rounded rect
     sometimes, just have it always rounded rect"). The lit shape is the button's own
     background, or its ::before layer (the Button kit paints its fill there). */
  report.controls = [];
  const controls = page.locator('.pd-composer-root button:visible');
  const n = await controls.count();
  for (let i = 0; i < n; i++) {
    const c = controls.nth(i);
    await c.hover().catch(() => {});
    await sleep(250);
    report.controls.push(
      await c.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const own = getComputedStyle(el);
        const before = getComputedStyle(el, '::before');
        const lit = (bg) => bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
        const layer = lit(before.backgroundColor) ? before : own;
        const svg = el.querySelector('svg');
        return {
          name:
            el.getAttribute('data-testid') ??
            el.getAttribute('aria-label') ??
            el.textContent?.trim().slice(0, 24),
          w: Math.round(r.width),
          h: Math.round(r.height),
          top: Math.round(r.top),
          litBy: layer === before ? '::before' : 'self',
          lit: layer.backgroundColor,
          radius: layer.borderRadius,
          icon: svg === null ? null : Math.round(svg.getBoundingClientRect().width),
          stroke: svg === null ? null : getComputedStyle(svg).strokeWidth,
        };
      }),
    );
  }
  await page.mouse.move(10, 10);
  /* While a reply runs, Stop and Pause stand where send is: the same key. */
  await page.evaluate(() => window.__pi_store().setState({ promptInFlight: true }));
  await sleep(400);
  report.busyKeys = await page.evaluate(() =>
    ['composer-pause', 'composer-stop'].map((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (el === null) return { id, missing: true };
      const r = el.getBoundingClientRect();
      const before = getComputedStyle(el, '::before');
      return {
        id,
        w: Math.round(r.width),
        h: Math.round(r.height),
        radius: before.borderRadius,
        // At rest, with the pointer away: no container (the user, 2026-11-14).
        restFill: before.backgroundColor,
        restRing: before.boxShadow,
        glyph: getComputedStyle(el).color,
      };
    }),
  );
  report.cardEdge = await page.evaluate(
    () => getComputedStyle(document.querySelector('.pd-composer')).boxShadow,
  );
  await shot('2c-busy', await composerClip());
  await page.evaluate(() => window.__pi_store().setState({ promptInFlight: false }));
  await sleep(300);
  /* The strip between the last line of text and the buttons: what a click there hits. */
  report.gap = await page.evaluate(() => {
    const ed = document.querySelector('[data-testid="composer-input"]');
    const p = ed?.querySelector('p') ?? ed;
    const add = document.querySelector('[data-testid="composer-add"]');
    if (!p || !add) return null;
    const text = p.getBoundingClientRect();
    const btn = add.getBoundingClientRect();
    return {
      textBottom: Math.round(text.bottom),
      buttonsTop: Math.round(btn.top),
      gap: Math.round(btn.top - text.bottom),
    };
  });

  // 3. The context ring, hovered and then clicked.
  const ring = page
    .locator(
      '.pd-composer-bar-right .pd-gauge, .pd-composer-bar-right [data-testid="context-ring"]',
    )
    .first();
  report.ring = (await ring.count()) > 0;
  if (report.ring) {
    await ring.hover();
    await sleep(500);
    // The hover is one line of text (the user, 2026-11-14: "no visual just some text").
    report.ringHover = await page.evaluate(() => {
      const tip = document.querySelector('[role="tooltip"]');
      return tip === null
        ? null
        : { text: tip.textContent?.trim(), visuals: tip.querySelectorAll('svg, [style]').length };
    });
    await shot('3-ring-hover', await composerClip(260));
    await ring.click();
    await sleep(500);
    report.ringPopover = await page.evaluate(
      () => document.querySelector('[data-testid="composer-context-popover"]') !== null,
    );
    // The click: the line at the left over the bar, then Compact and the countdown.
    report.ringPanel = await page.evaluate(() => {
      const pop = document.querySelector('[data-testid="composer-context-popover"]');
      const line = pop?.querySelector('.pd-ctx-pop-line');
      const bar = pop?.querySelector('.pd-ctx-bar');
      const fill = pop?.querySelector('.pd-ctx-seg--fill');
      if (!pop || !line || !bar) return null;
      const p = pop.getBoundingClientRect();
      const l = line.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      return {
        width: Math.round(p.width),
        height: Math.round(p.height),
        text: pop.textContent?.trim(),
        lineLeft: Math.round(l.left - b.left),
        lineAbove: l.bottom <= b.top,
        fill: fill === null ? null : getComputedStyle(fill).backgroundImage.slice(0, 40),
      };
    });
    await shot('4-ring-click', await composerClip(420));
    await page.keyboard.press('Escape');
    await page.mouse.move(10, 10);
    await sleep(300);
  }

  // 4. The info card.
  const info = page.locator('[data-testid="footer-info"]').first();
  if ((await info.count()) > 0) {
    await info.hover();
    await sleep(500);
    await shot('5-info-hover', await composerClip(260));
    await page.mouse.move(10, 10);
    await sleep(300);
  }

  // 5. A chat row's menu, beside Claude's.
  const dots = page.locator('[data-testid="chat-menu-chat about bananas"]').first();
  await page.locator('[data-testid="chat-row-chat about bananas"]').hover();
  await sleep(200);
  await dots.click({ force: true });
  await sleep(500);
  const menuBox = await page.locator('.pd-menu').first().boundingBox();
  report.menu = menuBox;
  if (menuBox !== null) {
    await shot('6-row-menu', {
      x: Math.max(0, menuBox.x - 220),
      y: Math.max(0, menuBox.y - 60),
      width: menuBox.width + 260,
      height: menuBox.height + 100,
    });
    report.menuRows = await page.evaluate(() =>
      [...document.querySelectorAll('.pd-menu [role="menuitem"]')].map((el) => {
        const r = el.getBoundingClientRect();
        return { text: el.textContent?.trim(), h: Math.round(r.height), top: Math.round(r.top) };
      }),
    );
  }
  if (CHECKS) {
    // A row's letter acts on it: P pins.
    await page.keyboard.press('p');
    await sleep(500);
    report.pinnedByLetter = await page.evaluate(() => document.querySelector('.pd-menu') === null);
    check(report.pinnedByLetter, 'pressing P in the row menu chose Pin and closed the menu');
  } else {
    await page.keyboard.press('Escape');
  }
  await page.mouse.move(10, 10);
  await sleep(300);

  if (CHECKS) {
    // 6. New chat adds no row.
    const before = await rows();
    await page.click('[data-testid="new-chat"]');
    await sleep(800);
    const after = await rows();
    report.rowsOnNewChat = { before: before.length, after: after.length };
    check(
      after.length === before.length,
      `New chat added no row (${before.length} → ${after.length})`,
    );

    // 7. The new chat's draft survives a trip to another chat and back.
    await page.locator('[data-testid="composer-input"]').click();
    await page.keyboard.type('draft that must survive');
    await sleep(600);
    await page.click('text=chat about apples');
    await page.waitForSelector('text=Apples are great.', { timeout: 10_000 });
    await sleep(500);
    report.inOtherChat = await composerText();
    check(
      !report.inOtherChat.includes('draft that must survive'),
      `the new chat's draft is not in another chat ("${report.inOtherChat}")`,
    );
    await page.click('[data-testid="new-chat"]');
    await sleep(800);
    report.backInNewChat = await composerText();
    check(
      report.backInNewChat.includes('draft that must survive'),
      `back in New chat the draft is there ("${report.backInNewChat}")`,
    );
    await shot('7-new-chat-draft-kept', await composerClip());

    // 8. Enter adds the row; the draft is gone with the send.
    const beforeSend = await rows();
    await page.locator('[data-testid="composer-input"]').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await sleep(1500);
    const afterSend = await rows();
    report.afterSendState = await page.evaluate(() => {
      const st = window.__pi_store().getState();
      return {
        file: st.session?.sessionFile ?? null,
        messages: st.messages.map((m) => m.kind),
        inFlight: st.promptInFlight,
        queued: st.queuedSends.length,
        title: st.windowTitle,
      };
    });
    report.rowsOnSend = { before: beforeSend.length, after: afterSend.length, rows: afterSend };
    check(
      afterSend.length === beforeSend.length + 1,
      `Enter added the chat's row (${beforeSend.length} → ${afterSend.length})`,
    );
    await page.click('[data-testid="new-chat"]');
    await sleep(800);
    report.afterSendNewChat = await composerText();
    check(
      !report.afterSendNewChat.includes('draft that must survive'),
      `a sent draft does not come back in the next new chat ("${report.afterSendNewChat}")`,
    );
    // 9. A second draft, and a reload (the app closing and opening).
    await page.locator('[data-testid="composer-input"]').click();
    await page.keyboard.type('draft that must survive a reload');
    await sleep(700);
    await page.reload();
    await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
    await sleep(1500);
    const afterReload = await composerText();
    if (!afterReload.includes('draft that must survive a reload')) {
      await page.click('[data-testid="new-chat"]').catch(() => {});
      await sleep(800);
    }
    report.afterReload = await composerText();
    check(
      report.afterReload.includes('draft that must survive a reload'),
      `after a reload the new chat's draft is there ("${report.afterReload}")`,
    );
  }
} finally {
  writeFileSync(path.join(OUT, `${THEME}-report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await finish();
}
