import { describe, expect, it, vi } from 'vitest';
import type { BackgroundTask } from '../tabs/tab-model.ts';
import { click, render } from '../test-utils.tsx';
import {
  BackgroundTasksSurface,
  elapsedWords,
  orderBackgroundTasks,
  rowTitle,
  taskSummary,
} from './background-tasks-surface.tsx';

const t = (
  over: Partial<BackgroundTask> & Pick<BackgroundTask, 'id' | 'state'>,
): BackgroundTask => ({
  kind: 'command',
  title: over.id,
  ...over,
});

describe('the order', () => {
  it('running, queued, finished — shells and subagents mixed; a prompt is just running', () => {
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
      // Newest first, so the one just sent here is in view. The user (2026-11-27):
      // "needs you is not needed, the model should be able to give input".
      ['running', ['run-new', 'agent-run', 'waiting']],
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
    expect(taskSummary(t({ id: 'a', state: 'waiting' })).state).toBe('Running');
    expect(taskSummary(t({ id: 'a', state: 'error', facts: ['exit 1'] }))).toEqual({
      state: 'Failed',
      facts: ['exit 1'],
    });
  });

  it('the row says the label when there is one, else the command', () => {
    expect(rowTitle(t({ id: 'npm run dev', state: 'running' }))).toBe('npm run dev');
    expect(rowTitle(t({ id: 'npm run dev', state: 'running', label: 'Dev server on 5173' }))).toBe(
      'Dev server on 5173',
    );
  });

  it('elapsed time', () => {
    expect(elapsedWords(4_200)).toBe('4s');
    expect(elapsedWords(125_000)).toBe('2m 05s');
    expect(elapsedWords(3_720_000)).toBe('1h 02m');
  });
});

describe('a row', () => {
  const tasks: BackgroundTask[] = [
    t({
      id: 'job:1',
      title: 'npm run dev',
      command: 'cd web && npm run dev -- --port 5173',
      state: 'running',
      startedAt: Date.now() - 5_000,
      output: 'VITE ready\n  Local: http://localhost:5173/',
      canStop: true,
    }),
    t({
      id: 'w1',
      kind: 'subagent',
      title: 'Researcher',
      goal: 'Read the Vite plugin docs',
      detail: 'Reading plugins.md',
      state: 'running',
      startedAt: Date.now() - 2_000,
      canStop: true,
    }),
  ];

  it('is one line: chevron, tile, title, time, View and Stop', async () => {
    const { container } = await render(<BackgroundTasksSurface tasks={tasks} />);
    const row = container.querySelector('[data-testid="bg-task-job:1"]');
    expect(row?.querySelector('.pd-bgt-chev')).not.toBeNull();
    expect(row?.querySelector('.pd-bgt-title')?.textContent).toBe('npm run dev');
    expect(row?.querySelector('.pd-bgt-time')?.textContent).toMatch(/^\d+s$/);
    expect(row?.querySelector('[data-testid="bg-task-view-job:1"]')).not.toBeNull();
    expect(row?.querySelector('[data-testid="bg-task-stop-job:1"]')).not.toBeNull();
    // Folded: no command, no output, no second line.
    expect(row?.querySelector('.pd-cmdrun')).toBeNull();
    expect(container.querySelector('[data-testid="bg-tasks-section-needs-you"]')).toBeNull();
  });

  it('unfolds in place: the command highlighted, the output plain under it', async () => {
    const { container } = await render(<BackgroundTasksSurface tasks={tasks} />);
    await click(container.querySelector('[data-testid="bg-task-toggle-job:1"]'));
    const detail = container.querySelector('[data-testid="bg-task-detail-job:1"]');
    expect(detail?.querySelector('.pd-cmdrun-code')?.textContent).toBe(
      'cd web && npm run dev -- --port 5173',
    );
    expect(detail?.querySelector('.pd-cmdrun-code .hljs-built_in, .pd-cmdrun-code span')).not.toBe(
      null,
    );
    expect(detail?.querySelector('.pd-cmdrun-out')?.textContent).toContain('Local:');
    // Folds again.
    await click(container.querySelector('[data-testid="bg-task-toggle-job:1"]'));
    expect(container.querySelector('[data-testid="bg-task-detail-job:1"]')).toBeNull();
  });

  it("a command's eye asks the app (a terminal tab); Stop stops", async () => {
    const onAction = vi.fn();
    const { container } = await render(
      <BackgroundTasksSurface tasks={tasks} onAction={onAction} />,
    );
    await click(container.querySelector('[data-testid="bg-task-view-job:1"]'));
    expect(onAction).toHaveBeenCalledWith('job:1', 'view');
    await click(container.querySelector('[data-testid="bg-task-stop-job:1"]'));
    expect(onAction).toHaveBeenCalledWith('job:1', 'stop');
    // The eye did not unfold the row.
    expect(container.querySelector('[data-testid="bg-task-detail-job:1"]')).toBeNull();
  });

  it("a subagent's eye opens its chat here, under a Back button", async () => {
    const onAction = vi.fn();
    const renderTaskView = vi.fn((task: BackgroundTask) => (
      <div data-testid="chat-clone">{task.title}'s chat</div>
    ));
    const { container } = await render(
      <BackgroundTasksSurface tasks={tasks} onAction={onAction} renderTaskView={renderTaskView} />,
    );
    await click(container.querySelector('[data-testid="bg-task-view-w1"]'));
    expect(container.querySelector('[data-testid="bg-task-viewing-w1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="chat-clone"]')?.textContent).toBe(
      "Researcher's chat",
    );
    expect(onAction).not.toHaveBeenCalledWith('w1', 'view');
    // Stop is in the bar too.
    await click(container.querySelector('[data-testid="bg-task-view-stop-w1"]'));
    expect(onAction).toHaveBeenCalledWith('w1', 'stop');
    // Back to the list.
    await click(container.querySelector('[data-testid="bg-task-back"]'));
    expect(container.querySelector('[data-testid="bg-task-viewing-w1"]')).toBeNull();
    expect(container.querySelector('[data-testid="bg-task-w1"]')).not.toBeNull();
  });

  it('a subagent unfolds to what it was asked and its step', async () => {
    const { container } = await render(<BackgroundTasksSurface tasks={tasks} />);
    await click(container.querySelector('[data-testid="bg-task-toggle-w1"]'));
    const detail = container.querySelector('[data-testid="bg-task-detail-w1"]');
    expect(detail?.querySelector('.pd-bgt-goal')?.textContent).toBe('Read the Vite plugin docs');
    expect(detail?.querySelector('.pd-bgt-step')?.textContent).toContain('Reading plugins.md');
  });
});

/* The user, 2026-11-29: a first-party generation is not a terminal command — its
   row says what it makes and how far, and its eye shows what it has made. */
describe('a generation', () => {
  const gen = t({
    id: 'job:7',
    kind: 'generation',
    state: 'running',
    title: '3d generate --prompt="a tank"',
    command: '3d generate --prompt="a tank"',
    label: 'Making a 3D model',
    startedAt: Date.now() - 65_000,
    canStop: true,
    canView: true,
    gen: {
      what: '3d',
      prompt: 'a tank',
      percent: 42.4,
      stage: 'Shaping the geometry…',
      outputs: [{ path: '/w/jeep.glb', kind: 'model', name: 'jeep.glb' }],
    },
  });

  it("its row reads as what it makes, with the engine's percentage", async () => {
    const { container } = await render(<BackgroundTasksSurface tasks={[gen]} />);
    const row = container.querySelector('[data-testid="bg-task-job:7"]');
    expect(row?.getAttribute('data-kind')).toBe('generation');
    expect(row?.querySelector('.pd-bgt-title')?.textContent).toBe('Making a 3D model');
    // Words, not a command in a code face.
    expect(row?.querySelector('.pd-bgt-title--code')).toBeNull();
    expect(container.querySelector('[data-testid="bg-task-pct-job:7"]')?.textContent).toBe('42%');
  });

  it('unfolds to its prompt, its stage and bar, and the latest thing it made', async () => {
    const renderTaskPreview = vi.fn(() => <div data-testid="latest">viewer</div>);
    const { container } = await render(
      <BackgroundTasksSurface tasks={[gen]} renderTaskPreview={renderTaskPreview} />,
    );
    await click(container.querySelector('[data-testid="bg-task-toggle-job:7"]'));
    const detail = container.querySelector('[data-testid="bg-task-detail-job:7"]');
    expect(detail?.querySelector('.pd-bgt-goal')?.textContent).toBe('a tank');
    expect(detail?.querySelector('.pd-bgt-step')?.textContent).toContain('Shaping the geometry');
    expect(detail?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('42');
    expect(detail?.querySelector('[data-testid="latest"]')).not.toBeNull();
    expect(detail?.textContent).toContain('1 made');
    // No terminal block.
    expect(detail?.querySelector('.pd-cmdrun-code')).toBeNull();
  });

  it('its eye opens everything it made here, not a terminal tab', async () => {
    const onAction = vi.fn();
    const renderTaskView = vi.fn((task: BackgroundTask) => (
      <div data-testid="made">{task.gen?.outputs.length} made</div>
    ));
    const { container } = await render(
      <BackgroundTasksSurface tasks={[gen]} onAction={onAction} renderTaskView={renderTaskView} />,
    );
    await click(container.querySelector('[data-testid="bg-task-view-job:7"]'));
    expect(container.querySelector('[data-testid="made"]')?.textContent).toBe('1 made');
    expect(onAction).not.toHaveBeenCalledWith('job:7', 'view');
  });
});
