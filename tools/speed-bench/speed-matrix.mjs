#!/usr/bin/env node
/**
 * SPEED MATRIX — how fast a GGUF can run on THIS Mac, and what each speed-up
 * costs in quality. The user (2026-10-22): "what I need to know is if we can
 * get a pipeline running such that we can take new models or existing ones and
 * get optimized inference out of them for general class of machine eg. here
 * mac, quickly … get spark / nanbeige to at least 30tps low power and as non
 * low power mode as you can".
 *
 * For one model it:
 *   1. makes the smaller quants from the file on disk (llama-quantize,
 *      requantizing from Q8_0; with an importance matrix computed here from a
 *      local text when IMATRIX=1), kept under the bench's own cache folder;
 *   2. scores each quant against the original with llama-perplexity's KL
 *      divergence on that text (mean KL, and how often the top token agrees)
 *      — the price of the speed, measured rather than assumed;
 *   3. launches llama-server per quant × speculative method and times real
 *      prompts from the server's own timings — at full speed, and paced the
 *      way low power paces the app's server (SIGSTOP/SIGCONT in 250 ms
 *      slices, server-pacer.ts) at each PACE duty.
 *
 * Nothing is downloaded; it never touches a running app's server (its own
 * port, its own processes). Prints a table and writes results.json.
 *
 *   GGUF=~/Bobble/Models/LLM/spark-x2.6-4b/Spark-X2.6-4B-Q8_0.gguf \
 *   SERVER=~/.cache/bobble/llamacpp/upstream-b11756/release/llama-b11756/llama-server \
 *   QUANTS=Q8_0,Q6_K,Q5_K_M,Q4_K_M SPECS=none,ngram-mod PACE=1,0.5 \
 *   node tools/speed-bench/speed-matrix.mjs
 *
 *   DRAFT=<draft.gguf> with SPECS=…,draft-dspark (or draft-dflash, draft-eagle3)
 *   NO_KL=1       skip the KL score (a file with no Q8_0 to compare against)
 *   VARIANTS="loops4=--override-kv dory.num_loops=int:4;loops1=…"  each run once
 *                 per set of extra server arguments — a model's own knobs
 *   TEXT=<file>   the text for the imatrix and the KL score (default: this repo's docs)
 *   OUT=<dir>     where results.json goes (default: the bench cache folder)
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const expand = (p) => (p?.startsWith('~') ? path.join(homedir(), p.slice(1)) : p);

const GGUF = expand(process.env.GGUF);
const SERVER = expand(process.env.SERVER);
if (!GGUF || !existsSync(GGUF) || !SERVER || !existsSync(SERVER)) {
  console.error('speed-matrix: set GGUF and SERVER to files that exist (see the header).');
  process.exit(2);
}
const BIN = path.dirname(SERVER);
const QUANTS = (process.env.QUANTS ?? 'Q8_0,Q6_K,Q5_K_M,Q4_K_M').split(',').filter(Boolean);
const SPECS = (process.env.SPECS ?? 'none,ngram-mod').split(',').filter(Boolean);
const PACE = (process.env.PACE ?? '1,0.5')
  .split(',')
  .map(Number)
  .filter((n) => n > 0 && n <= 1);
const DRAFT = expand(process.env.DRAFT);
const PORT = Number(process.env.PORT ?? 18190);
const CTX = Number(process.env.CTX ?? 8192);
const MAX_TOKENS = Number(process.env.MAX_TOKENS ?? 256);
const IMATRIX = process.env.IMATRIX === '1';
const NO_KL = process.env.NO_KL === '1';
const VARIANTS = (process.env.VARIANTS ?? '')
  .split(';')
  .filter(Boolean)
  .map((v) => {
    const i = v.indexOf('=');
    return {
      label: v.slice(0, i),
      args: v
        .slice(i + 1)
        .split(' ')
        .filter(Boolean),
    };
  });
if (VARIANTS.length === 0) VARIANTS.push({ label: '', args: [] });
const NAME = path
  .basename(GGUF)
  .replace(/-?Q8_0\.gguf$/i, '')
  .replace(/\.gguf$/i, '');
const CACHE = path.join(homedir(), '.cache', 'bobble', 'speed-bench', NAME);
const OUT = expand(process.env.OUT) ?? CACHE;
mkdirSync(CACHE, { recursive: true });
mkdirSync(OUT, { recursive: true });

/** Three shapes of output the app asks for: code, prose, a structured list. */
const PROMPTS = [
  'Write a Python function that reads a CSV of sales (date, region, amount) and returns the total per region, with a short docstring. Code only.',
  'In two short paragraphs, explain why a laptop gets warm when it runs a language model, for someone who is not technical.',
  'List eight steps to plan a small product launch, one line each, numbered.',
];

// ── the text for the importance matrix and the KL score ────────────────────
function scoringText() {
  const file = expand(process.env.TEXT);
  if (file && existsSync(file)) return file;
  const out = path.join(CACHE, 'score-text.txt');
  if (existsSync(out)) return out;
  // This repo's own prose: local, mixed, no download.
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const picks = ['ROADMAP-LATEST.md', 'STATUS.md', 'README.md']
    .map((f) => path.join(root, f))
    .filter(existsSync);
  const text = picks.map((f) => readFileSync(f, 'utf8')).join('\n\n');
  writeFileSync(out, text.slice(0, 120_000));
  return out;
}

// ── quants ──────────────────────────────────────────────────────────────────
async function quantFile(q) {
  // Q8_0, or the file's own quant: the file as it is.
  if (/Q8_0/i.test(q) || path.basename(GGUF).toUpperCase().includes(q.toUpperCase())) return GGUF;
  const out = path.join(CACHE, `${NAME}-${q}${IMATRIX ? '-imat' : ''}.gguf`);
  if (existsSync(out)) return out;
  const args = ['--allow-requantize'];
  if (IMATRIX) args.push('--imatrix', await imatrixFile());
  args.push(GGUF, out, q);
  console.log(`  quantize ${q}${IMATRIX ? ' (imatrix)' : ''} …`);
  const t0 = Date.now();
  await exec(path.join(BIN, 'llama-quantize'), args, { maxBuffer: 64 << 20 });
  console.log(
    `  ${q}: ${(statSync(out).size / 1e9).toFixed(2)} GB in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
  );
  return out;
}

let imatrixPath = null;
async function imatrixFile() {
  if (imatrixPath !== null) return imatrixPath;
  const out = path.join(CACHE, `${NAME}.imatrix`);
  if (!existsSync(out)) {
    console.log('  imatrix from the scoring text …');
    await exec(
      path.join(BIN, 'llama-imatrix'),
      ['-m', GGUF, '-f', scoringText(), '-o', out, '-c', '512', '-ngl', '99', '--chunks', '64'],
      { maxBuffer: 64 << 20 },
    );
  }
  imatrixPath = out;
  return out;
}

// ── quality: KL divergence against Q8_0 ─────────────────────────────────────
async function klBase() {
  const out = path.join(CACHE, `${NAME}-Q8_0.kld`);
  if (!existsSync(out)) {
    console.log('  KL base logits from Q8_0 …');
    await exec(
      path.join(BIN, 'llama-perplexity'),
      [
        '-m',
        GGUF,
        '-f',
        scoringText(),
        '-c',
        '512',
        '--chunks',
        '24',
        '-ngl',
        '99',
        '--kl-divergence-base',
        out,
      ],
      { maxBuffer: 256 << 20 },
    );
  }
  return out;
}

async function klOf(file) {
  if (file === GGUF) return { meanKl: 0, sameTop: 100 };
  const base = await klBase();
  const { stdout, stderr } = await exec(
    path.join(BIN, 'llama-perplexity'),
    [
      '-m',
      file,
      '-c',
      '512',
      '--chunks',
      '24',
      '-ngl',
      '99',
      '--kl-divergence-base',
      base,
      '--kl-divergence',
    ],
    { maxBuffer: 256 << 20 },
  );
  const text = `${stdout}\n${stderr}`;
  const meanKl = Number(/Mean\s+KLD:\s+([\d.]+)/i.exec(text)?.[1] ?? Number.NaN);
  const sameTop = Number(/Same top p:\s+([\d.]+)/i.exec(text)?.[1] ?? Number.NaN);
  return { meanKl, sameTop };
}

// ── speed ───────────────────────────────────────────────────────────────────
async function health(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) return true;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  return false;
}

async function complete(prompt, maxTokens = MAX_TOKENS) {
  const t0 = Date.now();
  const res = await fetch(`http://127.0.0.1:${PORT}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: prompt }],
      max_tokens: maxTokens,
      temperature: 0.6,
      top_p: 0.95,
      stream: false,
      // The app's chats run with thinking capped; a bench of thinking tokens
      // is a bench of the same thing, so it is left to the template.
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json();
  const t = body.timings ?? {};
  const n = t.predicted_n ?? body.usage?.completion_tokens ?? 0;
  const wallS = (Date.now() - t0) / 1000;
  return {
    n,
    tps: t.predicted_per_second ?? 0,
    // What a person sees when paced: tokens over the wall clock.
    wallTps: wallS > 0 ? n / wallS : 0,
    draftAccept: t.draft_n > 0 ? t.draft_n_accepted / t.draft_n : null,
  };
}

/** The app's low-power pacer, here: run for duty × 250 ms, stop for the rest. */
function pace(pid, duty) {
  if (duty >= 1) return () => {};
  let stopped = false;
  let alive = true;
  const tick = async () => {
    while (alive) {
      try {
        process.kill(pid, 'SIGCONT');
        stopped = false;
      } catch {
        return;
      }
      await sleep(250 * duty);
      if (!alive) break;
      try {
        process.kill(pid, 'SIGSTOP');
        stopped = true;
      } catch {
        return;
      }
      await sleep(250 * (1 - duty));
    }
  };
  void tick();
  return () => {
    alive = false;
    if (stopped) {
      try {
        process.kill(pid, 'SIGCONT');
      } catch {
        /* gone */
      }
    }
  };
}

async function runConfig(file, spec, extra = []) {
  const args = [
    '-m',
    file,
    '--port',
    String(PORT),
    '-c',
    String(CTX),
    '--parallel',
    '1',
    '-ngl',
    '99',
    '--jinja',
    ...extra,
  ];
  if (spec !== 'none') {
    args.push('--spec-type', spec);
    if (spec.startsWith('draft-')) {
      if (!DRAFT || !existsSync(DRAFT)) return { skipped: 'no DRAFT file' };
      args.push('--model-draft', DRAFT, '-ngld', '99');
      if (spec === 'draft-dspark') args.push('--spec-draft-n-max', '7');
    }
  }
  const child = spawn(SERVER, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  child.stderr.on('data', (d) => {
    err = (err + String(d)).slice(-6000);
  });
  try {
    if (!(await health(180_000)))
      return { skipped: `never healthy: ${err.split('\n').slice(-3).join(' ')}` };
    await complete('Say hi.', 16); // warm-up
    const rows = {};
    for (const duty of PACE) {
      const stop = pace(child.pid, duty);
      const runs = [];
      try {
        for (const p of PROMPTS) runs.push(await complete(p));
      } finally {
        stop();
      }
      const mean = (k) => runs.reduce((s, r) => s + (r[k] ?? 0), 0) / runs.length;
      const acc = runs.map((r) => r.draftAccept).filter((a) => a !== null);
      rows[duty] = {
        tps: mean('tps'),
        wallTps: mean('wallTps'),
        accept: acc.length > 0 ? acc.reduce((s, a) => s + a, 0) / acc.length : null,
        tokens: runs.map((r) => r.n),
      };
    }
    return { rows };
  } catch (e) {
    return {
      skipped: `${e instanceof Error ? e.message : e} | ${err.split('\n').slice(-3).join(' ')}`,
    };
  } finally {
    try {
      process.kill(child.pid, 'SIGCONT');
    } catch {
      /* gone */
    }
    child.kill('SIGTERM');
    await sleep(1500);
    child.kill('SIGKILL');
    await sleep(500);
  }
}

// ── the run ─────────────────────────────────────────────────────────────────
const results = [];
console.log(
  `speed-matrix: ${NAME} on ${path.basename(BIN)} · quants ${QUANTS.join(',')} · specs ${SPECS.join(',')} · pace ${PACE.join(',')}`,
);
for (const q of QUANTS) {
  const file = await quantFile(q);
  let quality = { meanKl: Number.NaN, sameTop: Number.NaN };
  try {
    if (!NO_KL) quality = await klOf(file);
  } catch (e) {
    console.log(`  KL for ${q} failed: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
  }
  for (const variant of VARIANTS)
    for (const spec0 of SPECS) {
      const spec = variant.label === '' ? spec0 : `${spec0} ${variant.label}`;
      process.stdout.write(`  ${q.padEnd(7)} ${spec.padEnd(13)} … `);
      const r = await runConfig(file, spec0, variant.args);
      results.push({ quant: q, spec, gb: statSync(file).size / 1e9, ...quality, ...r });
      if (r.skipped) {
        console.log(`skipped (${r.skipped.slice(0, 160)})`);
        continue;
      }
      console.log(
        PACE.map(
          (d) => `${d === 1 ? 'full' : `pace ${d}`}: ${r.rows[d].wallTps.toFixed(1)} tok/s`,
        ).join(' · ') +
          (r.rows[1]?.accept != null
            ? ` · draft accept ${(r.rows[1].accept * 100).toFixed(0)}%`
            : ''),
      );
    }
}

writeFileSync(
  path.join(OUT, 'results.json'),
  JSON.stringify(
    { model: NAME, server: path.basename(BIN), at: new Date().toISOString(), results },
    null,
    1,
  ),
);
console.log(
  `\n| quant | GB | KL vs Q8 | same top | spec | ${PACE.map((d) => (d === 1 ? 'full tok/s' : `pace ${d} tok/s`)).join(' | ')} | accept |`,
);
console.log(`|---|---|---|---|---|${PACE.map(() => '---').join('|')}|---|`);
for (const r of results) {
  if (r.skipped) continue;
  console.log(
    `| ${r.quant} | ${r.gb.toFixed(2)} | ${Number.isFinite(r.meanKl) ? r.meanKl.toFixed(4) : '–'} | ${Number.isFinite(r.sameTop) ? `${r.sameTop.toFixed(1)}%` : '–'} | ${r.spec} | ${PACE.map((d) => r.rows[d].wallTps.toFixed(1)).join(' | ')} | ${r.rows[1]?.accept != null ? `${(r.rows[1].accept * 100).toFixed(0)}%` : '–'} |`,
  );
}
console.log(`\nresults: ${path.join(OUT, 'results.json')}`);
