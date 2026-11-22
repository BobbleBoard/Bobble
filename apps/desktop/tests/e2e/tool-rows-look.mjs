/**
 * A FAILED WRITE AND A FAILED COMMAND, OPENED.
 *
 * The user (2026-11-22), with a picture of a failed write: "nonsensical line
 * numbering and bad bordering of the code blocks, full file write or command or
 * something appearing in the same scroll block and below error messages rather
 * than error below w/ scrollable compact code/bash block above as shown in
 * anthropic reference".
 *
 * A turn seeded into the store (no model): a write of a 140-line file that was
 * refused, a command that failed, a write that landed, and a read of a picture
 * outside the app's folders. Checks, with every row open:
 *   - the line numbers of one listing share one column width, and none wraps
 *     (a number is one line tall);
 *   - a failed row shows what was tried FIRST, in a block capped in height that
 *     scrolls, and the error UNDER it;
 *   - the read's picture shows in the chain (a picture outside the app's folders
 *     used to draw broken).
 *
 * Usage (build first): SHOT_DIR=… node apps/desktop/tests/e2e/tool-rows-look.mjs
 */
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const home = probeHome('tool-rows');
const lines = [];
for (let i = 1; i <= 140; i++) {
  lines.push(
    i % 10 === 0
      ? `  // section ${i / 10}: a fairly long comment line that runs past the width of the chat column on purpose`
      : `  const v${i} = compute(${i}, "row ${i}");`,
  );
}
const content = `export function build() {\n${lines.join('\n')}\n}\n`;
// A 1x1 PNG, as a read of a picture returns it.
const PNG1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

const messages = [
  { kind: 'user', id: 'u1', text: 'write the build file and run it', timestamp: 1 },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: 10,
    blocks: [
      { type: 'thinking', thinking: 'Write the file, then run it.' },
      {
        type: 'toolCall',
        id: 'w1',
        name: 'write',
        arguments: { path: '/tmp/elsewhere/build.ts', content },
      },
      {
        type: 'toolCall',
        id: 'b1',
        name: 'bash',
        arguments: {
          command:
            'cd app && node --check build.ts && node build.ts --out dist/build.json --verbose --with-a-long-flag-list one two three four',
        },
      },
      { type: 'toolCall', id: 'w2', name: 'write', arguments: { path: 'build.ts', content } },
      { type: 'toolCall', id: 'r1', name: 'read', arguments: { path: '/tmp/elsewhere/pic.png' } },
    ],
  },
  {
    kind: 'toolResult',
    id: 'tr-w1',
    toolCallId: 'w1',
    assistantId: 'a1',
    toolName: 'write',
    text: 'Not written: /tmp/elsewhere/build.ts is outside your workspace. Use a path inside it, like "build.ts". To put something elsewhere on purpose, make it in the workspace, copy it with a shell command, and say where it went.',
    isError: true,
    timestamp: 11,
  },
  {
    kind: 'toolResult',
    id: 'tr-b1',
    toolCallId: 'b1',
    assistantId: 'a1',
    toolName: 'bash',
    text: 'build.ts:12\n  const v12 = compute(12, "row 12";\n                                  ^\nSyntaxError: missing ) after argument list\n    at wrapSafe (node:internal/modules/cjs/loader:1469:18)\n\nCommand exited with code 1',
    isError: true,
    timestamp: 12,
  },
  {
    kind: 'toolResult',
    id: 'tr-w2',
    toolCallId: 'w2',
    assistantId: 'a1',
    toolName: 'write',
    text: `Wrote build.ts (${content.length} bytes)`,
    isError: false,
    timestamp: 13,
  },
  {
    kind: 'toolResult',
    id: 'tr-r1',
    toolCallId: 'r1',
    assistantId: 'a1',
    toolName: 'read',
    text: 'pic.png — a picture, below.',
    images: [`data:image/png;base64,${PNG1}`],
    isError: false,
    timestamp: 14,
  },
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 20,
    blocks: [{ type: 'text', text: 'The build file is written; the run failed on line 12.' }],
  },
];

const { page, check, shot, finish } = await launchApp('tool-rows', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
try {
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await page.waitForSelector('.pd-chain-summary', { timeout: 10_000 });
  await sleep(400);
  await shot('1-collapsed');
  // Open the chain, then every step in it.
  await page.click('.pd-chain-summary');
  await sleep(500);
  // A file row's main click opens the canvas; its chevron discloses. Others toggle on the row.
  const toggles = await page.$$(
    '.pd-chain-step .pd-chain-step-disclose, .pd-chain-step > button.pd-chain-step-row[aria-expanded="false"]',
  );
  console.log('toggles', toggles.length);
  for (const t of toggles) {
    try {
      await t.click();
      await sleep(150);
    } catch {
      /* a row with nothing to open */
    }
  }
  await sleep(600);
  await shot('2-open');

  const m = await page.evaluate(() => {
    const out = { listings: [], failed: [] };
    for (const section of document.querySelectorAll('.pd-chain .pd-diff section')) {
      const gutters = [...section.querySelectorAll('.pd-diff-gutter')].filter(
        (g) => (g.getAttribute('data-line-number') ?? '') !== '',
      );
      const widths = new Set(gutters.map((g) => Math.round(g.getBoundingClientRect().width)));
      const lineH = Number.parseFloat(getComputedStyle(gutters[0] ?? section).lineHeight) || 20;
      const tallest = Math.max(0, ...gutters.map((g) => g.getBoundingClientRect().height));
      out.listings.push({ rows: gutters.length, widths: [...widths], tallest, lineH });
    }
    for (const step of document.querySelectorAll('.pd-chain [data-failed="true"]')) {
      const body = step.closest('.pd-chain-step') ?? step.parentElement;
      const err = body?.querySelector('.pd-chain-failed-error, .pd-chain-error');
      const tried = body?.querySelector('.pd-chain-failed-tried, .pd-diff, .pd-chain-termblock');
      const scrollBox = tried?.matches('pre')
        ? tried
        : (tried?.querySelector('.pd-diff-body, .pd-chain-output-body') ?? tried);
      out.failed.push({
        hasError: err != null,
        hasTried: tried != null,
        triedAbove:
          err != null && tried != null
            ? !!(tried.compareDocumentPosition(err) & Node.DOCUMENT_POSITION_FOLLOWING)
            : null,
        triedHeight: tried ? Math.round(tried.getBoundingClientRect().height) : null,
        scrolls: scrollBox ? scrollBox.scrollHeight > scrollBox.clientHeight + 2 : null,
      });
    }
    const pic = document.querySelector('[data-testid="chain-thumb"] img');
    out.picture = pic ? { complete: pic.complete, w: pic.naturalWidth } : null;
    return out;
  });
  console.log('measured', JSON.stringify(m, null, 1));
  for (const [i, l] of m.listings.entries()) {
    check(
      l.widths.length === 1,
      `listing ${i + 1}: one gutter width for all ${l.rows} numbers (${l.widths})`,
    );
    check(
      l.tallest <= l.lineH * 1.5,
      `listing ${i + 1}: no number wraps (tallest ${l.tallest}px, line ${l.lineH}px)`,
    );
  }
  check(m.failed.length >= 2, `two failed rows are open (${m.failed.length})`);
  for (const [i, f] of m.failed.entries()) {
    check(f.hasError && f.hasTried, `failed row ${i + 1} shows what was tried and the error`);
    check(f.triedAbove === true, `failed row ${i + 1}: what was tried is above, the error below`);
  }
  const listingFail = m.failed.find(
    (f) => f.scrolls !== null && f.triedHeight !== null && f.triedHeight > 0,
  );
  check(
    m.failed.every((f) => f.triedHeight === null || f.triedHeight <= 320),
    `a failed row's block is compact (${m.failed.map((f) => f.triedHeight)})`,
  );
  check(listingFail?.scrolls === true, 'the refused listing scrolls inside its block');
  check(
    m.picture?.complete === true && m.picture.w > 0,
    `the read picture draws (${JSON.stringify(m.picture)})`,
  );
  // Each failed row on its own, for the eye.
  const failedRows = await page.$$('.pd-chain [data-failed="true"]');
  for (const [i, r] of failedRows.entries()) {
    await r.scrollIntoViewIfNeeded();
    await sleep(200);
    await shot(`3-failed-${i + 1}`);
  }
} finally {
  await finish();
}
console.log('home', path.basename(home));
