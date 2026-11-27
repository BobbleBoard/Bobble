import { describe, expect, it } from 'vitest';
import type { BackgroundTask } from '../tabs/tab-model.ts';
import { elapsedWords, orderBackgroundTasks, taskSummary } from './background-tasks-surface.tsx';

const t = (
  over: Partial<BackgroundTask> & Pick<BackgroundTask, 'id' | 'state'>,
): BackgroundTask => ({
  kind: 'command',
  title: over.id,
  ...over,
});

describe('the order is by what needs you', () => {
  it('needs you, running, queued, finished — shells and subagents mixed', () => {
    const sections = orderBackgroundTasks([
      t({ id: 'done-old', state: 'done', startedAt: 1, endedAt: 10 }),
      t({ id: 'agent-run', kind: 'subagent', state: 'running', startedAt: 5 }),
      t({ id: 'queued-a', kind: 'subagent', state: 'queued' }),
      t({ id: 'run-new', state: 'running', startedAt: 9 }),
      t({ id: 'waiting', state: 'waiting', startedAt: 3 }),
      t({ id: 'failed-new', state: 'error', startedAt: 2, endedAt: 20 }),
      t({ id: 'queued-b', kind: 'subagent', state: 'queued' }),
      t({ id: 'stopped', state: 'stopped', startedAt: 4, endedAt: 15 }),
    ]);
    expect(sections.map((s) => [s.id, s.tasks.map((x) => x.id)])).toEqual([
      ['needs-you', ['waiting']],
      // Newest first, so the one just sent here is in view.
      ['running', ['run-new', 'agent-run']],
      // Queue order is kept.
      ['queued', ['queued-a', 'queued-b']],
      // Latest to end first, whatever the ending.
      ['finished', ['failed-new', 'stopped', 'done-old']],
    ]);
  });

  it('an empty section is not drawn', () => {
    expect(orderBackgroundTasks([t({ id: 'a', state: 'running' })]).map((s) => s.id)).toEqual([
      'running',
    ]);
  });
});

describe('words', () => {
  it('a running command with a port reads as a server', () => {
    expect(taskSummary(t({ id: 'a', state: 'running', port: '5173' })).state).toBe(
      'Server on port 5173',
    );
    expect(taskSummary(t({ id: 'a', state: 'waiting' })).state).toBe('Waiting for input');
    expect(taskSummary(t({ id: 'a', state: 'error', facts: ['exit 1'] }))).toEqual({
      state: 'Failed',
      facts: ['exit 1'],
    });
  });

  it('elapsed time', () => {
    expect(elapsedWords(4_200)).toBe('4s');
    expect(elapsedWords(125_000)).toBe('2m 05s');
    expect(elapsedWords(3_720_000)).toBe('1h 02m');
  });
});
