/**
 * THE UI/UX QUEUE OF 2026-11-23, LOOKED AT — headless.
 *
 * One seeded scene, worn by the real app: chats in the sidebar, a thread with a
 * working block (thoughts, a read, a command, a write), a reply with a code block,
 * the composer, and the overview panel open beside the chat. Each queue item
 * shoots the parts it changes, before and after, from the same steps.
 *
 *   SHOT_DIR=… LABEL=before node tests/e2e/ui-queue-look.mjs
 *   CSS=<file.css>  injects a stylesheet at runtime (a palette candidate) before shooting.
 *   MODES=light,dark  which modes to shoot (default both).
 *
 * Build first (`npm run build` in apps/desktop): the app runs from dist.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(process.cwd(), '.corp-runs', 'ui-queue-look');
const LABEL = process.env.LABEL ?? 'now';
const MODES = (process.env.MODES ?? 'light,dark').split(',');
const CSS = process.env.CSS ? readFileSync(process.env.CSS, 'utf8') : '';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('ui-queue-look');
const sessionsDir = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(sessionsDir, { recursive: true });
const l = (o) => JSON.stringify(o);
[
  'Plan the bonsai launch',
  'Fix the watering schedule bug',
  'Draft the care guide',
  'Q3 revenue chart',
].forEach((text, i) => {
  writeFileSync(
    path.join(sessionsDir, `s${i}.jsonl`),
    [
      l({
        type: 'session',
        version: 3,
        id: `sess-${i}`,
        timestamp: 't',
        cwd: path.join(home, 'Bobble', `c${i}`),
      }),
      l({
        type: 'message',
        id: 'u1',
        parentId: null,
        timestamp: 't',
        message: { role: 'user', content: text, timestamp: 1 },
      }),
    ].join('\n'),
  );
});
const work = path.join(home, 'Bobble', 'work');
mkdirSync(work, { recursive: true });
writeFileSync(path.join(work, 'schedule.ts'), 'export const x = 1;\n');

let t = 100;
const messages = [
  {
    kind: 'user',
    id: 'u1',
    text: 'How often should I water the juniper? Fix the schedule in schedule.ts too.',
    timestamp: ++t,
  },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: ++t,
    blocks: [
      { type: 'thinking', thinking: 'Read the schedule first, then check the season table.' },
      { type: 'toolCall', id: 'c1', name: 'read', arguments: { path: 'schedule.ts' } },
      { type: 'toolCall', id: 'c2', name: 'bash', arguments: { command: 'npm test -- schedule' } },
      {
        type: 'toolCall',
        id: 'c3',
        name: 'write',
        arguments: {
          path: 'schedule.ts',
          content:
            'export function nextWatering(season, lastMs) {\n  const days = { spring: 2.5, summer: 1, autumn: 3, winter: 7 }[season];\n  return lastMs + days * 86_400_000;\n}\n',
        },
      },
    ],
  },
  {
    kind: 'toolResult',
    id: 'tr-c1',
    toolCallId: 'c1',
    assistantId: 'a1',
    toolName: 'read',
    text: 'export const x = 1;',
    isError: false,
    timestamp: ++t,
  },
  {
    kind: 'toolResult',
    id: 'tr-c2',
    toolCallId: 'c2',
    assistantId: 'a1',
    toolName: 'bash',
    text: 'PASS schedule.test.ts (3 tests)',
    isError: false,
    timestamp: ++t,
  },
  {
    kind: 'toolResult',
    id: 'tr-c3',
    toolCallId: 'c3',
    assistantId: 'a1',
    toolName: 'write',
    text: 'Wrote schedule.ts',
    isError: false,
    timestamp: ++t,
  },
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: ++t,
    blocks: [
      {
        type: 'text',
        text: [
          '## Watering, by season',
          '',
          'Junipers want the soil to **almost** dry between waterings:',
          '',
          '- **Spring:** every 2–3 days, mornings',
          '- **Summer:** daily, twice in a heatwave',
          '- **Winter:** weekly; check the soil first',
          '',
          '```ts',
          'export function nextWatering(season: Season, lastMs: number): number {',
          '  const days = { spring: 2.5, summer: 1, autumn: 3, winter: 7 }[season];',
          '  return lastMs + days * 86_400_000;',
          '}',
          '```',
        ].join('\n'),
      },
    ],
  },
];

const { page, check, finish } = await launchApp('ui-queue-look', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
const setMode = (m) =>
  page.evaluate((mode) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', mode);
  }, m);

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(
    () => typeof window.__pi_store === 'function' && typeof window.__llm_store === 'function',
    {
      timeout: 15_000,
    },
  );
  if (CSS !== '') {
    await page.evaluate((text) => {
      const s = document.createElement('style');
      s.id = 'pd-palette';
      s.textContent = text;
      document.head.appendChild(s);
    }, CSS);
  }
  await page.evaluate(() => {
    const llm = window.__llm_store();
    llm.setState({
      status: {
        ...llm.getState().status,
        phase: 'ready',
        serverRunning: true,
        downloadedModelIds: ['qwen3.8-27b'],
        model: {
          id: 'qwen3.8-27b',
          displayName: 'Qwen3.8 27B',
          quant: 'UD-Q4_K_XL',
          contextWindow: 32768,
        },
        profile: { engine: 'llamacpp', spec: 'none' },
        visionReady: true,
      },
    });
  });
  await page.evaluate(
    ({ m, dir }) =>
      window.__pi_store().setState({
        messages: m,
        extensionStatus: {
          harness: JSON.stringify({
            workspaceRoot: dir,
            contextPercent: 34,
            mode: 'reviewer',
            effort: 'medium',
          }),
        },
      }),
    { m: messages, dir: work },
  );
  await sleep(800);
  const closeCanvas = await page.$('[aria-label="Close canvas panel"]');
  if (closeCanvas !== null) await closeCanvas.click();
  await sleep(300);
  // Open the working block so its rows show.
  const summary = await page.$('.pd-chain-summary');
  if (summary !== null) await summary.click();
  await sleep(400);
  const toggled = await page
    .click('[data-testid="overview-toggle"]', { timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  check(toggled, 'the overview toggle was not there');
  await sleep(900);
  await page.mouse.move(720, 880);

  for (const mode of MODES) {
    await setMode(mode);
    await sleep(500);
    writeFileSync(path.join(OUT, `${LABEL}-chat-${mode}.png`), await page.screenshot());
  }

  // The same chat with the composer focused (its ring) and a menu open over it.
  await page.click('[data-testid="composer-input"]');
  await sleep(300);
  for (const mode of MODES) {
    await setMode(mode);
    await sleep(400);
    writeFileSync(
      path.join(OUT, `${LABEL}-composer-${mode}.png`),
      await page.screenshot({ clip: { x: 260, y: 560, width: 1180, height: 340 } }),
    );
  }

  // A computed-style read of the surfaces, to compare against the asked-for hexes.
  const surfaces = await page.evaluate(() => {
    const bg = (sel) => {
      const el = document.querySelector(sel);
      return el === null ? null : getComputedStyle(el).backgroundColor;
    };
    return {
      main: bg('.pd-main-surface'),
      sidebar: bg('.pd-sidebar'),
      composer: bg('.pd-composer'),
      overviewCard: bg('.pd-overview-card'),
      codeBlock: bg('.pd-code-block, .pd-md pre'),
      chain: bg('.pd-chain'),
    };
  });
  console.log('surfaces', JSON.stringify(surfaces));
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await page.screenshot({ path: path.join(OUT, `${LABEL}-failure.png`) }).catch(() => undefined);
} finally {
  await finish();
}
