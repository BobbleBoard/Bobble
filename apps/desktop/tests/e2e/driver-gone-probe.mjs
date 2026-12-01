/**
 * DOES A TEST APP OUTLIVE ITS DRIVER? (electron/driver-watch.ts, scripts/freeze-guard-procs.mjs)
 *
 * MEASURED 2026-12-01 01:27:59Z: the freeze guard SIGKILLed a probe script, its app lived
 * on, and the app started its model again four times in 13 s. This runs that end to end
 * with no model: a driver (this file, DRIVER=1) launches the app through the shared
 * harness and waits; once the window is up, the runner reads the process table the way
 * the guard does (would a kill take the app?), SIGKILLs the driver the way the guard
 * does, and watches the app's main process for 30 s.
 *
 *   node tests/e2e/driver-gone-probe.mjs        (OUT=<dir> writes result-<LABEL>.json)
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

if (process.env.DRIVER === '1') {
  const { launchApp, probeHome } = await import('./harness.mjs');
  const { app } = await launchApp('driver-gone', {
    env: { HOME: probeHome('driver-gone'), PI_E2E_NO_SERVER: '1' },
  });
  console.log(`APP_PID ${app.process().pid}`);
  // Driven until killed: the runner ends this process the way the freeze guard does.
  await new Promise(() => {});
}

const here = path.dirname(new URL(import.meta.url).pathname);
const guardProcs = path.resolve(
  process.env.GUARD_PROCS ?? path.join(here, '../../../../scripts/freeze-guard-procs.mjs'),
);
const guard = await import(guardProcs);
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const ppidOf = (pid) => {
  try {
    return Number(
      execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim(),
    );
  } catch {
    return null;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const driver = spawn(process.execPath, [new URL(import.meta.url).pathname], {
  env: { ...process.env, DRIVER: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const appPid = await new Promise((resolve, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('the app did not come up in 120 s')), 120_000);
  driver.stdout.on('data', (d) => {
    buf += d;
    process.stdout.write(d);
    const m = /APP_PID (\d+)/.exec(buf);
    if (m !== null) {
      clearTimeout(t);
      resolve(Number(m[1]));
    }
  });
  driver.on('exit', (code) =>
    reject(new Error(`the driver exited (${code}) before the app was up`)),
  );
});
await sleep(3000);

// What the guard would end right now, from one snapshot (its dry run).
const procs = guard.parseProcs(
  execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 8 << 20 }),
);
const { plan } = guard.killPlan(procs, {
  selfPid: process.pid,
  host: guard.hostApp(procs, process.pid),
});
const planned = new Map(plan.map((x) => [x.pid, x.label]));
const appCommand = procs.byPid.get(appPid)?.cmd ?? '';
const guardWouldTake = {
  driver: planned.get(driver.pid) ?? null,
  app: planned.get(appPid) ?? null,
};

const killedAt = Date.now();
process.kill(driver.pid, 'SIGKILL');
const watch = [];
let goneAfterMs = null;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  const up = alive(appPid);
  watch.push({ t: Date.now() - killedAt, alive: up, ppid: up ? ppidOf(appPid) : null });
  if (!up) {
    goneAfterMs = Date.now() - killedAt;
    break;
  }
}
const survived = goneAfterMs === null;
if (survived) {
  try {
    process.kill(appPid, 'SIGTERM'); // tidy up after a run that shows the old behaviour
  } catch {
    /* gone */
  }
}
const result = {
  label: process.env.LABEL ?? 'run',
  appPid,
  appFromWorktree: /\.claude\/worktrees\//.test(appCommand),
  guardWouldTake,
  survivedDriver30s: survived,
  goneAfterMs,
  watch: watch.filter((_, i) => i % 4 === 0 || !watch[i]?.alive),
};
console.log(JSON.stringify(result, null, 2));
if (process.env.OUT) {
  mkdirSync(process.env.OUT, { recursive: true });
  writeFileSync(
    path.join(process.env.OUT, `result-${result.label}.json`),
    `${JSON.stringify(result, null, 2)}\n`,
  );
}
process.exit(0);
