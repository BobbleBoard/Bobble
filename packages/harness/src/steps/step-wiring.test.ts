import { describe, expect, it } from 'vitest';
import { HARNESS_STEPS_ENTRY, STEPS_STATUS_KEY } from './step-labels.js';
import { wireStepNames } from './step-wiring.js';

type Handler = (event: unknown, ctx: unknown) => unknown;

function fakePi() {
  const handlers = new Map<string, Handler[]>();
  const entries: { type: string; customType: string; data: unknown }[] = [];
  const status = new Map<string, string | undefined>();
  const ctx = { ui: { setStatus: (k: string, v: string | undefined) => status.set(k, v) } };
  const pi = {
    on: (name: string, h: Handler) => handlers.set(name, [...(handlers.get(name) ?? []), h]),
    appendEntry: (customType: string, data: unknown) =>
      entries.push({ type: 'custom', customType, data }),
  };
  const fire = (name: string, event: unknown = {}) => {
    for (const h of handlers.get(name) ?? []) h(event, ctx);
  };
  return { pi, entries, status, fire };
}

/** An assistant message that made these calls; `say` is text written beside them. */
const callsMsg = (ids: string[], say?: string) => ({
  message: {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'hm' },
      ...(say !== undefined ? [{ type: 'text', text: say }] : []),
      ...ids.map((id) => ({ type: 'toolCall', id, name: 'bash', arguments: {} })),
    ],
  },
});
const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};
const named = (doing: string) =>
  `{"same": false, "doing": "${doing}", "done": "${doing.replace(/ing\b/, 'ed')}"}`;
const SAME = '{"same": true, "doing": "", "done": ""}';

describe('wireStepNames', () => {
  it('names from the plan with no model call, and keeps the same item as one step', async () => {
    const f = fakePi();
    let asked = 0;
    let plan: { text: string; status: string }[] | null = [
      { text: 'Solve problem 8', status: 'in_progress' },
    ];
    const w = wireStepNames(f.pi as never, {
      callModel: async () => {
        asked++;
        return '{}';
      },
      entries: () => f.entries,
      resident: () => [{ role: 'user', content: 'x' }],
      tools: () => [],
      plan: () => plan,
    });
    f.fire('session_start');
    f.fire('message_end', callsMsg(['c1']));
    f.fire('message_end', callsMsg(['c2']));
    plan = [{ text: 'Check the answers', status: 'in_progress' }];
    f.fire('message_end', callsMsg(['c3']));
    await flush();
    expect(asked).toBe(0);
    expect(w.groups().map((g) => [g.doing, g.done, g.calls])).toEqual([
      ['Solving problem 8', 'Solved problem 8', ['c1', 'c2']],
      ['Checking the answers', 'Checked the answers', ['c3']],
    ]);
    expect(JSON.parse(f.status.get(STEPS_STATUS_KEY) ?? '[]')).toHaveLength(2);
  });

  it("asks at a step's edges only: the turn's first calls, narrated calls, every six quiet calls", async () => {
    const f = fakePi();
    const answers = [named('Reading the brief'), named('Drafting the page'), SAME];
    const asks: string[] = [];
    const w = wireStepNames(f.pi as never, {
      callModel: async (req) => {
        asks.push(String(req.messages?.at(-1)?.content ?? ''));
        return answers[asks.length - 1] ?? SAME;
      },
      entries: () => f.entries,
      resident: (m) => [{ role: 'user', content: 'q' }, m as Record<string, unknown>],
      tools: () => [],
      plan: () => null,
    });
    f.fire('session_start');
    f.fire('agent_start');
    f.fire('message_end', callsMsg(['c1'])); // the turn's first calls: asked
    await flush();
    f.fire('message_end', callsMsg(['c2'])); // quiet: joins, no ask
    f.fire('message_end', callsMsg(['c3'], 'Now let me draft the page.')); // narrated: asked
    await flush();
    for (const id of ['c4', 'c5', 'c6', 'c7', 'c8', 'c9']) f.fire('message_end', callsMsg([id]));
    expect(asks).toHaveLength(2);
    f.fire('message_end', callsMsg(['c10'])); // the seventh quiet call: asked
    await flush();
    expect(asks).toHaveLength(3);
    expect(asks[1]).toContain('"Reading the brief"');
    expect(w.groups().map((g) => [g.doing, g.calls])).toEqual([
      ['Reading the brief', ['c1', 'c2']],
      ['Drafting the page', ['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10']],
    ]);
    expect(f.entries.every((e) => e.customType === HARNESS_STEPS_ENTRY)).toBe(true);

    // A chat opened again shows the same steps.
    const g = fakePi();
    g.entries.push(...f.entries);
    const w2 = wireStepNames(g.pi as never, {
      entries: () => g.entries,
      resident: () => null,
      tools: () => [],
      plan: () => null,
    });
    g.fire('session_start');
    expect(w2.groups()).toEqual(w.groups());
    expect(g.status.get(STEPS_STATUS_KEY)).toBeDefined();
  });

  it('calls made while an ask is out wait, then join the step it settles on', async () => {
    const f = fakePi();
    let release: ((v: string) => void) | null = null;
    let n = 0;
    const w = wireStepNames(f.pi as never, {
      callModel: () => {
        n++;
        return n === 1
          ? new Promise<string>((r) => {
              release = r;
            })
          : Promise.resolve(named('Checking the totals'));
      },
      entries: () => f.entries,
      resident: () => [],
      tools: () => [],
      plan: () => null,
    });
    f.fire('session_start');
    f.fire('agent_start');
    f.fire('message_end', callsMsg(['c1']));
    f.fire('message_end', callsMsg(['c2']));
    f.fire('message_end', callsMsg(['c3'], 'Now check the totals.'));
    expect(w.groups()).toEqual([]);
    (release as unknown as (v: string) => void)(named('Writing the script'));
    await flush();
    // The queued calls were narrated, so they were asked about once the slot was back.
    expect(n).toBe(2);
    expect(w.groups().map((g) => [g.doing, g.calls])).toEqual([
      ['Writing the script', ['c1']],
      ['Checking the totals', ['c2', 'c3']],
    ]);
  });

  it("the harness's own follow-up is a new turn: its first calls are asked about", async () => {
    const f = fakePi();
    const asks: number[] = [];
    const w = wireStepNames(f.pi as never, {
      callModel: async () => {
        asks.push(1);
        return asks.length === 1 ? named('Drawing the bicycle') : named('Fixing the wheels');
      },
      entries: () => f.entries,
      resident: () => [],
      tools: () => [],
      plan: () => null,
    });
    f.fire('session_start');
    f.fire('agent_start');
    f.fire('message_end', callsMsg(['c1']));
    await flush();
    f.fire('agent_start'); // the harness steers: a follow-up turn
    f.fire('message_end', callsMsg(['c2']));
    await flush();
    expect(asks).toHaveLength(2);
    expect(w.groups().map((g) => [g.doing, g.calls])).toEqual([
      ['Drawing the bicycle', ['c1']],
      ['Fixing the wheels', ['c2']],
    ]);
  });

  it('setAsking(false) stops the asks; plan names still come through', async () => {
    const f = fakePi();
    let asked = 0;
    let plan: { text: string; status: string }[] | null = null;
    const w = wireStepNames(f.pi as never, {
      callModel: async () => {
        asked++;
        return named('Doing it');
      },
      entries: () => f.entries,
      resident: () => [],
      tools: () => [],
      plan: () => plan,
    });
    f.fire('session_start');
    w.setAsking(false);
    f.fire('agent_start');
    f.fire('message_end', callsMsg(['c1']));
    await flush();
    expect(asked).toBe(0);
    expect(w.groups()).toEqual([]);
    plan = [{ text: 'Fix the bug', status: 'in_progress' }];
    f.fire('message_end', callsMsg(['c2']));
    expect(w.groups().map((g) => g.doing)).toEqual(['Fixing the bug']);
  });

  it('a failed ask leaves the calls with the step before them', async () => {
    const f = fakePi();
    let n = 0;
    const w = wireStepNames(f.pi as never, {
      callModel: async () => {
        n++;
        if (n === 2) throw new Error('down');
        return named('Reading the brief');
      },
      entries: () => f.entries,
      resident: () => [],
      tools: () => [],
      plan: () => null,
    });
    f.fire('session_start');
    f.fire('agent_start');
    f.fire('message_end', callsMsg(['c1']));
    await flush();
    f.fire('message_end', callsMsg(['c2'], 'Now the next part.'));
    await flush();
    expect(w.groups().map((g) => [g.doing, g.calls])).toEqual([
      ['Reading the brief', ['c1', 'c2']],
    ]);
  });
});
