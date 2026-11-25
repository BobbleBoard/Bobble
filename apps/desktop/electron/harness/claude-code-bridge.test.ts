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
    // The chat file is announced first (the sidebar's pointer), then the turn starts.
    expect(r.events[0]).toMatchObject({ type: 'response', command: 'get_state' });
    expect(r.events[1]?.type).toBe('agent_start');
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

describe('ClaudeCodeBridge controls (its TUI prompts on Bobble cards)', () => {
  it('a tool approval waits for the card, and the answer goes back over stdio', async () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-ctl-'));
    let stdinText = '';
    const spawnFn = ((_bin: string, _args: string[]) => {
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
      child.pid = 999_997;
      child.kill = () => undefined;
      child.stdin.on('data', (d: Buffer) => {
        stdinText += d.toString();
        if (stdinText.includes('"control_response"') && !stdinText.includes('__done')) {
          stdinText += '__done';
          for (const l of ANSWER) child.stdout.write(`${JSON.stringify(l)}\n`);
          child.stdout.end();
          setTimeout(() => child.emit('close', 0), 5);
        }
      });
      setTimeout(() => {
        child.stdout.write(
          `${JSON.stringify({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'rm -rf build' } } })}\n`,
        );
      }, 5);
      return child;
    }) as unknown as typeof import('node:child_process').spawn;
    const events: Array<Record<string, unknown>> = [];
    let bridge: ClaudeCodeBridge | null = null;
    bridge = new ClaudeCodeBridge(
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
        spawnFn,
      },
      (e) => {
        const ev = e as unknown as Record<string, unknown>;
        events.push(ev);
        if (ev.type === 'extension_ui_request' && ev.method === 'input') {
          setTimeout(() => bridge?.respondUi(String(ev.id), { value: 'deny' }), 5);
        }
      },
    );
    await bridge.prompt('/harness set-mode ask');
    await bridge.prompt('clean the build');
    const card = events.find((e) => e.type === 'extension_ui_request' && e.method === 'input');
    expect(String(card?.placeholder)).toContain('"toolName":"bash"');
    expect(String(card?.placeholder)).toContain('rm -rf build');
    expect(stdinText).toContain('"behavior":"deny"');
    expect(stdinText).toContain('"request_id":"r1"');
  });
});
