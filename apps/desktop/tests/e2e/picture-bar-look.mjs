/**
 * THE BAR UNDER A PICTURE FITS WHAT MADE IT, LOOKED AT (the user, 2026-10-24:
 * "if it's a generated image vs made some other way that input bar should
 * trigger something different and appropriate accordingly").
 *
 * The real app, hidden, a throwaway home, no model. One chat shows two
 * pictures: one an image model drew (`cand0_seed7.png`, where the gen service
 * puts it) and a chart the chat made. Opened, the first has "Edit image" (the
 * image model); the second has "Ask for a change", and asking sends the words
 * to the chat as your message, naming the file. PHASE=before|after.
 *
 *   PHASE=after SHOT_DIR=… node tests/e2e/picture-bar-look.mjs
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const PHASE = process.env.PHASE ?? 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const home = probeHome('picture-bar-look');
const GEN = path.join(home, 'Bobble', 'generated', 'a-blue-mug');
const CHAT = path.join(home, 'Bobble', 'chart-units');
mkdirSync(GEN, { recursive: true });
mkdirSync(CHAT, { recursive: true });
const GENERATED = path.join(GEN, 'cand0_seed7.png');
const CHART = path.join(CHAT, 'units-sold-by-year.png');
const FIX = path.join(REPO_ROOT, 'deliverables', 'visual-quality-2026-10-22', 'compare', 'dory');
copyFileSync(path.join(FIX, 'bicycle-dory.png'), GENERATED);
copyFileSync(path.join(FIX, 'chart-dory.png'), CHART);

const { page, check, finish, shotDir } = await launchApp('picture-bar-look', {
  env: { HOME: home, BOBBLE_GEN: '1', PI_E2E_NO_SERVER: '1' },
  waitFor: '[data-testid="composer-input"]',
  timeout: 60_000,
});
const shot = (label) => page.screenshot({ path: path.join(shotDir, `${PHASE}-${label}.png`) });

try {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForFunction(
    () => typeof window.__pi_store === 'function' && typeof window.__present_store === 'function',
    undefined,
    { timeout: 20_000 },
  );
  await page.evaluate(
    ({ gen, chart }) => {
      window.__pi_store().setState({
        session: {
          ...(window.__pi_store().getState().session ?? {}),
          cwd: chart.slice(0, chart.lastIndexOf('/')),
        },
        messages: [
          { kind: 'user', id: 'u1', text: 'A blue mug, and chart the units.', timestamp: 1 },
          {
            kind: 'assistant',
            id: 'a1',
            isStreaming: false,
            timestamp: 2,
            blocks: [
              { type: 'toolCall', id: 'p1', name: 'present', arguments: { path: gen } },
              { type: 'toolCall', id: 'p2', name: 'present', arguments: { path: chart } },
            ],
          },
          {
            kind: 'toolResult',
            id: 'tr-p1',
            toolCallId: 'p1',
            toolName: 'present',
            text: `Presented ${gen} to the user.`,
            isError: false,
            timestamp: 3,
          },
          {
            kind: 'toolResult',
            id: 'tr-p2',
            toolCallId: 'p2',
            toolName: 'present',
            text: `Presented ${chart} to the user.`,
            isError: false,
            timestamp: 3,
          },
          {
            kind: 'assistant',
            id: 'a2',
            isStreaming: false,
            timestamp: 4,
            blocks: [{ type: 'text', text: 'Here are both.' }],
          },
        ],
      });
      const chat = window.__pi_store().getState().session?.sessionFile ?? '';
      for (const p of [gen, chart])
        window.__present_store().getState().add({ path: p, chat, afterMessageId: 'a1' });
    },
    { gen: GENERATED, chart: CHART },
  );
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="media-image"]').length >= 2,
    undefined,
    { timeout: 15_000 },
  );
  await sleep(600);
  await shot('0-chat');
  const bars = [];
  for (const [i, label] of [
    [0, 'generated'],
    [1, 'chart'],
  ]) {
    await page.locator('[data-testid="media-image"]').nth(i).click();
    await page.waitForSelector('[data-testid="viewer-bar"]', { timeout: 10_000 });
    await sleep(700);
    const bar = await page.evaluate(() => {
      const input = document.querySelector('[data-testid="viewer-bar"] input');
      return {
        kind:
          document.querySelector('[data-testid="viewer-bar"]')?.getAttribute('data-bar') ?? 'edit',
        placeholder: input?.getAttribute('placeholder'),
      };
    });
    bars.push({ label, ...bar });
    await shot(`${i + 1}-${label}-viewer`);
    if (label === 'chart' && PHASE === 'after') {
      await page.fill('[data-testid="viewer-ask-input"]', 'make the bars teal');
      await page.click('[data-testid="viewer-ask-run"]');
      await sleep(800);
      break;
    }
    await page.keyboard.press('Escape');
    await sleep(500);
  }
  console.log('  bars', JSON.stringify(bars));
  if (PHASE === 'after') {
    check(
      bars[0]?.placeholder === 'Edit image',
      `a generated picture: Edit image (${bars[0]?.placeholder})`,
    );
    check(
      bars[1]?.placeholder === 'Ask for a change',
      `a chart: Ask for a change (${bars[1]?.placeholder})`,
    );
    const asked = await page.evaluate(() => {
      const st = window.__pi_store().getState();
      const all = [
        ...st.messages.filter((m) => m.kind === 'user').map((m) => m.text),
        ...st.queuedSends.map((q) => q.text),
      ];
      return { closed: document.querySelector('[data-testid="viewer-bar"]') === null, texts: all };
    });
    console.log('  asked', JSON.stringify(asked));
    check(asked.closed, 'the viewer closed onto the chat');
    check(
      asked.texts.some((t) => t === 'Change units-sold-by-year.png: make the bars teal'),
      'the words went to the chat, naming the file',
    );
    await page.evaluate(() => {
      const el = document.querySelector('[data-testid="chat-scroll"]');
      if (el) el.scrollTop = el.scrollHeight;
    });
    await sleep(500);
    await shot('3-asked');
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  await finish();
}
