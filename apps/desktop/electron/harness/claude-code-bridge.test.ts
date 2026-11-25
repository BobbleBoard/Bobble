import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { ClaudeCodeBridge, transcriptOf } from './claude-code-bridge';

/** A stand-in for `claude -p`: records what it was given, answers with `lines`. */
function fakeClaude(lines: Array<Record<string, unknown>>) {
  const calls: Array<{ args: string[]; env: NodeJS.ProcessEnv; stdin: string }> = [];
  const spawnFn = ((_bin: string, args: string[], opts: { env: NodeJS.ProcessEnv }) => {
    const child = new EventEmitter() as EventEmitter & {
      stdin: PassThrough;
      stdout: PassThrough;
      stderr: PassThrough;
      pid: number;
      kill: () => void;
    };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.pid = 999_999;
    child.kill = () => undefined;
    const call = { args, env: opts.env, stdin: '' };
    calls.push(call);
    child.stdin.on('data', (d: Buffer) => {
      call.stdin += d.toString();
    });
    setTimeout(() => {
      for (const l of lines) child.stdout.write(`${JSON.stringify(l)}\n`);
      child.stdout.end();
      setTimeout(() => child.emit('close', 0), 5);
    }, 5);
    return child;
  }) as unknown as typeof import('node:child_process').spawn;
  return { spawnFn, calls };
}

const ANSWER = [
  { type: 'system', subtype: 'init', session_id: 'cc-1' },
  {
    type: 'stream_event',
    session_id: 'cc-1',
    parent_tool_use_id: null,
    event: { type: 'message_start', message: {} },
  },
  {
    type: 'stream_event',
    session_id: 'cc-1',
    parent_tool_use_id: null,
    event: { type: 'content_block_start', index: 0, content_block: { type: 'text' } },
  },
  {
    type: 'stream_event',
    session_id: 'cc-1',
    parent_tool_use_id: null,
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi.' } },
  },
  {
    type: 'stream_event',
    session_id: 'cc-1',
    parent_tool_use_id: null,
    event: { type: 'message_stop' },
  },
  { type: 'result', subtype: 'success', is_error: false, result: 'Hi.', session_id: 'cc-1' },
];

function rig(lines = ANSWER) {
  const home = mkdtempSync(join(tmpdir(), 'cc-bridge-'));
  const fake = fakeClaude(lines);
  const events: Array<{ type: string }> = [];
  const bridge = new ClaudeCodeBridge(
    {
      cwd: join(home, 'work'),
      sessionsDir: join(home, 'sessions'),
      bin: '/usr/bin/false',
      configDir: join(home, 'cc'),
      idsFile: join(home, 'ids.json'),
      endpoint: () => ({
        baseUrl: 'http://127.0.0.1:9',
        model: 'm',
        apiKey: 'k',
        contextWindow: 65536,
        maxTokens: 8192,
      }),
      spawnFn: fake.spawnFn,
    },
    (e) => events.push(e as unknown as { type: string }),
  );
  return { home, bridge, events, calls: fake.calls };
}

describe('ClaudeCodeBridge', () => {
  it('runs a message, writes the chat as a pi session, and remembers Claude Code’s session', async () => {
    const r = rig();
    await r.bridge.prompt('say hi');
    const state = (await r.bridge.send({ type: 'get_state' })).data as { sessionFile: string };
    const lines = readFileSync(state.sessionFile, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ type: 'session', version: 3 });
    expect(lines.slice(1).map((l) => l.message.role)).toEqual(['user', 'assistant']);
    expect(lines[2].parentId).toBe(lines[1].id);
    expect(JSON.parse(readFileSync(join(r.home, 'ids.json'), 'utf8'))[state.sessionFile]).toBe(
      'cc-1',
    );
    expect(r.events[0]?.type).toBe('agent_start');
    expect(r.events.at(-1)?.type).toBe('agent_end');
    // Pointed at the chat's model, apart from the person's own Claude Code, and quiet.
    const env = r.calls[0]?.env ?? {};
    expect(env.ANTHROPIC_BASE_URL).toBe('http://127.0.0.1:9');
    expect(env.CLAUDE_CONFIG_DIR).toBe(join(r.home, 'cc'));
    expect(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC).toBe('1');
    expect(r.calls[0]?.args).toContain('--include-partial-messages');
    expect(r.calls[0]?.args).toContain('WebSearch');
  });

  it('the next message resumes Claude Code’s own session', async () => {
    const r = rig();
    await r.bridge.prompt('one');
    await r.bridge.prompt('two');
    expect(r.calls[1]?.args.join(' ')).toContain('--resume cc-1');
  });

  it("keeps the app's own /harness commands to itself", async () => {
    const r = rig();
    await r.bridge.prompt('/harness set-mode ask');
    expect(r.calls).toHaveLength(0);
    await r.bridge.prompt('go');
    expect(r.calls[0]?.args).toContain('acceptEdits');
  });

  it('a chat it has not seen is handed over as a transcript', async () => {
    const r = rig();
    await r.bridge.prompt('one');
    // A fork (an edit) makes a chat Claude Code has no session for.
    const forkMsgs = (await r.bridge.send({ type: 'get_fork_messages' })).data as {
      messages: Array<{ entryId: string }>;
    };
    expect(forkMsgs.messages).toHaveLength(1);
    await r.bridge.prompt('two');
    await r.bridge.send({ type: 'new_session' });
    await r.bridge.prompt('three');
    expect(r.calls[2]?.stdin).not.toContain('Earlier in this conversation');
    expect(
      transcriptOf([
        { role: 'user', content: 'a' },
        { role: 'assistant', content: [{ type: 'text', text: 'b' }] },
      ]),
    ).toBe('User: a\n\nAssistant: b');
  });
});
