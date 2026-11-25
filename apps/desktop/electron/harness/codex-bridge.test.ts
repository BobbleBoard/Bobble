import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { CodexBridge } from './codex-bridge';
import { CodexTranslator } from './codex-events';

type J = Record<string, unknown>;

/**
 * A stand-in for `codex app-server`: answers initialize / thread/start / turn/start, then
 * plays a turn that asks to run a command, waits for the answer, runs it and completes.
 */
function fakeCodex() {
  const sent: J[] = [];
  const spawnFn = ((_bin: string, args: string[]) => {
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
    child.pid = 999_998;
    child.kill = () => undefined;
    const out = (m: J) => child.stdout.write(`${JSON.stringify(m)}\n`);
    let buf = '';
    child.stdin.on('data', (d: Buffer) => {
      buf += d.toString();
      let nl = buf.indexOf('\n');
      while (nl !== -1) {
        const m = JSON.parse(buf.slice(0, nl)) as J;
        buf = buf.slice(nl + 1);
        nl = buf.indexOf('\n');
        sent.push(m);
        if (m.method === 'initialize') out({ id: m.id, result: { userAgent: 'fake' } });
        if (m.method === 'thread/start')
          out({ id: m.id, result: { thread: { id: 'th-1' }, args } });
        if (m.method === 'turn/start') {
          out({ id: m.id, result: { turn: { id: 'tu-1', status: 'inProgress' } } });
          const tid = { threadId: 'th-1', turnId: 'tu-1' };
          out({ method: 'turn/started', params: { ...tid, turn: { id: 'tu-1' } } });
          out({
            method: 'item/started',
            params: { ...tid, item: { type: 'reasoning', id: 'r1' } },
          });
          out({
            method: 'item/reasoning/textDelta',
            params: { ...tid, itemId: 'r1', delta: 'List the files.' },
          });
          out({
            method: 'item/completed',
            params: { ...tid, item: { type: 'reasoning', id: 'r1', summary: [], content: [] } },
          });
          out({
            id: 'srv-1',
            method: 'item/commandExecution/requestApproval',
            params: { ...tid, itemId: 'c1', command: 'ls', reason: 'needs to look' },
          });
        }
        if (m.id === 'srv-1') {
          const tid = { threadId: 'th-1', turnId: 'tu-1' };
          out({
            method: 'item/started',
            params: {
              ...tid,
              item: {
                type: 'commandExecution',
                id: 'c1',
                command: 'ls',
                cwd: '/w',
                status: 'inProgress',
              },
            },
          });
          out({
            method: 'item/completed',
            params: {
              ...tid,
              item: {
                type: 'commandExecution',
                id: 'c1',
                command: 'ls',
                cwd: '/w',
                status: 'completed',
                exitCode: 0,
                aggregatedOutput: 'a.txt',
              },
            },
          });
          out({
            method: 'item/started',
            params: { ...tid, item: { type: 'agentMessage', id: 'm1', text: '' } },
          });
          out({
            method: 'item/agentMessage/delta',
            params: { ...tid, itemId: 'm1', delta: 'One file: a.txt.' },
          });
          out({
            method: 'item/completed',
            params: { ...tid, item: { type: 'agentMessage', id: 'm1', text: 'One file: a.txt.' } },
          });
          out({
            method: 'turn/completed',
            params: { threadId: 'th-1', turn: { id: 'tu-1', status: 'completed', error: null } },
          });
        }
      }
    });
    return child;
  }) as unknown as typeof import('node:child_process').spawn;
  return { spawnFn, sent };
}

describe('CodexBridge', () => {
  it('runs a turn, puts its approval on a card, and writes the chat as a pi session', async () => {
    const home = mkdtempSync(join(tmpdir(), 'codex-bridge-'));
    const fake = fakeCodex();
    const events: J[] = [];
    let bridge: CodexBridge | null = null;
    bridge = new CodexBridge(
      {
        cwd: join(home, 'work'),
        sessionsDir: join(home, 'sessions'),
        bin: '/usr/bin/false',
        home: join(home, 'codex'),
        idsFile: join(home, 'ids.json'),
        endpoint: () => ({
          baseUrl: 'http://127.0.0.1:9',
          model: 'm',
          apiKey: 'k',
          contextWindow: 32768,
          maxTokens: 4096,
        }),
        spawnFn: fake.spawnFn,
      },
      (e) => {
        const ev = e as unknown as J;
        events.push(ev);
        // The person answers the card: allow for this chat.
        if (ev.type === 'extension_ui_request' && ev.method === 'input') {
          setTimeout(() => bridge?.respondUi(String(ev.id), { value: 'session' }), 5);
        }
      },
    );
    await bridge.prompt('what files are here?');
    const card = events.find((e) => e.type === 'extension_ui_request' && e.method === 'input');
    expect(String(card?.placeholder)).toContain('BOBBLE_PERMISSION::v1::');
    expect(fake.sent.find((m) => m.id === 'srv-1')).toMatchObject({
      result: { decision: 'acceptForSession' },
    });
    // Pointed at the shim (loopback), with Codex's own home and the proxy kept off loopback.
    const start = fake.sent.find((m) => m.method === 'thread/start');
    expect(start).toMatchObject({ params: { modelProvider: 'bobble', model: 'm' } });
    const state = (await bridge.send({ type: 'get_state' })).data as { sessionFile: string };
    const lines = readFileSync(state.sessionFile, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines.slice(1).map((l) => l.message.role)).toEqual([
      'user',
      'assistant',
      'toolResult',
      'assistant',
    ]);
    expect(lines[2].message.content.find((c: J) => c.type === 'toolCall')).toMatchObject({
      name: 'bash',
      arguments: { command: 'ls' },
    });
    expect(JSON.parse(readFileSync(join(home, 'ids.json'), 'utf8'))[state.sessionFile]).toBe(
      'th-1',
    );
    expect(events.at(-1)?.type).toBe('agent_end');
    bridge.dispose();
  });
});

describe('CodexTranslator', () => {
  it('a failed turn ends the reply as an error with its message', () => {
    const records: J[] = [];
    const t = new CodexTranslator({
      emit: () => undefined,
      record: (m) => records.push(m),
      model: 'm',
    });
    t.begin();
    t.notify('error', { error: { message: 'model server down' }, willRetry: false });
    t.notify('turn/completed', { turn: { status: 'failed', error: null } });
    expect(records.at(-1)).toMatchObject({
      role: 'assistant',
      stopReason: 'error',
      errorMessage: 'model server down',
    });
  });

  it('an interrupted turn ends aborted', () => {
    const records: J[] = [];
    const t = new CodexTranslator({
      emit: () => undefined,
      record: (m) => records.push(m),
      model: 'm',
    });
    t.begin();
    t.notify('item/started', { item: { type: 'agentMessage', id: 'x' } });
    t.notify('turn/completed', { turn: { status: 'interrupted' } });
    expect(records.at(-1)).toMatchObject({ stopReason: 'aborted' });
  });
});
