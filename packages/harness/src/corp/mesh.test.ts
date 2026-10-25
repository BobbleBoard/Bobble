import { describe, expect, it } from 'vitest';
import {
  AgentMesh,
  type AgentTurnRequest,
  type MeshAgent,
  type MeshBudget,
  type RunAgentTurn,
} from './mesh.js';

/** A minimal agent spec for tests (peers/tools default to empty). */
function agent(id: string, peers: string[] = []): MeshAgent {
  return { id, role: id.split(':')[0] ?? id, systemPrompt: `You are ${id}.`, peers, tools: [] };
}

/** Build a mesh whose turn-runner dispatches to a per-agent scripted handler. Each
 * handler gets the request (incl. the `talk` router) and returns the agent's reply. */
function scriptedMesh(
  agents: MeshAgent[],
  handlers: Record<string, (req: AgentTurnRequest) => Promise<string> | string>,
  budget?: MeshBudget,
): AgentMesh {
  const run: RunAgentTurn = async (req) => {
    const h = handlers[req.agentId];
    return { reply: h === undefined ? `(${req.agentId} has nothing to say)` : await h(req) };
  };
  return budget ? new AgentMesh(run, agents, budget) : new AgentMesh(run, agents);
}

describe('AgentMesh — basic prompting', () => {
  it('prompts the root agent and returns its reply', async () => {
    const mesh = scriptedMesh([agent('ceo')], { ceo: (req) => `CEO heard: ${req.message}` });
    expect(await mesh.run('ceo', 'build a game')).toBe('CEO heard: build a game');
    expect(mesh.turns).toBe(1);
  });

  it('a missing root agent yields a plain note (never throws)', async () => {
    const mesh = scriptedMesh([agent('ceo')], {});
    expect(await mesh.run('nobody', 'hi')).toContain('no "nobody"');
  });
});

describe('AgentMesh — talk_to routing (the emergent conversation)', () => {
  it('routes CEO → manager and folds the reply back', async () => {
    const mesh = scriptedMesh([agent('ceo', ['manager']), agent('manager', ['ceo'])], {
      ceo: async (req) => {
        const reply = await req.talk('ceo', 'manager', `vision: ${req.message}`);
        return `CEO: the manager said "${reply}"`;
      },
      manager: (req) => `on it — ${req.message}`,
    });
    const out = await mesh.run('ceo', 'a 3D runner');
    expect(out).toBe('CEO: the manager said "on it — vision: a 3D runner"');
    expect(mesh.turns).toBe(2);
  });

  it('routes recursively CEO → manager → engineer', async () => {
    const agents = [
      agent('ceo', ['manager']),
      agent('manager', ['ceo', 'engineer']),
      agent('engineer', ['manager']),
    ];
    const mesh = scriptedMesh(agents, {
      ceo: (req) => req.talk('ceo', 'manager', req.message),
      manager: async (req) => {
        const built = await req.talk('manager', 'engineer', 'build the core');
        return `delivered: ${built}`;
      },
      engineer: () => 'core.ts written',
    });
    expect(await mesh.run('ceo', 'go')).toBe('delivered: core.ts written');
    expect(mesh.turns).toBe(3);
    // A hop is recorded when its turn SETTLES, so the deepest settles first.
    expect(mesh.hops.map((h) => `${h.from}->${h.to}`)).toEqual([
      'manager->engineer',
      'ceo->manager',
      'user->ceo',
    ]);
  });
});

describe('AgentMesh — bounds (an emergent loop must never run away)', () => {
  it('refuses a talk to a non-peer', async () => {
    const mesh = scriptedMesh([agent('ceo', ['manager']), agent('manager'), agent('tester')], {
      ceo: (req) => req.talk('ceo', 'tester', 'review'), // tester is NOT a CEO peer
    });
    expect(await mesh.run('ceo', 'go')).toContain('not set up to talk to "tester"');
  });

  it('refuses a talk to an unknown agent', async () => {
    const mesh = scriptedMesh([agent('ceo', ['ghost'])], {
      ceo: (req) => req.talk('ceo', 'ghost', 'hi'),
    });
    expect(await mesh.run('ceo', 'go')).toContain('no "ghost"');
  });

  it('caps talk_to nesting depth (a chain that would nest forever)', async () => {
    // A distinct-agent CHAIN a→b→c→d→e (no cycle, so the busy guard never fires) —
    // the depth cap is what stops it.
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const agents = ids.map((id, i) => agent(id, i + 1 < ids.length ? [ids[i + 1] as string] : []));
    const handlers = Object.fromEntries(
      ids.map((id, i) => {
        const next = ids[i + 1];
        return [id, (req: AgentTurnRequest) => (next ? req.talk(id, next, 'go') : 'leaf')];
      }),
    );
    const mesh = scriptedMesh(agents, handlers, { maxTurns: 100, maxDepth: 3 });
    await mesh.run('a', 'start');
    expect(mesh.hops.some((h) => h.refused === 'too-deep')).toBe(true);
  });

  it('caps total turns across the mesh (a fan-out beyond the budget)', async () => {
    // A hub that talks to more peers than the turn budget allows — the later talks are
    // refused for out-of-turns (no cycle, so nothing is "busy").
    const peers = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    const agents = [agent('hub', peers), ...peers.map((p) => agent(p, ['hub']))];
    const handlers: Record<string, (req: AgentTurnRequest) => Promise<string> | string> = {
      hub: async (req) => {
        for (const p of peers) await req.talk('hub', p, 'do');
        return 'done';
      },
    };
    for (const p of peers) handlers[p] = () => 'ok';
    const mesh = scriptedMesh(agents, handlers, { maxTurns: 4, maxDepth: 100 });
    await mesh.run('hub', 'go');
    expect(mesh.turns).toBe(4);
    expect(mesh.exhausted).toBe(true);
    expect(mesh.hops.some((h) => h.refused === 'out-of-turns')).toBe(true);
  });

  it('abort() halts the run — a mid-turn talk is refused and the peer never runs', async () => {
    // The CEO stops the run mid-turn, then tries to talk to its manager: the talk is
    // refused 'aborted' and the manager's handler never executes.
    let managerRan = false;
    const mesh = scriptedMesh([agent('ceo', ['manager']), agent('manager')], {
      ceo: async (req) => {
        mesh.abort();
        return `manager said: ${await req.talk('ceo', 'manager', 'do the thing')}`;
      },
      manager: () => {
        managerRan = true;
        return 'done';
      },
    });
    const out = await mesh.run('ceo', 'go');
    expect(out).toContain('the run was stopped');
    expect(managerRan).toBe(false);
    expect(mesh.hops.some((h) => h.refused === 'aborted')).toBe(true);
  });

  it('abort() before run refuses even the root prompt (no turn runs)', async () => {
    const mesh = scriptedMesh([agent('ceo')], { ceo: () => 'hi' });
    mesh.abort();
    expect(await mesh.run('ceo', 'go')).toContain('the run was stopped');
    expect(mesh.turns).toBe(0);
  });

  it('QUEUES a message to someone mid-task, and they read it on their next turn', async () => {
    // There was never a use case for refusing this. A pi session cannot be
    // re-prompted while it is mid-turn — that is the whole constraint — and
    // queueing respects it exactly. Refusing meant an engineer could never reach
    // its manager, and a manager could never report to the CEO, because the
    // caller is on the stack for as long as the callee runs.
    let sendersAnswer = '';
    const seenByCeo: string[] = [];
    let ceoTurns = 0;
    const mesh = scriptedMesh([agent('ceo', ['manager']), agent('manager', ['ceo'])], {
      ceo: async (req) => {
        ceoTurns += 1;
        seenByCeo.push(req.message);
        if (ceoTurns === 1) return req.talk('ceo', 'manager', 'go and build it');
        return 'ceo read the report';
      },
      manager: async (req) => {
        sendersAnswer = await req.talk('manager', 'ceo', 'REPORT: the product is built');
        return 'manager done';
      },
    });
    await mesh.run('ceo', 'start');

    // The sender is told it landed, and is not asked to wait or resend.
    expect(sendersAnswer).toContain('Delivered');
    expect(sendersAnswer).not.toContain('busy');

    // And the CEO actually receives it — prepended to its next prompt.
    await mesh.run('ceo', 'anything else?');
    expect(seenByCeo[1]).toContain('REPORT: the product is built');
    expect(seenByCeo[1]).toContain('while you were working');
  });

  it('hands a queued message over mid-turn, once (takeWaiting)', async () => {
    let taken = '';
    let takenAgain = 'unset';
    const mesh = scriptedMesh([agent('ceo', ['manager']), agent('manager', ['ceo'])], {
      ceo: async (req) => {
        // The CEO is still in its turn when the manager's report arrives: it
        // reads it at its next tool result, not at its next turn.
        await req.talk('ceo', 'manager', 'go and build it');
        taken = mesh.takeWaiting('ceo');
        takenAgain = mesh.takeWaiting('ceo');
        return 'ceo done';
      },
      manager: async (req) => {
        await req.talk('manager', 'ceo', 'REPORT: built');
        return 'manager done';
      },
    });
    await mesh.run('ceo', 'start');
    expect(taken).toContain('REPORT: built');
    expect(taken).toContain('while you were working');
    expect(takenAgain).toBe('');
  });

  it('records a queued hop so a transcript shows it was delivered, not lost', async () => {
    const mesh = scriptedMesh([agent('ceo', ['manager']), agent('manager', ['ceo'])], {
      ceo: (req) => req.talk('ceo', 'manager', req.message),
      manager: async (req) => {
        await req.talk('manager', 'ceo', 'a question');
        return 'done';
      },
    });
    await mesh.run('ceo', 'go');
    const queued = mesh.hops.filter((h) => h.queued === true);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.from).toBe('manager');
    expect(queued[0]?.to).toBe('ceo');
  });

  it('a throwing seam becomes the agent’s reply, never a mesh crash', async () => {
    const run: RunAgentTurn = async (req) => {
      if (req.agentId === 'manager') throw new Error('kaboom');
      return { reply: await req.talk('ceo', 'manager', 'go') };
    };
    const mesh = new AgentMesh(run, [agent('ceo', ['manager']), agent('manager', ['ceo'])]);
    const out = await mesh.run('ceo', 'go');
    expect(out).toContain('kaboom');
  });
});

describe('dispatch + wait — a manager delegates a ROUND, then stands by', () => {
  const agent = (id: string, peers: string[]): MeshAgent => ({
    id,
    role: id.split(':')[0] ?? id,
    systemPrompt: '',
    peers,
    tools: [],
  });
  const roster = [
    agent('manager', ['engineer:1', 'engineer:2', 'engineer:3']),
    agent('engineer:1', ['manager']),
    agent('engineer:2', ['manager']),
    agent('engineer:3', ['manager']),
  ];
  /** A runner whose turns finish only when the test says so. */
  const gated = () => {
    const release = new Map<string, () => void>();
    const started: string[] = [];
    const runTurn: RunAgentTurn = async ({ agentId }) => {
      started.push(agentId);
      await new Promise<void>((r) => release.set(agentId, r));
      return { reply: `${agentId} done` };
    };
    return { runTurn, release, started };
  };

  it('returns IMMEDIATELY, so a whole round can go out before anyone waits', async () => {
    const g = gated();
    const mesh = new AgentMesh(g.runTurn, roster);
    const ack = mesh.dispatch('manager', 'engineer:1', 'build the movement');
    // The engineer has not replied and cannot have — that is the point.
    expect(ack).toContain('engineer:1');
    expect(ack).not.toContain('done');
    expect(mesh.outstanding('manager')).toEqual(['engineer:1']);
    g.release.get('engineer:1')?.();
  });

  it('runs the round in PARALLEL — all three start before any finishes', async () => {
    const g = gated();
    const mesh = new AgentMesh(g.runTurn, roster, {
      maxTurns: 200,
      maxDepth: 12,
      maxConcurrent: 3,
    });
    for (const n of [1, 2, 3]) mesh.dispatch('manager', `engineer:${n}`, 'go');
    await new Promise((r) => setTimeout(r, 0));
    expect(g.started.sort()).toEqual(['engineer:1', 'engineer:2', 'engineer:3']);
    for (const n of [1, 2, 3]) g.release.get(`engineer:${n}`)?.();
  });

  it('honours maxConcurrent, and UNQUEUES the next as a slot frees', async () => {
    /* The user: "even if there isn't enough compute to handle concurrency, when an
     * engineer running pauses, then run then unqueue". */
    const g = gated();
    const mesh = new AgentMesh(g.runTurn, roster, {
      maxTurns: 200,
      maxDepth: 12,
      maxConcurrent: 2,
    });
    for (const n of [1, 2, 3]) mesh.dispatch('manager', `engineer:${n}`, 'go');
    await new Promise((r) => setTimeout(r, 0));
    expect(g.started).toHaveLength(2); // the third is queued behind the cap
    g.release.get('engineer:1')?.();
    await new Promise((r) => setTimeout(r, 0));
    expect(g.started).toHaveLength(3); // …and starts the moment a slot frees
    for (const n of [2, 3]) g.release.get(`engineer:${n}`)?.();
  });

  it('parks the manager until a job comes back, then names who finished', async () => {
    const g = gated();
    const mesh = new AgentMesh(g.runTurn, roster);
    mesh.dispatch('manager', 'engineer:1', 'go');
    let done = false;
    const waiting = mesh.waitOn('manager').then((o) => {
      done = true;
      return o;
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toBe(false); // genuinely parked, not returning early
    g.release.get('engineer:1')?.();
    const out = await waiting;
    expect(out.kind).toBe('finished');
    expect(out.finished.map((f) => f.to)).toEqual(['engineer:1']);
    expect(out.finished[0]?.reply).toBe('engineer:1 done');
  });

  it('wakes on a NUDGE — a raised hand beats waiting out the slowest contract', async () => {
    const g = gated();
    const mesh = new AgentMesh(g.runTurn, roster);
    mesh.dispatch('manager', 'engineer:1', 'go');
    const waiting = mesh.waitOn('manager');
    await new Promise((r) => setTimeout(r, 0));
    mesh.nudge('manager');
    const out = await waiting;
    expect(out.kind).toBe('nudged');
    expect(out.stillRunning).toEqual(['engineer:1']);
    g.release.get('engineer:1')?.();
  });

  it('is IDLE with nothing outstanding — never hangs on an empty team', async () => {
    const mesh = new AgentMesh(async () => ({ reply: 'x' }), roster);
    expect((await mesh.waitOn('manager')).kind).toBe('idle');
  });

  it('reports BOTH when two land together, losing neither', async () => {
    const g = gated();
    const mesh = new AgentMesh(g.runTurn, roster);
    mesh.dispatch('manager', 'engineer:1', 'go');
    mesh.dispatch('manager', 'engineer:2', 'go');
    const waiting = mesh.waitOn('manager');
    await new Promise((r) => setTimeout(r, 0));
    g.release.get('engineer:1')?.();
    g.release.get('engineer:2')?.();
    const out = await waiting;
    expect(out.finished.map((f) => f.to).sort()).toEqual(['engineer:1', 'engineer:2']);
  });

  it('consumes what it reported, so the next wait is about what is still out', async () => {
    const g = gated();
    const mesh = new AgentMesh(g.runTurn, roster);
    mesh.dispatch('manager', 'engineer:1', 'go');
    mesh.dispatch('manager', 'engineer:2', 'go');
    const w1 = mesh.waitOn('manager');
    await new Promise((r) => setTimeout(r, 0));
    g.release.get('engineer:1')?.();
    expect((await w1).finished.map((f) => f.to)).toEqual(['engineer:1']);
    const w2 = mesh.waitOn('manager');
    await new Promise((r) => setTimeout(r, 0));
    g.release.get('engineer:2')?.();
    const out2 = await w2;
    // engineer:1 is NOT re-reported — it was already handed over.
    expect(out2.finished.map((f) => f.to)).toEqual(['engineer:2']);
  });

  it('refuses a bad dispatch SYNCHRONOUSLY, so the sender can act on it', () => {
    const mesh = new AgentMesh(async () => ({ reply: 'x' }), roster);
    expect(mesh.dispatch('manager', 'engineer:9', 'go')).toMatch(/engineer:9/);
    expect(mesh.outstanding('manager')).toEqual([]);
  });

  /*
   * MEASURED, corp run 5 of 2026-10-25: the manager's "standby" to a busy
   * engineer settled at once with the queueing note as its reply, and woke the
   * manager with "engineer:1 came back: (Delivered …)" — about twenty times.
   */
  it('more for someone already on your job is read by them, and never comes back as their answer', async () => {
    const g = gated();
    const mesh = new AgentMesh(g.runTurn, roster);
    mesh.dispatch('manager', 'engineer:1', 'build the loader');
    await new Promise((r) => setTimeout(r, 0));
    const ack = mesh.dispatch('manager', 'engineer:1', 'standby — report when done');
    expect(ack).toContain('already doing');
    // One job out, not two.
    expect(mesh.outstanding('manager')).toEqual(['engineer:1']);
    // Nothing has come back: the manager stays parked.
    let woke = false;
    const waiting = mesh.waitOn('manager').then((o) => {
      woke = true;
      return o;
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(woke).toBe(false);
    // The engineer reads it at its next step.
    expect(mesh.takeWaiting('engineer:1')).toContain('standby — report when done');
    g.release.get('engineer:1')?.();
    const out = await waiting;
    expect(out.finished.map((f) => f.reply)).toEqual(['engineer:1 done']);
  });

  it("a job for someone busy with another's work starts when they are free, and is answered", async () => {
    const seen: string[] = [];
    const release = new Map<string, Array<() => void>>();
    const runTurn: RunAgentTurn = async ({ agentId, message }) => {
      seen.push(`${agentId}: ${message}`);
      await new Promise<void>((r) => release.set(agentId, [...(release.get(agentId) ?? []), r]));
      return { reply: `${agentId} answered ${message}` };
    };
    const mesh = new AgentMesh(runTurn, [
      agent('manager', ['engineer:1']),
      agent('engineer:1', ['manager', 'engineer:2']),
      agent('engineer:2', ['engineer:1']),
    ]);
    mesh.dispatch('manager', 'engineer:1', 'build');
    await new Promise((r) => setTimeout(r, 0));
    // engineer:2 has no job with engineer:1, so this is its own question.
    expect(mesh.dispatch('engineer:2', 'engineer:1', 'which port?')).toContain('Handed to');
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual(['engineer:1: build']); // not started over the running turn
    release.get('engineer:1')?.shift()?.();
    // Its own turn now runs; let it finish too.
    await new Promise((r) => setTimeout(r, 0));
    release.get('engineer:1')?.shift()?.();
    const out = await mesh.waitOn('engineer:2');
    expect(out.finished[0]?.reply).toBe('engineer:1 answered which port?');
    expect(seen).toEqual(['engineer:1: build', 'engineer:1: which port?']);
  });

  /* Corp run 6: four answers waited twenty minutes for the manager's turn to end. */
  it('an answer to someone mid-turn is read at their next step, and only once', async () => {
    const release = new Map<string, () => void>();
    let managerSaw = '';
    const runTurn: RunAgentTurn = async ({ agentId }) => {
      if (agentId === 'engineer:1') return { reply: 'engineer:1 done: 294 rows' };
      // The manager's turn: hand the work out, then keep working until released.
      mesh.dispatch('manager', 'engineer:1', 'build');
      await new Promise<void>((r) => release.set('manager', r));
      managerSaw = mesh.takeWaiting('manager');
      return { reply: 'manager read it' };
    };
    const mesh = new AgentMesh(runTurn, roster);
    const out = mesh.run('manager', 'go');
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    release.get('manager')?.();
    expect(await out).toBe('manager read it');
    expect(managerSaw).toContain('engineer:1 came back while you were working');
    expect(managerSaw).toContain('294 rows');
    // Consumed: nothing left for a wait to report again.
    expect(mesh.outstanding('manager')).toEqual([]);
    expect((await mesh.waitOn('manager')).kind).toBe('idle');
  });

  it('an answer that arrived mid-turn and was never read gets the root another turn', async () => {
    const seen: string[] = [];
    let managerTurns = 0;
    const release = new Map<string, () => void>();
    const runTurn: RunAgentTurn = async ({ agentId, message }) => {
      if (agentId === 'engineer:1') return { reply: 'engineer:1 done' };
      managerTurns += 1;
      seen.push(message);
      if (managerTurns === 1) {
        mesh.dispatch('manager', 'engineer:1', 'build');
        // The answer lands while this turn is still going; it ends without reading it.
        await new Promise<void>((r) => release.set('manager', r));
      }
      return { reply: `manager turn ${managerTurns}` };
    };
    const mesh = new AgentMesh(runTurn, roster);
    const out = mesh.run('manager', 'go');
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    release.get('manager')?.();
    expect(await out).toBe('manager turn 2');
    expect(seen[1]).toContain('engineer:1 came back while you were working');
  });

  it('does NOT deadlock when dispatched work talks onward past the cap', async () => {
    /*
     * The gate is per JOB, not per turn. Per turn, a nested talk_to waits for a
     * slot its own parent is holding and the run stops forever — with
     * maxConcurrent 1 this test would never resolve.
     */
    const deep: MeshAgent[] = [
      agent('manager', ['engineer:1']),
      agent('engineer:1', ['manager', 'specialist:tester']),
      agent('specialist:tester', ['engineer:1']),
    ];
    const runTurn: RunAgentTurn = async ({ agentId, talk }) => {
      if (agentId === 'engineer:1')
        return { reply: await talk('engineer:1', 'specialist:tester', 'check') };
      return { reply: 'measured' };
    };
    const mesh = new AgentMesh(runTurn, deep, { maxTurns: 200, maxDepth: 12, maxConcurrent: 1 });
    mesh.dispatch('manager', 'engineer:1', 'go');
    const out = await mesh.waitOn('manager');
    expect(out.finished[0]?.reply).toBe('measured');
  });
});

/**
 * A RUN DOES NOT END BECAUSE THE ROOT STOPPED TALKING.
 *
 * MEASURED, run 4: the manager briefed three engineers, wrote itself a note
 * reading "Waiting for engineers to submit completed work", and its turn ended.
 * `deliver` runs ONE turn, so the production ended there — mesh-host invented a
 * cause for the empty reply, promote-tool turned that into "Nothing was
 * delivered", and the CEO reported failure while a packaged .app sat on disk.
 *
 * The user: "it should just be waiting for a tool result not running until the
 * manager calls its submit."
 */
describe('run() keeps going while the root has work out', () => {
  it('gives the root another turn with what came back, instead of returning empty', async () => {
    const turns: string[] = [];
    let mesh!: AgentMesh;
    const run: RunAgentTurn = async ({ agentId }) => {
      turns.push(agentId);
      if (agentId === 'manager') {
        // First turn: hand work out and say NOTHING — the exact run-4 shape.
        if (turns.filter((t) => t === 'manager').length === 1) {
          mesh.dispatch('manager', 'engineer:1', 'build it');
          return { reply: '' };
        }
        return { reply: 'done, the piece is in' };
      }
      return { reply: 'engineer:1 finished the piece' };
    };
    mesh = new AgentMesh(run, [agent('manager', ['engineer:1']), agent('engineer:1', ['manager'])]);
    const out = await mesh.run('manager', 'build the product');
    expect(turns).toContain('engineer:1');
    expect(turns.filter((t) => t === 'manager').length).toBeGreaterThan(1);
    expect(out).not.toBe('');
  });

  /* The exit is genuinely nothing outstanding — not silence. */
  it('returns once no work is out', async () => {
    const mesh = scriptedMesh([agent('manager')], { manager: () => 'here is the answer' });
    expect(await mesh.run('manager', 'x')).toBe('here is the answer');
  });
});
