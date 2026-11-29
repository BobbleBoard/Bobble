/**
 * Diagnostic: what do the memory guard's numbers say while the app's chat model
 * comes up, and where does the model's memory actually sit?
 *
 * The open question (2026-11-29): right after SenseNova-Loop 9B's weights were
 * brought in, the guardian read 82% free — which a resident 9B cannot leave on a
 * 24 GB Mac — and admitted a 3D job that the guard then had to pause. The
 * guardian's `memoryFree` is `kern.memorystatus_level`; the same reading also
 * carries `memoryAvailable` (total less app + wired + compressed, packages/
 * inference/src/pressure.ts). This samples both, once a second, with the vm_stat
 * page classes and the chat server's own footprint, through: launch → the boot
 * preload → weights in → idle → one ~3k-token prompt → idle.
 *
 * A model run, so headed, under the heavy lock:
 *   node scripts/with-lock.mjs heavy -- node apps/desktop/tests/e2e/_chat-memory-readings.mjs
 * Writes <shotDir>/readings.jsonl and prints a table.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { totalmem } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const TOTAL = totalmem();
const sh = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', timeout: 5000 });
  } catch {
    return '';
  }
};
const pages = (out, label) => {
  const m = new RegExp(`^${label}:\\s+(\\d+)`, 'm').exec(out);
  return m === null ? undefined : Number.parseInt(m[1], 10);
};
/** The guardian's three numbers (pressure.ts, copied exactly) + the page classes in GB. */
function reading() {
  const level = Number.parseInt(sh('sysctl', ['-n', 'kern.memorystatus_level']).trim(), 10);
  const vm = sh('vm_stat', []);
  const size = Number.parseInt(/page size of (\d+) bytes/.exec(vm)?.[1] ?? '16384', 10);
  const gb = (n) => (n === undefined ? undefined : Math.round(((n * size) / 1024 ** 3) * 10) / 10);
  const anon = pages(vm, 'Anonymous pages');
  const purgeable = pages(vm, 'Pages purgeable') ?? 0;
  const wired = pages(vm, 'Pages wired down');
  const compressed = pages(vm, 'Pages occupied by compressor') ?? 0;
  const used = anon - purgeable + wired + compressed;
  const freeNow = (pages(vm, 'Pages free') + (pages(vm, 'Pages speculative') ?? 0)) * size;
  return {
    memoryFree: level / 100,
    memoryAvailable: Math.round((1 - (used * size) / TOTAL) * 1000) / 1000,
    memoryFreeNow: Math.round((freeNow / TOTAL) * 1000) / 1000,
    gb: {
      anon: gb(anon),
      fileBacked: gb(pages(vm, 'File-backed pages')),
      wired: gb(wired),
      compressed: gb(compressed),
      purgeable: gb(purgeable),
    },
  };
}
/** The chat server's own physical footprint (`footprint` reports what Activity Monitor does). */
function serverFootprint() {
  const pid = sh('pgrep', ['-f', 'mlx_lm.server|mlx_lm server|rapid-mlx|llama-server|kapitsa'])
    .trim()
    .split('\n')
    .filter(Boolean)
    .at(-1);
  if (pid === undefined) return null;
  const out = sh('footprint', ['-p', pid]);
  const m =
    /Footprint:\s*([\d.]+)\s*([KMG]B)/i.exec(out) ??
    /phys_footprint:\s*([\d.]+)\s*([KMG]B)/i.exec(out);
  if (m === null) return { pid, footprintGB: null };
  const scale = { KB: 1 / 1024 ** 2, MB: 1 / 1024, GB: 1 }[m[2].toUpperCase()] ?? 1;
  return { pid, footprintGB: Math.round(Number.parseFloat(m[1]) * scale * 10) / 10 };
}

const rows = [];
const t0 = Date.now();
let phaseNote = 'before launch';
const sample = (chat) => {
  const r = {
    t: Math.round((Date.now() - t0) / 1000),
    note: phaseNote,
    chat,
    ...reading(),
    server: serverFootprint(),
  };
  rows.push(r);
  console.log(
    `${String(r.t).padStart(4)}s ${r.note.padEnd(22)} ${String(chat ?? '').padEnd(9)} level ${(r.memoryFree * 100).toFixed(0)}%  available ${(r.memoryAvailable * 100).toFixed(0)}%  freeNow ${(r.memoryFreeNow * 100).toFixed(0)}%  anon ${r.gb.anon} file ${r.gb.fileBacked} wired ${r.gb.wired} compr ${r.gb.compressed} GB  server ${r.server?.footprintGB ?? '-'} GB`,
  );
};
sample(null);

const home = probeHome('chat-memory-readings', { stable: true });
const { page, finish, shotDir } = await launchApp('chat-memory-readings', {
  env: { HOME: home },
  realCache: true,
  args: ['--', '--piE2E=1'],
  timeout: 60_000,
  waitFor: 'body',
});
const status = () =>
  page.evaluate(() => window.piDesktop.invoke('llm:get-status', undefined)).catch(() => null);
phaseNote = 'app up, preload';
let st = null;
const until = async (pred, capMs) => {
  const end = Date.now() + capMs;
  while (Date.now() < end) {
    st = await status();
    sample(st?.phase ?? null);
    if (pred(st)) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
};
await until((s) => s?.phase === 'ready' && s?.parked === undefined, 240_000);
const dumpFootprint = (name) => {
  const pid = serverFootprint()?.pid;
  if (pid !== undefined) writeFileSync(path.join(shotDir, name), sh('footprint', ['-p', pid]));
};
phaseNote = 'ready, idle';
dumpFootprint('footprint-ready.txt');
await until(() => false, 30_000);

// A real request: ~3k tokens of prompt, a few out — what a first chat turn does.
phaseNote = 'prompt (3k tokens)';
const base = st?.baseUrl;
const served = st?.servedModelId ?? st?.model?.id;
if (typeof base === 'string') {
  const filler = 'The quick brown fox jumps over the lazy dog near the riverbank. '.repeat(240);
  const req = fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: served,
      messages: [{ role: 'user', content: `${filler}\nSummarise that in one line.` }],
      max_tokens: 24,
      stream: false,
    }),
  })
    .then((r) => r.text())
    .catch((e) => `error ${e}`);
  let done = false;
  void req.then(() => {
    done = true;
  });
  await until(() => done, 180_000);
}
phaseNote = 'after prompt, idle';
dumpFootprint('footprint-after-prompt.txt');
await until(() => false, 20_000);

writeFileSync(path.join(shotDir, 'readings.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n'));
console.log(`readings: ${path.join(shotDir, 'readings.jsonl')}`);
await finish();
