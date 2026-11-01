/**
 * A TURN'S THINKING AND TOOLS, ROW BY ROW. The user (2026-11-01): "collapse these to each
 * an expandable button from their header plus a > on hover so each thinking and tool block
 * can be expanded individually but they can mostly be all seen at once". A seeded turn,
 * hidden window, no model: the chain opened, then two rows opened at once, and a row's
 * hover. Also: typing and pressing Enter at once must not lose the message.
 *
 *   TAG=after THEME=light|dark OUT=<dir> node tests/e2e/chain-look.mjs
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const OUT = path.join(process.env.OUT ?? '/tmp/chain-look', process.env.TAG ?? 'after');
mkdirSync(OUT, { recursive: true });
const { page, check, finish } = await launchApp('chain-look', {
  env: { HOME: probeHome('chain-look'), PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name) => page.screenshot({ path: path.join(OUT, `${THEME}-${name}.png`) });
try {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);
  await page.evaluate(() => {
    const blocks = [];
    const messages = [{ kind: 'user', id: 'u1', timestamp: 1, text: 'Make a deck about solar power.', images: [] }];
    const said = [
      ['thinking', 'The person wants a short deck about solar. I should look at the working folder first, then find rough capacity figures, and only then write the brief for the office tool, because the chart needs numbers.'],
      ['bash', 'office make --help', 'Usage: office make --kind pptx --brief "…" --out deck.pptx\nMakes a designed document from a brief.'],
      ['thinking', 'The help says a brief and an output path. Capacity numbers should be rough: 2020 about 700 GW, 2024 about 2200 GW.'],
      ['web_search', '{"query":"global solar capacity 2024 GW"}', 'Results: IEA Renewables 2024; IRENA capacity statistics.'],
      ['bash', 'office make --kind pptx --brief "Solar growth" --out solar.pptx', 'Made a 4-slide deck: solar.pptx (93 KB, 28.6s).'],
      ['thinking', 'It rendered. Worth checking the chart slide before saying it is done.'],
      ['read', '{"path":"solar.pptx"}', '4 slides.'],
    ];
    let t = 2;
    said.forEach(([kind, a, out], i) => {
      if (kind === 'thinking') {
        blocks.push({ type: 'thinking', thinking: a });
        return;
      }
      const id = `c${i}`;
      blocks.push({ type: 'toolCall', id, name: kind, arguments: kind === 'bash' ? { command: a } : JSON.parse(a) });
      messages.push({ kind: 'toolResult', id: `tr${i}`, toolCallId: id, assistantId: 'a1', toolName: kind, text: out, isError: false, timestamp: t++ + 100 });
    });
    blocks.push({ type: 'text', text: 'The deck is ready: solar.pptx, four slides, one bar chart of rough capacity.' });
    messages.splice(1, 0, { kind: 'assistant', id: 'a1', timestamp: 2, blocks });
    window.__pi_store().setState({ messages });
  });
  await sleep(800);
  const crash = await page.evaluate(() => {
    const d = [...document.querySelectorAll('details, pre')].map((e) => e.textContent).join(' ');
    return document.body.innerText.includes('rendering error') ? d.slice(0, 900) : null;
  });
  if (crash) console.log('CRASH', crash);
  const summary = await page.$('.pd-chain-summary');
  check(summary !== null, 'the chain folds to a summary');
  await summary?.click();
  await sleep(700);
  await shot('chain-open');
  const rows = await page.$$('.pd-chain-step');
  const shape = await page.evaluate(() =>
    [...document.querySelectorAll('.pd-chain-step')].map((s) => ({
      kind: s.getAttribute('data-kind'),
      canOpen: !!s.querySelector('[aria-expanded]'),
      h: Math.round(s.getBoundingClientRect().height),
      text: s.innerText.slice(0, 40),
    })),
  );
  console.log(JSON.stringify(shape));
  check(shape.length >= 7, `every step has a row: ${shape.length}`);
  check(shape.every((s) => s.h <= 44), `every row is one line tall: ${Math.max(...shape.map((s) => s.h))}`);
  check(shape.filter((s) => s.kind === 'thinking').every((s) => s.canOpen), 'a thought opens from its header');
  // Two open together.
  await (await rows[0].$('[aria-expanded]'))?.click();
  await sleep(350);
  await (await rows[1].$('[aria-expanded]'))?.click();
  await sleep(500);
  const open = await page.evaluate(() => document.querySelectorAll('.pd-chain-step [aria-expanded="true"]').length);
  check(open === 2, `two rows open at once: ${open}`);
  await rows[3].hover();
  await sleep(250);
  await shot('chain-two-open');

  // Typed and sent in one breath: nothing left behind in the box.
  await page.evaluate(() => window.__pi_store().setState({ messages: [] }));
  await sleep(400);
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.insertText('My toddler has a fever of 103, should I be worried?');
  await page.keyboard.press('Enter');
  await sleep(1200);
  const left = await page.evaluate(() => document.querySelector('[data-testid="composer-input"]')?.textContent ?? '');
  check(left.trim() === '', `Enter straight after typing leaves nothing in the box: "${left.slice(0, 40)}"`);
} finally {
  await finish();
}
