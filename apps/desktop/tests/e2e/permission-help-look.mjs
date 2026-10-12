/**
 * "WHAT IS THIS?" BESIDE EVERY PERMISSION, LOOKED AT — headless.
 *
 * The user (2026-10-11): a question mark beside any permission that explains
 * why they are being asked and opens a small chat with a model that explains
 * ("What is this", "who exactly gets this data", "How can I be sure this is
 * safe"); and Google's permission page annotated rather than a bare popup.
 *
 *   1. a command permission: the ? opens why Bobble asks, the three questions
 *      and a field; a question goes to the explainer (a stand-in model here, so
 *      the probe can check what it was TOLD: the command and its host) and the
 *      answer shows under it;
 *   2. an iMessage to send: the same, on the confirm card; Escape inside the
 *      explainer closes it and does NOT answer the card;
 *   3. Google's sign-in step: the sketched, annotated guide to Google's pages,
 *      and its own ?.
 *
 * Shots go to SHOT_DIR (default deliverables/permission-help), light and dark.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { startMockOpenAI } from './_mock-openai.mjs';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'permission-help');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ANSWER =
  'Only github.com is contacted, to download one file; nothing else leaves this Mac. If you are unsure, saying no is always safe.';
const mock = await startMockOpenAI({
  model: 'explainer',
  rules: [
    {
      name: 'google-safe',
      match: { lastUser: 'How can I be sure this is safe?' },
      reply: {
        content:
          'Bobble only reads what you tick on Google’s page, and Gmail stays read only, so it cannot send. The sign-in token stays sealed on this Mac, and you can take access back any time in Settings or at myaccount.google.com/permissions.',
      },
    },
  ],
  defaultReply: { content: ANSWER },
});

const home = probeHome('permission-help');
const { page, check, finish } = await launchApp('permission-help', {
  env: {
    PI_E2E_NO_SERVER: '1',
    HOME: home,
    PI_DESKTOP_EXPLAINER_BASE_URL: mock.baseUrl,
    PI_DESKTOP_EXPLAINER_MODEL: 'explainer',
  },
  waitFor: '[data-testid="composer-input"]',
});

async function shoot(name, selector) {
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => {
      document.documentElement.setAttribute('data-flavor', 'bobble');
      document.documentElement.setAttribute('data-mode', m);
    }, mode);
    await sleep(250);
    let clip;
    if (selector !== undefined) {
      const box = await page.evaluate((sel) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      }, selector);
      if (box !== null) {
        const pad = 20;
        clip = {
          x: Math.max(0, box.x - pad),
          y: Math.max(0, box.y - pad),
          width: box.width + pad * 2,
          height: box.height + pad * 2,
        };
      }
    }
    writeFileSync(
      path.join(OUT, `${name}-${mode}.png`),
      await page.screenshot(clip !== undefined ? { clip } : {}),
    );
  }
}

const ask = (req) => page.evaluate((r) => window.__pi_store().setState({ uiRequests: [r] }), req);

try {
  // 1. A command permission.
  await ask({
    id: 'p1',
    method: 'permission',
    permission: {
      toolName: 'bash',
      reason: 'downloads a file from the internet',
      args: {
        command:
          'curl -L -o flip.zip https://github.com/rlguy/Blender-FLIP-Fluids/releases/download/v1.8.4/flip.zip',
      },
    },
  });
  await page.waitForSelector('[data-testid="permission-dialog"]', { timeout: 8000 });
  check(
    (await page.$('[data-testid="permission-dialog"] [data-testid="permission-help"]')) !== null,
    'the permission card has its ?',
  );
  await shoot('1-permission-closed', '[data-testid="permission-dialog"]');
  await page.click('[data-testid="permission-dialog"] [data-testid="permission-help"]');
  await page.waitForSelector('[data-testid="permission-help-panel"]', { timeout: 4000 });
  const why = await page.textContent('[data-testid="permission-help-why"]');
  check(/run a command on your Mac/.test(why ?? ''), `why Bobble asks, at once (${why})`);
  const chips = await page.$$eval('[data-testid="permission-help-chip"]', (els) =>
    els.map((e) => e.textContent),
  );
  check(chips.length === 3, `the three questions are offered (${chips.join(' | ')})`);
  await shoot('2-permission-open', '[data-testid="permission-dialog"]');
  await page.click('[data-testid="permission-help-chip"] >> text=Who gets this data?');
  await page.waitForSelector('[data-testid="permission-help-answer"]', { timeout: 10_000 });
  const answer = await page.textContent('[data-testid="permission-help-answer"]');
  check(answer === ANSWER, `the explainer's answer shows (${answer})`);
  const told = mock.log.at(-1);
  const system = JSON.stringify(told?.body?.messages?.[0] ?? told ?? '');
  check(
    /github\.com/.test(system) && /Answer ONLY from the facts/.test(system),
    'the explainer was told the command, its host, and to keep to the facts',
  );
  await shoot('3-permission-answered', '[data-testid="permission-dialog"]');
  await page.fill('[data-testid="permission-help-input"]', 'Can it read my passwords?');
  await page.press('[data-testid="permission-help-input"]', 'Enter');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="permission-help-answer"]').length === 2,
    null,
    { timeout: 10_000 },
  );
  check(true, 'a typed question is answered too');

  // 2. An iMessage to send; Escape inside the explainer closes it, not the card.
  await ask({
    id: 'c1',
    method: 'confirm',
    title: 'Send this iMessage to Sam Rivera (+15551234567)?',
    message: 'Running 10 minutes late, sorry!',
  });
  await page.waitForSelector('[data-testid="confirm-card"]', { timeout: 8000 });
  await page.click('[data-testid="confirm-card"] [data-testid="permission-help"]');
  await page.waitForSelector('[data-testid="permission-help-panel"]', { timeout: 4000 });
  check(
    /asks before every single message/.test(
      (await page.textContent('[data-testid="permission-help-why"]')) ?? '',
    ),
    'the iMessage card says why it asks',
  );
  await shoot('4-imessage-open', '[data-testid="confirm-card"]');
  await page.focus('[data-testid="permission-help-input"]');
  await page.keyboard.press('Escape');
  await sleep(200);
  check(
    (await page.$('[data-testid="permission-help-panel"]')) === null &&
      (await page.$('[data-testid="confirm-card"]')) !== null,
    'Escape in the explainer closes it and leaves the question unanswered',
  );

  await page.evaluate(() => window.__pi_store().setState({ uiRequests: [] }));
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}

// 3. Google's sign-in step: the annotated guide, and its own ?.
try {
  await page.click('[data-testid="profile-button"]');
  await page.waitForSelector('[data-testid="profile-menu"]', { timeout: 8000 });
  await page.click('[data-testid="open-settings"]');
  await page.waitForSelector('[data-testid="settings-view"]', { timeout: 8000 });
  await page.click('[data-testid="settings-nav-connectors"]');
  await page.waitForSelector('[data-testid="google-workspace-switch"]', { timeout: 8000 });
  await page.click('[data-testid="google-workspace-switch"] >> text=On');
  await page.waitForSelector('[data-testid="google-set-up"]', { timeout: 8000 });
  await page.click('[data-testid="google-set-up"]');
  await page.waitForSelector('[data-testid="google-consent-guide"]', { timeout: 8000 });
  await page.evaluate(() =>
    document
      .querySelector('[data-testid="google-consent-guide"]')
      ?.scrollIntoView({ block: 'center' }),
  );
  await sleep(300);
  const guide = await page.textContent('[data-testid="google-consent-guide"]');
  check(
    /accounts\.google\.com/.test(guide ?? '') &&
      /Google hasn’t verified this app/.test(guide ?? '') &&
      /Tick what Bobble may use/.test(guide ?? ''),
    'the guide shows the three pages, the address to check and what to do',
  );
  // The two Continue buttons share one shape (a ring rule once overrode the
  // ringed one's radius), and each page marks ONE thing, with a ring only.
  const shape = await page.evaluate(() => ({
    radii: [...document.querySelectorAll('.pd-gs-btn')].map(
      (b) => getComputedStyle(b).borderTopLeftRadius,
    ),
    rings: [...document.querySelectorAll('.pd-gs-browser')].map(
      (b) => b.querySelectorAll('[data-target="true"]').length,
    ),
    arrows: document.querySelectorAll('.pd-gs-pointer').length,
  }));
  check(
    shape.radii.length === 2 && shape.radii[0] === shape.radii[1],
    `both Continue buttons are the same shape (${shape.radii.join(' / ')})`,
  );
  check(
    shape.rings.join() === '1,1,1' && shape.arrows === 0,
    `one ring per page, no arrows (${shape.rings.join()}; ${shape.arrows})`,
  );
  await shoot('5-google-guide', '[data-testid="google-consent-guide"]');
  // Every glyph in a circle, cropped tight, for a centring check (marks-*.png).
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
    await sleep(200);
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll('.pd-gs-n, .pd-gs-avatar, .pd-gs-warn')].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, cls: el.getAttribute('class') };
      }),
    );
    for (const [i, b] of boxes.entries()) {
      writeFileSync(
        path.join(OUT, `marks-${mode}-${i}.png`),
        await page.screenshot({ clip: { x: b.x, y: b.y, width: b.width, height: b.height } }),
      );
    }
    check(boxes.length === 6, `six marks to check (${boxes.length})`);
  }
  await page.click('[role="dialog"] [data-testid="permission-help"]');
  await page.waitForSelector('[data-testid="permission-help-panel"]', { timeout: 4000 });
  await page.click('[data-testid="permission-help-chip"] >> text=How can I be sure this is safe?');
  await page.waitForSelector('[data-testid="permission-help-answer"]', { timeout: 10_000 });
  await page.evaluate(() =>
    document
      .querySelector('[data-testid="permission-help-panel"]')
      ?.scrollIntoView({ block: 'center' }),
  );
  await sleep(200);
  await shoot('6-google-ask', '[role="dialog"]');
} catch (e) {
  check(false, `the Google step ran to the end — ${String(e).slice(0, 300)}`);
}

console.log(`shots: ${OUT}`);
await mock.close?.();
await finish();
