/**
 * THE APP CONNECTORS, LOOKED AT — Apple apps and Google Workspace on every
 * surface that shows them (the user, 2026-10-09: "a google workspace connector
 * and … the apple stuffs as a connector aswell, rather than having apple stuffs
 * default these two can be offered along with computer use during onboarding").
 *
 * Headless (launchApp keeps the window hidden and fails on a focus change),
 * a throwaway HOME, the mock pi, no model server (PI_E2E_NO_SERVER=1). Nothing
 * touches macOS or Google: under PI_E2E the Apple "Allow now" and System
 * Settings buttons are inert, Full Disk Access is faked (PI_E2E_APPLE_FDA), the
 * Google key is a fake Desktop-app JSON written here, and "Sign in" connects a
 * sample account without a browser.
 *
 *   1. onboarding's hands-on page at 1280×800: both rows Off; Apple On (the six
 *      app chips, Allow now, the Full Disk Access line); Google On (Set up now);
 *      no horizontal overflow
 *   2. the Google setup sheet: the five steps; a Web key refused in words; the
 *      fake Desktop key added; signed in ("Connected as")
 *   3. finishing onboarding writes both choices to settings.json
 *   4. Settings → Extensions: the "Built in" section with both status lines
 *   5. the Connectors page: one card each (the mac-* cards gone) and a detail
 *   6. + › Connectors: a switch each
 *   7. the one-time migration tip, on a second launch from an old settings.json
 *      whose scheduled routine uses the Apple apps
 *   8. Scheduled → Templates with both connectors off: the personal briefs say
 *      what they need instead of promising a run that cannot read
 *
 * Every shot is taken light and dark.
 *
 *   pnpm build && SHOT_DIR=<dir> node tests/e2e/app-connectors-look.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(tmpdir(), 'pd-shots', 'app-connectors-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A FAKE Google client — never a real key. */
const FAKE_DESKTOP_KEY = JSON.stringify({
  installed: {
    client_id: 'fake-client-id.apps.googleusercontent.com',
    client_secret: 'fake-client-secret',
    project_id: 'demo-project',
    redirect_uris: ['http://localhost'],
  },
});
const FAKE_WEB_KEY = JSON.stringify({
  web: { client_id: 'fake-web.apps.googleusercontent.com', client_secret: 'fake' },
});

function snapper(page, check) {
  const setMode = async (mode) => {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(250);
  };
  return async (label) => {
    for (const mode of ['light', 'dark']) {
      await setMode(mode);
      const buf = await page.screenshot({ animations: 'disabled', caret: 'hide' });
      writeFileSync(path.join(OUT, `${label}-${mode}.png`), buf);
      check(buf.length > 5000, `${label}-${mode} came back blank`);
    }
    await setMode('light');
  };
}

// ── run 1: onboarding → settings → gallery → + menu ─────────────────────────

{
  const home = probeHome('app-connectors');
  const keyDir = path.join(home, 'Downloads');
  mkdirSync(keyDir, { recursive: true });
  const desktopKey = path.join(keyDir, 'client_secret_desktop.json');
  const webKey = path.join(keyDir, 'client_secret_web.json');
  writeFileSync(desktopKey, FAKE_DESKTOP_KEY);
  writeFileSync(webKey, FAKE_WEB_KEY);

  const { page, check, finish } = await launchApp('app-connectors-look', {
    env: {
      HOME: home,
      PI_ONBOARDING: '1',
      PI_E2E_NO_SERVER: '1',
      PI_E2E_APPLE_FDA: 'denied',
      // What Mail would answer: a Google account added in Internet Accounts.
      PI_E2E_GOOGLE_ACCOUNT: 'you@gmail.com',
    },
    waitFor: '[data-testid="onboarding-wizard"]',
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  const snap = snapper(page, check);
  const next = () => page.click('[data-testid="onboarding-next"]');
  const overflowX = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
  /** Every On/Off control inside `container` ends at or before its right edge. */
  const controlsInside = (container) =>
    page.evaluate((sel) => {
      const box = document.querySelector(sel)?.getBoundingClientRect();
      if (box === undefined) return false;
      return [...document.querySelectorAll(`${sel} [data-testid$="-switch"]`)].every(
        (el) => el.getBoundingClientRect().right <= box.right + 1,
      );
    }, container);

  try {
    await page.waitForSelector('[data-testid="source-neither"]', { timeout: 10_000 });
    await page.click('[data-testid="source-neither"]');
    await next();
    await page.waitForSelector('[data-testid="theme-preview"]', { timeout: 8000 });
    await next();
    await page.waitForSelector('[data-testid="experience-no-tutorial"]', { timeout: 8000 });
    await page.click('[data-testid="experience-no-tutorial"]');
    await page.waitForSelector('[data-testid="onboarding-your-apps"]', { timeout: 8000 });
    await sleep(600);

    // Both start Off; nothing under them.
    const offAtFirst = await page.evaluate(() => ({
      apple: document.querySelector('[data-testid="apple-apps-detail"]') === null,
      google: document.querySelector('[data-testid="google-workspace-detail"]') === null,
    }));
    check(offAtFirst.apple && offAtFirst.google, 'both rows start Off, with nothing revealed');
    check(!(await overflowX()), 'the hands-on page has no horizontal overflow at 1280×800');
    await page.$eval('[data-testid="onboarding-your-apps"]', (el) =>
      el.scrollIntoView({ block: 'end' }),
    );
    await sleep(200);
    await snap('01-onboarding-both-off');

    // Apple On: six chips, all ticked, Allow now, the FDA line.
    await page.click('[data-testid="apple-apps-switch"] >> text=On');
    await page.waitForSelector('[data-testid="apple-apps-detail"]', { timeout: 4000 });
    const chips = await page.$$eval('[data-testid^="apple-app-"]', (els) =>
      els.map((e) => [e.getAttribute('data-testid'), e.getAttribute('aria-pressed')]),
    );
    check(
      chips.length === 6 && chips.every(([, p]) => p === 'true'),
      `six app chips, all ticked (${JSON.stringify(chips)})`,
    );
    const fdaLine = await page.textContent('[data-testid="apple-fda-line"]');
    check(/Full Disk Access/.test(fdaLine ?? ''), 'the Full Disk Access line says what it is for');
    // Strict read only, on by default (the user, 2026-10-10).
    check(
      (await page.getAttribute('[data-testid="apple-messages-read-only"]', 'data-state')) ===
        'checked',
      'Messages is read only by default',
    );
    await page.click('[data-testid="apple-allow-now"]');
    await sleep(500);
    const allowed = await page.evaluate(
      () => document.querySelector('[data-testid="apple-apps-detail"]')?.textContent ?? '',
    );
    check(
      /Allowed: Mail, Calendar, Contacts, Reminders and Notes/.test(allowed),
      `Allow now reports in words (${allowed.slice(0, 120)})`,
    );
    // Untick Notes.
    await page.click('[data-testid="apple-app-notes"]');
    check(
      (await page.getAttribute('[data-testid="apple-app-notes"]', 'aria-pressed')) === 'false',
      'a chip unticks',
    );
    await page.$eval('[data-testid="onboarding-your-apps"]', (el) =>
      el.scrollIntoView({ block: 'end' }),
    );
    await sleep(200);
    await snap('02-onboarding-apple-on');

    // Google On: read through the Mac — Mail, Calendar and Contacts tick on,
    // and the row asks for nothing at Google (the user: "we can't be asking a
    // user to set up a google anything").
    await page.click('[data-testid="google-workspace-switch"] >> text=On');
    await page.waitForSelector('[data-testid="google-set-up"]', { timeout: 4000 });
    check(
      (await page.textContent('[data-testid="google-set-up"]'))?.trim() === 'Check',
      'Google On offers Check, not a setup',
    );
    for (const app of ['mail', 'calendar', 'contacts']) {
      check(
        (await page.getAttribute(`[data-testid="apple-app-${app}"]`, 'aria-pressed')) === 'true',
        `Google On ticks ${app} in Apple apps`,
      );
    }
    check(
      !/Google sign-in key|5 minutes|Google Cloud/.test(
        (await page.textContent('[data-testid="google-workspace-detail"]')) ?? '',
      ),
      'the row says nothing about keys or minutes',
    );
    check(!(await overflowX()), 'still no horizontal overflow with both rows open');
    check(
      await controlsInside('[data-testid="onboarding-your-apps"]'),
      'the On/Off controls sit inside the column',
    );
    const tileRows = await page.$$eval(
      '[data-testid^="apple-app-"]',
      (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size,
    );
    check(tileRows === 1, `the six app tiles sit in one row (${tileRows} rows)`);
    await page.$eval('[data-testid="onboarding-your-apps"]', (el) =>
      el.scrollIntoView({ block: 'end' }),
    );
    await sleep(200);
    await snap('03-onboarding-both-on');

    // The setup sheet.
    await page.click('[data-testid="google-set-up"]');
    await page.waitForSelector('[data-testid="google-setup"]', { timeout: 5000 });
    await sleep(400);
    check(
      (await page.$('[data-testid="google-mac-route"]')) !== null,
      'the sheet leads with the Mac’s own way in',
    );
    await snap('04-google-setup-start');
    // Step 2 lets Bobble read the Mac's apps; the account in Mail is then found.
    if ((await page.$('[data-testid="google-read-mac-apps"]')) !== null) {
      await page.click('[data-testid="google-read-mac-apps"]');
    }
    await page.waitForSelector('[data-testid="google-found"]', { timeout: 8000 });
    check(
      (await page.textContent('[data-testid="google-found"]'))?.includes('you@gmail.com') === true,
      'the Google account in Mail is found and named',
    );
    await sleep(300);
    check(
      (await page.getAttribute('[data-testid="google-advanced"]', 'open')) === null,
      'the own-key steps are folded away under Advanced',
    );
    check(
      !(await page.isVisible('[data-testid="google-key-drop"]')),
      'no key to drop on the way in',
    );
    await snap('04a-google-setup-found');
    // The own key, for those who open Advanced.
    await page.click('[data-testid="google-advanced"] summary');
    await sleep(300);
    const steps = await page.$$('[data-testid^="google-step-"]');
    check(steps.length === 7, `two Mac steps and five under Advanced (${steps.length})`);
    check(await page.isDisabled('[data-testid="google-sign-in"]'), 'Sign in waits for a key');
    await snap('04b-google-setup-advanced');

    await page.setInputFiles('[data-testid="google-key-file"]', webKey);
    await page.waitForSelector('[data-testid="google-setup-error"]', { timeout: 4000 });
    const webError = await page.textContent('[data-testid="google-setup-error"]');
    check(
      /Web application key.*Desktop app/.test(webError ?? ''),
      `a Web key is refused in words (${webError})`,
    );
    // Scroll the sheet's own body (scrollIntoView would also move the dialog).
    await page.$eval('[data-testid="google-setup-error"]', (el) => {
      const body = el.closest('.pd-dialog-body');
      if (body !== null) {
        body.scrollTop +=
          el.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight / 2;
      }
    });
    await sleep(200);
    await snap('05-google-setup-web-key-refused');

    await page.setInputFiles('[data-testid="google-key-file"]', desktopKey);
    await page.waitForSelector('[data-testid="google-key-added"]', { timeout: 4000 });
    check(
      /project demo-project/.test(
        (await page.textContent('[data-testid="google-key-added"]')) ?? '',
      ),
      'the key is added, named by its project',
    );
    check(!(await page.isDisabled('[data-testid="google-sign-in"]')), 'Sign in is ready');
    await page.click('[data-testid="google-service-tasks"]');
    await snap('06-google-setup-key-added');

    await page.click('[data-testid="google-sign-in"]');
    await page.waitForFunction(
      () =>
        /Connected with your own key as you@example\.com/.test(
          document.querySelector('[data-testid="google-setup"]')?.textContent ?? '',
        ),
      null,
      { timeout: 8000 },
    );
    await snap('07-google-setup-connected');
    const googleFile = JSON.parse(
      readFileSync(path.join(home, '.pi', 'desktop', 'google.json'), 'utf8'),
    );
    check(
      googleFile.client?.clientId === 'fake-client-id.apps.googleusercontent.com',
      'google.json keeps the client id',
    );
    check(
      !JSON.stringify(googleFile).includes('fake-client-secret'),
      'the client secret is not stored as typed',
    );
    await page.click('[data-testid="google-setup-close"]');
    await sleep(400);
    check(
      /Signed in as you@example\.com/.test(
        (await page.textContent('[data-testid="google-workspace-detail"]')) ?? '',
      ),
      'the onboarding row says who is signed in',
    );
    await snap('08-onboarding-google-signed-in');

    // Finish onboarding: both choices land in settings.json.
    await next();
    await page.waitForSelector('[data-testid="onboarding-setup"]', { timeout: 15_000 });
    await page.click('[data-testid="onboarding-finish"]');
    await page.waitForSelector('[data-testid="composer-input"]', { timeout: 20_000 });
    const settings = JSON.parse(
      readFileSync(path.join(home, '.pi', 'desktop', 'settings.json'), 'utf8'),
    );
    check(settings.appleApps?.enabled === true, 'Apple apps is on in settings');
    check(
      JSON.stringify(settings.appleApps?.apps) ===
        JSON.stringify(['mail', 'calendar', 'contacts', 'reminders', 'messages']),
      `the ticked apps (Notes unticked) reached settings (${JSON.stringify(settings.appleApps?.apps)})`,
    );
    check(settings.googleWorkspace?.enabled === true, 'Google Workspace is on in settings');
    check(
      !settings.googleWorkspace?.services?.includes('tasks'),
      'the services ticked at sign-in reached settings',
    );
    check(
      settings.appleApps?.messagesReadOnly === true &&
        settings.googleWorkspace?.mailReadOnly === true,
      `Messages and Gmail land read only (${settings.appleApps?.messagesReadOnly}, ${settings.googleWorkspace?.mailReadOnly})`,
    );

    // Settings → Extensions.
    await page.click('[data-testid="profile-button"]');
    await page.waitForSelector('[data-testid="profile-menu"]', { timeout: 8000 });
    await page.click('[data-testid="open-settings"]');
    await page.waitForSelector('[data-testid="settings-view"]', { timeout: 8000 });
    await page.click('[data-testid="settings-nav-connectors"]');
    await page.waitForSelector('[data-testid="settings-app-connectors"]', { timeout: 8000 });
    await sleep(500);
    const fdaInSettings = await page.textContent(
      '[data-testid="settings-app-connectors"] [data-testid="apple-fda-line"]',
    );
    check(
      /Full Disk Access/.test(fdaInSettings ?? ''),
      `Settings says what Messages history needs (${fdaInSettings})`,
    );
    const googleInSettings = await page.textContent(
      '[data-testid="settings-app-connectors"] [data-testid="google-workspace-detail"]',
    );
    check(
      /Signed in as you@example\.com/.test(googleInSettings ?? ''),
      `Settings says who is signed in (${googleInSettings})`,
    );
    check(
      await controlsInside('[data-testid="settings-app-connectors"]'),
      'the On/Off controls sit inside the Settings card',
    );
    check(
      (await page.getAttribute(
        '[data-testid="settings-app-connectors"] [data-testid="google-mail-read-only"]',
        'data-state',
      )) === 'checked',
      'Gmail is read only in Settings',
    );
    await snap('09-settings-extensions');
    // Turning Messages' read only off writes through, and says what that means.
    await page.click(
      '[data-testid="settings-app-connectors"] [data-testid="apple-messages-read-only"]',
    );
    await sleep(500);
    check(
      JSON.parse(readFileSync(path.join(home, '.pi', 'desktop', 'settings.json'), 'utf8')).appleApps
        ?.messagesReadOnly === false,
      'Messages read only off persists',
    );
    check(
      /asks you every time/.test(
        (await page.textContent('[data-testid="apple-messages-read-only-row"]')) ?? '',
      ),
      'off says every send still asks',
    );
    await snap('09b-settings-messages-may-send');
    await page.click(
      '[data-testid="settings-app-connectors"] [data-testid="apple-messages-read-only"]',
    );
    await sleep(400);

    // Off from Settings writes through.
    await page.click(
      '[data-testid="settings-app-connectors"] [data-testid="apple-apps-switch"] >> text=Off',
    );
    await sleep(600);
    const afterOff = JSON.parse(
      readFileSync(path.join(home, '.pi', 'desktop', 'settings.json'), 'utf8'),
    );
    check(afterOff.appleApps?.enabled === false, 'Apple Off from Settings persists');
    await snap('10-settings-apple-off');
    await page.click(
      '[data-testid="settings-app-connectors"] [data-testid="apple-apps-switch"] >> text=On',
    );
    await sleep(400);
    await page.click('[data-testid="settings-back"]');
    await sleep(400);

    // + › Connectors.
    await page.click('[aria-label="Add to message"]');
    await page.waitForSelector('[role="menu"]', { timeout: 5000 });
    await page.hover('[data-testid="add-connectors"]');
    await page.waitForSelector('[data-testid="add-connector-apple-apps"]', { timeout: 5000 });
    await sleep(300);
    const menuRows = await page.evaluate(() =>
      ['apple-apps', 'google-workspace'].map((id) => {
        const el = document.querySelector(`[data-testid="add-connector-${id}"]`);
        return {
          id,
          text: (el?.textContent ?? '').trim(),
          checked: el?.getAttribute('aria-checked'),
        };
      }),
    );
    check(
      menuRows[0]?.checked === 'true' && menuRows[1]?.checked === 'true',
      `a switch each, both on (${JSON.stringify(menuRows)})`,
    );
    await snap('11-plus-menu');

    // The Connectors page.
    await page.click('[data-testid="add-connectors-manage"]');
    await page.waitForSelector('[data-testid="connectors-screen"]', { timeout: 8000 });
    await sleep(600);
    const cards = await page.evaluate(() => ({
      apple: document.querySelector('[data-testid="connector-card-apple-apps"]') !== null,
      google: document.querySelector('[data-testid="connector-card-google-workspace"]') !== null,
      mac: document.querySelectorAll('[data-testid^="connector-card-mac-"]').length,
      communityGoogle: ['gmail', 'google-drive', 'google-calendar'].filter((id) =>
        document.querySelector(`[data-testid="connector-card-${id}"]`),
      ),
    }));
    check(cards.apple && cards.google, 'one card each on the Connectors page');
    check(cards.mac === 0, `the five mac-* cards are gone (${cards.mac})`);
    check(
      cards.communityGoogle.length === 0,
      `the community Google cards are gone (${cards.communityGoogle})`,
    );
    await page.$eval('[data-testid="connector-card-apple-apps"]', (el) =>
      el.scrollIntoView({ block: 'center' }),
    );
    await sleep(300);
    await snap('12-gallery-cards');
    await page.click('[data-testid="connector-open-google-workspace"]');
    await page.waitForSelector('[data-testid="connector-app-detail"]', { timeout: 5000 });
    await sleep(500);
    const detailStatus = await page.textContent('[data-testid="connector-detail-status"]');
    check(
      /signed in as you@example\.com/.test(detailStatus ?? ''),
      `the detail's status (${detailStatus})`,
    );
    await snap('13-gallery-google-detail');
    await page.click('[data-testid="connectors-back"]');
    await sleep(300);
    await page.click('[data-testid="connector-open-apple-apps"]');
    await page.waitForSelector('[data-testid="connector-app-detail"]', { timeout: 5000 });
    await sleep(500);
    const appleDetail = await page.textContent('[data-testid="connector-detail-status"]');
    check(
      appleDetail ===
        'On · Mail, Calendar, Contacts, Reminders and Messages · Messages history needs Full Disk Access',
      `the Apple detail's status line (${appleDetail})`,
    );
    await snap('14-gallery-apple-detail');
  } finally {
    await finish();
  }
}

// ── run 2: an old settings.json, a routine that uses the Apple apps ────────

{
  const home = probeHome('app-connectors-migration');
  const desk = path.join(home, '.pi', 'desktop');
  // A settings document from before the switch (no `appleApps`), and a morning
  // brief that turns on the old `personal` capability.
  writeFileSync(
    path.join(desk, 'settings.json'),
    `${JSON.stringify({ modelSelection: { mode: 'tier', tier: 'balanced' } }, null, 2)}\n`,
  );
  writeFileSync(
    path.join(desk, 'scheduled-tasks.json'),
    `${JSON.stringify({
      enabled: true,
      tasks: [
        {
          id: 't1',
          name: 'Morning brief',
          prompt: 'Turn on the "personal" capability, then write me a short brief for today.',
          frequency: 'weekdays',
          hour: 7,
          minute: 30,
          weekday: 1,
          enabled: true,
          createdAt: 1,
        },
      ],
    })}\n`,
  );
  const { page, check, finish } = await launchApp('app-connectors-migration', {
    env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  const snap = snapper(page, check);
  try {
    const settings = JSON.parse(readFileSync(path.join(desk, 'settings.json'), 'utf8'));
    check(
      settings.appleApps?.migrated === 'kept-on',
      `the migration kept the apps on (${JSON.stringify(settings.appleApps)})`,
    );
    check(settings.appleApps?.enabled === true, 'Apple apps stays on: a routine uses it');
    check(!settings.appleApps?.apps?.includes('notes'), 'Notes (new) is not switched on for them');
    await page.waitForSelector('[aria-label="Add to message"]', { timeout: 15_000 });
    await sleep(800);
    await page.evaluate(() =>
      window.__pi_tip?.('apple-apps-kept', '[aria-label="Add to message"]'),
    );
    await page.waitForSelector('[data-testid="tip-apple-apps-kept"]', { timeout: 4000 });
    await sleep(400);
    check(
      /routine of yours uses them/.test(
        (await page.textContent('[data-testid="tip-apple-apps-kept"]')) ?? '',
      ),
      'the tip says why they stayed on',
    );
    await snap('15-migration-tip-kept-on');
    await page.click('[data-testid="tip-action"]');
    await page.waitForSelector('[data-testid="settings-app-connectors"]', { timeout: 8000 });
    await sleep(400);
    await snap('16-migration-tip-opens-extensions');
  } finally {
    await finish();
  }
}

// ── run 3: both off — the personal templates say what they need ─────────────

{
  const { page, check, finish } = await launchApp('app-connectors-templates', {
    env: { PI_E2E_NO_SERVER: '1' },
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  const snap = snapper(page, check);
  try {
    await page.click('[data-testid="nav-scheduled"]');
    await page.waitForSelector('[data-testid="sd-view-templates"]', { timeout: 8000 });
    await page.click('[data-testid="sd-view-templates"]');
    await page.waitForSelector('[data-testid="sd-template-when-morning-brief"]', { timeout: 8000 });
    const when = await page.textContent('[data-testid="sd-template-when-morning-brief"]');
    check(
      when?.trim() ===
        'Needs Apple apps or Google Workspace — turn one on in Settings → Extensions',
      `the morning brief says what it needs (${when})`,
    );
    const other = await page.textContent('[data-testid="sd-template-when-repo-digest"]');
    check(!/Needs/.test(other ?? ''), 'a template that reads no apps keeps its schedule line');
    await sleep(300);
    await snap('17-templates-need-a-connector');
  } finally {
    await finish();
  }
}
