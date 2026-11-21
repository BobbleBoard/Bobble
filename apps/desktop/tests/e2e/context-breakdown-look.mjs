/**
 * THE CONTEXT CARD'S BREAKDOWN, LOOKED AT — headless.
 *
 * The user (2026-10-14), after another desktop chat app's context card: "have
 * this nice context visualization they have, it's quite useful".
 *
 * A realistic chat is seeded through the app's own stores (no model), with
 * the provider's ground-truth capture set exactly as the pi child sets it —
 * `extensionStatus['advanced-params-groundtruth']`, the JSON of the last
 * request body: the shipped bash-CLI system prompt (the harness's canonical
 * snapshot) with an AGENTS.md section, its four advertised tools, ~40
 * messages with a teach-skill note riding beside one of them, and the
 * engine's prompt-token count on the reply that ends the thread. Then, at
 * 62% and at 90% of a 12,288-token window:
 *
 *   1. collapsed: "N% used", "used / window", the segmented bar, the hatch;
 *   2. expanded: every part in order, the rows summing to the headline's
 *      tokens exactly, the shares to 100%, the numbers in aligned columns,
 *      no label cut off, each tool's size;
 *   3. the open legend is remembered across the panel closing;
 *   4. the footer says where trimming stands; at 90% it says older steps are
 *      being trimmed, collapsed too;
 *   5. Compact reaches `pi:compact` (answered in main, nothing compacted) and
 *      the card says what happens next.
 *
 * Shots, light and dark, go to SHOT_DIR (default deliverables/context-breakdown).
 * Build first (`pnpm exec vite build` in apps/desktop) — the app runs from dist.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const OUT = process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'context-breakdown');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const WINDOW = 12_288;
const GT_KEY = 'advanced-params-groundtruth';
const WS = '/tmp/quarterly-report';

// ── The request ───────────────────────────────────────────────────────────
// The shipped bash-CLI prompt and its four advertised tools, as the harness's
// own snapshot test pins them.
const snap = JSON.parse(
  readFileSync(
    path.join(
      REPO_ROOT,
      'packages/harness/src/prompt/__snapshots__/canonical-surface.cli.json.snap',
    ),
    'utf8',
  ),
);
const AGENTS = [
  '# Project Context',
  '',
  '## AGENTS.md',
  '',
  'This folder holds the quarterly finance report and the scripts that build it.',
  '',
  '- Figures come from data/ledger.csv; never type a number into the report by hand.',
  '- Charts are made by scripts/chart.py and saved as PNG under figures/.',
  '- The report is Markdown (report.md); keep headings in sentence case.',
  '- Currency is USD, rounded to the nearest thousand, with a thin space as the separator.',
  '- Every claim about growth cites the quarter it compares against.',
  '- Run `python scripts/check.py` before calling the report finished; it must print OK.',
  '- Do not edit data/ledger.csv. If a figure looks wrong, say so and stop.',
  '- Keep the summary under 200 words; finance reads it on a phone.',
  '- Regional numbers are North, South, East and West — no other splits.',
  '- Margins are gross margins unless the line says otherwise.',
  '',
].join('\n');
const base = snap.systemPrompt;
const dateAt = base.indexOf('\nCurrent date: ');
const SYSTEM =
  dateAt >= 0
    ? `${base.slice(0, dateAt)}\n\n${AGENTS}${base.slice(dateAt)}`
    : `${base}\n\n${AGENTS}`;
// bash as the snapshot pins it; read / write / edit are pi's own (0.68.1) schemas.
const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });
const bash = snap.tools.find((t) => t.name === 'bash');
const TOOLS = [
  {
    name: 'read',
    description:
      'Read the contents of a file. Supports text files and images (jpg, png, gif, webp). Images are sent as attachments. For text files, output is truncated to 2000 lines or 50KB (whichever is hit first). Use offset/limit for large files. When you need the full file, continue with offset until complete.',
    parameters: {
      type: 'object',
      required: ['path'],
      properties: {
        path: str('Path to the file to read (relative or absolute)'),
        offset: num('Line number to start reading from (1-indexed)'),
        limit: num('Maximum number of lines to read'),
      },
    },
  },
  {
    name: 'write',
    description:
      "Write content to a file. Creates the file if it doesn't exist, overwrites if it does. Automatically creates parent directories.",
    parameters: {
      type: 'object',
      required: ['path', 'content'],
      properties: {
        path: str('Path to the file to write (relative or absolute)'),
        content: str('Content to write to the file'),
      },
    },
  },
  {
    name: 'edit',
    description:
      'Edit a single file using exact text replacement. Every edits[].oldText must match a unique, non-overlapping region of the original file. If two changes affect the same block or nearby lines, merge them into one edit instead of emitting overlapping edits. Do not include large unchanged regions just to connect distant changes.',
    parameters: {
      type: 'object',
      required: ['path', 'edits'],
      properties: {
        path: str('Path to the file to edit (relative or absolute)'),
        edits: {
          type: 'array',
          description:
            'One or more targeted replacements. Each edit is matched against the original file, not incrementally. Do not include overlapping or nested edits. If two changes touch the same block or nearby lines, merge them into one edit instead.',
          items: {
            type: 'object',
            required: ['oldText', 'newText'],
            properties: {
              oldText: str(
                'Exact text for one targeted replacement. It must be unique in the original file and must not overlap with any other edits[].oldText in the same call.',
              ),
              newText: str('Replacement text for this targeted edit.'),
            },
          },
        },
      },
    },
  },
  {
    name: 'bash',
    description: bash.description,
    parameters: typeof bash.parameters === 'string' ? JSON.parse(bash.parameters) : bash.parameters,
  },
];

const TEACH = [
  'This message asks to learn or to work a problem — follow the teach skill for your answer.',
  '<skill_instructions name="teach">',
  'Teach by working the problem with the person, not at them.',
  '1. Say in one sentence what the answer will show.',
  '2. Work it step by step with the real numbers; one idea per step.',
  '3. After each step, say why it is true, not just what it is.',
  '4. Draw it when a picture helps: a chart, a number line, a table.',
  '5. End with a check the person can do themselves, and its answer.',
  'Keep words plain. Define a term the first time it appears. Never skip the arithmetic.',
  '</skill_instructions>',
].join('\n');

/** Deterministic filler that reads like file contents and command output. */
const LINES = [
  'region,quarter,revenue,cost,margin',
  'North,Q3,1204000,842000,0.30',
  'South,Q3,958000,701000,0.27',
  'East,Q3,1102000,770000,0.30',
  'West,Q3,876000,640000,0.27',
  '## Revenue by region',
  'Revenue grew in every region against Q2, led by the North.',
  'def load(path):\n    return pd.read_csv(path, thousands=",")',
  'plt.bar(regions, revenue, color="#0a7272")',
  'OK: 14 figures match the ledger',
];
const filler = (n, seed) => {
  let s = '';
  for (let i = 0; s.length < n; i++) s += `${LINES[(i + seed) % LINES.length]}\n`;
  return s.slice(0, n);
};

/**
 * One chat as both the store's rows and the request's messages. `steps` tool
 * rounds, each result `size` characters; the last row is the finished reply,
 * carrying the engine's prompt-token count.
 */
function conversation(steps, size, promptTokens, outputTokens) {
  let t = 1000;
  const store = [];
  const wire = [{ role: 'system', content: SYSTEM }];
  const userSay = (text) => {
    store.push({ kind: 'user', id: `u${++t}`, text, timestamp: t });
    wire.push({ role: 'user', content: text });
  };
  userSay('Write up the quarterly report from the ledger, with a chart per region.');
  const tools = ['bash', 'read', 'write', 'edit'];
  for (let i = 0; i < steps; i++) {
    const name = tools[i % tools.length];
    const id = `call_${i}`;
    const args =
      name === 'bash'
        ? { command: i % 8 === 0 ? 'python scripts/check.py' : 'ls -la data figures' }
        : name === 'read'
          ? { path: i % 3 === 0 ? 'data/ledger.csv' : 'report.md' }
          : name === 'write'
            ? { path: `figures/region-${i}.md`, content: filler(Math.round(size / 3), i) }
            : {
                path: 'report.md',
                edits: [{ oldText: 'Costs held flat.', newText: 'Costs fell 4%.' }],
              };
    const thought = `Next I will ${name === 'bash' ? 'run' : name} ${args.path ?? args.command}.`;
    store.push({
      kind: 'assistant',
      id: `a${++t}`,
      timestamp: t,
      blocks: [
        { type: 'text', text: thought },
        { type: 'toolCall', id, name, arguments: args },
      ],
    });
    wire.push({
      role: 'assistant',
      content: thought,
      tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
    });
    const out = name === 'write' || name === 'edit' ? `Wrote ${args.path}` : filler(size, i);
    store.push({
      kind: 'toolResult',
      id: `tr-${id}`,
      toolCallId: id,
      toolName: name,
      text: out,
      isError: false,
      timestamp: ++t,
    });
    wire.push({ role: 'tool', tool_call_id: id, name, content: out });
    if (i === Math.floor(steps / 2)) {
      const ask = 'Can you teach me how the margin numbers are worked out?';
      userSay(ask);
      // The hidden note rides beside the message (not a row in the chat).
      wire.push({ role: 'user', content: TEACH });
    }
  }
  const finalText =
    'The report is in **report.md**: revenue by region, a chart for each, and margins worked from the ledger. `scripts/check.py` prints OK.';
  store.push({
    kind: 'assistant',
    id: `a${++t}`,
    timestamp: t,
    blocks: [{ type: 'text', text: finalText }],
    usage: {
      input: promptTokens,
      output: outputTokens,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: promptTokens + outputTokens,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  });
  return { store, wire };
}

/** Size a chat so its request reads at a real tokenizer's ~0.28 tokens a character. */
function scenario(percent, steps) {
  const used = Math.round((percent / 100) * WINDOW);
  const output = 420;
  const prompt = used - output;
  let lo = 40;
  let hi = 4000;
  let built = conversation(steps, lo, prompt, output);
  for (let k = 0; k < 24; k++) {
    const mid = Math.round((lo + hi) / 2);
    built = conversation(steps, mid, prompt, output);
    const chars = JSON.stringify({ m: built.wire, t: TOOLS }).length;
    if (prompt / chars > 0.28) lo = mid;
    else hi = mid;
  }
  const chars = JSON.stringify({ m: built.wire, t: TOOLS }).length;
  return { percent, used, prompt, chars, ...built };
}

const at62 = scenario(62, 19);
const at90 = scenario(90, 27);
for (const s of [at62, at90]) {
  console.log(
    `${s.percent}%: ${s.wire.length} request messages, system ${SYSTEM.length} chars, ` +
      `${TOOLS.length} tools, request ${s.chars} chars, engine ${s.prompt} tok ` +
      `(${(s.prompt / s.chars).toFixed(3)}/char), gauge ${s.used} tok`,
  );
}

// ── The app ───────────────────────────────────────────────────────────────
const { app, page, check, finish } = await launchApp('context-breakdown', {
  args: ['--', '--piE2E=1'],
  env: { PI_E2E_NO_SERVER: '1' },
  waitFor: '[data-testid="composer-input"]',
});

async function setMode(mode) {
  await page.evaluate((m) => {
    document.documentElement.setAttribute('data-flavor', 'bobble');
    document.documentElement.setAttribute('data-mode', m);
  }, mode);
  await sleep(250);
}

async function shoot(name, selector = '[data-testid="overview-context"]', pad = 8, left = 0) {
  if (left === 0) await page.mouse.move(4, 400);
  for (const mode of ['light', 'dark']) {
    await setMode(mode);
    const box = await page.evaluate((sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    }, selector);
    const clip =
      box === null
        ? undefined
        : {
            x: Math.max(0, box.x - pad - left),
            y: Math.max(0, box.y - pad),
            width: box.width + pad * 2 + left,
            height: box.height + pad * 2,
          };
    writeFileSync(
      path.join(OUT, `${name}-${mode}.png`),
      await page.screenshot(clip !== undefined ? { clip } : {}),
    );
  }
  await setMode('light');
}

async function seed(s) {
  await page.evaluate(
    ({ store, wire, tools, percent, dir, key }) => {
      window.__pi_store().setState({
        messages: store,
        extensionStatus: {
          harness: JSON.stringify({ workspaceRoot: dir, contextPercent: percent }),
          [key]: JSON.stringify({
            systemPrompt: wire[0].content,
            tools,
            messages: wire,
            model: 'qwen3.8-27b',
          }),
        },
      });
    },
    { store: s.store, wire: s.wire, tools: TOOLS, percent: s.percent, dir: WS, key: GT_KEY },
  );
  await sleep(500);
}

const card = () =>
  page.evaluate(() => {
    const root = document.querySelector('[data-testid="overview-context"]');
    const text = (sel) =>
      root?.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const bar = root?.querySelector('[data-testid="overview-context-bar"]');
    const barBox = bar?.getBoundingClientRect();
    const reserve = bar?.querySelector('.pd-ctx-reserve')?.getBoundingClientRect();
    const rows = [...(root?.querySelectorAll('[data-testid="overview-context-row"]') ?? [])].map(
      (li) => {
        const label = li.querySelector('.pd-ctx-label');
        return {
          part: li.getAttribute('data-part'),
          child: li.getAttribute('data-level') === 'child',
          label: label?.childNodes[0]?.textContent ?? '',
          tokens: Number(li.getAttribute('data-tokens')),
          shown: li.querySelector('.pd-ctx-tokens')?.textContent ?? '',
          share: li.querySelector('.pd-ctx-share')?.textContent ?? '',
          cut: label !== null && label !== undefined && label.scrollWidth > label.clientWidth + 1,
          shareRight: Math.round(
            li.querySelector('.pd-ctx-share')?.getBoundingClientRect().right ?? 0,
          ),
          tokensRight: Math.round(
            li.querySelector('.pd-ctx-tokens')?.getBoundingClientRect().right ?? 0,
          ),
        };
      },
    );
    const compact = root?.querySelector('[data-testid="overview-context-compact"]');
    return {
      expanded: root
        ?.querySelector('[data-testid="overview-context-toggle"]')
        ?.getAttribute('aria-expanded'),
      used: text('[data-testid="overview-context-percent"]'),
      usedTone: root
        ?.querySelector('[data-testid="overview-context-percent"]')
        ?.getAttribute('data-tone'),
      counts: text('[data-testid="overview-context-tokens"]'),
      countsTitle:
        root?.querySelector('[data-testid="overview-context-tokens"]')?.getAttribute('title') ??
        null,
      segments: [...(bar?.querySelectorAll('.pd-ctx-seg') ?? [])].map((s) =>
        s.getAttribute('data-part'),
      ),
      reserveLeft:
        barBox && reserve ? (reserve.left - barBox.left) / Math.max(1, barBox.width) : null,
      rows,
      tools: [...(root?.querySelectorAll('.pd-ctx-tool') ?? [])].map((li) =>
        li.textContent?.replace(/\s+/g, ' ').trim(),
      ),
      trim: text('[data-testid="overview-context-trim"]'),
      trimTone: root
        ?.querySelector('[data-testid="overview-context-trim"]')
        ?.getAttribute('data-tone'),
      compact: compact ? { text: compact.textContent, disabled: compact.disabled } : null,
      overflow: root ? root.scrollWidth > root.clientWidth + 1 : null,
    };
  });

const PARTS_62 = [
  'Messages',
  'Your messages',
  'Replies',
  'Tool results',
  'System prompt',
  'Tools',
  'Skills',
  'Project notes',
  'Reserved for the reply',
  'Free space',
];

try {
  await page.waitForFunction(
    () =>
      typeof window.__pi_store === 'function' &&
      typeof window.__overview_store === 'function' &&
      typeof window.__llm_store === 'function',
    { timeout: 15_000 },
  );
  await setMode('light');
  // Start collapsed whatever an earlier run left in this profile.
  await page.evaluate(() => {
    try {
      localStorage.removeItem('pd-overview-context-open-v1');
    } catch {}
  });
  await page.evaluate((win) => {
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
          quant: 'UD-Q3_K_XL',
          contextWindow: win,
        },
        profile: { engine: 'llamacpp', spec: 'none' },
        visionReady: true,
      },
    });
  }, WINDOW);
  await seed(at62);
  const closeCanvas = await page.$('[aria-label="Close canvas panel"]');
  if (closeCanvas !== null) await closeCanvas.click();
  await sleep(400);
  if ((await page.evaluate(() => window.__overview_store().getState().open)) !== true) {
    await page.click('[data-testid="overview-toggle"]');
  }
  await sleep(900);

  // ── U7 (the user, 2026-11-21): the composer's ring opens the SPLIT, no gradient ──
  await page.click('[data-testid="context-ring"]');
  await page.waitForSelector('[data-testid="composer-context-panel"]', { timeout: 5000 });
  await sleep(400);
  const pop = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="composer-context-panel"]');
    const segs = [...panel.querySelectorAll('.pd-ctx-bar > *')].map((el) => {
      const cs = getComputedStyle(el);
      return {
        part: el.dataset.part ?? 'fill',
        w: Math.round(el.getBoundingClientRect().width),
        bg: cs.backgroundColor,
        img: cs.backgroundImage.slice(0, 30),
        title: el.title,
      };
    });
    return { segs };
  });
  console.log('popover', JSON.stringify(pop));
  {
    const box = await page.evaluate(() => {
      const r = document
        .querySelector('[data-testid="composer-context-panel"]')
        .getBoundingClientRect();
      return { x: r.left - 12, y: r.top - 12, width: r.width + 24, height: r.height + 24 };
    });
    await page.screenshot({ path: path.join(OUT, 'u7-popover-split.png'), clip: box });
  }
  check(
    pop.segs.filter((s) => s.part !== 'fill' && s.part !== 'reserve').length >= 3,
    'the popover shows the split in parts',
  );
  check(
    pop.segs.every((s) => !s.img.includes('gradient') || s.part === 'reserve'),
    'no gradient fill',
  );
  await page.keyboard.press('Escape');
  await sleep(300);

  // ── 62% ──────────────────────────────────────────────────────────────────
  const c62 = await card();
  console.log('62% collapsed', JSON.stringify({ ...c62, rows: c62.rows.length }));
  check(c62.expanded === 'false', 'the card starts collapsed');
  check(c62.used === '62% used', `the headline (${c62.used})`);
  check(c62.counts === '7.6k / 12.3k', `the counts (${c62.counts})`);
  check(
    c62.countsTitle === '7,619 of 12,288 tokens',
    `the exact counts on hover (${c62.countsTitle})`,
  );
  check(
    c62.segments.join(',') === 'messages,system,tools,skills,notes',
    `the bar is split by part (${c62.segments.join(',')})`,
  );
  check(
    c62.reserveLeft !== null && Math.abs(c62.reserveLeft - 0.75) < 0.01,
    `the reply's reserve hatches the last quarter (${c62.reserveLeft?.toFixed(3)})`,
  );
  check(c62.rows.length === 0, 'collapsed, no legend');
  check(c62.trim === null, 'collapsed and clear, no trimming line');
  await shoot('context-62-collapsed');

  await page.click('[data-testid="overview-context-toggle"]');
  await sleep(400);
  const e62 = await card();
  console.log('62% expanded', JSON.stringify(e62, null, 1));
  check(e62.expanded === 'true', 'the chevron opens the legend');
  check(
    e62.rows.map((r) => r.label).join('|') === PARTS_62.join('|'),
    `every part, in order (${e62.rows.map((r) => r.label).join(' | ')})`,
  );
  const used62 = e62.rows
    .filter((r) => !r.child && r.part !== 'reserve' && r.part !== 'free')
    .reduce((a, r) => a + r.tokens, 0);
  check(used62 === at62.used, `the parts sum to the headline's tokens (${used62} = ${at62.used})`);
  const reserve62 = e62.rows.find((r) => r.part === 'reserve')?.tokens;
  const free62 = e62.rows.find((r) => r.part === 'free')?.tokens;
  check(reserve62 === 3072, `a quarter kept for the reply (${reserve62})`);
  check(free62 === WINDOW - at62.used - 3072, `free space is the rest (${free62})`);
  const shareSum = e62.rows
    .filter((r) => !r.child)
    .reduce((a, r) => a + Number.parseFloat(r.share), 0);
  const messages62 = e62.rows.find((r) => r.part === 'messages')?.tokens;
  const kids62 = e62.rows.filter((r) => r.child).reduce((a, r) => a + r.tokens, 0);
  check(messages62 === kids62, `Messages is the sum of who wrote it (${messages62} = ${kids62})`);
  check(
    Math.abs(shareSum - 100) < 0.6,
    `the shares make the whole window (${shareSum.toFixed(1)}%)`,
  );
  check(new Set(e62.rows.map((r) => r.shareRight)).size === 1, 'the percent column lines up');
  check(new Set(e62.rows.map((r) => r.tokensRight)).size === 1, 'the token column lines up');
  check(
    e62.rows.every((r) => !r.cut),
    `no label is cut off (${e62.rows.filter((r) => r.cut).map((r) => r.label)})`,
  );
  check(
    e62.rows.every((r) => !r.shown.startsWith('~')),
    'calibrated figures carry no "~"',
  );
  check(
    e62.trim === '1.6k left before trimming',
    `the footer says how far trimming is (${e62.trim})`,
  );
  check(e62.compact?.text === 'Compact' && e62.compact.disabled === false, 'Compact is offered');
  check(e62.overflow === false, 'nothing overflows the card');
  await shoot('context-62-expanded');

  await page.click('[data-testid="overview-context-tools-toggle"]');
  await sleep(300);
  const t62 = await card();
  console.log('tools', JSON.stringify(t62.tools));
  check(t62.tools.length === 4, `each tool's schema is listed (${t62.tools.length})`);
  await page.hover('[data-testid="overview-context-row"][data-part="reserve"]');
  await sleep(700);
  const tip = await page.evaluate(
    () => document.querySelector('[role="tooltip"]')?.textContent?.trim() ?? null,
  );
  check(tip === 'Kept free so the answer is never cut off', `the reserve explains itself (${tip})`);
  // Wider on the left, where the tooltip opens over the chat.
  await shoot('context-62-tools-and-tooltip', '[data-testid="overview-context"]', 8, 230);
  await page.mouse.move(5, 300);
  await page.click('[data-testid="overview-context-tools-toggle"]');
  await sleep(300);
  await shoot('panel-62-expanded', '[data-testid="overview-panel"]', 0);

  // Remembered: the panel closes (its cards unmount) and opens again.
  await page.click('[data-testid="overview-toggle"]');
  await sleep(800);
  await page.click('[data-testid="overview-toggle"]');
  await sleep(900);
  const again = await card();
  check(again.expanded === 'true', 'the open legend is remembered');

  // ── 90% ──────────────────────────────────────────────────────────────────
  await seed(at90);
  const e90 = await card();
  console.log('90% expanded', JSON.stringify(e90, null, 1));
  check(e90.used === '90% used', `the headline (${e90.used})`);
  check(e90.counts === '11.1k / 12.3k', `the counts (${e90.counts})`);
  const used90 = e90.rows
    .filter((r) => !r.child && r.part !== 'reserve' && r.part !== 'free')
    .reduce((a, r) => a + r.tokens, 0);
  check(used90 === at90.used, `the parts sum to the headline's tokens (${used90} = ${at90.used})`);
  check(
    e90.rows.find((r) => r.part === 'reserve')?.tokens === WINDOW - at90.used,
    'past the trim point the reserve is what is left',
  );
  check(e90.rows.find((r) => r.part === 'free')?.tokens === 0, 'and no free space');
  check(
    e90.trim === 'Older steps are being trimmed to fit' && e90.trimTone === 'trimming',
    `the footer says trimming has started (${e90.trim})`,
  );
  check(
    e90.rows.every((r) => !r.cut),
    'no label is cut off',
  );
  await shoot('context-90-expanded');

  await page.click('[data-testid="overview-context-toggle"]');
  await sleep(400);
  const c90 = await card();
  check(
    c90.trim === 'Older steps are being trimmed to fit',
    `collapsed, the trimming line stays (${c90.trim})`,
  );
  await shoot('context-90-collapsed');
  await page.click('[data-testid="overview-context-toggle"]');
  await sleep(400);

  // Compact reaches pi's compaction; answered in main so nothing is summarised.
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis;
    g.__pdCompactCalls = [];
    ipcMain.removeHandler('pi:compact');
    ipcMain.handle('pi:compact', (_e, req) => {
      g.__pdCompactCalls.push(req ?? null);
      return { success: true };
    });
  });
  await page.click('[data-testid="overview-context-compact"]');
  await sleep(600);
  const calls = await app.evaluate(() => globalThis.__pdCompactCalls);
  const after = await card();
  console.log('compact', JSON.stringify({ calls, trim: after.trim }));
  check(calls.length === 1, `Compact calls pi:compact once (${calls.length})`);
  check(
    after.trim === 'Compacted. The new size shows after the next reply',
    `and says what happens next (${after.trim})`,
  );
  await shoot('context-90-compacted');
} finally {
  await finish();
}
