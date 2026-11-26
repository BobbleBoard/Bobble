/**
 * THE ENGINE WAS AWAY, LOOKED AT (the user, 2026-11-23: instead of the "model engine
 * was not running" card, retry by itself and start the selected or default model).
 *
 * Two failed turns ("fetch failed"), played into the store (no model; mock pi):
 *   SCENARIO=fresh — the failure just happened and the engine is up again: the card
 *     starts the model (ensureChatServerReady) and sends the message again by itself;
 *   SCENARIO=old — a failure from earlier (a chat opened later): the card stays, with
 *     its button, and nothing is sent.
 *
 *   SCENARIO=fresh SHOT_DIR=… LABEL=after node tests/e2e/engine-away-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp } from './harness.mjs';

const LABEL = process.env.LABEL ?? 'after';
const SCENARIO = process.env.SCENARIO ?? 'fresh';
const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'engine-away-look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, check, finish } = await launchApp('engine-away-look', {
  env: { PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});

try {
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', 'light');
  });
  await page.waitForFunction(() => typeof window.__llm_store === 'function', undefined, {
    timeout: 15_000,
  });
  // The engine is up again, as the boot would leave it.
  await page.evaluate(() => {
    const llm = window.__llm_store();
    llm.setState({
      status: {
        ...llm.getState().status,
        phase: 'ready',
        serverRunning: true,
        downloadedModelIds: ['spark-x2.6-4b'],
        model: {
          id: 'spark-x2.6-4b',
          displayName: 'Spark-X2.6 4B',
          quant: 'Q8_0',
          contextWindow: 32768,
        },
      },
    });
  });
  const at = SCENARIO === 'fresh' ? Date.now() - 2000 : Date.now() - 3600_000;
  await page.evaluate(
    (t) =>
      window.__pi_store().setState({
        messages: [
          { kind: 'user', id: 'u1', text: 'Summarise the meeting notes', timestamp: t - 1000 },
          {
            kind: 'assistant',
            id: 'a1',
            timestamp: t,
            blocks: [],
            stopReason: 'error',
            errorMessage: 'fetch failed',
          },
        ],
      }),
    at,
  );
  await sleep(300);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-${SCENARIO}-1.png`) });
  await sleep(2500);
  const state = await page.evaluate(() => ({
    card: document.querySelector('[data-testid="turn-problem"]') !== null,
    note: document.querySelector('[data-testid="turn-problem-retried"]')?.textContent ?? null,
    restart: document.querySelector('[data-testid="turn-fix-restart"]') !== null,
    users: window
      .__pi_store()
      .getState()
      .messages.filter((m) => m.kind === 'user').length,
    last: window.__pi_store().getState().messages.at(-1)?.kind,
  }));
  console.log(SCENARIO, JSON.stringify(state));
  await page.screenshot({ path: path.join(OUT, `${LABEL}-${SCENARIO}-2.png`) });
  if (LABEL === 'after') {
    if (SCENARIO === 'fresh') {
      check(
        !state.card && state.users === 2 && state.note !== null,
        'the fresh failure is retried by itself and the card folds to a note',
      );
    } else {
      check(state.card && state.restart, 'an old failure keeps its card and its button');
    }
  }
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
