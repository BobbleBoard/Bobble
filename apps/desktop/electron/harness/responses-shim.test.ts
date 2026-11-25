import { describe, expect, it } from 'vitest';
import { ChatToResponses, chatTools, requestToChat, startResponsesShim } from './responses-shim';

const events = (raw: string) =>
  raw
    .split('\n\n')
    .filter((b) => b.trim() !== '')
    .map((b) =>
      JSON.parse(
        b
          .split('\n')
          .find((l) => l.startsWith('data: '))
          ?.slice(6) ?? '{}',
      ),
    );

describe('requestToChat', () => {
  it('turns instructions, messages, calls and their outputs into chat messages', () => {
    const { chat } = requestToChat(
      {
        instructions: 'You are Codex.',
        input: [
          {
            type: 'message',
            role: 'developer',
            content: [{ type: 'input_text', text: 'Be brief.' }],
          },
          { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'list files' }] },
          { type: 'reasoning', id: 'r1', summary: [] },
          { type: 'function_call', call_id: 'c1', name: 'shell', arguments: '{"command":["ls"]}' },
          { type: 'function_call_output', call_id: 'c1', output: 'a.txt' },
        ],
        tools: [{ type: 'function', name: 'shell', parameters: { type: 'object' } }],
      },
      'm',
    );
    const msgs = chat.messages as Array<Record<string, unknown>>;
    expect(msgs.map((m) => m.role)).toEqual(['system', 'system', 'user', 'assistant', 'tool']);
    expect(msgs[3]).toMatchObject({ tool_calls: [{ id: 'c1', function: { name: 'shell' } }] });
    expect(msgs[4]).toMatchObject({ tool_call_id: 'c1', content: 'a.txt' });
    expect(chat).toMatchObject({ model: 'm', stream: true, tool_choice: 'auto' });
  });

  it('offers a freeform (custom) tool as one string argument', () => {
    const { tools, custom } = chatTools([
      { type: 'custom', name: 'apply_patch', description: 'Patch' },
      { type: 'web_search' },
    ]);
    expect(custom.has('apply_patch')).toBe(true);
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({
      function: { name: 'apply_patch', parameters: { required: ['input'] } },
    });
  });

  it('keeps pictures as image parts', () => {
    const { chat } = requestToChat(
      {
        input: [
          {
            type: 'message',
            role: 'user',
            content: [
              { type: 'input_text', text: 'see' },
              { type: 'input_image', image_url: 'data:image/png;base64,AA' },
            ],
          },
        ],
      },
      'm',
    );
    expect((chat.messages as Array<{ content: unknown }>)[0]?.content).toEqual([
      { type: 'text', text: 'see' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } },
    ]);
  });
});

describe('ChatToResponses', () => {
  it('streams thinking, text and a tool call as Responses events, then completes', () => {
    let raw = '';
    const out = new ChatToResponses(
      (s) => {
        raw += s;
      },
      new Set(['apply_patch']),
      'm',
    );
    out.push({ choices: [{ delta: { reasoning_content: 'hmm' } }] });
    out.push({ choices: [{ delta: { content: 'Running ls.' } }] });
    out.push({
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id: 'call_1', function: { name: 'shell', arguments: '{"command":' } },
            ],
          },
        },
      ],
    });
    out.push({
      choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '["ls"]}' } }] } }],
    });
    out.push({
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 1,
                id: 'call_2',
                function: { name: 'apply_patch', arguments: '{"input":"*** Begin Patch"}' },
              },
            ],
          },
        },
      ],
    });
    out.push({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
    out.finish();
    const ev = events(raw);
    const types = ev.map((e) => e.type);
    expect(types[0]).toBe('response.created');
    expect(types).toContain('response.reasoning_text.delta');
    expect(types).toContain('response.output_text.delta');
    expect(types).toContain('response.function_call_arguments.delta');
    expect(types.at(-1)).toBe('response.completed');
    const done = ev.at(-1)?.response as {
      output: Array<Record<string, unknown>>;
      usage: Record<string, unknown>;
    };
    expect(done.output.map((o) => o.type)).toEqual([
      'reasoning',
      'message',
      'function_call',
      'custom_tool_call',
    ]);
    expect(done.output[2]).toMatchObject({
      call_id: 'call_1',
      name: 'shell',
      arguments: '{"command":["ls"]}',
    });
    expect(done.output[3]).toMatchObject({
      call_id: 'call_2',
      name: 'apply_patch',
      input: '*** Begin Patch',
    });
    expect(done.usage).toMatchObject({ input_tokens: 10, output_tokens: 5 });
    // Sequence numbers count up with no gaps.
    expect(ev.map((e) => e.sequence_number)).toEqual(ev.map((_, i) => i));
  });
});

describe('startResponsesShim', () => {
  it('serves /v1/responses from a chat-completions stream', async () => {
    const sse = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'hi' } }] })}`,
      'data: [DONE]',
      '',
    ].join('\n\n');
    let sent: Record<string, unknown> | null = null;
    const fakeFetch = (async (_url: string, init: { body: string }) => {
      sent = JSON.parse(init.body);
      return new Response(sse, { status: 200 });
    }) as unknown as typeof fetch;
    const shim = await startResponsesShim(
      () => ({ baseUrl: 'http://x', apiKey: 'k', model: 'm' }),
      fakeFetch,
    );
    try {
      const res = await fetch(`${shim.url}/responses`, {
        method: 'POST',
        body: JSON.stringify({ model: 'whatever', input: 'say hi', stream: true }),
      });
      const ev = events(await res.text());
      expect(ev.at(-1)?.type).toBe('response.completed');
      expect(
        (ev.at(-1)?.response as { output: Array<{ content: Array<{ text: string }> }> }).output[0]
          ?.content[0]?.text,
      ).toBe('hi');
      expect(sent).toMatchObject({ model: 'm', messages: [{ role: 'user', content: 'say hi' }] });
    } finally {
      shim.close();
    }
  });
});
