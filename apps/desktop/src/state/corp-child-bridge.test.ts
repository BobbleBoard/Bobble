/**
 * Corp roles must be REAL children — the same store, the same rows, the same
 * click path as a spawn_subagent child.
 *
 * The user: "the corp things need to appear as subagents (subchats in the left
 * sidebar just like regular subagents do...) and they don't." They rendered as
 * rows that looked identical and did not open a chat.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useChildAgentStore } from './child-agent-store';
import { corpChildId, resetCorpChildren, syncCorpChildren } from './corp-child-bridge';
import { useCorpStore } from './corp-store';

const PARENT = '/Users/user/.pi/sessions/chat-1.jsonl';

function seedChart(nodes: Array<{ id: string; name: string; state: string }>): void {
  useCorpStore.setState({
    /* A chart with a `working` node only exists while the RUN is live, and a
     * role's spinner now depends on that: `corpRunning` overrules a node left
     * mid-`working` when the run ended, which is what made a finished engineer
     * spin forever. Seeding it here matches the state being described. */
    corpRunning: true,
    situation: {
      status: 'running',
      chart: {
        taskId: 't1',
        nodes: nodes.map((n) => ({
          id: n.id,
          role: n.id === 'manager' ? 'manager' : 'engineer',
          name: n.name,
          state: n.state,
        })),
        edges: [],
      },
      activities: [],
      activityCount: 0,
      artifacts: [],
      checklist: [],
    },
  } as never);
}

beforeEach(() => {
  resetCorpChildren();
  useChildAgentStore.setState({ children: {}, viewedChildId: null, unread: {} });
  useCorpStore.setState({ situation: null, workerBlocks: {} } as never);
});

describe('corp roles become sidebar children', () => {
  it('registers every charted role under the hosting chat', () => {
    seedChart([
      { id: 'manager', name: 'Manager', state: 'working' },
      { id: 'engineer:1', name: 'Engineer 1', state: 'idle' },
    ]);
    syncCorpChildren(PARENT);

    const kids = useChildAgentStore.getState().children;
    expect(Object.keys(kids).sort()).toEqual([corpChildId('engineer:1'), corpChildId('manager')]);
    // Nested under the CHAT that hosts the run — that is what the sidebar keys on.
    expect(kids[corpChildId('manager')]?.parentId).toBe(PARENT);
    expect(kids[corpChildId('manager')]?.title).toBe('Manager');
  });

  it('a finished RUN stops every spinner, whatever the chart still says', () => {
    // The chart settles from state pulses that stop arriving when a run ends, so
    // a node can be left mid-`working` forever. The run's own terminal signal wins.
    seedChart([{ id: 'manager', name: 'Manager', state: 'working' }]);
    useCorpStore.setState({ corpRunning: false });
    syncCorpChildren(PARENT);
    expect(useChildAgentStore.getState().children[corpChildId('manager')]?.running).toBe(false);
  });

  it('only the working role spins', () => {
    seedChart([
      { id: 'manager', name: 'Manager', state: 'working' },
      { id: 'engineer:1', name: 'Engineer 1', state: 'idle' },
    ]);
    syncCorpChildren(PARENT);
    const kids = useChildAgentStore.getState().children;
    expect(kids[corpChildId('manager')]?.running).toBe(true);
    expect(kids[corpChildId('engineer:1')]?.running).toBe(false);
  });

  it("projects a role's blocks into a readable transcript", () => {
    seedChart([{ id: 'engineer:1', name: 'Engineer 1', state: 'working' }]);
    useCorpStore.setState({
      workerBlocks: {
        'engineer:1': [
          { kind: 'thinking', text: 'I need a scene file.', streaming: false },
          { kind: 'text', text: 'Writing the player.', streaming: true },
          { kind: 'tool', toolName: 'bash', detail: 'godot --headless', output: 'Parse Error' },
          { kind: 'file', path: 'player.gd', addedLines: 12, removedLines: 0, content: 'extends' },
        ],
      },
    } as never);
    syncCorpChildren(PARENT);

    const msgs = useChildAgentStore.getState().children[corpChildId('engineer:1')]?.messages ?? [];
    const assistant = msgs.find((m) => m.kind === 'assistant');
    expect(assistant).toBeDefined();
    if (assistant?.kind !== 'assistant') throw new Error('expected an assistant turn');
    expect(assistant.blocks.map((b) => b.type)).toEqual([
      'thinking',
      'text',
      'toolCall',
      'toolCall',
    ]);
    // A live role is still streaming, so its chat shows as in-flight.
    expect(assistant.isStreaming).toBe(true);
    // THE OUTPUT IS THE HALF THAT MATTERS. A transcript showing what was run and
    // never what came back is useless exactly when a build is failing.
    const results = msgs.filter((m) => m.kind === 'toolResult');
    expect(results.map((r) => (r.kind === 'toolResult' ? r.text : ''))).toEqual([
      'Parse Error',
      'extends',
    ]);
  });

  /*
   * "They can't be done and then become undone" (the user, 2026-10-25). Between
   * two steps no block streams — a command is running, the next request is
   * prefilling — and the role's chat read that as over, printed Done, then took
   * it back. The role's own state decides.
   */
  it('a working role between two steps is still mid-turn; a stopped one is done', () => {
    seedChart([{ id: 'engineer:1', name: 'Engineer 1', state: 'working' }]);
    const blocks = [
      { kind: 'thinking', text: 'Run the check.', streaming: false },
      { kind: 'tool', toolName: 'bash', detail: 'godot --headless --quit' },
    ];
    useCorpStore.setState({ workerBlocks: { 'engineer:1': blocks } } as never);
    syncCorpChildren(PARENT);
    const last = () =>
      (useChildAgentStore.getState().children[corpChildId('engineer:1')]?.messages ?? []).findLast(
        (m) => m.kind === 'assistant',
      );
    expect(last()?.kind === 'assistant' && last()?.isStreaming).toBe(true);

    // Same blocks, the role now waiting: the turn is over, and it says so.
    seedChart([{ id: 'engineer:1', name: 'Engineer 1', state: 'waiting' }]);
    syncCorpChildren(PARENT);
    expect(last()?.kind === 'assistant' && last()?.isStreaming).toBe(false);
  });

  /* "timer must actually go and be correct, not appear on first view" (the user,
     2026-10-25): a role's chat carries when its turn began and when its running
     call started, so a chat opened minutes in counts from then. */
  it("carries the turn's start and a running call's start, as they arrived", () => {
    seedChart([{ id: 'engineer:1', name: 'Engineer 1', state: 'working' }]);
    const briefAt = Date.now() - 300_000;
    const callAt = Date.now() - 180_000;
    useCorpStore.setState({
      workerBlocks: {
        'engineer:1': [
          { kind: 'briefing', text: 'Build the loader.', at: briefAt },
          {
            kind: 'tool',
            toolName: 'bash',
            detail: 'python3 main.py --check',
            running: true,
            startedAt: callAt,
          },
        ],
      },
    } as never);
    syncCorpChildren(PARENT);
    const msgs = useChildAgentStore.getState().children[corpChildId('engineer:1')]?.messages ?? [];
    const brief = msgs.find((m) => m.kind === 'user');
    const turn = msgs.find((m) => m.kind === 'assistant');
    expect(brief?.timestamp).toBe(briefAt);
    expect(turn?.timestamp).toBe(briefAt);
    const call =
      turn?.kind === 'assistant' ? turn.blocks.find((b) => b.type === 'toolCall') : undefined;
    expect(call?.type === 'toolCall' ? call.arguments.__startedAt : undefined).toBe(callAt);
    // …and the chat knows it is executing, so it runs (spinner, clock), not "Queued".
    expect(
      useChildAgentStore.getState().children[corpChildId('engineer:1')]?.runningToolCalls,
    ).toEqual([call?.type === 'toolCall' ? call.id : '']);
  });

  it('is idempotent — re-syncing unchanged blocks does not churn the transcript', () => {
    seedChart([{ id: 'manager', name: 'Manager', state: 'working' }]);
    const blocks = [{ kind: 'text', text: 'Splitting the work.', streaming: false }];
    useCorpStore.setState({ workerBlocks: { manager: blocks } } as never);
    syncCorpChildren(PARENT);
    const first = useChildAgentStore.getState().children[corpChildId('manager')]?.messages;
    syncCorpChildren(PARENT);
    const second = useChildAgentStore.getState().children[corpChildId('manager')]?.messages;
    expect(second).toBe(first);
  });

  it('a corp child id can never collide with a real subagent id', () => {
    expect(corpChildId('manager')).toBe('corp:manager');
    expect(corpChildId('manager')).not.toBe('manager');
  });
});
