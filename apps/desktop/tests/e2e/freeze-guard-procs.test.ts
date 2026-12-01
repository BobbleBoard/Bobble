/**
 * What the freeze guard may touch, and what a kill takes with it
 * (scripts/freeze-guard-procs.mjs).
 *
 * The incident these rules close (2026-12-01 01:27:59Z): the guard killed a probe script
 * and its model server, the probe's app lived on (a worktree's Electron, which "test
 * apps" did not match), and its supervisor started the model again three times in 13 s.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error - plain ESM shared with scripts/freeze-guard.mjs, not typed app code.
import * as guard from '../../../../scripts/freeze-guard-procs.mjs';

const ROOT = '/Users/someone/Desktop/OSS-harness';
const WT = `${ROOT}/.claude/worktrees/reverent-murdock-81e9aa`;
const electronIn = (base: string) =>
  `${base}/node_modules/.pnpm/electron@43.1.0/node_modules/electron/dist/Electron.app/Contents`;
const CLAUDE = '/Applications/Claude.app/Contents/MacOS/Claude';
const SESSION = '/Users/someone/Library/Application Support/Claude/claude-code/2.9.0/claude';
const HOST = '/Applications/Claude.app';

type Row = [pid: number, ppid: number, cmd: string];
const table = (rows: Row[]) =>
  guard.parseProcs(rows.map(([a, b, c]) => `${a} ${b} ${c}`).join('\n'));
const opts = { selfPid: 999, host: HOST };

/** The 01:27:59Z machine: a session's shell runs a probe, the probe a worktree app. */
const incident: Row[] = [
  [1, 0, '/sbin/launchd'],
  [100, 1, CLAUDE],
  [110, 100, SESSION],
  [120, 110, '/bin/zsh -c node apps/desktop/tests/e2e/made-quant-probe.mjs'],
  [70355, 120, 'node apps/desktop/tests/e2e/made-quant-probe.mjs'],
  [
    70400,
    70355,
    `${electronIn(WT)}/MacOS/Electron --inspect=0 --remote-debugging-port=0 ${WT}/apps/desktop`,
  ],
  [
    70401,
    70400,
    `${electronIn(WT)}/Frameworks/Electron Helper (GPU).app/Contents/MacOS/Electron Helper (GPU) --type=gpu-process`,
  ],
  [
    70402,
    70400,
    `${electronIn(WT)}/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper --type=utility --utility-sub-type=node.mojom.NodeService`,
  ],
  [
    72521,
    70402,
    '/Users/someone/.cache/bobble/engines/llamacpp-unsloth/llama-server -m Inkling-2-Mini-UD-IQ4_XS.gguf',
  ],
  [999, 1, 'node scripts/freeze-guard.mjs'],
];

describe('test apps', () => {
  it('match the main checkout, a worktree and the packaged build', () => {
    expect(guard.TEST_APP.test(`${electronIn(ROOT)}/MacOS/Electron`)).toBe(true);
    expect(guard.TEST_APP.test(`${electronIn(WT)}/MacOS/Electron`)).toBe(true);
    expect(
      guard.TEST_APP.test(`${WT}/apps/desktop/release/mac-arm64/Bobble.app/Contents/MacOS/Bobble`),
    ).toBe(true);
  });

  it('never match the installed app or another project', () => {
    expect(guard.TEST_APP.test('/Applications/Bobble.app/Contents/MacOS/Bobble')).toBe(false);
    expect(
      guard.TEST_APP.test(
        '/Users/someone/code/other-app/node_modules/.pnpm/electron@43.1.0/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',
      ),
    ).toBe(false);
  });
});

describe('a kill', () => {
  it('takes the probe, its worktree app and the model server under it', () => {
    const { plan, under } = guard.killPlan(table(incident), opts);
    const pids = plan.map((x: { pid: number }) => x.pid).sort((a: number, b: number) => a - b);
    // The shell running the probe names it too, so it goes as a probe script.
    expect(pids).toEqual([120, 70355, 70400, 70401, 70402, 72521]);
    const label = (pid: number) => plan.find((x: { pid: number }) => x.pid === pid)?.label;
    expect(label(70400)).toBe('test apps');
    // Its helpers run from the same Electron, so they are test apps themselves.
    expect(label(70401)).toBe('test apps');
    expect(label(72521)).toBe('model servers');
    expect(under).toBe(0);
  });

  it('takes an app left behind by a probe that is already gone', () => {
    const orphaned = incident
      .filter(([pid]) => pid !== 70355 && pid !== 120)
      .map(([pid, ppid, cmd]): Row => [pid, pid === 70400 ? 1 : ppid, cmd]);
    const pids = guard.killPlan(table(orphaned), opts).plan.map((x: { pid: number }) => x.pid);
    expect(pids).toEqual(expect.arrayContaining([70400, 70401, 70402, 72521]));
  });

  it('takes a packaged app under its probe, whatever path it runs from', () => {
    const rows: Row[] = [
      [100, 1, CLAUDE],
      [200, 100, 'node apps/desktop/tests/e2e/packaged-probe.mjs'],
      [201, 200, '/private/tmp/ship/Bobble.app/Contents/MacOS/Bobble --remote-debugging-port=0'],
      [
        202,
        201,
        '/private/tmp/ship/Bobble.app/Contents/Frameworks/Bobble Helper.app/Contents/MacOS/Bobble Helper --type=renderer',
      ],
    ];
    const { plan, under } = guard.killPlan(table(rows), opts);
    expect(plan.map((x: { pid: number }) => x.pid).sort()).toEqual([200, 201, 202]);
    // Neither the app nor its helper matches a target: both go because the probe does.
    expect(under).toBe(2);
  });

  it('never takes the guard, the agent sessions, a lock wrapper or the host app', () => {
    const rows: Row[] = [
      ...incident,
      [130, 110, 'node scripts/with-lock.mjs heavy -- node apps/desktop/tests/e2e/x-probe.mjs'],
      [131, 130, 'node apps/desktop/tests/e2e/x-probe.mjs'],
    ];
    const pids = guard.killPlan(table(rows), opts).plan.map((x: { pid: number }) => x.pid);
    for (const never of [1, 100, 110, 130, 999]) expect(pids).not.toContain(never);
    expect(pids).toContain(131);
  });

  it("never takes an installed app of the person's, even one a probe opened", () => {
    const rows: Row[] = [
      [100, 1, CLAUDE],
      [200, 100, 'node apps/desktop/tests/e2e/open-safari-probe.mjs'],
      [201, 200, '/Applications/Safari.app/Contents/MacOS/Safari'],
      [202, 201, '/Applications/Safari.app/Contents/MacOS/SafariHelper'],
      [300, 1, '/usr/libexec/biomesyncd'],
    ];
    const pids = guard.killPlan(table(rows), opts).plan.map((x: { pid: number }) => x.pid);
    expect(pids).toEqual([200]);
  });

  it('never follows a cycle in a bad table', () => {
    const rows: Row[] = [
      [100, 1, CLAUDE],
      [200, 201, 'node apps/desktop/tests/e2e/a-probe.mjs'],
      [201, 200, 'node child.mjs'],
    ];
    const pids = guard.killPlan(table(rows), opts).plan.map((x: { pid: number }) => x.pid);
    expect(pids.sort()).toEqual([200, 201]);
  });
});

describe('the host app', () => {
  it('is the app above the guard, else GUARD_HOST_APP, else Claude', () => {
    expect(guard.hostApp(table(incident), 120, {})).toBe(HOST);
    expect(guard.hostApp(table(incident), 999, {})).toBe(HOST);
    expect(guard.hostApp(table(incident), 999, { GUARD_HOST_APP: '/Applications/Other.app' })).toBe(
      '/Applications/Other.app',
    );
  });
});

/** The Unlimited-SVG session's run, 2026-12-01: a scratchpad venv's python on a worktree script. */
const SCRATCH = '/private/tmp/claude-1000/-Users-someone-Desktop-OSS-harness/304f40a6/scratchpad';
const labelsOf = (rows: Row[]) =>
  guard
    .killPlan(table(rows), opts)
    .plan.map((x: { pid: number; label: string }) => [x.pid, x.label]);

describe('scratch runs', () => {
  it('takes a session scratchpad program and what runs under it', () => {
    const rows: Row[] = [
      [100, 1, CLAUDE],
      [110, 100, SESSION],
      [300, 110, `/bin/zsh -c source /Users/someone/.claude/shell-snapshots/s.sh && eval 'x'`],
      [301, 300, `${SCRATCH}/venvs/usvg/bin/python ${WT}/deliverables/u/scripts/usvg_mps.py in`],
      [302, 301, `${SCRATCH}/venvs/usvg/bin/python -c from multiprocessing import spawn`],
      [310, 300, `node ${SCRATCH}/probe-guard.mjs --dry`],
      [311, 300, `python3 -u /tmp/claude-1000/x/scratchpad/bench.py`],
    ];
    expect(labelsOf(rows)).toEqual([
      [301, 'scratch runs'],
      [302, 'scratch runs'],
      [310, 'scratch runs'],
      [311, 'scratch runs'],
    ]);
  });

  it('leaves the shell, readers of scratchpad files and the agent sessions alone', () => {
    const rows: Row[] = [
      [100, 1, CLAUDE],
      [110, 100, SESSION],
      [300, 110, `/bin/zsh -c cd ${SCRATCH} && python3 bench.py > ${SCRATCH}/out.log`],
      [301, 300, `tail -f ${SCRATCH}/out.log`],
      [302, 300, `grep -c PASS ${SCRATCH}/run.txt`],
      [303, 110, `${SESSION} --add-dir ${SCRATCH}`],
    ];
    expect(labelsOf(rows)).toEqual([]);
  });
});

/** Readings from the guard's log, 2026-12-01 (UTC). */
const limits = { freeResume: 25, lagMs: 900, warnFreeMax: 30 };
const reading = (freePct: number, level: number, swapOutRate = 0) => ({
  freePct,
  level,
  swapOutRate,
});

describe('the pause limit', () => {
  const pausedAt = 0;
  const pausedFor = (s: number) => ({ pausedAt, now: s * 1000, limitMs: 90_000 });

  it('does not kill on a calm reading (06:39:26Z: level 1, 29% free, nothing swapping)', () => {
    const calm = guard.calmNow(reading(29, 1), 1, limits);
    expect(calm).toBe(true);
    expect(guard.pauseOverdue({ ...pausedFor(90.1), calm })).toBe(false);
  });

  it('still kills when the Mac has not calmed (04:31:26Z: WARNING at 31% free)', () => {
    const calm = guard.calmNow(reading(31, 2), 1, limits);
    expect(calm).toBe(false);
    expect(guard.pauseOverdue({ ...pausedFor(90.1), calm })).toBe(true);
  });

  it('waits only for the limit, and never without a pause', () => {
    expect(guard.pauseOverdue({ ...pausedFor(89), calm: false })).toBe(false);
    expect(guard.pauseOverdue({ pausedAt: null, now: 1e9, limitMs: 90_000, calm: false })).toBe(
      false,
    );
  });

  it('is not calm while swapping out, stalling, or under WARNING without the margin', () => {
    expect(guard.calmNow(reading(40, 1, 300), 1, limits)).toBe(false);
    expect(guard.calmNow(reading(40, 1), 900, limits)).toBe(false);
    expect(guard.calmNow(reading(34, 2), 1, limits)).toBe(false);
    expect(guard.calmNow(reading(35, 2), 1, limits)).toBe(true);
    expect(guard.calmNow(reading(25, 1), 1, limits)).toBe(false);
  });
});
