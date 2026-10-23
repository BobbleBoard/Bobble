#!/usr/bin/env node
/**
 * THE MACHINE COMES FIRST, EVEN WHEN NOBODY IS WATCHING.
 *
 * A watchdog for unattended test runs: long harness probes, model servers,
 * Blender, image generations, downloads. The app has its own memory guard, but
 * a probe can run things the app does not own (Blender, a download, a second
 * engine), and a kernel-level hang or a disk filled to the last byte cannot be
 * recovered from with nobody at the Mac. The user (2026-10-13): "keep a strict
 * oom guard that shuts things as soon as potential major crashes occur, because
 * if a crash occurs you won't be able to recover. this would apply at all
 * times."
 *
 * Every SAMPLE_MS it reads macOS's own pressure level, the free-memory
 * percentage, swap and the data volume's free space, and:
 *   - memory: on the system's CRITICAL pressure for CRITICAL_HOLD_MS, or free
 *     memory at or under FREE_FLOOR_PCT with swap nearly exhausted, or swap
 *     past SWAP_CEILING_GB, it ends the TEST workloads — model servers first
 *     (they free the most, at once), then Blender opened by a probe, generation
 *     workers, the dev Electron app and the probe scripts;
 *   - disk: under DISK_FLOOR_GB free, it ends downloads, then the same set.
 * It never touches the person's own apps (browsers, the Claude apps, an
 * installed Bobble) — nor anything they started, by parent chain. Every reading that crosses a line, and every kill, goes
 * to LOG (one line each).
 *
 *   node scripts/oom-watchdog.mjs            (runs until killed)
 *   LOG=<file>  SAMPLE_MS=2000  FREE_FLOOR_PCT=5  SWAP_CEILING_GB=12  DISK_FLOOR_GB=2.5
 */
import { execFile } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const LOG = process.env.LOG ?? 'oom-watchdog.log';
const SAMPLE_MS = Number(process.env.SAMPLE_MS ?? 2000);
const FREE_FLOOR_PCT = Number(process.env.FREE_FLOOR_PCT ?? 5);
const SWAP_FREE_FLOOR_MB = Number(process.env.SWAP_FREE_FLOOR_MB ?? 400);
const SWAP_CEILING_GB = Number(process.env.SWAP_CEILING_GB ?? 12);
const CRITICAL_HOLD_MS = Number(process.env.CRITICAL_HOLD_MS ?? 4000);
const DISK_FLOOR_GB = Number(process.env.DISK_FLOOR_GB ?? 2.5);
const VOLUME = process.env.VOLUME ?? '/System/Volumes/Data';

const stamp = () => new Date().toISOString();
const say = (line) => {
  try {
    appendFileSync(LOG, `${stamp()} ${line}\n`);
  } catch {
    /* a log that cannot be written never stops the guard */
  }
};

async function sh(cmd, args) {
  try {
    const { stdout } = await run(cmd, args, { timeout: 5000 });
    return stdout;
  } catch {
    return '';
  }
}

async function reading() {
  const [level, free, swap, df] = await Promise.all([
    sh('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']),
    sh('memory_pressure', []),
    sh('sysctl', ['-n', 'vm.swapusage']),
    sh('df', ['-k', VOLUME]),
  ]);
  const mb = (re) => {
    const m = re.exec(swap);
    if (m === null) return Number.NaN;
    const n = Number(m[1]);
    return m[2] === 'G' ? n * 1024 : n;
  };
  const dfLine = df.trim().split('\n').at(-1)?.split(/\s+/) ?? [];
  return {
    level: Number(level.trim()), // 1 normal, 2 warning, 4 critical
    freePct: Number(/free percentage:\s*(\d+)%/.exec(free)?.[1] ?? Number.NaN),
    swapUsedMb: mb(/used = ([\d.]+)([MG])/),
    swapFreeMb: mb(/free = ([\d.]+)([MG])/),
    diskFreeGb: Number(dfLine[3] ?? Number.NaN) / 1024 / 1024,
  };
}

/** The test workloads, in the order they are ended. Patterns match full command lines. */
const MEMORY_TARGETS = [
  ['model servers', /llama-server|rapid-mlx|dflash|mlx_lm\.server|mlx-dspark|vllm-mlx|omlx/],
  ['Blender opened by a probe', /Blender.*(pd-home-|blender-flip|scene\.blend)/],
  ['generation workers', /\.cache\/bobble\/.*python|gen-worker|mflux|ComfyUI\/main\.py/],
  ['the dev app', /OSS-harness\/node_modules\/\.pnpm\/electron@[^/]+\/node_modules\/electron\/dist/],
  ['probe scripts', /tests\/e2e\/[\w-]+\.mjs/],
];
const DOWNLOAD_TARGETS = [
  ['downloads', /curl .*(huggingface|hf\.co)|hf_transfer|huggingface-cli|hf download/],
];

/**
 * An installed app's own processes, children included. The patterns above
 * match a COMMAND, and the person's installed Bobble runs the very same
 * llama-server binary from the same cache as a probe does. MEASURED
 * 2026-10-22: a swap kill took the installed Bobble's model server along with
 * the probe's, the moment the person opened it.
 *
 * So a process is theirs when the nearest installed app above it is NOT the
 * one this watchdog runs under. Every test workload descends from the app the
 * watchdog was started from (the terminal or agent host); the person's Bobble
 * descends from Bobble.
 */
const INSTALLED_APP = /^\/Applications\/[^/]+\.app\//;
const appOf = (cmd) => /^\/Applications\/[^/]+\.app/.exec(cmd)?.[0] ?? null;

async function pidsMatching(re) {
  const out = await sh('ps', ['-axo', 'pid=,ppid=,command=']);
  const mine = process.pid;
  const procs = out
    .split('\n')
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
    .filter((m) => m !== null)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] }));
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const nearestApp = (p) => {
    for (let q = p, hops = 0; q !== undefined && q.pid > 1 && hops < 64; hops++) {
      if (INSTALLED_APP.test(q.cmd)) return appOf(q.cmd);
      q = byPid.get(q.ppid);
    }
    return null;
  };
  const host = nearestApp(byPid.get(mine));
  const theirs = (p) => {
    const app = nearestApp(p);
    return app !== null && app !== host;
  };
  return procs.filter(
    (p) => p.pid !== mine && re.test(p.cmd) && !/oom-watchdog/.test(p.cmd) && !theirs(p),
  );
}

async function end(targets, why) {
  let ended = 0;
  for (const [label, re] of targets) {
    const procs = await pidsMatching(re);
    if (procs.length === 0) continue;
    for (const p of procs) {
      try {
        process.kill(p.pid, 'SIGKILL');
        ended += 1;
      } catch {
        /* already gone */
      }
    }
    say(`KILL ${label} (${procs.map((p) => p.pid).join(',')}): ${why}`);
  }
  if (ended === 0) say(`NOTHING TO END: ${why}`);
  return ended;
}

let criticalSince = null;
let lastNote = '';
let cooldownUntil = 0;
say(
  `START floors: free ${FREE_FLOOR_PCT}% + swap free ${SWAP_FREE_FLOOR_MB} MB, swap ceiling ${SWAP_CEILING_GB} GB, critical hold ${CRITICAL_HOLD_MS} ms, disk ${DISK_FLOOR_GB} GB`,
);

for (;;) {
  const r = await reading();
  const now = Date.now();
  const desc = `level ${r.level}, free ${r.freePct}%, swap ${Math.round(r.swapUsedMb)} MB used / ${Math.round(r.swapFreeMb)} MB free, disk ${r.diskFreeGb.toFixed(1)} GB`;
  if (r.level >= 4) criticalSince ??= now;
  else criticalSince = null;

  let why = null;
  if (criticalSince !== null && now - criticalSince >= CRITICAL_HOLD_MS) {
    why = `macOS says memory pressure is CRITICAL (${desc})`;
  } else if (r.freePct <= FREE_FLOOR_PCT && r.swapFreeMb < SWAP_FREE_FLOOR_MB) {
    why = `memory nearly gone and swap nearly exhausted (${desc})`;
  } else if (r.swapUsedMb > SWAP_CEILING_GB * 1024) {
    why = `swap past ${SWAP_CEILING_GB} GB (${desc})`;
  }
  if (why !== null && now >= cooldownUntil) {
    await end(MEMORY_TARGETS, why);
    cooldownUntil = now + 10_000;
    criticalSince = null;
  }
  if (r.diskFreeGb < DISK_FLOOR_GB && now >= cooldownUntil) {
    const dwhy = `disk nearly full (${desc})`;
    if ((await end(DOWNLOAD_TARGETS, dwhy)) === 0) await end(MEMORY_TARGETS, dwhy);
    cooldownUntil = now + 10_000;
  }
  // A line whenever the state changes band, so the log tells the story.
  const note =
    r.level >= 4 ? 'critical' : r.level >= 2 ? 'warning' : r.freePct <= 10 ? 'low' : 'normal';
  if (note !== lastNote) {
    say(`STATE ${note}: ${desc}`);
    lastNote = note;
  }
  await new Promise((resolve) => setTimeout(resolve, SAMPLE_MS));
}
