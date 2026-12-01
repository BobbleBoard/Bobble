/**
 * WHICH PROCESSES THE FREEZE GUARD MAY STOP OR END, AND WHAT A KILL TAKES WITH IT.
 *
 * Pure (a `ps` snapshot in, pids out), so the rules are unit-tested without processes;
 * freeze-guard.mjs reads `ps` and sends the signals.
 *
 * MEASURED 2026-12-01 01:27:59Z: the guard killed a probe script and its model server
 * at 2% free, and the probe's app lived on. It was a worktree's app
 * (`.claude/worktrees/<name>/node_modules/.pnpm/electron@…`), and "test apps" matched
 * only the main checkout's `OSS-harness/node_modules/…`, so no kill had ever taken one.
 * With its driver gone the app's supervisor started the model again: three more kills
 * in 13 s, the same again at 01:31:59, and the near-freezes of 11-30 (one of them ended
 * gen-queue's seam-split run). Two rules close it:
 *   - "test apps" matches the app under the main checkout, under any worktree, and the
 *     packaged build in apps/desktop/release;
 *   - a kill takes everything under each workload it ends (collected before the first
 *     signal, so a child reparented to launchd mid-kill is still on the list), whatever
 *     path it runs from: a probe's app, its helpers, the model server its supervisor
 *     started.
 */

const REPO = String.raw`OSS-harness\/(?:\.claude\/worktrees\/[^/]+\/)?`;

/** A test app: the dev Electron of the main checkout or a worktree, or the packaged build. */
export const TEST_APP = new RegExp(
  `${REPO}(?:node_modules\\/\\.pnpm\\/electron@[^/]+\\/node_modules\\/electron\\/dist|apps\\/desktop\\/release)\\/`,
);

/** The agents' workloads, in the order they are stopped and ended. */
export const TARGETS = [
  [
    'model servers',
    /llama-server|rapid-mlx|dflash|mlx_lm\.server|mlx-dspark|vllm-mlx|omlx|kapitsa/i,
  ],
  // pd-home-: anything under a probe's throwaway HOME (its uv builds Python there, and that
  // job read as "nothing of ours" while it swapped the Mac, 2026-11-25).
  [
    'generation workers',
    /\.cache\/bobble\/.*python|gen-worker|mflux|gen-service\/python\/(worker|qwen21_export)\.py|\/pd-home-[\w-]+\/|ComfyUI\/main\.py|hyperframes|chrome-headless-shell/,
  ],
  /* An agent's own experiment: a program run from a session's scratchpad (`/tmp/claude-
     <uid>/…`), such as a venv's python, or an interpreter handed a script there. MEASURED
     2026-12-01: the Unlimited-SVG session's MPS runs (a scratchpad venv's python) matched
     nothing. Free memory fell from 80% to 34% in 8 s with 30-45k pages/s swapped out, and
     the guard logged "KILL nothing of ours" (05:54, 06:06, 06:33Z), or, at 05:26Z, ended
     five builds and a generation worker that had not caused it. The shell that runs a
     command (`zsh -c …`) is not matched; it goes with what runs under it. */
  [
    'scratch runs',
    /^\S*\/tmp\/claude-\d+\/\S+|^\S*\b(?:python[\d.]*|node|bun|deno)\s+(?:-\S+\s+)*\S*\/tmp\/claude-\d+\/\S+\.(?:py|mjs|cjs|js|ts)(?:\s|$)/,
  ],
  [
    'builds',
    /swift-frontend|swift-build|swiftc|xcodebuild|vite(\.js)? build|esbuild|electron-builder|tsc( |$)|\bbiome(\.js)?( |$)|@biomejs|vitest/,
  ],
  ['test apps', TEST_APP],
  ['agent CLIs', /\/codex( |$)|codex app-server|claude -p/],
  ['probe scripts', /tests\/e2e\/[\w-]+\.mjs/],
];

const INSTALLED_APP = /^\/Applications\/[^/]+\.app\//;
const appOf = (cmd) => /^\/Applications\/[^/]+\.app/.exec(cmd)?.[0] ?? null;

/** Rows of `ps -axo pid=,ppid=,command=`, indexed by pid (`byPid`). */
export function parseProcs(psOut) {
  return indexProcs(
    String(psOut)
      .split('\n')
      .map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
      .filter((m) => m !== null)
      .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] })),
  );
}

/** The rows with a `byPid` map beside them, built once. */
export function indexProcs(rows) {
  if (rows.byPid !== undefined) return rows;
  return Object.assign([...rows], { byPid: new Map(rows.map((p) => [p.pid, p])) });
}

/**
 * Whether the guard may ever signal `p`: never itself or the OOM watchdog, never a
 * with-lock wrapper, never a macOS daemon, never the agent host or its sessions, never
 * an installed app of the person's. Applies to descendants too.
 */
export function mayTouch(p, procs, { selfPid, host }) {
  if (p.pid === selfPid || /freeze-guard|oom-watchdog/.test(p.cmd)) return false;
  /* A with-lock wrapper is never a workload: while it waits it runs nothing (MEASURED
     2026-11-28 01:45: the guard KILLED b9-l's wrapper as a "probe script" while it still
     queued for the lock, throwing the queued run away), and once its job runs, the job
     itself is matched by its own command. Its arguments name the job, so without this the
     wrapper also read as a "generation worker". */
  if (/scripts\/with-lock\.mjs/.test(p.cmd)) return false;
  // macOS's own daemons are never ours (`biome` matched /usr/libexec/biomesyncd, 01:17Z).
  if (/^\/(usr\/libexec|usr\/sbin|sbin|System)\//.test(p.cmd)) return false;
  // The agent sessions themselves (and the app hosting them) are never stopped.
  if (/Application Support\/Claude\/claude-code|\/Applications\/Claude\.app\//.test(p.cmd))
    return false;
  const app = nearestApp(p, procs);
  // The person's own apps (an installed app that is not the agent host) are never touched.
  return app === null || app === host;
}

function nearestApp(p, procs) {
  const { byPid } = indexProcs(procs);
  for (let q = p, hops = 0; q !== undefined && q.pid > 1 && hops < 64; hops++) {
    if (INSTALLED_APP.test(q.cmd)) return appOf(q.cmd);
    q = byPid.get(q.ppid);
  }
  return null;
}

/**
 * The host app the agents run under. Detached (nohup, reparented to launchd), the guard
 * has no app above it, and every agent workload under the host app read as another
 * app's: "nothing of ours" while a probe's picture job swapped the Mac (2026-11-25). The
 * host is then named.
 */
export function hostApp(procs, selfPid, env = process.env) {
  const self = indexProcs(procs).byPid.get(selfPid);
  return (
    (self === undefined ? null : nearestApp(self, procs)) ??
    env.GUARD_HOST_APP ??
    '/Applications/Claude.app'
  );
}

/** Processes matching `re` that descend from the agent host, never from another app. */
export function workloadsIn(rows, re, opts) {
  const procs = indexProcs(rows);
  return procs.filter((p) => re.test(p.cmd) && mayTouch(p, procs, opts));
}

/** Every process under `roots` (not the roots), that the guard may touch. */
export function descendantsOf(rows, roots, opts) {
  const procs = indexProcs(rows);
  const children = new Map();
  for (const p of procs) {
    const list = children.get(p.ppid);
    if (list === undefined) children.set(p.ppid, [p]);
    else list.push(p);
  }
  const rootSet = new Set(roots);
  const out = [];
  const seen = new Set(rootSet);
  const queue = [...rootSet];
  while (queue.length > 0) {
    const pid = queue.shift();
    for (const c of children.get(pid) ?? []) {
      if (seen.has(c.pid)) continue;
      seen.add(c.pid);
      queue.push(c.pid);
      if (mayTouch(c, procs, opts)) out.push(c);
    }
  }
  return out;
}

/**
 * WHAT A KILL ENDS: every workload in TARGETS, then everything under them, one list
 * from one snapshot. `under` counts the processes reached only through a parent.
 */
export function killPlan(procs, opts, targets = TARGETS) {
  const indexed = indexProcs(procs);
  const plan = [];
  const seen = new Set();
  for (const [label, re] of targets) {
    for (const p of workloadsIn(indexed, re, opts)) {
      if (seen.has(p.pid)) continue;
      seen.add(p.pid);
      plan.push({ pid: p.pid, label });
    }
  }
  let under = 0;
  for (const p of descendantsOf(
    indexed,
    plan.map((x) => x.pid),
    opts,
  )) {
    if (seen.has(p.pid)) continue;
    seen.add(p.pid);
    plan.push({ pid: p.pid, label: 'under' });
    under++;
  }
  return { plan, under };
}

/**
 * WHETHER THE MAC IS CALM ON THIS READING: enough free memory, no swapping out, no
 * stall, and under WARNING a margin over the line that pauses. Ten calm seconds in a
 * row resume what was paused.
 *
 * MEASURED 2026-11-27 06:35-06:43: free hovering 28-37% paused and resumed a film's
 * render 18 times in 8 minutes, each resume paging the workers back in; hence the margin.
 */
export function calmNow(r, lag, t) {
  return (
    r.freePct > t.freeResume &&
    r.swapOutRate < 300 &&
    lag < t.lagMs &&
    (r.level < 2 || r.freePct >= t.warnFreeMax + 5)
  );
}

/**
 * WHETHER A PAUSE HAS GONE ON TOO LONG: past the limit, and the Mac not calm on this
 * reading. A Mac that is calm now gets its ten seconds to resume; if the calm breaks
 * first, the kill goes ahead, so this waits at most ten seconds past the limit.
 *
 * MEASURED 2026-12-01 06:39:26Z: two paused generation workers were killed at the 90 s
 * mark with macOS back at level 1, 29% free and nothing swapping out. The Mac had calmed
 * a moment before; the old rule asked for ten calm seconds already counted.
 */
export function pauseOverdue({ pausedAt, now, limitMs, calm }) {
  return pausedAt !== null && now - pausedAt > limitMs && !calm;
}
