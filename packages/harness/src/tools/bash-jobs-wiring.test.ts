/**
 * THE JOBS, WIRED: the real `wireHarness`, a fake pi, a real process.
 *
 * bash-jobs.test.ts proves the job keeper on its own; this proves the harness
 * puts it in the bash tool's path and answers the person's buttons: a command
 * that is still running is handed back by `/harness job background <call>`
 * (the chat's "Run in background"), the panel's payload is published under
 * `harness-jobs`, the job tools see it, `/harness job stop` ends it, and the
 * model hears about that on its next tool result.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ToolDefinition,
} from '@mariozechner/pi-coding-agent';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { wireHarness } from '../index.js';

// biome-ignore lint/suspicious/noExplicitAny: handler shapes vary per event.
type AnyHandler = (event: any, ctx: any) => any;

let dir: string;
const OLD = { home: process.env.HOME, cli: process.env.BOBBLE_TOOL_CLI };
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'jobs-wiring-'));
  process.env.HOME = dir;
  process.env.BOBBLE_TOOL_CLI = '1';
});
afterAll(() => {
  if (OLD.home === undefined) delete process.env.HOME;
  else process.env.HOME = OLD.home;
  if (OLD.cli === undefined) delete process.env.BOBBLE_TOOL_CLI;
  else process.env.BOBBLE_TOOL_CLI = OLD.cli;
  rmSync(dir, { recursive: true, force: true });
});

function rig() {
  const handlers = new Map<string, AnyHandler[]>();
  const commands = new Map<string, (args: string, ctx: unknown) => Promise<void> | void>();
  const registered = new Map<string, ToolDefinition>();
  let activeTools: string[] = [];
  const pi = {
    on: (event: string, h: AnyHandler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), h]);
    },
    registerTool: (def: ToolDefinition) => {
      registered.set(def.name, def);
    },
    registerCommand: (name: string, opts: { handler: (a: string, c: unknown) => void }) => {
      commands.set(name, opts.handler);
    },
    getAllTools: () => [...registered.keys()].map((name) => ({ name, description: name })),
    getActiveTools: () => activeTools,
    setActiveTools: (names: string[]) => {
      activeTools = names;
    },
    appendEntry: () => {},
    sendUserMessage: () => {},
  } as unknown as ExtensionAPI;
  const setStatus = vi.fn();
  const ctx = {
    hasUI: true,
    cwd: dir,
    ui: { notify: vi.fn(), confirm: vi.fn(async () => true), setStatus, input: async () => '' },
    getContextUsage: () => ({ tokens: 1, contextWindow: 100, percent: 1 }),
    sessionManager: {
      getEntries: () => [],
      getSessionId: () => 'chat-1',
      getSessionFile: () => undefined,
    },
    abort: vi.fn(),
  } as unknown as ExtensionContext & ExtensionCommandContext;
  wireHarness(pi);
  const fire = (event: string, e: unknown) =>
    Promise.all((handlers.get(event) ?? []).map((h) => h(e, ctx)));
  const command = (line: string) => commands.get('harness')?.(line, ctx);
  return { fire, command, registered, setStatus, ctx };
}

const textOf = (r: unknown) =>
  ((r as { content?: { type: string; text?: string }[] }).content ?? [])
    .map((c) => c.text ?? '')
    .join('');

describe('background jobs, wired into the harness', () => {
  it('Run in background → a job the panel shows, the tools list, Stop ends, the model hears', async () => {
    const r = rig();
    await r.fire('session_start', { type: 'session_start', reason: 'startup' });
    await r.command(`workspace ${dir}`);

    const bash = r.registered.get('bash') as unknown as {
      execute: (...a: unknown[]) => Promise<unknown>;
      parameters: { properties: Record<string, unknown> };
    };
    expect(bash.parameters.properties.background).toBeDefined();
    for (const name of ['job_list', 'job_output', 'job_input', 'job_stop', 'job_wait']) {
      expect(r.registered.has(name)).toBe(true);
    }

    // A command still at work when the person presses "Run in background".
    const pending = bash.execute(
      'call-wired',
      { command: 'echo starting; sleep 30' },
      undefined,
      undefined,
      r.ctx,
    );
    await new Promise((res) => setTimeout(res, 400));
    await r.command('job background call-wired');
    const result = textOf(await pending);
    expect(result).toContain('starting');
    expect(result).toMatch(/so it is now background job (\d+), still running/);
    const id = Number(/background job (\d+)/.exec(result)?.[1]);
    expect(result).toContain(`\`job stop ${id}\``);

    // The panel's payload, this chat's jobs.
    await new Promise((res) => setTimeout(res, 400));
    const published = r.setStatus.mock.calls.filter((c) => c[0] === 'harness-jobs').pop();
    const payload = JSON.parse(String(published?.[1])) as {
      jobs: { id: number; state: string; reason: string; session: string }[];
    };
    expect(payload.jobs.find((j) => j.id === id)).toMatchObject({
      state: 'running',
      reason: 'person',
      session: 'chat-1',
    });

    // The tools see it.
    const list = r.registered.get('job_list') as unknown as {
      execute: (...a: unknown[]) => Promise<unknown>;
    };
    expect(textOf(await list.execute('t1', {}, undefined, undefined, r.ctx))).toContain('sleep 30');

    // The panel's Stop, then the model's next tool result carries the news.
    await r.command(`job stop ${id}`);
    await new Promise((res) => setTimeout(res, 1500));
    // Every tool_result handler answers; the job line rides in one of them.
    const answers = await r.fire('tool_result', {
      toolName: 'read',
      content: [{ type: 'text', text: 'file contents' }],
      isError: false,
    });
    const all = answers.map((x) => JSON.stringify(x ?? '')).join(' ');
    expect(all).toContain(`Background job ${id}`);
    expect(all).toContain('was stopped by the person');
  }, 20_000);
});
