/**
 * Unit coverage for the subagent → canvas router: JSON parse/map + the pure
 * controller-driving `applySubagentStatus` (open-once on the rising edge, quiet
 * refresh thereafter, respect a user close). No React / IPC here — driven by a
 * real CanvasController.
 */
import { CanvasController } from '@bobble/canvas';
import type { HarnessSubagentsStatus } from '@bobble/harness';
import type { JobStatusItem } from '@bobble/harness/tools/job-names';
import { describe, expect, it, vi } from 'vitest';
import {
  applyBackgroundTasks,
  applySubagentStatus,
  backgroundTaskCommand,
  buildBackgroundTasks,
  childGoal,
  jobIdOf,
  jobTabKey,
  jobToTask,
  openJobTerminal,
  parseSubagentStatus,
  type SubagentClock,
  syncJobTerminalTabs,
  toSubagentItems,
} from './subagent-routing';

const status = (subagents: HarnessSubagentsStatus['subagents']): string =>
  JSON.stringify({ subagents } satisfies HarnessSubagentsStatus);

describe('parseSubagentStatus', () => {
  it('parses a well-formed payload', () => {
    const parsed = parseSubagentStatus(status([{ id: 'a', name: 'A', status: 'running' }]));
    expect(parsed?.subagents).toHaveLength(1);
  });
  it('returns null for empty / malformed / non-array payloads', () => {
    expect(parseSubagentStatus(undefined)).toBeNull();
    expect(parseSubagentStatus('')).toBeNull();
    expect(parseSubagentStatus('{not json')).toBeNull();
    expect(parseSubagentStatus('{"subagents":"nope"}')).toBeNull();
  });
});

describe('toSubagentItems', () => {
  it('maps the harness items onto canvas SubagentItem[], preserving step', () => {
    const items = toSubagentItems({
      subagents: [
        { id: 'a', name: 'A', step: 'Reading…', status: 'running' },
        { id: 'b', name: 'B', status: 'done' },
      ],
    });
    expect(items).toEqual([
      { id: 'a', name: 'A', status: 'running', step: 'Reading…' },
      { id: 'b', name: 'B', status: 'done' },
    ]);
  });
});

describe('applySubagentStatus', () => {
  it('opens a subagent tab on the rising edge and calls onOpen', () => {
    const c = new CanvasController();
    const onOpen = vi.fn();
    const active = applySubagentStatus(
      c,
      status([{ id: 'w1', name: 'Research', step: 'Working…', status: 'running' }]),
      0,
      onOpen,
    );
    expect(active).toBe(1);
    expect(onOpen).toHaveBeenCalledOnce();
    const tab = c.getState().tabs.find((t) => t.key === 'pi:subagents');
    expect(tab?.kind).toBe('subagent');
    expect(tab?.title).toBe('Background tasks');
    expect(tab?.backgroundTasks).toMatchObject([
      { id: 'w1', kind: 'subagent', title: 'Research', state: 'running', detail: 'Working…' },
    ]);
  });

  it('quietly refreshes the existing tab without stealing focus', () => {
    const c = new CanvasController();
    applySubagentStatus(c, status([{ id: 'w1', name: 'Research', status: 'running' }]), 0);
    // Open another tab and focus it — a live refresh must not change the active tab.
    const otherId = c.openTab({ kind: 'terminal', title: 'Terminal' });
    expect(c.getState().activeTabId).toBe(otherId);

    const onOpen = vi.fn();
    applySubagentStatus(
      c,
      status([{ id: 'w1', name: 'Research', step: 'Summarizing…', status: 'running' }]),
      1,
      onOpen,
    );
    expect(onOpen).not.toHaveBeenCalled();
    expect(c.getState().activeTabId).toBe(otherId); // focus unchanged
    const tab = c.getState().tabs.find((t) => t.key === 'pi:subagents');
    expect(tab?.backgroundTasks?.[0]?.detail).toBe('Summarizing…');
  });

  it('does not reopen a tab the user closed while work is still ongoing', () => {
    const c = new CanvasController();
    applySubagentStatus(c, status([{ id: 'w1', name: 'A', status: 'running' }]), 0);
    const tab = c.getState().tabs.find((t) => t.key === 'pi:subagents');
    c.closeTab(tab?.id ?? '');
    const onOpen = vi.fn();
    // Still active (prevActive=1) → not a rising edge → stays closed.
    applySubagentStatus(c, status([{ id: 'w1', name: 'A', status: 'running' }]), 1, onOpen);
    expect(c.getState().tabs.some((t) => t.key === 'pi:subagents')).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('does not open for a done-only payload (no active work)', () => {
    const c = new CanvasController();
    const active = applySubagentStatus(c, status([{ id: 'w1', name: 'A', status: 'done' }]), 0);
    expect(active).toBe(0);
    expect(c.getState().tabs).toHaveLength(0);
  });
});

describe('background tasks: commands and subagents in one tab', () => {
  const job = (
    over: Partial<JobStatusItem> & Pick<JobStatusItem, 'id' | 'state'>,
  ): JobStatusItem => ({
    callId: `c${over.id}`,
    command: 'npm run dev',
    startedAt: 1000,
    cwd: '/Users/someone/project',
    tail: 'compiling\nready in 340 ms\n',
    ...over,
  });
  const jobs = (...items: JobStatusItem[]) => JSON.stringify({ jobs: items });

  it('a job becomes a command row with its facts', () => {
    const t = jobToTask(
      job({ id: 3, state: 'running', reason: 'server', port: '5173', log: '.logs/npm-3.log' }),
    );
    expect(t).toMatchObject({
      id: 'job:3',
      kind: 'command',
      title: 'npm run dev',
      state: 'running',
      detail: 'ready in 340 ms',
      port: '5173',
      why: 'Moved here: it is a server',
      where: '~/project',
      logPath: '/Users/someone/project/.logs/npm-3.log',
      canStop: true,
      canInput: true,
    });
    // At a prompt it is still running work: the model answers it (2026-11-27).
    expect(jobToTask(job({ id: 4, state: 'running', waiting: true })).state).toBe('running');
    expect(jobToTask(job({ id: 5, state: 'error', exitCode: 1 }))).toMatchObject({
      state: 'error',
      facts: ['exit 1'],
      canStop: false,
    });
  });

  it('jobs and subagents share the tab; subagents get a clock', () => {
    const clock: SubagentClock = new Map();
    const tasks = buildBackgroundTasks(
      jobs(job({ id: 1, state: 'running' })),
      status([{ id: 'w1', name: 'Research', status: 'running' }]),
      { clock, now: 5000, cleared: new Set(), canStopSubagent: (id) => id === 'w1' },
    );
    expect(tasks.map((t) => [t.id, t.kind])).toEqual([
      ['job:1', 'command'],
      ['w1', 'subagent'],
    ]);
    expect(tasks[1]).toMatchObject({ startedAt: 5000, canStop: true });
    const later = buildBackgroundTasks(
      undefined,
      status([{ id: 'w1', name: 'Research', status: 'done' }]),
      {
        clock,
        now: 9000,
        cleared: new Set(),
        canStopSubagent: () => true,
      },
    );
    expect(later[0]).toMatchObject({
      state: 'done',
      startedAt: 5000,
      endedAt: 9000,
      canStop: false,
    });
  });

  it('a command starting to wait does not reopen a tab the person closed', () => {
    const c = new CanvasController();
    const onOpen = vi.fn();
    const none = {
      clock: new Map(),
      now: 0,
      cleared: new Set<string>(),
      canStopSubagent: () => false,
    };
    const running = buildBackgroundTasks(jobs(job({ id: 1, state: 'running' })), undefined, none);
    let edge = applyBackgroundTasks(c, running, { active: 1 }, onOpen);
    expect(c.getState().tabs).toHaveLength(0);
    const waiting = buildBackgroundTasks(
      jobs(job({ id: 1, state: 'running', waiting: true })),
      undefined,
      none,
    );
    edge = applyBackgroundTasks(c, waiting, edge, onOpen);
    expect(onOpen).not.toHaveBeenCalled();
    expect(edge).toEqual({ active: 1 });
  });

  it("a command's eye opens a terminal tab that follows its output", () => {
    const c = new CanvasController();
    const [task] = buildBackgroundTasks(
      jobs(job({ id: 3, state: 'running', command: 'npm run dev', tail: 'ready' })),
      undefined,
      { clock: new Map(), now: 0, cleared: new Set(), canStopSubagent: () => false },
    );
    if (task === undefined) throw new Error('no task');
    openJobTerminal(c, task);
    const tab = c.getState().tabs.find((t) => t.key === jobTabKey('job:3'));
    expect(tab).toMatchObject({ kind: 'terminal', title: 'npm run dev' });
    expect(tab?.data).toMatchObject({ mirror: true });
    expect(String(tab?.data?.mirrorText)).toContain('npm run dev');
    expect(String(tab?.data?.mirrorText)).toContain('ready');
    syncJobTerminalTabs(c, [{ ...task, output: 'ready\nGET / 200' }]);
    const after = c.getState().tabs.find((t) => t.key === jobTabKey('job:3'));
    expect(String(after?.data?.mirrorText)).toContain('GET / 200');
  });

  it("a subagent's goal is its child's opening message", () => {
    expect(
      childGoal([
        { id: 'u', kind: 'user', text: 'Read the docs' },
      ] as never),
    ).toBe('Read the docs');
    expect(childGoal(undefined)).toBeUndefined();
  });

  it('cleared rows stay hidden', () => {
    const tasks = buildBackgroundTasks(jobs(job({ id: 2, state: 'done' })), undefined, {
      clock: new Map(),
      now: 0,
      cleared: new Set(['job:2']),
      canStopSubagent: () => false,
    });
    expect(tasks).toEqual([]);
  });

  it('a row button becomes a /harness job command', () => {
    expect(backgroundTaskCommand('job:3', 'stop')).toBe('/harness job stop 3');
    expect(backgroundTaskCommand('job:3', 'input', 'yes please')).toBe(
      '/harness job input 3 "yes please"',
    );
    expect(backgroundTaskCommand('', 'clear-finished')).toBe('/harness job forget-finished');
    // A subagent's Stop goes to the app, not the harness.
    expect(backgroundTaskCommand('w1', 'stop')).toBeNull();
    expect(jobIdOf('job:12')).toBe(12);
    expect(jobIdOf('w1')).toBeNull();
  });
});
