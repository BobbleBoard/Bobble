import { describe, expect, it } from 'vitest';
import {
  createClaudeCodeTranslator,
  type PiEvent,
  type PiMessage,
  toolArgs,
} from './claude-code-events';

const ev = (event: Record<string, unknown>) => ({
  type: 'stream_event',
  event,
  session_id: 's-1',
  parent_tool_use_id: null,
});

/** A turn as Claude Code streams it: think, call Write, read its result, then answer. */
const TURN: Array<Record<string, unknown>> = [
  { type: 'system', subtype: 'init', session_id: 's-1', model: 'qfn' },
  ev({ type: 'message_start', message: { usage: { input_tokens: 10 } } }),
  ev({ type: 'content_block_start', index: 0, content_block: { type: 'thinking' } }),
  ev({
    type: 'content_block_delta',
    index: 0,
    delta: { type: 'thinking_delta', thinking: 'Make the file.' },
  }),
  ev({ type: 'content_block_stop', index: 0 }),
  ev({
    type: 'content_block_start',
    index: 1,
    content_block: { type: 'tool_use', id: 'tu1', name: 'Write' },
  }),
  ev({
    type: 'content_block_delta',
    index: 1,
    delta: { type: 'input_json_delta', partial_json: '{"file_path":"hello.txt",' },
  }),
  ev({
    type: 'content_block_delta',
    index: 1,
    delta: { type: 'input_json_delta', partial_json: '"content":"hi"}' },
  }),
  ev({ type: 'content_block_stop', index: 1 }),
  ev({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 20 } }),
  ev({ type: 'message_stop' }),
  { type: 'assistant', message: { content: [] }, session_id: 's-1', parent_tool_use_id: null },
  {
    type: 'user',
    session_id: 's-1',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'File created' }],
    },
  },
  ev({ type: 'message_start', message: {} }),
  ev({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }),
  ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Done.' } }),
  ev({ type: 'content_block_stop', index: 0 }),
  ev({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }),
  ev({ type: 'message_stop' }),
  { type: 'result', subtype: 'success', is_error: false, result: 'Done.', session_id: 's-1' },
];

function run(
  lines: Array<Record<string, unknown>>,
  end: { aborted?: boolean; error?: string } = {},
) {
  const events: PiEvent[] = [];
  const records: PiMessage[] = [];
  const t = createClaudeCodeTranslator({
    emit: (e) => events.push(e),
    record: (m) => records.push(m),
    model: 'qfn',
    now: () => 1,
  });
  t.begin();
  for (const l of lines) t.push(l);
  t.end(end);
  return { events, records, t };
}

describe('Claude Code stream → pi events', () => {
  it('a full turn: thinking, a tool and its result, the answer', () => {
    const { events, records, t } = run(TURN);
    const types = events.map((e) =>
      e.type === 'message_update'
        ? `mu:${(e.assistantMessageEvent as { type: string }).type}`
        : e.type,
    );
    expect(types[0]).toBe('agent_start');
    expect(types.at(-1)).toBe('agent_end');
    expect(types.filter((x) => x === 'turn_start')).toHaveLength(2);
    expect(types.filter((x) => x === 'turn_end')).toHaveLength(2);
    expect(types).toContain('mu:toolcall_start');
    expect(types).toContain('tool_execution_start');
    expect(types).toContain('tool_execution_end');
    expect(t.sessionId).toBe('s-1');
    expect(t.finished).toBe(true);
    // The session file gets pi's shapes, with pi's tool names and argument names.
    expect(records.map((r) => r.role)).toEqual(['assistant', 'toolResult', 'assistant']);
    const call = (records[0]?.content as Array<Record<string, unknown>>).find(
      (c) => c.type === 'toolCall',
    );
    expect(call).toMatchObject({
      id: 'tu1',
      name: 'write',
      arguments: { path: 'hello.txt', content: 'hi' },
    });
    expect(records[0]).toMatchObject({ stopReason: 'toolUse', provider: 'claude-code' });
    expect(records[1]).toMatchObject({ toolCallId: 'tu1', toolName: 'write', isError: false });
    expect(records[2]).toMatchObject({
      stopReason: 'stop',
      content: [{ type: 'text', text: 'Done.' }],
    });
  });

  it('a Stop mid-answer ends the reply as aborted', () => {
    const { records, events } = run(TURN.slice(0, 5), { aborted: true });
    expect(records.at(-1)).toMatchObject({ role: 'assistant', stopReason: 'aborted' });
    expect(events.at(-1)?.type).toBe('agent_end');
  });

  it('a process that dies says why, as a failed reply', () => {
    const { records } = run(TURN.slice(0, 1), { error: 'Connection refused' });
    expect(records.at(-1)).toMatchObject({
      stopReason: 'error',
      errorMessage: 'Connection refused',
    });
  });

  it('an error result with nothing streamed is a failed reply', () => {
    const { records } = run([
      { type: 'result', subtype: 'success', is_error: true, result: 'Prompt is too long' },
    ]);
    expect(records.at(-1)).toMatchObject({
      stopReason: 'error',
      errorMessage: 'Prompt is too long',
    });
  });

  it("a subagent's own stream is not the chat's turn", () => {
    const { events } = run([
      { ...ev({ type: 'message_start', message: {} }), parent_tool_use_id: 'task-1' },
      { type: 'result', subtype: 'success', is_error: false, result: 'ok' },
    ]);
    expect(events.filter((e) => e.type === 'turn_start')).toHaveLength(0);
  });
});

describe('toolArgs', () => {
  it("names Claude Code's arguments the way the chat reads them", () => {
    expect(toolArgs('Edit', { file_path: 'a.ts', old_string: 'x', new_string: 'y' })).toMatchObject(
      {
        path: 'a.ts',
        oldText: 'x',
        newText: 'y',
      },
    );
    expect(toolArgs('Bash', { command: 'ls' })).toEqual({ command: 'ls' });
  });
});
