import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ToolDefinition,
  ToolInfo,
} from '@mariozechner/pi-coding-agent';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CAPABILITY_PROMPT_MARKER,
  cleanChildEnv,
  DEFAULT_BASH_TIMEOUT_S,
  FOREGROUND_CAP_S,
  fullNudges,
  HARNESS_CONFIG_ENTRY,
  hasAttachedFileBlock,
  MEDIA_BASH_TIMEOUT_S,
  runsCommand,
  type StoredEntryLike,
  type ToolSchemaLike,
  wireHarness,
  withBackgroundOption,
  withDefaultTimeout,
} from './index.js';
import { augmentSystemPrompt } from './prompt/capability-prompt.js';

describe('hasAttachedFileBlock', () => {
  const folded = 'Attached file `pasted content`:\n```\nsome pasted text\n```';
  it('detects a folded attachment block (buildAgentMessage shape)', () => {
    expect(hasAttachedFileBlock(folded)).toBe(true);
    expect(hasAttachedFileBlock(`${folded}\n\nsummarize this`)).toBe(true);
    expect(hasAttachedFileBlock('Attached file `notes.md`:\n```\n# hi\n```')).toBe(true);
  });
  it('is false for a plain message (no attachment)', () => {
    expect(hasAttachedFileBlock('just a normal question about arctic terns')).toBe(false);
    expect(hasAttachedFileBlock('```\na fenced code block, but not an attachment\n```')).toBe(
      false,
    );
    expect(hasAttachedFileBlock('')).toBe(false);
  });
});

// biome-ignore lint/suspicious/noExplicitAny: event handler shape varies per event in the fake bus.
type AnyHandler = (event: any, ctx: any) => any;

function makeFakePi(toolNames: string[]) {
  const handlers = new Map<string, AnyHandler[]>();
  const entries: StoredEntryLike[] = [];
  let activeTools: string[] = [];
  let command:
    | { handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> }
    | undefined;
  let toolSearch: ToolDefinition | undefined;
  let planTool: ToolDefinition | undefined;

  const pi = {
    on: (event: string, h: AnyHandler) => {
      const list = handlers.get(event) ?? [];
      list.push(h);
      handlers.set(event, list);
    },
    registerTool: (def: ToolDefinition) => {
      if (def.name === 'capability') toolSearch = def;
      if (def.name === 'update_plan') planTool = def;
    },
    registerCommand: (
      _name: string,
      opts: { handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> },
    ) => {
      command = opts;
    },
    getAllTools: (): ToolInfo[] =>
      [...toolNames, 'capability'].map((name) => ({
        name,
        description: `${name} tool`,
        // biome-ignore lint/suspicious/noExplicitAny: stub schema.
        parameters: {} as any,
        sourceInfo: {
          path: `<t:${name}>`,
          source: 'builtin',
          scope: 'temporary',
          origin: 'top-level',
        },
      })),
    getActiveTools: () => activeTools,
    setActiveTools: vi.fn((names: string[]) => {
      activeTools = names;
    }),
    appendEntry: (customType: string, data: unknown) => {
      entries.push({ type: 'custom', customType, data });
    },
    sendUserMessage: vi.fn(),
  } as unknown as ExtensionAPI;

  return {
    pi,
    entries,
    fire: (event: string, e: unknown, ctx: unknown) =>
      Promise.all((handlers.get(event) ?? []).map((h) => h(e, ctx))),
    getCommand: () => command,
    getToolSearch: () => toolSearch,
    getPlanTool: () => planTool,
    getActiveTools: () => activeTools,
    setActiveTools: pi.setActiveTools as unknown as ReturnType<typeof vi.fn>,
    sendUserMessage: pi.sendUserMessage as unknown as ReturnType<typeof vi.fn>,
  };
}

function makeCtx(entries: StoredEntryLike[]) {
  const notify = vi.fn();
  const setStatus = vi.fn();
  const ctx = {
    hasUI: true,
    ui: { notify, setStatus, confirm: vi.fn(async () => true) },
    getContextUsage: () => ({ tokens: 100, contextWindow: 8000, percent: 1.25 }),
    sessionManager: { getEntries: () => entries },
  } as unknown as ExtensionContext & ExtensionCommandContext;
  return { ctx, notify, setStatus };
}

describe('wireHarness', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('registers the capability tool and the /harness command', () => {
    // tool_search is gone (the user: "remove tool search entirely … a source of much
    // looping"); a named capability group replaces it.
    const f = makeFakePi(['read', 'bash']);
    wireHarness(f.pi);
    expect(f.getToolSearch()?.name).toBe('capability');
    expect(f.getCommand()).toBeDefined();
  });

  it('classifies on before_agent_start and calls setActiveTools with the preset', async () => {
    const f = makeFakePi(['read', 'write', 'edit', 'ls', 'find', 'grep', 'bash', 'python_run']);
    wireHarness(f.pi);
    const { ctx } = makeCtx(f.entries);
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    await f.fire(
      'before_agent_start',
      {
        type: 'before_agent_start',
        prompt: 'Refactor the auth module.',
        systemPrompt: '',
        systemPromptOptions: {},
      },
      ctx,
    );
    expect(f.setActiveTools).toHaveBeenCalled();
    const lastCall = f.setActiveTools.mock.calls.at(-1)?.[0] as string[];
    /*
     * The default class is NEUTRAL now, not `coding`. It still carries every
     * always-active tool — a model must never be unable to read or write a file
     * — and no longer carries `python_run` or the ls/find/grep trio, which are
     * what made an ordinary chat sound like a developer tool.
     */
    expect(lastCall).toContain('bash');
    expect(lastCall).toContain('read');
    expect(lastCall).toContain('capability');
    expect(lastCall).not.toContain('python_run');
  });

  it('returns a capability-affirming system prompt from before_agent_start (appended to the base)', async () => {
    const f = makeFakePi(['read', 'bash']);
    wireHarness(f.pi);
    const { ctx } = makeCtx(f.entries);
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    const results = await f.fire(
      'before_agent_start',
      {
        type: 'before_agent_start',
        prompt: "what's on my calendar?",
        systemPrompt: 'You are a helpful coding agent.',
        systemPromptOptions: {},
      },
      ctx,
    );
    const result = results[0] as { systemPrompt?: string } | undefined;
    expect(result?.systemPrompt).toBeDefined();
    // The base is preserved and the capability section is appended after it.
    expect(result?.systemPrompt?.startsWith('You are a helpful coding agent.')).toBe(true);
    expect(result?.systemPrompt).toContain(CAPABILITY_PROMPT_MARKER);
    expect(result?.systemPrompt).toContain('capability');
  });

  it('does NOT classify on the turn path — no utility call blocks the reply (the user)', async () => {
    const f = makeFakePi(['read', 'write', 'edit', 'ls', 'find', 'grep', 'bash', 'python_run']);
    // A mock CallModel standing in for the utility llama-server. Classification is
    // removed from the turn path, so it must NOT be invoked before generation.
    const callModel = vi.fn(async () => '{"title":"Auth refactor","class":"coding"}');
    wireHarness(f.pi, { callModel });
    const { ctx } = makeCtx(f.entries);
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    await f.fire(
      'before_agent_start',
      {
        type: 'before_agent_start',
        prompt: 'Refactor the auth module.',
        systemPrompt: '',
        systemPromptOptions: {},
      },
      ctx,
    );
    // The key latency fix: no classify/title piggyback awaited before the model
    // starts — the ~2.5s TTFT tax is gone. (Auto-naming now runs post-turn on
    // agent_end; verified live.)
    expect(callModel).not.toHaveBeenCalled();
    // The fixed default preset is neutral: the always-active set, and not the
    // coding extras.
    const tools = f.setActiveTools.mock.calls.at(-1)?.[0] as string[];
    expect(tools).toContain('bash');
    expect(tools).not.toContain('python_run');
  });

  it('agent_end settles the turn WITHOUT awaiting post-turn work', async () => {
    // Regression (the user: "the stop/pause buttons persist a few seconds after
    // generation is complete"). pi delivers agent_end to the app only after every
    // extension handler resolves, and the composer's Stop button is driven by that
    // event — so if this handler awaits the reviewer's utility-model call, Stop
    // stays up for the whole pass. Here the reviewer's callModel NEVER resolves:
    // agent_end must still settle, and the stage must already read 'done'.
    const f = makeFakePi(['read']);
    let reviewCalled = false;
    const callModel = vi.fn(() => {
      reviewCalled = true;
      return new Promise<string>(() => {}); // never resolves
    });
    // postTurnDelayMs 0: the reviewer normally waits a moment so a fast
    // follow-up can cancel it (see POST_TURN_DELAY_MS), which would keep it from
    // ever starting inside this test. What is under test is that agent_end does
    // not AWAIT it, so run it immediately and check the ordering.
    wireHarness(f.pi, { callModel, postTurnDelayMs: 0 });
    const { ctx, setStatus } = makeCtx(f.entries);
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    await f.fire(
      'before_agent_start',
      { type: 'before_agent_start', prompt: 'hi', systemPrompt: '', systemPromptOptions: {} },
      ctx,
    );

    // Would hang forever (test timeout) if the handler awaited the reviewer.
    await f.fire(
      'agent_end',
      { type: 'agent_end', messages: [{ role: 'assistant', content: 'the answer' }] },
      ctx,
    );

    // The post-turn work is deferred by a timer (0ms here) and reaches
    // 'reviewing' only once verifyTurn resolves. This block runs on FAKE timers,
    // so advance them — a real `await setTimeout` would simply never fire.
    await vi.advanceTimersByTimeAsync(20);

    const stages = setStatus.mock.calls
      .filter((c) => c[0] === 'harness')
      .map((c) => JSON.parse(c[1] as string).stage as string);
    // Completion is published UP FRONT. The reviewer's callModel here never
    // resolves, so if agent_end awaited post-turn work this test would hang
    // rather than reach this line at all — that hang IS the assertion.
    expect(stages).toContain('done');
    // Post-turn work still runs, detached: the naming pass fires on this turn
    // (no title yet) and shares the same never-resolving callModel.
    expect(reviewCalled).toBe(true);
  });

  it('an empty reply is nudged once the agent is idle — never while pi still counts it streaming', async () => {
    // MEASURED: sent from agent_end while pi still counted the agent as
    // streaming, the nudge threw "Agent is already processing" and reached the
    // person as an error toast instead of reaching the model.
    const f = makeFakePi(['read']);
    wireHarness(f.pi, { postTurnDelayMs: 60_000 });
    const { ctx } = makeCtx(f.entries);
    let idle = false;
    (ctx as unknown as { isIdle: () => boolean }).isIdle = () => idle;
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    await f.fire('agent_start', { type: 'agent_start' }, ctx);
    const asked = { role: 'user', content: [{ type: 'text', text: 'why only half?' }] };
    const empty = { role: 'assistant', stopReason: 'stop', content: [] };
    await f.fire('agent_end', { type: 'agent_end', messages: [asked, empty] }, ctx);
    expect(f.sendUserMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(f.sendUserMessage).not.toHaveBeenCalled();
    idle = true;
    await vi.advanceTimersByTimeAsync(30);
    expect(f.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(String(f.sendUserMessage.mock.calls[0]?.[0])).toMatch(/^<harness>\n[\s\S]*Answer them now\.\n<\/harness>$/);
  });

  it("the harness's own words go to the model hidden, never as the person's message", async () => {
    // The user (2026-11-23): "why is a message being automated sent on user's behalf"
    // — a failed-check steer showed in the reopened chat as their own bubble.
    const f = makeFakePi(['read']);
    const sendMessage = vi.fn();
    (f.pi as unknown as { sendMessage: typeof sendMessage }).sendMessage = sendMessage;
    wireHarness(f.pi, { postTurnDelayMs: 60_000 });
    const { ctx } = makeCtx(f.entries);
    (ctx as unknown as { isIdle: () => boolean }).isIdle = () => true;
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    await f.fire('agent_start', { type: 'agent_start' }, ctx);
    const asked = { role: 'user', content: [{ type: 'text', text: 'why only half?' }] };
    const empty = { role: 'assistant', stopReason: 'stop', content: [] };
    await f.fire('agent_end', { type: 'agent_end', messages: [asked, empty] }, ctx);
    await vi.advanceTimersByTimeAsync(30);
    expect(f.sendUserMessage).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [msg, opts] = sendMessage.mock.calls[0] ?? [];
    expect(msg).toMatchObject({ customType: 'harness-steer', display: false });
    expect(String((msg as { content: string }).content)).toMatch(/^<harness>\n[\s\S]*Answer them now\.\n<\/harness>$/);
    expect(opts).toMatchObject({ triggerTurn: true });
  });

  it('a nudge waiting for idle is dropped when the person starts a run of their own', async () => {
    const f = makeFakePi(['read']);
    wireHarness(f.pi, { postTurnDelayMs: 60_000 });
    const { ctx } = makeCtx(f.entries);
    let idle = false;
    (ctx as unknown as { isIdle: () => boolean }).isIdle = () => idle;
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    await f.fire('agent_start', { type: 'agent_start' }, ctx);
    const asked = { role: 'user', content: [{ type: 'text', text: 'why only half?' }] };
    const empty = { role: 'assistant', stopReason: 'stop', content: [] };
    await f.fire('agent_end', { type: 'agent_end', messages: [asked, empty] }, ctx);
    await f.fire('agent_start', { type: 'agent_start' }, ctx);
    idle = true;
    await vi.advanceTimersByTimeAsync(100);
    expect(f.sendUserMessage).not.toHaveBeenCalled();
  });

  it('publishes a status JSON under the "harness" key', async () => {
    const f = makeFakePi(['read']);
    wireHarness(f.pi);
    const { ctx, setStatus } = makeCtx(f.entries);
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    const statusCall = setStatus.mock.calls.find((c) => c[0] === 'harness');
    expect(statusCall).toBeDefined();
    const status = JSON.parse(statusCall?.[1] as string);
    expect(status).toMatchObject({ mode: 'reviewer', effort: 'medium' });
  });

  it('resets the plan on session_start so a new chat does not inherit the old checklist', async () => {
    const f = makeFakePi(['read']);
    wireHarness(f.pi);
    const { ctx, setStatus } = makeCtx(f.entries);
    const harnessStatus = () => {
      const last = setStatus.mock.calls.filter((c) => c[0] === 'harness').at(-1)?.[1] as string;
      return JSON.parse(last);
    };

    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    // The model publishes a checklist in session 1.
    await f
      .getPlanTool()
      ?.execute?.(
        'c',
        { plan: [{ text: 'step one', status: 'in_progress' }] },
        undefined,
        undefined,
        ctx,
      );
    expect(harnessStatus().plan).not.toBeNull();

    // "New chat" → session_start fires again; the republished plan must be empty,
    // not the previous session's leftover checklist.
    setStatus.mockClear();
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    expect(harnessStatus().plan).toBeNull();
  });

  /*
   * WAS "only at high/max". Effort is decided per MESSAGE, so this test was
   * pinning a tool that appeared and vanished between turns of one conversation
   * — and the tool list is rendered at the START of the prompt, so each flip
   * threw away the KV prefix. The user: "yes if the talk to tool isn't loaded, load
   * it." The assertion is now the opposite, and it is the point: the advertised
   * set does not move when effort does.
   */
  it('offers talk_to_manager at EVERY effort, and never takes it away', async () => {
    const f = makeFakePi(['read', 'write', 'edit', 'bash', 'talk_to_manager']);
    const handle = wireHarness(f.pi);
    const { ctx } = makeCtx(f.entries);
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    const run = (args: string) => f.getCommand()?.handler(args, ctx) ?? Promise.resolve();

    for (const effort of ['medium', 'high', 'low', 'max'] as const) {
      await run(`effort ${effort}`);
      handle.applyPreset(ctx);
      expect(f.getActiveTools(), effort).toContain('talk_to_manager');
    }
  });
});

describe('/harness command protocol', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function setup() {
    const f = makeFakePi(['read', 'bash', 'python_run']);
    const handle = wireHarness(f.pi);
    const { ctx, notify } = makeCtx(f.entries);
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    const run = (args: string) => f.getCommand()?.handler(args, ctx) ?? Promise.resolve();
    return { f, handle, ctx, notify, run };
  }

  it('set-mode changes the permission controller and persists', async () => {
    const { handle, run, f } = await setup();
    await run('set-mode bypass');
    expect(handle.controller.getMode()).toBe('bypass');
    // Persisted via appendEntry → restorable.
    const persisted = f.entries.filter((e) => e.customType === HARNESS_CONFIG_ENTRY);
    expect(persisted.at(-1)?.data).toMatchObject({ mode: 'bypass' });
  });

  it('rejects an unknown mode', async () => {
    const { run, notify, handle } = await setup();
    await run('set-mode yolo');
    expect(handle.controller.getMode()).not.toBe('yolo');
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('Unknown mode'), 'error');
  });

  it('effort updates config and reports knobs', async () => {
    const { run, handle, notify } = await setup();
    await run('effort max');
    expect(handle.getConfig().effort).toBe('max');
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('effort → max'));
  });

  it('status prints and republishes', async () => {
    const { run, notify } = await setup();
    await run('status');
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('harness status'));
  });

  it('help on empty/unknown', async () => {
    const { run, notify } = await setup();
    await run('');
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('Usage: /harness'));
  });
});

describe('wireHarness — rung-4 schema relaxation wiring', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const strict: ToolSchemaLike = {
    type: 'object',
    properties: { path: { type: 'string' } },
    required: ['path'],
  };

  it('rung 4 stores a relaxed schema that relaxedSchemaFor then returns', async () => {
    const f = makeFakePi(['read']);
    const handle = wireHarness(f.pi);
    const deps = handle.buildRepairDeps();
    expect(deps.relaxedSchemaFor?.('read')).toBeUndefined();

    // Fire rung 4 (index 1 of [rung3, rung4, rung5]) with a schema-invalid arg set.
    const rung4 = deps.extraRungs?.[1];
    expect(rung4).toBeDefined();
    const res = await rung4?.({
      raw: '{"wrong":1}',
      toolName: 'read',
      schema: strict,
      rung: 4,
      current: { wrong: 1 },
    });
    expect(res?.ok).toBe(true);
    // The tool's per-session schema is now relaxed to accept any object.
    expect(deps.relaxedSchemaFor?.('read')).toEqual({ type: 'object', additionalProperties: true });
  });

  it('clears relaxed schemas on session_start (no leak across sessions)', async () => {
    const f = makeFakePi(['read']);
    const handle = wireHarness(f.pi);
    const deps = handle.buildRepairDeps();
    await deps.extraRungs?.[1]?.({
      raw: '{"wrong":1}',
      toolName: 'read',
      schema: strict,
      rung: 4,
      current: { wrong: 1 },
    });
    expect(deps.relaxedSchemaFor?.('read')).toBeDefined();

    const { ctx } = makeCtx(f.entries);
    await f.fire('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    expect(deps.relaxedSchemaFor?.('read')).toBeUndefined();
  });
});

/*
 * THE TEAM SECTION MUST SURVIVE THE CACHE.
 *
 * canonicalSystemPrompt is computed once at warm-up, when effort is still the
 * default — so a session raised to max got `talk_to_manager` in its tool list and
 * a prompt that never mentioned a team. Measured: sysPromptChars byte-identical
 * (11675) across a max-effort run and a default-effort one.
 *
 * My first fix tracked the previous value and invalidated on a change, which
 * never fired: the first observation has nothing to compare against, and that IS
 * the transition that matters. So the check reads the cached TEXT.
 */
describe('the system prompt no longer changes mid-session', () => {
  /*
   * REPLACES 'team prompt invalidation'. That suite pinned the old behaviour:
   * the cached prompt was thrown away whenever the team appeared, so the
   * instructions changed underneath a running session and cost a full KV
   * re-prefill. The user: "ensure there's not conflicting 'mid run changes' ...
   * tampering with the system prompt/tools mid run for 'promotion'."
   *
   * The team guidance lives on the tool description now, so the prompt is
   * identical at every effort — which is exactly what this asserts.
   */
  it('builds the same prompt regardless of effort', () => {
    const base = 'You are a helpful coding agent.';
    expect(augmentSystemPrompt(base, { team: true })).toBe(augmentSystemPrompt(base));
    expect(augmentSystemPrompt(base, { team: false })).toBe(augmentSystemPrompt(base));
  });

  it('never carries the old team section', () => {
    expect(augmentSystemPrompt('Base.', { team: true })).not.toMatch(/You lead a TEAM/);
  });
});

/**
 * A MODEL'S COMMAND MUST NOT INHERIT THE FLAG THAT MAKES ELECTRON RUN AS NODE.
 *
 * pi is launched through the Electron helper with ELECTRON_RUN_AS_NODE=1, and
 * every bash command it runs inherits that. An agent asked to build a desktop
 * app — the single most common shape of this benchmark — then runs `npm start`
 * and gets a renderer that dies on startup with "Cannot destructure property
 * 'preloadScripts' of 'binding.startupData' as it is null."
 */
describe('cleanChildEnv', () => {
  it('removes the flag that only makes sense for our own child', () => {
    const out = cleanChildEnv({ PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1' });
    expect(out.ELECTRON_RUN_AS_NODE).toBeUndefined();
  });

  /* The model needs a working environment — this is a scalpel, not a scrub. */
  it('leaves everything the command actually needs', () => {
    const out = cleanChildEnv({ PATH: '/usr/bin', HOME: '/Users/x', LANG: 'en_US.UTF-8' });
    expect(out).toEqual({ PATH: '/usr/bin', HOME: '/Users/x', LANG: 'en_US.UTF-8' });
  });

  it('does not mutate the environment it was handed', () => {
    const env = { ELECTRON_RUN_AS_NODE: '1' };
    cleanChildEnv(env);
    expect(env.ELECTRON_RUN_AS_NODE).toBe('1');
  });
});

describe('withDefaultTimeout — every command comes back', () => {
  /*
   * MEASURED, run 7: an engineer ran `electron .`, which opens a window and
   * waits for a human. The run died at 66 minutes without ever reaching the
   * CEO's verification turn. pi's bash says it itself — "no default timeout".
   *
   * The first fix was a list of launcher names. The user: "the deterministic guard
   * here is again something we need to let go of, how can you make this general
   * and reliable." A clock is general: it does not care what the command is.
   */
  const fake = (impl: (p: unknown) => unknown) => ({
    execute: (_id: unknown, params: unknown) => Promise.resolve(impl(params)),
  });

  it('supplies a timeout when the model gave none', async () => {
    let seen: Record<string, unknown> | undefined;
    const t = withDefaultTimeout(
      fake((p) => {
        seen = p as Record<string, unknown>;
        return 'ok';
      }) as never,
    );
    await (t as { execute: (...a: unknown[]) => Promise<unknown> }).execute('c', {
      command: 'electron .',
    });
    expect(seen?.timeout).toBe(DEFAULT_BASH_TIMEOUT_S);
  });

  it("keeps the model's own shorter timeout", async () => {
    let seen: Record<string, unknown> | undefined;
    const t = withDefaultTimeout(
      fake((p) => {
        seen = p as Record<string, unknown>;
        return 'ok';
      }) as never,
    );
    await (t as { execute: (...a: unknown[]) => Promise<unknown> }).execute('c', {
      command: 'npm run build',
      timeout: 120,
    });
    expect(seen?.timeout).toBe(120);
  });

  /* b17-l, 2026-11-30: `motion render` with `timeout: 1200` held its call for twenty
     minutes. The clock hands a command back as a job now, so no call waits past the cap. */
  it('holds no call past the cap, whatever the model asked', async () => {
    const seen: unknown[] = [];
    const t = withDefaultTimeout(
      fake((p) => {
        seen.push((p as Record<string, unknown>).timeout);
        return 'ok';
      }) as never,
    ) as { execute: (...a: unknown[]) => Promise<unknown> };
    await t.execute('c', { command: 'motion render --name launch-v50', timeout: 1200 });
    await t.execute('c', { command: 'npm run build', timeout: 1800 });
    expect(seen).toEqual([FOREGROUND_CAP_S, FOREGROUND_CAP_S]);
    expect(FOREGROUND_CAP_S).toBe(300);
  });

  /* A generation's long clock now only raises a model's shorter ask to the cap: a
     render past it goes on as a job (bash-jobs.ts) instead of being cancelled. */
  it('raises a short clock on a generation command to the cap, and only there', async () => {
    const seen: unknown[] = [];
    const clock = (command: string): number =>
      runsCommand(command, ['media', 'svg', '3d']) ? MEDIA_BASH_TIMEOUT_S : DEFAULT_BASH_TIMEOUT_S;
    const t = withDefaultTimeout(
      fake((p) => {
        seen.push((p as Record<string, unknown>).timeout);
        return 'ok';
      }) as never,
      clock,
    ) as { execute: (...a: unknown[]) => Promise<unknown> };
    await t.execute('c', { command: 'media generate video "a paper boat"' });
    await t.execute('c', { command: 'ls assets && svg "a red heart" --out assets/heart.svg' });
    await t.execute('c', { command: 'npm run build' });
    await t.execute('c', { command: 'echo media' });
    await t.execute('c', { command: 'media generate video x', timeout: 60 });
    await t.execute('c', { command: 'npm run build', timeout: 30 });
    expect(seen).toEqual([
      FOREGROUND_CAP_S,
      FOREGROUND_CAP_S,
      DEFAULT_BASH_TIMEOUT_S,
      DEFAULT_BASH_TIMEOUT_S,
      // A model's shorter clock on one of the app's long commands is raised: a picture
      // cut at 240 s was cancelled and wasted (Inkling, 2026-11-25).
      FOREGROUND_CAP_S,
      30, // an ordinary command keeps the clock the model asked for
    ]);
  });

  /* The bare `timeout:300` pi throws says nothing a 4B can act on. */
  it('turns the raw timeout error into something actionable', async () => {
    const t = withDefaultTimeout({
      execute: () => Promise.reject(new Error('timeout:300')),
    } as never);
    await expect(
      (t as { execute: (...a: unknown[]) => Promise<unknown> }).execute('c', { command: 'x' }),
    ).rejects.toThrow(/background it with `&`|did not finish within/);
  });

  it('passes any other error straight through', async () => {
    const t = withDefaultTimeout({
      execute: () => Promise.reject(new Error('ENOENT: no such file')),
    } as never);
    await expect(
      (t as { execute: (...a: unknown[]) => Promise<unknown> }).execute('c', { command: 'x' }),
    ).rejects.toThrow(/ENOENT/);
  });
});

describe('withBackgroundOption — "this one does not return" is a choice', () => {
  /*
   * The user: "do all bash commands have background parameter set in the tool call
   * inputs by the way? that could be helpful."
   *
   * pi's bash takes only `command` and `timeout`, so backgrounding meant typing
   * `&` yourself — nothing in the tool's SHAPE suggested it, and a model that
   * did not think of it found out by hanging (run 7 died to `electron .`).
   */
  const spy = () => {
    const seen: Record<string, unknown>[] = [];
    const tool = withBackgroundOption({
      parameters: { type: 'object', properties: { command: { type: 'string' } } },
      execute: (_id: unknown, p: unknown) => {
        seen.push(p as Record<string, unknown>);
        return Promise.resolve('ok');
      },
    } as never) as unknown as {
      parameters: { properties: Record<string, unknown> };
      execute: (...a: unknown[]) => Promise<unknown>;
    };
    return { tool, seen };
  };

  it('advertises the option on the tool itself', () => {
    expect(spy().tool.parameters.properties.background).toBeDefined();
  });

  it('detaches the command and reports where the output went', async () => {
    const { tool, seen } = spy();
    await tool.execute('c', { command: 'electron .', background: true });
    const cmd = String(seen[0]?.command ?? '');
    expect(cmd).toContain('nohup');
    expect(cmd).toMatch(/&\s*echo/);
    // A short path in the workspace, named after the command (2026-11-22).
    expect(cmd).toMatch(/> \.logs\/electron-[a-z0-9]{1,5}\.log 2>&1 &/);
    expect(cmd).not.toContain('/tmp/');
    expect(seen[0]?.background).toBeUndefined();
  });

  it('leaves an ordinary command completely alone', async () => {
    const { tool, seen } = spy();
    await tool.execute('c', { command: 'npm run build' });
    expect(seen[0]?.command).toBe('npm run build');
  });
});

describe('fullNudges — the minimal default', () => {
  it('coaching nudges are off unless BOBBLE_NUDGES=full', () => {
    expect(fullNudges({})).toBe(false);
    expect(fullNudges({ BOBBLE_NUDGES: 'minimal' })).toBe(false);
    expect(fullNudges({ BOBBLE_NUDGES: 'full' })).toBe(true);
  });
});
