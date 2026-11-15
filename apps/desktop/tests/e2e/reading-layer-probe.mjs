/**
 * THE READING LAYER, A/B — the same long-document questions with it on and off.
 *
 * The user (2026-11-15), on SparseRead: "a good idea for things like web
 * search/fetch page reading, generally reading big things, just a good context
 * managing layer." The layer (packages/harness/src/reading/) answers a long `read`
 * or page with its outline and the matching passages; this asks four questions a
 * person would ask about long documents and measures, per question: right answer,
 * wall time, requests, the peak context and the new tokens prefilled.
 *
 * Real app, real model, a fresh chat per question, HEADED (a model run: the
 * standing rule). The documents are snapshots in OUT/docs; the page is served
 * from this process on 127.0.0.1, so nothing leaves the Mac.
 *
 *   LAYER=1|0 MODEL=spark-x2.6-4b ENGINE=llamacpp/none CTX=32768 \
 *     OUT=deliverables/reading-layer-2026-11-15/on node apps/desktop/tests/e2e/reading-layer-probe.mjs
 */
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const LAYER = process.env.LAYER === '0' ? '0' : '1';
const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const ENGINE = process.env.ENGINE ?? 'llamacpp/none';
const CTX = Number(process.env.CTX ?? 32_768);
const OUT = path.resolve(
  process.env.OUT ??
    path.join(REPO_ROOT, 'deliverables', 'reading-layer-2026-11-15', LAYER === '1' ? 'on' : 'off'),
);
const CAP_MS = Number(process.env.TURN_CAP_S ?? 420) * 1000;
mkdirSync(OUT, { recursive: true });
const DOCS = path.join(path.dirname(OUT), 'docs');
mkdirSync(DOCS, { recursive: true });

// Snapshots, so both runs read the same text (the repo's own files keep changing).
for (const f of ['STATUS.md', 'ROADMAP-LATEST.md']) {
  const dst = path.join(DOCS, f);
  if (!existsSync(dst)) copyFileSync(path.join(REPO_ROOT, f), dst);
}
const reportMd = path.join(DOCS, 'corp-report.md');
if (!existsSync(reportMd)) {
  copyFileSync(path.join(REPO_ROOT, 'deliverables', 'corp-2026-10-25', 'REPORT.md'), reportMd);
}

/** Markdown to plain HTML, enough for the page reader to find an article. */
function toHtml(md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = md
    .split('\n')
    .map((l) => {
      const h = /^(#{1,3})\s+(.*)$/.exec(l);
      if (h) return `<h${h[1].length}>${esc(h[2])}</h${h[1].length}>`;
      if (/^\s*[-*]\s+/.test(l)) return `<li>${esc(l.replace(/^\s*[-*]\s+/, ''))}</li>`;
      if (l.trim() === '') return '';
      return `<p>${esc(l)}</p>`;
    })
    .join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Corp harness runs, 2026-10-25</title></head><body><article>${body}</article></body></html>`;
}
const pages = {
  '/corp-report.html': toHtml(readFileSync(reportMd, 'utf8')),
  '/status.html': toHtml(readFileSync(path.join(DOCS, 'STATUS.md'), 'utf8')),
};
const serve = (req, res) => {
  const body = pages[req.url ?? ''];
  if (body !== undefined) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(body);
  } else {
    res.writeHead(404);
    res.end('not found');
  }
};
/*
 * THE PAGE'S NAME. A page on 127.0.0.1 or localhost is a dev server to the
 * harness (raw-page-fetch.ts lets curl read it), so the model never reaches
 * web_fetch. `reading-test.localhost` resolves to loopback (RFC 6761; Node and
 * curl both do it) and is not on that list — the page path runs as it would
 * for a site, and nothing leaves the Mac. Both loopbacks, one port: a lookup
 * may answer ::1 first.
 */
const server = http.createServer(serve);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const server6 = http.createServer(serve);
await new Promise((r) => server6.listen(PORT, '::1', r)).catch(() => {});
const HOST = `reading-test.localhost:${PORT}`;

const QUESTIONS = [
  {
    id: 'status-deep',
    prompt: `In the file ${path.join(DOCS, 'STATUS.md')}, how quickly did pi acknowledge a Stop when talk_to_manager ignored it?`,
    want: /\b3\s?ms\b|three milliseconds/i,
  },
  {
    id: 'status-early',
    prompt: `According to ${path.join(DOCS, 'STATUS.md')}, how big is the prompt prefix in bash-CLI mode?`,
    want: /1\.8\s?k/i,
  },
  {
    id: 'roadmap',
    prompt: `Read ${path.join(DOCS, 'ROADMAP-LATEST.md')} and tell me what tok/s Kapitsa reached with Qwen3.5 4B 6-bit and DFlash2 on code.`,
    want: /\b208\b/,
  },
  {
    id: 'page',
    prompt: `Fetch http://${HOST}/corp-report.html and tell me how many bash calls engineer:1 made in run 4.`,
    want: /\b166\b/,
  },
  {
    // 234 KB: the answer is far past web_fetch's 40,000-character cut.
    id: 'page-long',
    prompt: `Fetch http://${HOST}/status.html and tell me how quickly pi acknowledged a Stop when talk_to_manager ignored it.`,
    want: /\b3\s?ms\b|three milliseconds/i,
  },
];
const RESULTS = process.env.QUESTIONS
  ? `results-${process.env.QUESTIONS.replace(/,/g, '+')}.json`
  : 'results.json';
const WANT = new Set((process.env.QUESTIONS ?? QUESTIONS.map((q) => q.id).join(',')).split(','));

const home = probeHome(`reading-layer-${LAYER}`);
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      userMode: 'power',
      modelSelection: { mode: 'model', modelId: MODEL },
      contextOverrides: { [MODEL]: CTX },
    },
    null,
    2,
  )}\n`,
);
const {
  app,
  page: win,
  shot,
  finish,
} = await launchApp(`reading-layer-${LAYER}`, {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    BOBBLE_READING_LAYER: LAYER,
    PI_E2E_HEADED: '1',
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
  },
  timeout: 120_000,
});
const mainLog = path.join(OUT, 'main.log');
for (const stream of [app.process().stderr, app.process().stdout]) {
  stream?.on('data', (chunk) => appendFileSync(mainLog, chunk));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/** The newest session file under the probe home, and its assistant usage. */
function sessionUsage(sinceMs) {
  const root = path.join(home, '.pi', 'agent', 'sessions');
  const files = [];
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (n.endsWith('.jsonl') && st.mtimeMs >= sinceMs) files.push({ p, t: st.mtimeMs });
    }
  };
  walk(root);
  files.sort((a, b) => b.t - a.t);
  const f = files[0];
  if (f === undefined) return null;
  const usages = [];
  for (const line of readFileSync(f.p, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    try {
      const d = JSON.parse(line);
      const u = d.message?.usage;
      if (d.message?.role === 'assistant' && u)
        usages.push({ input: u.input ?? 0, output: u.output ?? 0 });
    } catch {
      /* a partial line */
    }
  }
  let prev = 0;
  let fresh = 0;
  for (const u of usages) {
    fresh += Math.max(0, u.input - prev);
    prev = u.input + u.output;
  }
  copyFileSync(f.p, path.join(OUT, `${path.basename(f.p)}`));
  return {
    requests: usages.length,
    peakContext: Math.max(0, ...usages.map((u) => u.input + u.output)),
    freshPrefill: fresh,
    output: usages.reduce((a, u) => a + u.output, 0),
  };
}

const rows = [];
try {
  await win.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 90_000 });
  await win.evaluate(() => window.piDesktop.invoke('pi:start', {}));
  await sleep(3000);
  log(`starting ${MODEL} on ${ENGINE}, reading layer ${LAYER === '1' ? 'ON' : 'OFF'}…`);
  await win.waitForFunction(
    (m) =>
      window.__llm_store?.().getState().status.model?.id === m &&
      window.__llm_store().getState().status.phase === 'ready',
    MODEL,
    { timeout: 300_000 },
  );
  await win.waitForFunction(
    (m) => (window.__pi_store().getState().agent.model?.id ?? '').startsWith(m),
    MODEL,
    { timeout: 120_000 },
  );
  await sleep(4000);
  log(`model ${MODEL} up`);

  for (const q of QUESTIONS) {
    if (!WANT.has(q.id)) continue;
    log(`── ${q.id}: ${q.prompt}`);
    await win.click('[data-testid="new-chat"]').catch(() => {});
    await sleep(1500);
    const n = await win.evaluate(() => window.__pi_store().getState().messages.length);
    const since = Date.now();
    await win.click('[data-testid="composer-input"]');
    await win.keyboard.type(q.prompt);
    await win.keyboard.press('Enter');
    const t0 = Date.now();
    let watching = true;
    const cards = [];
    const cardWatch = (async () => {
      while (watching) {
        const c = await win
          .evaluate(
            () => document.querySelector('[data-testid="permission-dialog"]')?.textContent ?? null,
          )
          .catch(() => null);
        if (c !== null) {
          cards.push(c.slice(0, 200));
          await win.click('[data-testid="permission-once"]', { timeout: 5000 }).catch(() => {});
        }
        await sleep(700);
      }
    })();
    const ended = await win
      .waitForFunction(
        (k) => {
          const s = window.__pi_store().getState();
          const m = s.messages.slice(k);
          const replied = m.some(
            (x) =>
              x.kind === 'assistant' &&
              (x.errorMessage !== undefined ||
                (x.blocks ?? []).some((b) => (b.text ?? '').length > 0)),
          );
          return replied && !s.messages.some((x) => x.isStreaming) && s.promptInFlight !== true;
        },
        n,
        { timeout: CAP_MS, polling: 1000 },
      )
      .then(() => true)
      .catch(() => false);
    watching = false;
    await cardWatch;
    if (!ended) {
      await win.click('[data-testid="composer-stop"]', { timeout: 5000 }).catch(() => {});
      await sleep(5000);
    }
    await sleep(3000);
    const secs = Math.round((Date.now() - t0) / 1000);
    const tail = await win.evaluate((k) => {
      const s = window.__pi_store().getState();
      const m = s.messages.slice(k);
      const calls = [];
      for (const x of m) {
        if (x.kind !== 'assistant') continue;
        for (const b of x.blocks ?? []) {
          if (b.type === 'toolCall')
            calls.push(`${b.name} ${JSON.stringify(b.arguments ?? {}).slice(0, 160)}`);
        }
      }
      const text = m
        .filter((x) => x.kind === 'assistant')
        .flatMap((x) => (x.blocks ?? []).filter((b) => b.type === 'text').map((b) => b.text))
        .join('\n');
      const errors = m
        .filter((x) => x.kind === 'assistant' && x.errorMessage)
        .map((x) => x.errorMessage);
      return { calls, text, errors };
    }, n);
    await shot(`${q.id}`);
    const usage = sessionUsage(since);
    const right = q.want.test(tail.text);
    const row = {
      id: q.id,
      right,
      ended,
      secs,
      calls: tail.calls,
      errors: tail.errors,
      cards: cards.length,
      ...usage,
      reply: tail.text.slice(-600),
    };
    rows.push(row);
    log(
      `   ${right ? 'RIGHT' : 'WRONG'} in ${secs}s · ${usage?.requests ?? '?'} requests · peak ${usage?.peakContext ?? '?'} · prefill ${usage?.freshPrefill ?? '?'} · ${tail.calls.length} calls`,
    );
    writeFileSync(
      path.join(OUT, RESULTS),
      JSON.stringify({ layer: LAYER, model: MODEL, ctx: CTX, rows }, null, 2),
    );
  }
} finally {
  writeFileSync(
    path.join(OUT, RESULTS),
    JSON.stringify({ layer: LAYER, model: MODEL, ctx: CTX, rows }, null, 2),
  );
  // The layer's own lines, from the pi child's stderr in the main log.
  try {
    const lines = readFileSync(mainLog, 'utf8')
      .split('\n')
      .filter((l) => l.includes('[reading]'));
    writeFileSync(path.join(OUT, 'reading-lines.txt'), `${lines.join('\n')}\n`);
  } catch {
    /* no log */
  }
  server.close();
  server6.close();
  await finish();
}
