#!/usr/bin/env node
/**
 * THE PERSON'S MAC NEVER FREEZES FOR OUR WORK.
 *
 * The user (2026-11-25): "significant system wide lag occured, including cursor
 * freezes, run a strict freeze guard w/ this session from now on along monitor all
 * processes specifically your own and subagent / teammate run ones". MEASURED that
 * day: two headed test apps, the local 27B and image editing together swapped the Mac
 * at 47–56k pages/s with 6–9% of memory free; a test app's GPU process died, and
 * oom-watchdog.mjs never acted — it waits for macOS's CRITICAL level or swap nearly
 * exhausted, and neither came.
 *
 * This acts at the first sign, every second, on the agents' own workloads only (the
 * test apps, model servers they started, generation workers, builds, probe scripts —
 * whatever descends from the agent host, never an installed app of the person's):
 *
 *   PAUSE (SIGSTOP)  swapping over SWAP_PAUSE pages/s for 3 s, free memory under
 *                    FREE_PAUSE %, macOS pressure WARNING for 5 s, this guard's own
 *                    1 s tick arriving over LAG_MS late (the whole Mac stalled), or the
 *                    GPU pinned at 98%+ for 20 s while any of those is close.
 *   RESUME (SIGCONT) when free memory is over FREE_RESUME %, swapping under 300
 *                    pages/s and no stall, for 10 s.
 *   KILL             swapping over SWAP_KILL pages/s for 3 s, free under FREE_KILL %,
 *                    pressure CRITICAL for 2 s. Paused for PAUSE_MAX_S without the
 *                    Mac recovering and nothing worse: only the newest workloads (see
 *                    killNewest); the rest resume and are judged again.
 *
 * Every sample is kept as a line every 10 s, every action at once:
 *   node scripts/freeze-guard.mjs   (LOG=… to choose the file)
 */
import { execFile } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { promisify } from 'node:util';
import {
  descendantsOf,
  hostApp,
  killPlan,
  parseProcs,
  TARGETS,
  workloadsIn,
} from './freeze-guard-procs.mjs';

const run = promisify(execFile);
const LOG = process.env.LOG ?? 'freeze-guard.log';
const SWAP_PAUSE = Number(process.env.SWAP_PAUSE ?? 2500);
const SWAP_KILL = Number(process.env.SWAP_KILL ?? 12000);
const FREE_PAUSE = Number(process.env.FREE_PAUSE ?? 15);
/** Above this much free memory, swapping is recovery and stops nothing. */
const SWAP_FREE_MAX = Number(process.env.SWAP_FREE_MAX ?? 60);
const FREE_RESUME = Number(process.env.FREE_RESUME ?? 25);
const FREE_KILL = Number(process.env.FREE_KILL ?? 8);
const LAG_MS = Number(process.env.LAG_MS ?? 900);
const PAUSE_MAX_S = Number(process.env.PAUSE_MAX_S ?? 90);
/** Memory pressure WARNING pauses only under this much free memory (or with swapping or a stall). */
const WARN_FREE_MAX = Number(process.env.WARN_FREE_MAX ?? 30);
const TICK_MS = 1000;

const say = (line) => {
  const text = `${new Date().toISOString()} ${line}`;
  try {
    appendFileSync(LOG, `${text}\n`);
  } catch {
    /* a log must not stop the guard */
  }
};

async function sh(cmd, args) {
  try {
    const { stdout } = await run(cmd, args, { timeout: 3000, maxBuffer: 8 << 20 });
    return stdout;
  } catch {
    return '';
  }
}

/** The agents' workloads, which processes may be touched, and what a kill takes:
    freeze-guard-procs.mjs (pure, unit-tested). */
async function snapshot() {
  const procs = parseProcs(await sh('ps', ['-axo', 'pid=,ppid=,command=']));
  return { procs, opts: { selfPid: process.pid, host: hostApp(procs, process.pid) } };
}

/** Processes matching `re` that descend from the agent host, never from another app. */
async function workloads(re) {
  const { procs, opts } = await snapshot();
  return workloadsIn(procs, re, opts);
}

async function reading(prev) {
  const [vm, sys, gpu] = await Promise.all([
    sh('vm_stat', []),
    sh('sysctl', ['-n', 'kern.memorystatus_level', 'kern.memorystatus_vm_pressure_level']),
    sh('ioreg', ['-r', '-d', '1', '-c', 'IOAccelerator']),
  ]);
  const n = (label) => Number(new RegExp(`${label}:\\s+(\\d+)`).exec(vm)?.[1] ?? Number.NaN);
  const [freePct, level] = sys.trim().split(/\s+/).map(Number);
  const now = Date.now();
  const swap = n('Swapins') + n('Swapouts');
  const swapOut = n('Swapouts');
  const secs = prev === null ? 1 : Math.max(0.2, (now - prev.at) / 1000);
  return {
    at: now,
    swap,
    swapOut,
    swapRate: prev === null ? 0 : Math.max(0, Math.round((swap - prev.swap) / secs)),
    /* Pages pushed OUT: the Mac short of memory. Pages coming back IN are recovery, and
       a RESUME makes a burst of them. MEASURED 2026-11-27 06:43: free 50%, the render
       workers just resumed, 23,289 pages/s of swap (nearly all in) for 3 s, and the
       kill rule ended a 69-minute reconstruction run that was nowhere near a freeze. */
    swapOutRate: prev === null ? 0 : Math.max(0, Math.round((swapOut - prev.swapOut) / secs)),
    freePct: freePct ?? Number.NaN,
    level: level ?? 1, // 1 normal, 2 warning, 4 critical
    gpu: Number(/"Device Utilization %"=(\d+)/.exec(gpu)?.[1] ?? Number.NaN),
  };
}

const paused = new Map(); // pid -> label
let pausedAt = null;

/* What a PAUSE leaves running: the test app and its driver. MEASURED 2026-11-28 (b11-l):
   the guard paused and resumed a film run's app every 11-13 s for minutes under memory
   pressure from its render workers; at 19:47:57 the page closed while the app's main
   process sat in state T, and the run was lost 71 minutes in. Stopping the app relieves
   nothing (its memory is not what grows; the workers and model servers are, and they are
   still paused), and a stopped Electron app or probe loses its page. A KILL still takes
   them. */
const NEVER_PAUSED = new Set(['test apps', 'probe scripts']);

async function stopAll(why) {
  const hit = [];
  for (const [label, re] of TARGETS) {
    if (NEVER_PAUSED.has(label)) continue;
    for (const p of await workloads(re)) {
      if (paused.has(p.pid)) continue;
      try {
        process.kill(p.pid, 'SIGSTOP');
        paused.set(p.pid, label);
        hit.push(`${label}:${p.pid}`);
      } catch {
        /* gone */
      }
    }
  }
  if (hit.length > 0) {
    pausedAt ??= Date.now();
    say(`PAUSE ${hit.join(' ')} — ${why}`);
  } else if (paused.size === 0) {
    say(`PAUSE nothing of ours running — ${why}`);
  }
}

function resumeAll(why) {
  if (paused.size === 0) return;
  const back = [];
  for (const [pid, label] of paused) {
    try {
      process.kill(pid, 'SIGCONT');
      back.push(`${label}:${pid}`);
    } catch {
      /* gone */
    }
  }
  paused.clear();
  pausedAt = null;
  say(`RESUME ${back.join(' ')} — ${why}`);
}

/* A guard that goes away never leaves anything stopped. MEASURED 2026-11-28 02:18: the
   guard restarted (SIGTERM) while it held a film run's app and its render workers paused,
   and they stayed frozen in state T until resumed by hand; the new guard knew nothing of
   them. */
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    say(`STOP ${sig}`);
    resumeAll(`the guard is stopping (${sig})`);
    process.exit(0);
  });
}
/* A HANG-UP DOES NOT STOP THE GUARD. MEASURED 2026-11-28 16:01 PST: the guard, started
   with nohup, went silent the moment the lid opened after a clamshell sleep and stayed
   down for nine hours with nothing in its log. A handler for SIGHUP replaces nohup's
   "ignore", so the hang-up of the shell that started it ended it; and with nothing
   paused, its stop wrote no line. It is logged and ignored now, and every stop says so. */
process.on('SIGHUP', () => say('SIGHUP ignored (the guard keeps running)'));
process.on('exit', (code) => say(`EXIT code ${code}`));
process.on('uncaughtException', (e) => {
  say(`FAILED ${e?.stack ?? e}`);
  resumeAll(`the guard failed (${e?.message ?? e})`);
  process.exit(1);
});

/**
 * End `pids` together: all stopped first, so none can start another (a supervisor
 * relaunching its model server between two kills), then all killed.
 */
function endTogether(pids) {
  const gone = new Set();
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGSTOP');
    } catch {
      gone.add(pid);
    }
  }
  for (const pid of pids) {
    if (gone.has(pid)) continue;
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      gone.add(pid);
    }
  }
  return gone;
}

/* A KILL TAKES EVERYTHING UNDER WHAT IT ENDS (freeze-guard-procs.mjs, killPlan): one
   snapshot, the workloads and every process below them, so a probe's app (from any
   checkout) and the model server its supervisor started go with the probe. */
async function killAll(why) {
  const { procs, opts } = await snapshot();
  const { plan, under } = killPlan(procs, opts);
  const gone = endTogether(plan.map((x) => x.pid));
  const hit = plan.filter((x) => x.label !== 'under' && !gone.has(x.pid));
  const below = plan.filter((x) => x.label === 'under' && !gone.has(x.pid)).length;
  paused.clear();
  pausedAt = null;
  const named = hit.map((x) => `${x.label}:${x.pid}`).join(' ');
  const rest = under > 0 ? ` and ${below} under them` : '';
  say(`KILL ${hit.length > 0 || below > 0 ? `${named}${rest}` : 'nothing of ours'} — ${why}`);
}

/** `ps` etime (`[[dd-]hh:]mm:ss`) in seconds. */
export function etimeSeconds(t) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(t).trim());
  if (m === null) return Number.NaN;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

/**
 * PAUSED TOO LONG, WITH NOTHING WORSE: THE NEWEST GOES, NOT EVERYTHING.
 *
 * MEASURED 2026-11-26: a 14-minute headed film run was steady (paused and resumed once
 * at 21:20, fine on its own). Then another session's build and light/dark probe started
 * at 21:24, macOS held memory pressure at WARNING with 40% free, no swapping and 1 ms
 * stalls, and 90 s later every workload was killed, the run that had not caused it too.
 * When the pause limit is the only reason, the workloads started within a minute of the
 * newest are killed, the rest resume, and the Mac is judged again: if it still has not
 * recovered after another limit, the next newest go. Swapping, free memory under
 * FREE_KILL and CRITICAL still kill everything at once.
 */
async function killNewest(why) {
  const pids = [...paused.keys()];
  const ages = new Map();
  try {
    const out = await sh('ps', ['-o', 'pid=,etime=', '-p', pids.join(',')]);
    for (const line of out.split('\n')) {
      const m = /^\s*(\d+)\s+(\S+)/.exec(line);
      if (m !== null) ages.set(Number(m[1]), etimeSeconds(m[2]));
    }
  } catch {
    /* none readable: all of them are the newest */
  }
  const known = [...ages.values()].filter((a) => Number.isFinite(a));
  const youngest = known.length > 0 ? Math.min(...known) : 0;
  const newest = [];
  const kept = [];
  for (const [pid, label] of paused) {
    const age = ages.get(pid);
    if (age === undefined || !Number.isFinite(age) || age <= youngest + 60)
      newest.push({ pid, label });
    else kept.push({ pid, label });
  }
  // The newest go with everything under them (a worker's own children), stopped together.
  const { procs, opts } = await snapshot();
  const below = descendantsOf(
    procs,
    newest.map((x) => x.pid),
    opts,
  ).filter((p) => !paused.has(p.pid));
  const gone = endTogether([...newest.map((x) => x.pid), ...below.map((p) => p.pid)]);
  const back = [];
  for (const { pid, label } of kept) {
    try {
      process.kill(pid, 'SIGCONT');
      back.push(`${label}:${pid}`);
    } catch {
      /* gone */
    }
  }
  const hit = newest.filter((x) => !gone.has(x.pid)).map((x) => `${x.label}:${x.pid}`);
  const rest = below.filter((p) => !gone.has(p.pid)).length;
  paused.clear();
  pausedAt = null;
  say(
    `KILL newest ${hit.join(' ') || 'nothing'}${rest > 0 ? ` and ${rest} under them` : ''} (kept running: ${back.join(' ') || 'none'}) — ${why}`,
  );
}

say(
  `START pause: swap>${SWAP_PAUSE}/s 3s, free<${FREE_PAUSE}%, warning 5s, stall>${LAG_MS}ms · kill: swap>${SWAP_KILL}/s 3s, free<${FREE_KILL}%, critical 2s, paused>${PAUSE_MAX_S}s · resume: free>${FREE_RESUME}%, swap<300/s, 10s calm`,
);

let prev = null;
let lastTick = Date.now();
let swapHigh = 0;
let swapVeryHigh = 0;
let warnFor = 0;
let critFor = 0;
let gpuPinned = 0;
let calm = 0;
let lastLine = 0;
const stalls = [];
for (;;) {
  const tick = Date.now();
  const lag = tick - lastTick - TICK_MS;
  lastTick = tick;
  if (lag > LAG_MS) stalls.push(tick);
  while (stalls.length > 0 && tick - (stalls[0] ?? 0) > 10_000) stalls.shift();

  const r = await reading(prev);
  prev = r;
  /* Swap counts only while memory is short. With most of it free, swapping is the Mac
     paging things back IN after a job let go: recovery. MEASURED 2026-11-25: 6.8k pages/s
     at 80% free, right after a picture job ended, paused the test app for 12 s. */
  const short = r.freePct < SWAP_FREE_MAX;
  swapHigh = short && r.swapOutRate > SWAP_PAUSE ? swapHigh + 1 : 0;
  swapVeryHigh = short && r.swapOutRate > SWAP_KILL ? swapVeryHigh + 1 : 0;
  warnFor = r.level >= 2 ? warnFor + 1 : 0;
  critFor = r.level >= 4 ? critFor + 1 : 0;
  gpuPinned = r.gpu >= 98 ? gpuPinned + 1 : 0;
  const desc = `swap ${r.swapRate}/s (out ${r.swapOutRate}/s), free ${r.freePct}%, level ${r.level}, gpu ${r.gpu}%, stall ${Math.max(0, lag)}ms`;
  const close = r.swapOutRate > SWAP_PAUSE / 2 || r.freePct < FREE_PAUSE + 5 || stalls.length > 0;

  let kill = null;
  let newestOnly = false;
  if (swapVeryHigh >= 3) kill = `swapping out ${r.swapOutRate} pages/s`;
  else if (r.freePct < FREE_KILL) kill = `only ${r.freePct}% of memory free`;
  else if (critFor >= 2) kill = 'macOS memory pressure CRITICAL';
  else if (pausedAt !== null && Date.now() - pausedAt > PAUSE_MAX_S * 1000 && !(calm >= 10)) {
    kill = `paused ${PAUSE_MAX_S}s and the Mac has not recovered`;
    newestOnly = true;
  }

  let pause = null;
  if (swapHigh >= 3) pause = `swapping out ${r.swapOutRate} pages/s`;
  else if (r.freePct < FREE_PAUSE) pause = `only ${r.freePct}% of memory free`;
  /* WARNING alone is not lag. MEASURED 2026-11-26: macOS held WARNING at 43% free, no
     swapping and 1–2 ms stalls (the person's own apps and compressed memory, not our
     ~3 GB), so pausing ours cleared nothing and the pause limit killed a 49-minute run.
     The user's rule is "pause at the first lag": WARNING counts with a sign of strain. */ else if (
    warnFor >= 5 &&
    (r.freePct < WARN_FREE_MAX || r.swapOutRate > 300 || stalls.length > 0)
  )
    pause = 'macOS memory pressure WARNING';
  else if (stalls.length >= 2) pause = `the Mac stalled twice in 10 s (last ${lag} ms)`;
  else if (gpuPinned >= 20 && close) pause = `GPU at ${r.gpu}% for 20 s with memory tight`;

  if (kill !== null && newestOnly) await killNewest(`${kill} (${desc})`);
  else if (kill !== null) await killAll(`${kill} (${desc})`);
  else if (pause !== null) await stopAll(`${pause} (${desc})`);

  const isCalm =
    r.freePct > FREE_RESUME &&
    r.swapOutRate < 300 &&
    lag < LAG_MS &&
    /* Resuming under WARNING needs a margin over the line that paused. MEASURED
       2026-11-27 06:35-06:43: free hovering 28-37% paused and resumed a film's render
       18 times in 8 minutes, each resume paging the workers back in. */
    (r.level < 2 || r.freePct >= WARN_FREE_MAX + 5);
  calm = isCalm ? calm + 1 : 0;
  if (paused.size > 0 && calm >= 10) {
    resumeAll(`calm for 10 s (${desc})`);
    /* A resume starts the count afresh. MEASURED 2026-11-28 (D57, the UI session's
       freeze report): warnFor kept counting through the pause, so the guard paused again
       1-3 s after every resume and flapped every 11-13 s for minutes. */
    warnFor = 0;
    swapHigh = 0;
  }

  if (tick - lastLine >= 10_000) {
    say(`SAMPLE ${desc}${paused.size > 0 ? ` · paused ${paused.size}` : ''}`);
    lastLine = tick;
  }
  const spent = Date.now() - tick;
  await new Promise((resolve) => setTimeout(resolve, Math.max(50, TICK_MS - spent)));
}
