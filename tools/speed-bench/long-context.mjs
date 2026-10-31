#!/usr/bin/env node
/**
 * LONG CONTEXT — how a GGUF runs once the window is actually full. The user
 * (2026-10-27), on LFM3 and Spark 1.7B: "these all claim very usable speeds and
 * context … ~100+ tps at ~100k+ context on this machine". speed-matrix.mjs times
 * short prompts, which says nothing about a window with 100k tokens in it.
 *
 * One llama-server with a big window. For each prompt size it reports the
 * prefill rate, the time to first token, and decode tok/s over a fixed number of
 * tokens, then a one-line follow-up to the same prompt (what the saved prefix is
 * worth), with the server's resident memory after each. Prompts are real text
 * cut to the exact token count with the server's own /tokenize. Prints a row per
 * size and appends them to OUT. Its own port; touches nothing else.
 *
 *   GGUF=<file> SERVER=<llama-server> LABEL=lfm3-1.7b-q4 \
 *   CTX=131072 SIZES=1000,30000,100000 DECODE=256 OUT=<results.jsonl> \
 *   node tools/speed-bench/long-context.mjs
 *
 *   ARGS="--extra server args"   e.g. a drafter or a chat template
 *   TEXT=<file[,file]>           the text (default: this repo's largest docs)
 */
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const expand = (p) => (p?.startsWith('~') ? path.join(homedir(), p.slice(1)) : p);

const GGUF = expand(process.env.GGUF);
const SERVER = expand(process.env.SERVER);
if (!GGUF || !existsSync(GGUF) || !SERVER || !existsSync(SERVER)) {
  console.error('long-context: set GGUF and SERVER to files that exist (see the header).');
  process.exit(2);
}
const LABEL = process.env.LABEL ?? path.basename(GGUF, '.gguf');
const CTX = Number(process.env.CTX ?? 131072);
const SIZES = (process.env.SIZES ?? '1000,30000,100000').split(',').map(Number);
const DECODE = Number(process.env.DECODE ?? 256);
const PORT = Number(process.env.PORT ?? 18471);
const OUT = expand(process.env.OUT);
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const TEXT = (process.env.TEXT?.split(',') ?? ['STATUS.md', 'ROADMAP-LATEST.md', 'STATUS.md'])
  .map((f) => readFileSync(path.resolve(root, expand(f)), 'utf8'))
  .join('\n\n');
const base = `http://127.0.0.1:${PORT}`;

const args = [
  '-m',
  GGUF,
  '--host',
  '127.0.0.1',
  '--port',
  String(PORT),
  '-c',
  String(CTX),
  '-ngl',
  '99',
  '--parallel',
  '1',
  ...(process.env.ARGS?.split(/\s+/).filter(Boolean) ?? []),
];
const t0 = Date.now();
const child = spawn(SERVER, args, { stdio: ['ignore', 'ignore', 'pipe'] });
let err = '';
child.stderr.on('data', (d) => {
  err = (err + d).slice(-4000);
});
const rssGb = async () => {
  const { stdout } = await exec('/bin/ps', ['-o', 'rss=', '-p', String(child.pid)]);
  return Math.round((Number(stdout.trim()) / 1048576) * 100) / 100;
};
/** Metal memory is not all in RSS: the footprint tool sees what the GPU holds. */
const footprintGb = async () => {
  try {
    const { stdout } = await exec('/usr/bin/footprint', ['-p', String(child.pid)], { timeout: 8000 });
    const m = stdout.match(/phys_footprint:\s*([\d.]+)\s*([KMG])/i) ?? stdout.match(/Footprint:\s*([\d.]+)\s*([KMG])/i);
    if (m === null) return null;
    const k = { K: 1 / 1048576, M: 1 / 1024, G: 1 }[m[2].toUpperCase()];
    return Math.round(Number(m[1]) * k * 100) / 100;
  } catch {
    return null;
  }
};
const post = async (p, body) => {
  const r = await fetch(`${base}${p}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${p} ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
};
const complete = (prompt) =>
  post('/completion', {
    prompt,
    n_predict: DECODE,
    ignore_eos: true,
    temperature: 0.7,
    cache_prompt: true,
  });

try {
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited: ${err.slice(-600)}`);
    const ok = await fetch(`${base}/health`)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) break;
    await sleep(250);
  }
  const loadS = Math.round((Date.now() - t0) / 100) / 10;
  const all = (await post('/tokenize', { content: TEXT })).tokens;
  console.log(`${LABEL}: loaded in ${loadS}s, ctx ${CTX}, ${all.length} tokens of text, footprint ${await footprintGb()} GB`);
  for (const size of SIZES) {
    if (size + DECODE + 64 > CTX) continue;
    if (size > all.length) {
      console.log(`  ${size}: only ${all.length} tokens of text, skipped`);
      continue;
    }
    const prompt = all.slice(0, size);
    const a = await complete(prompt);
    const memA = await footprintGb();
    const tail = (await post('/tokenize', { content: '\n\nSo, in one line:' })).tokens;
    const b = await complete([...prompt, ...tail]);
    const row = {
      label: LABEL,
      ctx: CTX,
      size,
      prefillTps: Math.round(a.timings.prompt_per_second),
      prefillS: Math.round(a.timings.prompt_ms / 100) / 10,
      decodeTps: Math.round(a.timings.predicted_per_second * 10) / 10,
      followPromptN: b.timings.prompt_n,
      followTtftMs: Math.round(b.timings.prompt_ms),
      followDecodeTps: Math.round(b.timings.predicted_per_second * 10) / 10,
      rssGb: await rssGb(),
      footprintGb: memA,
      loadS,
    };
    console.log(
      `  ${String(size).padStart(6)} tok: prefill ${row.prefillTps} t/s (${row.prefillS}s) · decode ${row.decodeTps} t/s · follow-up ${row.followTtftMs} ms, ${row.followDecodeTps} t/s · footprint ${row.footprintGb} GB`,
    );
    if (OUT) appendFileSync(OUT, `${JSON.stringify(row)}\n`);
  }
} catch (e) {
  console.error(`${LABEL} FAILED: ${e instanceof Error ? e.message : e}`);
  if (OUT) appendFileSync(OUT, `${JSON.stringify({ label: LABEL, ctx: CTX, failed: String(e), err: err.slice(-400) })}\n`);
  process.exitCode = 1;
} finally {
  // The server itself, and wait: never leave one to abort in Metal teardown.
  child.kill('SIGTERM');
  await Promise.race([new Promise((r) => child.once('exit', r)), sleep(5000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
}
