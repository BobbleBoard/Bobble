/**
 * THE QUICK PANEL, DRIVEN THROUGH EVERY USE CASE — headless.
 *
 * The hotkey panel (electron/quick/) summoned over a fake Mac, never on screen:
 *
 *   - no global key is registered (a hotkey press arrives through the test-only
 *     `quick:debug` channel), so nobody's keystrokes are swallowed;
 *   - the panel and the selection overlays are made but never shown, and the
 *     probe asserts that at every step;
 *   - every capture is a stand-in drawn from HTML, every selection, clipboard,
 *     Finder and browser read comes from a fake the probe sets — nothing reads
 *     or writes the real pasteboard, nothing can raise a permission prompt;
 *   - the home is the harness's throwaway one, and the focus guard fails the
 *     run if anything took the screen.
 *
 * Screenshots of each case, light and dark, go to deliverables/hotkey-ui/.
 *
 * Usage (build first): node apps/desktop/tests/e2e/quick-panel-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'quick-panel.json');
const OUT = process.env.QUICK_SHOTS ?? path.join(REPO_ROOT, 'deliverables', 'hotkey-ui');
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/*
 * A throwaway home whose settings have vision switched off: with no model
 * server in a test run, a picture would otherwise be held for "a model that
 * can see" (correctly — see HeldSendCard) and never reach the scripted turn.
 */
const home = probeHome('quick-panel');
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify({ modelSelection: { mode: 'tier', tier: 'balanced' }, loadVision: false }, null, 2)}\n`,
);

const { app, page, check, finish } = await launchApp('quick-panel', {
  fixture: FIXTURE,
  env: { PI_E2E_NO_SERVER: '1', HOME: home },
  waitFor: '[data-testid="composer-input"]',
});

/** Every case's result, for the summary at the end. */
const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  check(ok, `${name}${detail !== '' ? ` — ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`);
}

async function findPage(pred, label, timeout = 15_000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    for (const w of app.windows()) {
      try {
        if (await pred(w)) return w;
      } catch {
        /* a window going away mid-look */
      }
    }
    await sleep(100);
  }
  throw new Error(`no ${label} window appeared`);
}

/*
 * A test run makes the panel only when one of its keys is pressed (see
 * registerQuickPanel), so the first press goes through the main window.
 */
await page.evaluate(() =>
  window.piDesktop.invoke('quick:debug', { op: 'press', params: { action: 'summon' } }),
);
const panel = await findPage((w) => w.url().includes('quickPanel=1'), 'quick panel');
await panel.waitForSelector('[data-testid="quick-panel"]', { timeout: 20_000 });
panel.on('pageerror', (e) => console.log('  [panel pageerror]', String(e).slice(0, 300)));
// Put it away again once it is up: the cases below start from a press of their own.
for (let i = 0; i < 100; i++) {
  const s = await panel.evaluate(() => window.piDesktop.invoke('quick:debug', { op: 'state' }));
  if (s.result.visible) break;
  await sleep(100);
}
await panel.evaluate(() => window.piDesktop.invoke('quick:dismiss', { reason: 'escape' }));

/* No microphone in a test run, whatever the module says: the permission prompt
   is exactly what a probe must never raise. */
await panel.evaluate(() => {
  if (navigator.mediaDevices !== undefined) {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('no microphone in a test run', 'NotAllowedError'));
  }
});

const debug = (op, params = {}) =>
  panel.evaluate(
    ([o, p]) => window.piDesktop.invoke('quick:debug', { op: o, params: p }),
    [op, params],
  );
const state = async () => (await debug('state')).result;

/** The invariants every step must keep: nothing on screen, no global key taken. */
async function invariants(label) {
  const s = await state();
  check(s.panelShownOnScreen === false, `${label}: the panel window was shown on screen`);
  check(s.overlayShownOnScreen === false, `${label}: an overlay was shown on screen`);
  check(s.registeredGlobally.length === 0, `${label}: a real global key was registered`);
  return s;
}

/*
 * The panel's window is transparent (placement.ts): a screenshot of it alone is
 * the panel on nothing. Behind it, for the picture only, a stand-in desktop — a
 * wallpaper and a document window — so its shadow and edges read as they do
 * over a real app. Removed after each shot.
 */
async function backdrop(pg, mode) {
  await pg.evaluate((m) => {
    if (!document.documentElement.classList.contains('qp-root')) return;
    let el = document.getElementById('probe-desktop');
    if (el === null) {
      el = document.createElement('div');
      el.id = 'probe-desktop';
      document.body.prepend(el);
    }
    const dark = m === 'dark';
    el.setAttribute(
      'style',
      [
        'position:fixed',
        'inset:0',
        'z-index:-1',
        'pointer-events:none',
        dark
          ? 'background:linear-gradient(140deg,#1c2733 0%,#2a2537 55%,#38291f 100%)'
          : 'background:linear-gradient(140deg,#9fb8d3 0%,#cbbfdc 55%,#efd6c0 100%)',
      ].join(';'),
    );
    el.innerHTML = `<div style="position:absolute;left:-40px;top:150px;width:62%;height:120%;border-radius:12px;background:${
      dark ? '#232325' : '#fbfbfa'
    };box-shadow:0 0 0 .5px rgba(0,0,0,.25),0 20px 50px rgba(0,0,0,.25);padding:56px 48px;font:15px/1.6 -apple-system,sans-serif;color:${
      dark ? '#d8d8dc' : '#2a2a2c'
    }"><b>Launch checklist</b><br>Ship the build to the beta group.<br>Write the release notes.<br>Check the crash reports from last week.<br>Tell support what changed.</div>`;
  }, mode);
}

async function shoot(pg, name) {
  for (const mode of ['light', 'dark']) {
    await pg.evaluate((m) => {
      document.documentElement.setAttribute('data-flavor', 'bobble');
      document.documentElement.setAttribute('data-mode', m);
    }, mode);
    await backdrop(pg, mode);
    await sleep(220);
    const buf = await pg.screenshot();
    const file = path.join(OUT, `${name}-${mode}.png`);
    writeFileSync(file, buf);
    check(buf.length > 4000, `screenshot ${name}-${mode} came back blank`);
  }
  await pg.evaluate(() => document.getElementById('probe-desktop')?.remove());
}

/** One of the + menu's rows: open the menu, choose it. */
async function act(id) {
  await panel.click('[data-testid="quick-add-context"]');
  await panel.waitForSelector(`[data-testid="quick-act-${id}"]`, { timeout: 4000 });
  await panel.click(`[data-testid="quick-act-${id}"]`);
  await sleep(120);
}

/** A panel row behind the + menu that is not context: pin, size, Commands. */
async function menu(testid) {
  await panel.click('[data-testid="quick-add-context"]');
  await panel.waitForSelector(`[data-testid="${testid}"]`, { timeout: 4000 });
  await panel.click(`[data-testid="${testid}"]`);
  await sleep(120);
}

/** The card's drawn height (0 when closed) — what the window would have hugged before. */
const cardHeight = () =>
  panel.evaluate(() => {
    const el = document.querySelector('[data-testid="quick-card"]');
    return el === null ? -1 : Math.round(el.getBoundingClientRect().height);
  });

async function press(action) {
  await debug('press', { action });
}

async function waitShown(want, timeout = 8000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if ((await state()).visible === want) return true;
    await sleep(80);
  }
  return false;
}

const threadHas = (text, timeout = 12_000) =>
  panel
    .waitForFunction(
      (t) =>
        document.querySelector('[data-testid="quick-thread"]')?.textContent?.includes(t) ?? false,
      text,
      { timeout },
    )
    .then(
      () => true,
      () => false,
    );

const idle = (timeout = 12_000) =>
  panel.waitForSelector('[data-testid="quick-reply-actions"]', { timeout }).then(
    () => true,
    () => false,
  );

async function ask(text) {
  await panel.fill('[data-testid="quick-input"]', text);
  await panel.press('[data-testid="quick-input"]', 'Enter');
}

async function chip(kind, timeout = 10_000) {
  return panel.waitForSelector(`[data-testid="quick-chip-${kind}"]`, { timeout }).then(
    () => true,
    () => false,
  );
}

async function fresh() {
  await panel.keyboard.press('Meta+n');
  await panel.waitForSelector('[data-testid="quick-panel"][data-face="compact"]', {
    timeout: 8000,
  });
  await sleep(150);
}

async function dismissAndSummon() {
  if ((await state()).visible) {
    await debug('blur');
    await waitShown(false);
    if ((await state()).visible) {
      await panel.keyboard.press('Escape');
      await waitShown(false);
    }
  }
  await press('summon');
  return waitShown(true);
}

/** The overlay on the MAIN display (origin 0,0), where the fake windows are drawn. */
const overlayPage = async (mode) => {
  const isOverlay = async (w) =>
    w.url().startsWith('data:text/html') && (await w.title()) === `mode:${mode}`;
  const onMain = await findPage(
    async (w) =>
      (await isOverlay(w)) &&
      (await w.evaluate(() => window.screenX === 0 && window.screenY === 0)),
    `${mode} overlay on the main display`,
    6000,
  ).catch(() => null);
  return onMain ?? findPage(isOverlay, `${mode} overlay`);
};

try {
  // ── 0. made hidden, keys planned but not registered ────────────────────────
  {
    const s = await invariants('boot');
    const summon = s.hotkeys.find((h) => h.action === 'summon');
    record(
      'hotkeys planned, none registered in a test run',
      summon?.accelerator === 'Command+;' &&
        summon?.state === 'test' &&
        s.registeredGlobally.length === 0,
      `${summon?.accelerator}:${summon?.state}`,
    );
  }

  // ── 1. summon, ask with no context, keep the thread going ─────────────────
  await press('summon');
  record('summon shows the panel (logically, never on screen)', await waitShown(true));
  await panel.waitForSelector('[data-testid="quick-panel"][data-face="compact"]');
  await sleep(300);
  await shoot(panel, '01-summon-compact');
  const frameAtSummon = (await state()).bounds;
  {
    // One field that works at once: no rows of chips, no foot, no card.
    const drawn = await panel.evaluate(() => ({
      buttons: [...document.querySelectorAll('[data-testid="quick-bar"] .qp-tools button')].map(
        (b) => b.getAttribute('aria-label'),
      ),
      foot: document.querySelector('[data-testid="quick-foot"]') !== null,
      row: document.querySelector('[data-testid="quick-attach-row"]') !== null,
      bar: Math.round(
        document.querySelector('[data-testid="quick-bar"]').getBoundingClientRect().height,
      ),
      transparent: getComputedStyle(document.body).backgroundColor,
    }));
    record(
      "compact is Bobble's composer: the question, then + and mic (send once there is text), and the ledge",
      !drawn.foot &&
        !drawn.row &&
        drawn.buttons.length === 2 &&
        drawn.bar <= 100 &&
        (await panel.$('[data-testid="quick-ledge"]')) !== null,
      `${drawn.buttons.join(', ')} · ${drawn.bar}px`,
    );
    record('the card is closed until there is something in it', (await cardHeight()) === 0);
    record(
      'the window is transparent (nothing to flash white)',
      drawn.transparent === 'rgba(0, 0, 0, 0)',
      drawn.transparent,
    );
    // Everything else is one press away, under +.
    await panel.click('[data-testid="quick-add-context"]');
    await panel.waitForSelector('[data-testid="quick-add-menu"]');
    await sleep(250);
    const rows = await panel.$$eval('[data-testid^="quick-act-"]', (els) =>
      els.map((e) => e.getAttribute('data-testid').replace('quick-act-', '')),
    );
    record(
      'the + menu holds the window, an area, the screen, the clipboard and acting in the app',
      ['window', 'pick', 'area', 'screen', 'clipboard', 'use-app'].every((r) => rows.includes(r)),
      rows.join(', '),
    );
    await shoot(panel, '01b-add-menu');
    await panel.keyboard.press('Escape');
    await sleep(400);
    record(
      'Esc closes the menu, not the panel',
      (await panel.$('[data-testid="quick-add-menu"]')) === null && (await state()).visible,
    );
  }

  await ask('What is the capital of Portugal?');
  record('ask with no context streams an answer inline', await threadHas('Lisbon'));
  await idle();
  await sleep(350);
  await shoot(panel, '02-ask-answer');
  {
    const h = await cardHeight();
    record('a short answer gets a short card', h > 60 && h < 320, `${h}px`);
    const frame = (await state()).bounds;
    record(
      'the window did not resize for the answer (the card grows in CSS)',
      JSON.stringify(frame) === JSON.stringify(frameAtSummon),
      `${frame?.width}×${frame?.height}`,
    );
    record(
      'no window header over the thread',
      (await panel.$('[data-testid="quick-head"]')) === null,
    );
    await panel.click('[data-testid="quick-add-context"]');
    await panel.waitForSelector('[data-testid="quick-new-thread"]');
    await sleep(250);
    await shoot(panel, '02b-thread-add-menu');
    await panel.keyboard.press('Escape');
    await sleep(150);
  }

  await ask('And how many people live there?');
  record('the thread continues in the panel', await threadHas('550,000'));
  await idle();
  {
    const users = await panel.$$eval('[data-testid="quick-user"]', (els) => els.length);
    record('both questions are in one thread', users === 2, `${users} user messages`);
  }
  await shoot(panel, '03-continue-thread');

  // Esc puts it away; the hotkey toggles.
  await panel.keyboard.press('Escape');
  record('Esc dismisses the panel', await waitShown(false));
  await press('summon');
  await waitShown(true);
  await press('summon');
  record('the summon key again toggles it away', await waitShown(false));
  await press('summon');
  await waitShown(true);

  // ── 2. the window in front ────────────────────────────────────────────────
  await fresh();
  await act('window');
  record('"This window" attaches the front window', await chip('window'));
  await sleep(200);
  await shoot(panel, '04-front-window-chip');
  await ask('What is on this checklist?');
  record('asks about the front window only', await threadHas('launch checklist'));
  await idle();
  await shoot(panel, '05-front-window-answer');

  // ── 3. an area of the screen, from its own hotkey ─────────────────────────
  await fresh();
  await panel.keyboard.press('Escape');
  await waitShown(false);
  await press('region');
  const ov = await overlayPage('region');
  await ov.waitForFunction(() => window.__pdRegion !== undefined);
  await sleep(250);
  await invariants('region overlay');
  const ovShot = async (name) => {
    const buf = await ov.screenshot();
    writeFileSync(path.join(OUT, `${name}.png`), buf);
    check(buf.length > 4000, `${name} blank`);
  };
  await ovShot('06-region-overlay');
  await ov.mouse.move(528, 360);
  await ov.mouse.down();
  await ov.mouse.move(1008, 590, { steps: 8 });
  await sleep(150);
  await ovShot('07-region-selecting');
  await ov.mouse.up();
  record(
    'the area hotkey opens the panel with the crop attached',
    (await waitShown(true)) && (await chip('region')),
  );
  {
    const label = await panel.textContent('[data-testid="quick-chip-region"]');
    record(
      'the crop is the size that was dragged (points)',
      /480 × 230/.test(label ?? ''),
      label ?? '',
    );
  }
  await sleep(200);
  await shoot(panel, '08-region-chip');
  await ask('Explain this chart');
  record('asks about the dragged area', await threadHas('bar chart'));
  await idle();
  await shoot(panel, '09-region-answer');

  // Any quick key while an overlay is up means "never mind".
  await panel.keyboard.press('Escape');
  await waitShown(false);
  await press('region');
  await overlayPage('region');
  await press('summon');
  {
    let s = await state();
    for (let i = 0; i < 40 && s.overlay; i++) {
      await sleep(100);
      s = await state();
    }
    record(
      'a quick key pressed over the overlay cancels it, opening nothing',
      !s.overlay && !s.visible,
      `overlay=${s.overlay} visible=${s.visible}`,
    );
  }
  await press('summon');
  await waitShown(true);

  // ── 4. the whole screen ───────────────────────────────────────────────────
  await fresh();
  await act('screen');
  record('"Screen" attaches the whole screen', await chip('screen'));
  // Nothing typed: Return asks what the picture shows.
  await panel.press('[data-testid="quick-input"]', 'Enter');
  record('a picture with no question asks what it shows', await threadHas('three windows open'));
  await idle();
  await shoot(panel, '10-screen-answer');

  // ── 5. a window you pick: from the list, and by clicking it ───────────────
  await fresh();
  await panel.keyboard.press('Meta+k');
  await panel.click('[data-testid="quick-palette-row-window-list"]');
  await panel.waitForSelector('[data-testid="quick-window"]', { timeout: 10_000 });
  {
    const tiles = await panel.$$eval('[data-testid="quick-window"]', (els) =>
      els.map((e) => ({
        text: e.textContent,
        icon: e.querySelector('.qp-window-meta img')?.getAttribute('src')?.slice(0, 22) ?? null,
      })),
    );
    record(
      'the picker lists the windows with their apps’ real icons',
      tiles.length === 3 && tiles.every((t) => t.icon === 'data:image/png;base64,'),
      tiles.map((t) => t.text).join(' | '),
    );
  }
  await sleep(300);
  await shoot(panel, '11-window-picker');
  await panel.click('[data-testid="quick-window"]:has-text("Safari")');
  record('picking a window in the list attaches it', await chip('window'));
  await ask('Summarize this window');
  record('asks about the picked window', await threadHas('Quarterly report'));
  await idle();

  // ⌘2: every window on screen outlined and named at once, each clickable.
  await fresh();
  await panel.keyboard.press('Meta+2');
  const pick = await overlayPage('pick');
  await pick.waitForFunction(() => window.__pdRegion !== undefined);
  // Icons arrive after the overlay is up.
  await pick
    .waitForFunction(() => document.querySelectorAll('.chip img').length >= 3, null, {
      timeout: 4000,
    })
    .catch(() => undefined);
  {
    const chips = await pick.$$eval('.chip', (els) =>
      els.map((e) => ({
        name: e.querySelector('.name')?.textContent,
        icon: !!e.querySelector('img'),
      })),
    );
    record(
      'every window on screen is named at once, with its app icon',
      chips.length === 3 && chips.every((c) => c.icon),
      chips.map((c) => c.name).join(', '),
    );
    const buf = await pick.screenshot();
    writeFileSync(path.join(OUT, '12-pick-overlay-all.png'), buf);
  }
  await pick.mouse.move(110, 700);
  await sleep(200);
  {
    const buf = await pick.screenshot();
    writeFileSync(path.join(OUT, '12b-pick-overlay-hover.png'), buf);
  }
  const hovered = await pick.textContent('.chip.on .name').catch(() => null);
  record(
    'the window under the pointer lights up and offers Use',
    hovered === 'Notes' && (await pick.isVisible('.chip.on .use')),
    hovered ?? '',
  );
  await pick.mouse.down();
  await pick.mouse.up();
  record('clicking a window attaches a picture of it', await chip('window'));
  await ask('Summarize this window');
  record('asks about the clicked window', await threadHas('grocery list'));
  await idle();
  await shoot(panel, '13-picked-window-answer');

  // "Use" on a window's label: Bobble works IN that app instead.
  await fresh();
  await panel.keyboard.press('Meta+2');
  const pickUse = await overlayPage('pick');
  await pickUse.waitForFunction(() => window.__pdRegion !== undefined);
  await pickUse.mouse.move(1200, 600);
  await sleep(200);
  await pickUse.click('.chip.on .use');
  record(
    'Use on a window hands its app to computer use (the scope token)',
    await panel
      .waitForSelector('[data-testid="quick-chip-app"]:has-text("Safari")', { timeout: 6000 })
      .then(
        () => true,
        () => false,
      ),
  );
  await sleep(200);
  await shoot(panel, '13b-use-picked-app');
  await panel.click('[data-testid="quick-chip-app"] button');

  // ── 6. selected text, read before the panel opens ─────────────────────────
  await fresh();
  await debug('set-mac', {
    selection: { text: 'teh quick brwon fox jumsp over the lazy dog', editable: true },
  });
  await dismissAndSummon();
  record('the selection comes along as a chip', await chip('selection'));
  await panel.waitForSelector('[data-testid="quick-selection-actions"]');
  await sleep(200);
  await shoot(panel, '14-selection-actions');
  record(
    'text selected adds a quiet line of suggestions under the field',
    (await panel.$$('[data-testid="quick-selection-actions"] button')).length === 5,
  );
  await panel.click('[data-testid="quick-text-fix"]');
  record(
    'Fix spelling answers with the corrected text',
    await threadHas('The quick brown fox jumps over the lazy dog.'),
  );
  await idle();
  await panel.waitForSelector('[data-testid="quick-replace-selection"]');
  await shoot(panel, '15-selection-fixed');
  await panel.click('[data-testid="quick-replace-selection"]');
  await sleep(300);
  {
    const s = await state();
    const call = s.calls.find((c) => c.op === 'replace-selection');
    record(
      'Replace selection puts the reply back through Accessibility',
      call?.detail?.text === 'The quick brown fox jumps over the lazy dog.' &&
        call?.detail?.replaced === true,
      JSON.stringify(call?.detail ?? null),
    );
    record('…and the panel goes away after', s.visible === false);
  }
  // An app that will not take text that way: the paste path, pasteboard restored.
  await debug('set-mac', { axReplace: false });
  await dismissAndSummon();
  await panel.evaluate(() =>
    window.piDesktop.invoke('quick:replace-selection', { text: 'pasted words' }),
  );
  await sleep(200);
  {
    const ops = (await state()).calls.map((c) => c.op);
    const at = (op) => ops.lastIndexOf(op);
    // (Handing the app the keyboard first is skipped in a test run — the focus
    // rule never moves anyone's focus there; focus-return's unit test covers it.)
    record(
      'the paste fallback writes, pastes, then restores the pasteboard (a fake one)',
      at('clipboard-write') >= 0 &&
        at('paste') > at('clipboard-write') &&
        at('clipboard-restore') > at('paste') &&
        !ops.includes('activate'),
      ops.slice(-4).join(' → '),
    );
  }
  await debug('set-mac', {
    axReplace: true,
    selection: { text: 'password', editable: true, secure: true },
  });
  await dismissAndSummon();
  record(
    'a password field is never read',
    (await panel.waitForSelector('[data-testid="quick-problem"][data-kind="secure"]').then(
      () => true,
      () => false,
    )) && (await panel.$('[data-testid="quick-chip-selection"]')) === null,
  );
  await shoot(panel, '16-secure-field');
  await debug('set-mac', { selection: null });

  // ── 7. computer use on the app in front ───────────────────────────────────
  await fresh();
  await page.evaluate(() =>
    window.piDesktop.invoke('settings:set', {
      patch: { computerUse: { enabled: false, apps: [] } },
    }),
  );
  await dismissAndSummon();
  await act('use-app');
  record('"Use TextEdit" turns the panel to acting in that app', await chip('app'));
  await ask('Make the title bold');
  record(
    'computer use switched off says so, with the fix',
    await panel.waitForSelector('[data-testid="quick-problem"][data-kind="computer-use-off"]').then(
      () => true,
      () => false,
    ),
  );
  await shoot(panel, '17-computer-use-off');
  await panel.click('[data-testid="quick-fix-turn-on-computer-use"]');
  await sleep(300);
  {
    const s = await page.evaluate(() => window.piDesktop.invoke('settings:get', undefined));
    record('…and its button turns it on', s.computerUse.enabled === true);
  }
  await panel.press('[data-testid="quick-input"]', 'Enter');
  // Put the panel away mid-run: the consent question must bring it back.
  await panel.keyboard.press('Escape');
  const putAway = await waitShown(false, 3000);
  const confirm = await panel
    .waitForSelector('[data-testid="confirm-card"]', { timeout: 12_000 })
    .then(
      () => true,
      () => false,
    );
  record('an app not on the allowed list is asked about, in the panel', confirm);
  record(
    'the question brings back a panel that Esc put away mid-run',
    putAway && (await waitShown(true, 5000)),
  );
  await sleep(200);
  await shoot(panel, '18-computer-use-ask');
  if (confirm) await panel.click('[data-testid="confirm-card"] button:has-text("Confirm")');
  record('computer use acts in the app and reports back', await threadHas('made it bold'));
  await idle();
  {
    const sent = await panel.evaluate(() => {
      const msgs = window.__pi_store().getState().messages;
      return msgs.filter((m) => m.kind === 'user').at(-1)?.agentText ?? '';
    });
    record(
      'the model is told the app and its pid',
      /working in TextEdit/.test(sent) && /pid 4242/.test(sent),
    );
  }
  await shoot(panel, '19-computer-use-done');
  // The never-driven apps.
  await fresh();
  await debug('set-mac', {
    front: { pid: 5151, name: 'System Settings', bundleId: 'com.apple.systempreferences' },
  });
  await dismissAndSummon();
  await act('use-app');
  await ask('Turn on dark mode');
  record(
    'System Settings is never driven, and the panel says why',
    await panel
      .waitForSelector('[data-testid="quick-problem"][data-kind="computer-use-never"]')
      .then(
        () => true,
        () => false,
      ),
  );
  await shoot(panel, '20-computer-use-never');
  await debug('set-mac', {
    front: { pid: 4242, name: 'TextEdit', bundleId: 'com.apple.TextEdit', windowId: 501 },
  });

  // ── 8. a permission that is off ───────────────────────────────────────────
  await fresh();
  await dismissAndSummon();
  await debug('set-grant', { screen: 'denied' });
  await act('window');
  record(
    'no Screen Recording: plain words and the pane that fixes it',
    await panel.waitForSelector('[data-testid="quick-problem"][data-kind="screen-recording"]').then(
      () => true,
      () => false,
    ),
  );
  await shoot(panel, '21-permission-screen-recording');
  await panel.click('[data-testid="quick-fix-system-settings"]');
  await sleep(150);
  {
    const s = await state();
    record(
      '…the button asks for the Screen Recording pane (recorded, never opened in a test)',
      s.calls.some((c) => c.op === 'open-system-settings' && c.detail === 'screen-recording'),
    );
  }
  await debug('set-grant', { screen: 'granted' });

  // ── 9. the clipboard, Finder's selection, the browser's page, a dropped file
  await fresh();
  await debug('set-mac', {
    clipboard: { text: 'Design review moved to Friday 10:00, second floor.' },
  });
  await act('clipboard');
  record('the clipboard comes in as context (from the fake pasteboard)', await chip('clipboard'));
  await ask('What does this say?');
  record('asks about the clipboard', await threadHas('meeting note'));
  await idle();
  await shoot(panel, '22-clipboard-answer');

  await fresh();
  await debug('set-mac', {
    front: { pid: 6161, name: 'Finder', bundleId: 'com.apple.finder' },
    finder: ['/Users/demo/Documents/budget-2026.numbers', '/Users/demo/Documents/offsite-plan.pdf'],
  });
  await dismissAndSummon();
  await act('finder');
  record("Finder's selected files come in as context", await chip('files'));
  await sleep(150);
  await shoot(panel, '23-finder-chip');
  await ask('What are these?');
  record("asks about Finder's selection", await threadHas('budget-2026.numbers'));
  await idle();

  await fresh();
  await debug('set-mac', {
    front: { pid: 7171, name: 'Safari', bundleId: 'com.apple.Safari' },
    browser: {
      url: 'https://example.com/quick-panel-guide',
      title: 'The quick panel guide',
      text: 'Summon Bobble from any app. Ask about a window, an area of the screen, or the text you selected.',
    },
  });
  await dismissAndSummon();
  await act('page');
  record("the browser's page comes in as context", await chip('browser'));
  await sleep(150);
  await shoot(panel, '24-browser-chip');
  await ask('Summarize this page');
  record('asks about the page', await threadHas('The quick panel guide'));
  await idle();
  await debug('set-mac', {
    front: { pid: 4242, name: 'TextEdit', bundleId: 'com.apple.TextEdit', windowId: 501 },
  });

  await fresh();
  await dismissAndSummon();
  await panel.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(
      new File(['River walk\nCooking class\nMuseum morning\n'], 'offsite-ideas.txt', {
        type: 'text/plain',
      }),
    );
    const target = document.querySelector('[data-testid="quick-panel"]');
    target?.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
    target?.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  });
  record('a dropped file is attached', await chip('file'));
  await ask("What's in this note?");
  record('asks about the dropped file', await threadHas('three ideas'));
  await idle();

  // ── 10. talk: the Dictation module's card when it is not installed ────────
  {
    const status = await panel
      .evaluate(() => window.piDesktop.invoke('gen:module-status', {}))
      .catch(() => null);
    const dict = status?.modules?.find((m) => m.id === 'dictation');
    if (dict !== undefined && dict.ready === false) {
      await fresh();
      await panel.click('[data-testid="quick-mic"]');
      record(
        'talk without the Dictation module shows its Download card',
        await panel.waitForSelector('[data-testid="quick-dictation-module"]').then(
          () => true,
          () => false,
        ),
      );
      await sleep(200);
      await shoot(panel, '25-talk-needs-module');
      await panel.keyboard.press('Escape');
      await waitShown(false);
      await press('summon');
      await waitShown(true);
      record(
        'putting the panel away ends talking (the card does not follow into the next opening)',
        (await panel.$('[data-testid="quick-dictation-module"]')) === null,
      );
    } else {
      console.log('SKIP  talk: the Dictation module state could not be read safely');
    }
  }

  // ── 11. the command palette, recent threads, size, pin ────────────────────
  await fresh();
  await dismissAndSummon();
  await panel.fill('[data-testid="quick-input"]', 'a lighthouse at dusk');
  await panel.keyboard.press('Meta+k');
  await panel.waitForSelector('[data-testid="quick-palette"]');
  await sleep(250);
  await shoot(panel, '26-palette');
  await panel.fill('[data-testid="quick-palette-input"]', 'picture');
  await sleep(200);
  await shoot(panel, '27-palette-search');
  await panel.click('[data-testid="quick-palette-row-image"]');
  await sleep(300);
  {
    const s = await state();
    record(
      'a picture request goes to the Image studio with the prompt',
      s.lastMainAction?.kind === 'image-studio' &&
        s.lastMainAction?.prompt === 'a lighthouse at dusk',
      JSON.stringify(s.lastMainAction),
    );
  }
  await panel.keyboard.press('Escape');

  await dismissAndSummon();
  await panel.keyboard.press('Meta+y');
  await panel
    .waitForSelector('[data-testid="quick-history-row"]', { timeout: 8000 })
    .catch(() => undefined);
  {
    const rows = await panel.$$eval('[data-testid="quick-history-row"]', (els) => els.length);
    record('recent threads are listed', rows >= 1, `${rows} threads`);
  }
  await sleep(200);
  await shoot(panel, '28-recent-threads');
  await panel.keyboard.press('Escape');

  // Size and pin, on a thread.
  await ask('One more question');
  await idle();
  await panel.keyboard.press('Meta+e');
  await sleep(450);
  {
    const s = await state();
    const w = await panel.evaluate(() =>
      Math.round(
        document.querySelector('[data-testid="quick-panel"]').getBoundingClientRect().width,
      ),
    );
    record(
      '⌘E makes the panel large: the frame widens, the panel widens in it',
      s.size === 'large' && s.bounds?.width === 1040 && w === 960,
      `${s.bounds?.width}×${s.bounds?.height}, panel ${w}px`,
    );
  }
  await shoot(panel, '29-large');
  await panel.keyboard.press('Meta+e');
  await sleep(450);
  record('⌘E again brings the frame back', (await state()).bounds?.width === 760);
  await menu('quick-pin');
  await sleep(100);
  await debug('blur');
  await sleep(150);
  record('a pinned panel stays when you click elsewhere', (await state()).visible === true);
  record('pinned shows in the field', (await panel.$('[data-testid="quick-pinned"]')) !== null);
  await shoot(panel, '30-pinned');
  await panel.click('[data-testid="quick-pinned"]');
  await debug('blur');
  record('unpinned, a click elsewhere puts it away', await waitShown(false));

  // ── 11b. the screen and the app, unasked, with an opening's first question ─
  // The user, 2026-11-29: "by default we need to just screenshot the whole screen
  // and say the active app along with the user prompt and pick a model, (vision
  // ideally) … 'no vision available, choose different model' … that just shouldn't
  // happen". A model that can see: the first question takes the screen (taken as
  // the panel opened) and the app; a follow-up takes neither. None can: the words
  // go alone, and nothing asks to pick a model.
  {
    const lastSent = () =>
      panel.evaluate(() => {
        const m = window.__pi_store()
          .getState()
          .messages.filter((x) => x.kind === 'user')
          .at(-1);
        return { images: m?.images?.length ?? 0, agent: m?.agentText ?? m?.text ?? '' };
      });
    const seeing = (on) =>
      panel.evaluate((v) => {
        const st = window.__llm_store();
        st.setState({ status: { ...st.getState().status, visionReady: v } });
      }, on);
    await press('summon');
    await waitShown(true);
    await panel.keyboard.press('Meta+n');
    await sleep(1000);
    await seeing(true);
    await ask('What am I looking at right now?');
    await idle();
    await sleep(300);
    const first = await lastSent();
    record(
      'the first question of an opening takes the screen along, unasked',
      first.images === 1 && first.agent.includes('a screenshot of the whole screen'),
      `${first.images} picture(s)`,
    );
    record(
      '…and says which app was in front',
      first.agent.includes('The app in front: TextEdit.'),
      first.agent.split('\n')[0],
    );
    await shoot(panel, '11b-screen-default');
    await ask('Which part matters most here?');
    await idle();
    await sleep(300);
    const second = await lastSent();
    record(
      'a follow-up in the same opening sends no second screen',
      second.images === 0 && !second.agent.includes('The app in front'),
      `${second.images} picture(s)`,
    );
    await debug('blur');
    await waitShown(false);
    await press('summon');
    await waitShown(true);
    await panel.keyboard.press('Meta+n');
    await sleep(1000);
    await seeing(false);
    await ask('Can you read this without a picture?');
    await idle();
    await sleep(400);
    const blind = await lastSent();
    record(
      'no model that can see: the words go alone, with no card asking for a model',
      blind.images === 0 &&
        blind.agent.includes('The app in front: TextEdit.') &&
        (await panel.$('[data-testid="held-send"], [data-testid="quick-held"]')) === null,
      `${blind.images} picture(s); ${blind.agent.slice(0, 60)}; held ${await panel.evaluate(
        () => {
          const el = document.querySelector('[data-testid="quick-held"]');
          return el === null ? 'none' : `${el.getAttribute('data-kind')}: ${el.getAttribute('data-detail')}`;
        },
      )}`,
    );
    await shoot(panel, '11c-screen-no-vision');
    await debug('blur');
    await waitShown(false);
  }

  // ── 11d. names on hover: the app's timing, and no flicker while resting ─────
  // The user, 2026-11-29: "hover popups sometimes start too soon and then
  // dissapear quickly, flickering". The app waits 800 ms; the panel waited 300.
  {
    await press('summon');
    await waitShown(true);
    await sleep(500);
    const tip = async () => (await panel.$('[role="tooltip"]')) !== null;
    const box = await (await panel.$('[data-testid="quick-mic"]')).boundingBox();
    await panel.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(400);
    const early = await tip();
    await sleep(700);
    const later = await tip();
    let gaps = 0;
    for (let i = 0; i < 15; i++) {
      await sleep(100);
      if (!(await tip())) gaps += 1;
    }
    record('a name waits for a real rest on a control, as in the app', !early && later);
    record('…and stays while the pointer rests', gaps === 0, `${gaps} of 15 samples gone`);
    await panel.mouse.move(5, 5);
    await sleep(200);
    record('leaving the control takes it away', !(await tip()));
    await debug('blur');
    await waitShown(false);
  }

  // ── 12. open in the main window ───────────────────────────────────────────
  await press('summon');
  await waitShown(true);
  const fileBefore = await panel.evaluate(
    () => window.__pi_store().getState().session?.sessionFile ?? null,
  );
  await panel.keyboard.press('Meta+Enter');
  await sleep(400);
  {
    const s = await state();
    record(
      'Open in Bobble hands the thread to the main window as a chat',
      s.lastMainAction?.kind === 'open-session' &&
        s.lastMainAction?.file === fileBefore &&
        s.visible === false,
      JSON.stringify(s.lastMainAction),
    );
  }

  // ── 13. settings: hotkeys recorded and checked ────────────────────────────
  await page.evaluate(() => window.__app_nav().getState().navigate('settings:quick-panel'));
  await page.waitForSelector('[data-testid="settings-quick-panel"]', { timeout: 10_000 });
  await sleep(400);
  await shoot(page, '31-settings');
  await page.click('[data-testid="settings-quick-key-summon"] .pd-shortcut-field');
  await page.keyboard.down('Meta');
  await page.keyboard.press('Space');
  await page.keyboard.up('Meta');
  record(
    'the recorder refuses ⌘Space, naming Spotlight',
    await page
      .waitForSelector('[data-testid="settings-quick-key-summon-refused"]:has-text("Spotlight")', {
        timeout: 4000,
      })
      .then(
        () => true,
        () => false,
      ),
  );
  await shoot(page, '32-settings-shortcut-refused');
  await page.keyboard.press('Escape');
  await page.click('[data-testid="settings-quick-key-dictate"] .pd-shortcut-field');
  await page.keyboard.press('Control+Alt+Meta+KeyD');
  await sleep(300);
  {
    const s = await page.evaluate(() => window.piDesktop.invoke('settings:get', undefined));
    const st = await panel.evaluate(() => window.piDesktop.invoke('quick:status', undefined));
    const dict = st.hotkeys.find((h) => h.action === 'dictate');
    record(
      'a recorded key is saved and planned (never registered in a test run)',
      s.quickPanel.hotkeys.dictate === 'Control+Alt+Command+D' && dict?.state === 'test',
      `${s.quickPanel.hotkeys.dictate} ${dict?.state}`,
    );
  }
  await page.click('[data-testid="settings-quick-key-summon"] .pd-shortcut-field');
  await page.keyboard.press('Alt+Space');
  await sleep(300);
  record(
    'a key a launcher shares is kept, with a note',
    await page
      .waitForSelector('[data-testid="settings-quick-key-summon-warning"]:has-text("Alfred")', {
        timeout: 4000,
      })
      .then(
        () => true,
        () => false,
      ),
  );
  await shoot(page, '33-settings-shortcut-warning');
  await page.click('button:has-text("Use the default")');
  await sleep(200);
  {
    const s = await page.evaluate(() => window.piDesktop.invoke('settings:get', undefined));
    record(
      '"Use the default" puts the summon key back',
      s.quickPanel.hotkeys.summon === 'Command+;',
    );
  }

  // The permissions, as a Mac that has granted neither shows them.
  await debug('set-grant', { screen: 'denied' });
  await debug('set-mac', { accessibility: 'denied' });
  await page.evaluate(() => window.__app_nav().getState().navigate('settings:computer-use'));
  await sleep(300);
  await page.evaluate(() => window.__app_nav().getState().navigate('settings:quick-panel'));
  await page.waitForSelector('[data-testid="settings-quick-open-screen"]', { timeout: 8000 });
  await page.evaluate(() =>
    document
      .querySelector('[data-testid="settings-quick-permissions"]')
      ?.scrollIntoView({ block: 'end' }),
  );
  await sleep(300);
  record(
    'each missing permission has its own button to the right pane',
    (await page.$('[data-testid="settings-quick-open-accessibility"]')) !== null,
  );
  await shoot(page, '34-settings-permissions');
  await page.click('[data-testid="settings-quick-open-accessibility"]');
  await sleep(150);
  record(
    '…which asks for the Accessibility pane (recorded, never opened in a test)',
    (await state()).calls.some(
      (c) => c.op === 'open-system-settings' && c.detail === 'accessibility',
    ),
  );
  await debug('set-grant', { screen: 'granted' });
  await debug('set-mac', { accessibility: 'granted' });

  // ── 14. with the main window closed ───────────────────────────────────────
  await app.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) {
      const url = w.webContents.getURL();
      if (!url.includes('quickPanel=1') && !url.startsWith('data:')) w.close();
    }
  });
  await sleep(600);
  record(
    'closing the main window leaves Bobble running',
    (await state()).mainWindowAlive === false,
  );
  await press('summon');
  record('the panel still opens with the main window closed', await waitShown(true));
  await fresh();
  await ask('Still there?');
  record('…and still answers', await idle());
  await panel.keyboard.press('Meta+Enter');
  await sleep(1200);
  {
    const s = await state();
    record(
      'Open in Bobble makes the main window again',
      s.mainWindowAlive === true,
      JSON.stringify(s.lastMainAction),
    );
  }
  await invariants('end');
} catch (err) {
  record('probe ran to the end', false, String(err?.stack ?? err).slice(0, 600));
} finally {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} quick panel checks passed`);
  console.log(`screenshots: ${OUT}`);
  await finish();
}
