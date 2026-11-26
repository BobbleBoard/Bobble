import type { Context, Message } from '@mariozechner/pi-ai';
import { describe, expect, it } from 'vitest';
import {
  cleanProviderError,
  conversationKey,
  dropStaleScreenshots,
  elidedArgument,
  estimateTokens,
  IMAGE_TOKEN_ESTIMATE,
  isElidedArgument,
  OVERFLOW_THOUGHT_PLACEHOLDER,
  OVERFLOW_TRIM_PLACEHOLDER,
  parseContextOverflow,
  rememberTrimTarget,
  requestChars,
  STALE_SHOT_PLACEHOLDER,
  serverWords,
  stickyTrimTarget,
  streamErrorMessage,
  TRIM_SLACK_FRACTION,
  trimContextForOverflow,
} from './context-trim.js';

/** A tool-result message whose text is `chars` long (so token cost is known). */
function toolResult(id: string, chars: number): Message {
  return {
    role: 'toolResult',
    toolCallId: id,
    toolName: 'bash',
    content: [{ type: 'text', text: 'x'.repeat(chars) }],
    isError: false,
    timestamp: 0,
  };
}

const user = (text: string): Message => ({ role: 'user', content: text, timestamp: 0 });

function ctx(messages: Message[]): Context {
  return { systemPrompt: 'sys', messages, tools: [] };
}

/** Text of the tool-result message at `i` (test-only accessor). */
function textAt(context: Context, i: number): string {
  const msg = context.messages[i];
  if (msg === undefined || msg.role !== 'toolResult') throw new Error(`no toolResult at ${i}`);
  const part = msg.content[0];
  return part !== undefined && part.type === 'text' ? part.text : '';
}

describe('parseContextOverflow', () => {
  it('parses the structured exceed_context_size_error body', () => {
    const body = JSON.stringify({
      error: {
        code: 400,
        message: 'request (32978 tokens) exceeds the available context size (32768 tokens)',
        type: 'exceed_context_size_error',
        n_prompt_tokens: 32978,
        n_ctx: 32768,
      },
    });
    expect(parseContextOverflow(body)).toEqual({ nCtx: 32768, nPromptTokens: 32978 });
  });

  it('falls back to the human message when the fields are absent', () => {
    const body =
      'request (40000 tokens) exceeds the available context size (32768 tokens), try increasing it';
    expect(parseContextOverflow(body)).toEqual({ nCtx: 32768, nPromptTokens: 40000 });
  });

  it('reads the OpenAI wording vLLM and Kapitsa use', () => {
    const body = JSON.stringify({
      error: {
        message:
          "This model's maximum context length is 16382 tokens. However, your messages resulted in 16722 tokens. Please reduce the length of the messages.",
        type: 'invalid_request_error',
      },
    });
    expect(parseContextOverflow(body)).toEqual({ nCtx: 16382, nPromptTokens: 16722 });
  });

  it('returns undefined for a non-overflow error', () => {
    expect(parseContextOverflow('{"error":{"message":"bad request","code":400}}')).toBeUndefined();
    expect(parseContextOverflow('Internal Server Error')).toBeUndefined();
    expect(parseContextOverflow('')).toBeUndefined();
  });
});

describe('trimContextForOverflow', () => {
  it('drops the OLDEST tool results first, preserving user messages + recent turns', () => {
    const messages = [
      user('do a thing'),
      toolResult('t1', 8_000), // oldest, ~2000 tok
      user('and another'),
      toolResult('t2', 8_000), // ~2000 tok
      toolResult('t3', 8_000), // newest
    ];
    // Ask for ~2000 tokens: exactly the first tool result should go.
    const { context, trimmedCount } = trimContextForOverflow(ctx(messages), 1_500);
    expect(trimmedCount).toBe(1);
    // Oldest tool result trimmed…
    expect(textAt(context, 1)).toBe(OVERFLOW_TRIM_PLACEHOLDER);
    // …newer ones and every user message untouched.
    expect(textAt(context, 3)).toHaveLength(8_000);
    expect(textAt(context, 4)).toHaveLength(8_000);
    expect(context.messages[0]).toEqual(messages[0]);
    expect(context.messages[2]).toEqual(messages[2]);
  });

  it('keeps shedding across multiple passes until the target is met (idempotent)', () => {
    const messages = [
      toolResult('t1', 8_000),
      toolResult('t2', 8_000),
      toolResult('t3', 8_000),
      toolResult('t4', 8_000),
    ];
    // Target > one result → two get trimmed in a single pass, oldest first.
    const pass1 = trimContextForOverflow(ctx(messages), 3_000);
    expect(pass1.trimmedCount).toBe(2);
    // A second pass skips placeholders and trims the next still-full one.
    const pass2 = trimContextForOverflow(pass1.context, 1_000);
    expect(pass2.trimmedCount).toBe(1);
    // Only the NEWEST is left full, and it is never trimmed: a third pass is a
    // no-op (never loops forever) and the model can still read what it just ran.
    const pass3 = trimContextForOverflow(pass2.context, 3_000);
    expect(pass3.trimmedCount).toBe(0);
    expect(pass3.context).toBe(pass2.context);
  });

  it('never blanks the newest result, and sheds older thoughts before results', () => {
    /* Inkling (2026-11-25): 215K characters of thinking filled the window and the old
       order trimmed results first, down to the newest; every command it ran then came
       back as the placeholder and it cycled three commands 20-30 times. */
    const think = {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'x'.repeat(40_000) },
        { type: 'toolCall', id: 'c', name: 'bash', arguments: { command: 'ls' } },
      ],
    } as unknown as Message;
    const last = {
      role: 'assistant',
      content: [{ type: 'text', text: 'now' }],
    } as unknown as Message;
    const r = trimContextForOverflow(ctx([think, toolResult('a', 8_000), last]), 5_000);
    const kept = r.context.messages[1] as { content: { text?: string }[] };
    expect(kept.content[0]?.text).not.toBe(OVERFLOW_TRIM_PLACEHOLDER);
    const first = r.context.messages[0] as { content: { type: string }[] };
    expect(first.content.some((b) => b.type === 'thinking')).toBe(false);
  });

  it('a step added at the end never changes what the same target trims before it (prefix-stable)', () => {
    /* Flash-Next (2026-11-25): "every older thought, then results" moved with each new
       step — one more thought became older, the same target needed one result fewer,
       and a result trimmed last request came back; the engine re-read 47K tokens a
       step. In message order the earlier trims cannot move. */
    const step = (n: number): Message[] => [
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: `step ${n} `.repeat(300) },
          { type: 'toolCall', id: `c${n}`, name: 'bash', arguments: { command: `run ${n}` } },
        ],
      } as unknown as Message,
      toolResult(`c${n}`, 6_000),
    ];
    const history = (steps: number): Message[] => [
      user('make a motion graphic'),
      ...Array.from({ length: steps }, (_, n) => step(n)).flat(),
    ];
    const target = 9_000;
    for (let steps = 12; steps < 20; steps++) {
      const before = trimContextForOverflow(ctx(history(steps)), target).context.messages;
      const after = trimContextForOverflow(ctx(history(steps + 1)), target).context.messages;
      // Everything the first trim reached is the same in the second.
      const reached = before.findIndex((m, i) => JSON.stringify(m) === JSON.stringify(history(steps)[i]) && i > 8);
      const upTo = reached === -1 ? before.length - 2 : reached;
      expect(JSON.stringify(after.slice(0, upTo))).toBe(JSON.stringify(before.slice(0, upTo)));
    }
  });

  it('long arguments are elided in the same pass, so they stay put as steps are added', () => {
    /* Flash-Next at 270 steps (2026-11-25): with every old thought and result already
       gone, argument elisions came from a later stage that moved with the newest
       results and flipped on every other request. */
    const step = (n: number): Message[] => [
      {
        role: 'assistant',
        content: [
          { type: 'toolCall', id: `c${n}`, name: 'write', arguments: { path: `f${n}.html`, content: `<p>${n}</p>`.repeat(600) } },
        ],
      } as unknown as Message,
      // Results of different sizes, as real ones are: the newest few then free a
      // different amount each step, which is what moved a later argument stage.
      toolResult(`c${n}`, 400 + ((n * 7919) % 5000)),
    ];
    const history = (steps: number): Message[] => [user('make a page'), ...Array.from({ length: steps }, (_, n) => step(n)).flat()];
    // More than every result is worth, so the arguments must go too.
    const target = 22_000;
    for (let steps = 14; steps < 20; steps++) {
      const before = trimContextForOverflow(ctx(history(steps)), target).context.messages;
      const after = trimContextForOverflow(ctx(history(steps + 1)), target).context.messages;
      const upTo = before.length - 2 * 4; // the newest few steps may differ
      expect(JSON.stringify(after.slice(0, upTo))).toBe(JSON.stringify(before.slice(0, upTo)));
    }
  });

  it('is a no-op (returns the same context) when there is nothing to trim', () => {
    const messages = [user('hi'), toolResult('t', 4)]; // tiny result — not worth trimming
    const input = ctx(messages);
    const result = trimContextForOverflow(input, 5_000);
    expect(result.trimmedCount).toBe(0);
    expect(result.removedTokens).toBe(0);
    expect(result.context).toBe(input);
  });

  it('does not mutate the input context', () => {
    const messages = [toolResult('t', 8_000)];
    const input = ctx(messages);
    trimContextForOverflow(input, 1_000);
    expect(textAt(input, 0)).toHaveLength(8_000);
  });

  it('elides the long arguments of older calls when tool output was not the bulk (MEASURED: Ling 3.0 Tiny)', () => {
    const svg = `<svg>${'<circle r="1"/>'.repeat(1_000)}</svg>`;
    const write = (id: string): Message => ({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Let me try again. '.repeat(100) },
        { type: 'toolCall', id, name: 'write', arguments: { path: 'a.svg', content: svg } },
      ],
      api: 'openai-completions',
      provider: 'llamacpp',
      model: 'm',
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'toolUse',
      timestamp: 0,
    });
    const refused = (id: string) => toolResult(id, 120);
    const messages = [
      user('why is the area of a circle πr²?'),
      write('w1'),
      refused('w1'),
      write('w2'),
      refused('w2'),
      write('w3'),
      refused('w3'),
    ];
    const { context, removedTokens } = trimContextForOverflow(ctx(messages), 6_000);
    expect(removedTokens).toBeGreaterThanOrEqual(6_000);
    const argsAt = (i: number) => {
      const m = context.messages[i];
      if (m?.role !== 'assistant') throw new Error('not assistant');
      const call = m.content.find((b) => b.type === 'toolCall');
      return call?.type === 'toolCall' ? call.arguments : {};
    };
    // The oldest write's bulk is gone, its path kept, its START kept and the rest's size said.
    expect(argsAt(1)).toEqual({ path: 'a.svg', content: elidedArgument(svg.length, svg) });
    const kept = (argsAt(1) as { content: string }).content;
    expect(kept.startsWith(svg.slice(0, 160))).toBe(true);
    expect(kept).toMatch(
      new RegExp(`… \\[${svg.length - 160} more chars elided to fit context\\]$`),
    );
    expect(isElidedArgument(kept)).toBe(true);
    // The step the model is on stays whole; the person's words are never touched.
    expect(argsAt(5)).toEqual({ path: 'a.svg', content: svg });
    expect(context.messages[0]).toEqual(messages[0]);
    // The older thoughts went with them (a thought is read before the call it leads to),
    // WHOLE, with no marker left for the model to imitate (2026-11-22)…
    const first = context.messages[1];
    expect(
      first?.role === 'assistant' ? first.content.some((b) => b.type === 'thinking') : true,
    ).toBe(false);
    expect(JSON.stringify(context.messages)).not.toContain(OVERFLOW_THOUGHT_PLACEHOLDER);
    const again = { context };
    // …and when even that is not enough, whole older steps go (FLIP run 18),
    // a note in their place, the task and the step the model is on kept.
    const last = trimContextForOverflow(again.context, 50_000);
    const roles = last.context.messages.map((m) => m.role);
    expect(roles[0]).toBe('user');
    expect(last.context.messages[0]).toEqual(messages[0]);
    const note = last.context.messages[1];
    expect(
      note?.role === 'assistant' && note.content[0]?.type === 'text' ? note.content[0].text : '',
    ).toMatch(/^\[Earlier steps trimmed to fit context\. 2 of them ran 2 command\(s\)/);
    // The step the model is on (w3 and its result) is still there, whole.
    expect(roles.slice(-2)).toEqual(['assistant', 'toolResult']);
    // Never half a pair: no tool result is left without its call.
    expect(roles[2]).toBe('assistant');
  });
});

describe('estimateTokens', () => {
  it('is chars / 4 rounded up', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
  });
});

describe('cleanProviderError', () => {
  it('never contains a raw HTTP/JSON blob', () => {
    const overflow = cleanProviderError(400, { nCtx: 32768, nPromptTokens: 40000 });
    expect(overflow).toContain('too long');
    expect(overflow).not.toContain('{');
    expect(overflow).not.toContain('n_ctx');

    const generic = cleanProviderError(500, undefined);
    expect(generic).toContain('HTTP 500');
    expect(generic).not.toContain('{');
  });
});

describe('dropStaleScreenshots', () => {
  it('a picture of a file stays: read crops and generated pictures never go stale', () => {
    /* Inkling (2026-11-25) read crops of one sheet; each was replaced as a "screenshot"
       when it read the next, and it re-cropped the same panel five times. */
    const pic = (id: string, text: string) =>
      ({
        role: 'toolResult' as const,
        toolCallId: id,
        toolName: 'read',
        output: '',
        isError: false,
        content: [
          { type: 'text' as const, text },
          { type: 'image' as const, data: 'AAAA', mimeType: 'image/png' },
        ],
      }) as unknown as Message;
    const c = {
      messages: [
        pic('a', '/w/crop1.png — a picture, below.'),
        pic('b', 'Edited 1 image from /w/a.png (unchanged), shown in the chat:\n  1. /o/b.png'),
        pic('c', '/w/crop2.png — a picture, below.'),
      ],
    } as unknown as Context;
    const r = dropStaleScreenshots(c);
    expect(r.trimmedCount).toBe(0);
    expect(r.context).toBe(c);
  });

  const shot = (id: string, text: string) =>
    ({
      role: 'toolResult' as const,
      toolCallId: id,
      toolName: 'mac_snapshot',
      output: '',
      isError: false,
      content: [
        { type: 'text' as const, text },
        { type: 'image' as const, data: 'AAAA', mimeType: 'image/jpeg' },
      ],
    }) as unknown as Message;

  const ctx = (messages: Message[]) => ({ messages }) as unknown as Context;

  it('keeps the newest picture and drops the ones that stopped being true', () => {
    /*
     * MEASURED on two runs of the same Maps task on the same build, differing
     * only in how many screenshots the model happened to take: one screenshot
     * gave 42 ingests with a 3.5s worst case; twelve gave 31 ingests with a
     * 51.1s worst case, and a prefill that grew every single turn. Every turn
     * re-ingests every picture taken so far.
     */
    const r = dropStaleScreenshots(
      ctx([shot('a', 'first'), shot('b', 'second'), shot('c', 'third')]),
    );
    expect(r.trimmedCount).toBe(2);
    const kinds = r.context.messages.map((m) =>
      (m as { content: { type: string }[] }).content.map((c) => c.type).join('+'),
    );
    expect(kinds[0]).toBe('text+text');
    expect(kinds[1]).toBe('text+text');
    expect(kinds[2]).toBe('text+image');
  });

  it('keeps the result’s TEXT, which is the part still worth having', () => {
    // The indexed element list is small and still describes what was on screen;
    // only the picture is both large and out of date.
    const r = dropStaleScreenshots(ctx([shot('a', '[1] AXButton "Save"'), shot('b', 'now')]));
    const first = r.context.messages[0] as { content: { type: string; text?: string }[] };
    expect(first.content[0]?.text).toContain('AXButton');
    expect(first.content[1]?.text).toBe(STALE_SHOT_PLACEHOLDER);
  });

  it('says WHY the picture is gone, so a model does not think it never looked', () => {
    const r = dropStaleScreenshots(ctx([shot('a', 'x'), shot('b', 'y')]));
    const first = r.context.messages[0] as { content: { text?: string }[] };
    expect(first.content.at(-1)?.text).toMatch(/no longer what is there|fresh one/);
  });

  it('is a no-op when there is nothing stale, and idempotent when there was', () => {
    const one = ctx([shot('a', 'only')]);
    expect(dropStaleScreenshots(one).context).toBe(one);
    const twice = dropStaleScreenshots(
      dropStaleScreenshots(ctx([shot('a', 'x'), shot('b', 'y')])).context,
    );
    expect(twice.trimmedCount).toBe(0);
  });
});

describe('what dropping stale screenshots is worth', () => {
  it('keeps a twelve-look conversation from carrying twelve pictures', () => {
    /*
     * The shape of the real cost, at the size the capture path actually
     * produces: a point-size JPEG of a window is ~200KB, and the demo runs
     * measured exactly that. Twelve looks is not a pathological case — it is one
     * ordinary Maps run.
     */
    const shot = (i: number) =>
      ({
        role: 'toolResult' as const,
        toolCallId: `t${i}`,
        toolName: 'mac_snapshot',
        output: '',
        isError: false,
        content: [
          { type: 'text' as const, text: `[1] AXTextField "Apple Maps" (look ${i})` },
          { type: 'image' as const, data: 'A'.repeat(200_000), mimeType: 'image/jpeg' },
        ],
      }) as unknown as Message;

    const before = {
      messages: Array.from({ length: 12 }, (_, i) => shot(i)),
    } as unknown as Context;
    const after = dropStaleScreenshots(before).context;

    const bytes = (c: Context) => JSON.stringify(c.messages).length;
    expect(bytes(after)).toBeLessThan(bytes(before) / 10);

    // And the one that is still true is still there, whole.
    const images = after.messages.flatMap((m) =>
      (m as { content: { type: string }[] }).content.filter((c) => c.type === 'image'),
    );
    expect(images).toHaveLength(1);

    // Every look's TEXT survives — the model can still see what it found before.
    const texts = after.messages
      .flatMap((m) => (m as { content: { type: string; text?: string }[] }).content)
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join(' ');
    for (let i = 0; i < 12; i += 1) expect(texts).toContain(`look ${i}`);
  });
});

describe('dropping whole steps (FLIP run 18)', () => {
  const step = (i: number): Message[] => [
    {
      role: 'assistant',
      content: [
        {
          type: 'toolCall',
          id: `c${i}`,
          name: 'bash',
          arguments: { command: `echo step ${i} ${'x'.repeat(300)}` },
        },
      ],
      api: 'openai-completions',
      provider: 'llamacpp',
      model: 'm',
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'toolUse',
      timestamp: 0,
    } as Message,
    {
      role: 'toolResult',
      toolCallId: `c${i}`,
      toolName: 'bash',
      content: [{ type: 'text', text: 'ok' }],
      isError: false,
      timestamp: 0,
    } as Message,
  ];
  const convo = (n: number): Context => ({
    systemPrompt: 'test',
    messages: [
      { role: 'user', content: 'set it up', timestamp: 0 },
      ...Array.from({ length: n }, (_, i) => step(i)).flat(),
    ],
  });
  it("protects the task's leading user messages and keeps a later one in place (FLIP run 22)", () => {
    const messages: Message[] = [
      { role: 'user', content: 'set it up', timestamp: 0 },
      { role: 'user', content: 'Working folder: `x`', timestamp: 0 },
      ...Array.from({ length: 10 }, (_, i) => step(i)).flat(),
      { role: 'user', content: 'You have only been reading; act.', timestamp: 0 },
      ...Array.from({ length: 4 }, (_, i) => step(10 + i)).flat(),
    ];
    const out = trimContextForOverflow({ systemPrompt: 't', messages }, 150).context.messages;
    expect(out[0]).toEqual(messages[0]);
    expect(out[1]).toEqual(messages[1]);
    const note = out[2];
    expect(
      note?.role === 'assistant' && note.content[0]?.type === 'text' ? note.content[0].text : '',
    ).toMatch(/^\[Earlier steps trimmed to fit context\. 8 of them/);
    // The nudge is still there, and still before the steps that followed it.
    const nudgeAt = out.findIndex(
      (m) => m.role === 'user' && m.content === 'You have only been reading; act.',
    );
    expect(nudgeAt).toBeGreaterThan(2);
    expect(out.slice(nudgeAt + 1).filter((m) => m.role === 'assistant')).toHaveLength(4);
  });

  it('drops a whole block of steps, so the cut stays put as the conversation grows', () => {
    const a = trimContextForOverflow(convo(20), 150).context.messages;
    const b = trimContextForOverflow(convo(21), 160).context.messages;
    const noteOf = (ms: Message[]) => {
      const m = ms[1];
      return m?.role === 'assistant' && m.content[0]?.type === 'text' ? m.content[0].text : '';
    };
    // Three steps would have been enough; a block of eight went.
    expect(noteOf(a)).toMatch(/^\[Earlier steps trimmed to fit context\. 8 of them ran 8 command/);
    // One step later, the same cut: everything up to step 8 is identical.
    expect(noteOf(b)).toBe(noteOf(a));
    expect(b.slice(0, a.length - 1)).toEqual(a.slice(0, a.length - 1));
  });
});

describe('sticky trims — the prefix holds while a conversation grows', () => {
  /** Where two prompts first differ, by message index (the cache breaks there). */
  const firstDiff = (a: Context, b: Context): number => {
    const n = Math.min(a.messages.length, b.messages.length);
    for (let i = 0; i < n; i++) {
      if (JSON.stringify(a.messages[i]) !== JSON.stringify(b.messages[i])) return i;
    }
    return n;
  };
  const tokensOf = (c: Context): number => estimateTokens(JSON.stringify(c.messages));

  /** 30 steps of a growing chat (each adds a ~1k-token result) through a 16k budget. */
  function simulate(sticky: boolean): number {
    const window = 16_000;
    const messages: Message[] = [user('make a wordle clone')];
    let target = 0;
    let previous: Context | null = null;
    let breaks = 0;
    for (let step = 0; step < 30; step++) {
      messages.push(toolResult(`call-${step}`, 4_000));
      const untrimmed = ctx(messages.slice());
      let sent = target > 0 ? trimContextForOverflow(untrimmed, target).context : untrimmed;
      const estimate = tokensOf(sent);
      if (estimate > window) {
        if (sticky) {
          const already = target > 0 ? trimContextForOverflow(untrimmed, target).removedTokens : 0;
          target = already + (estimate - window) + Math.round(window * TRIM_SLACK_FRACTION);
          sent = trimContextForOverflow(untrimmed, target).context;
        } else {
          sent = trimContextForOverflow(untrimmed, estimate - window).context;
        }
      }
      // A break is a difference before the previous prompt's end.
      if (previous !== null && firstDiff(previous, sent) < previous.messages.length) breaks++;
      previous = sent;
    }
    return breaks;
  }

  it('breaks the cache once every several steps, not every step', () => {
    const before = simulate(false);
    const after = simulate(true);
    console.log(`cache breaks over 30 steps: ${before} before, ${after} after`);
    expect(before).toBeGreaterThanOrEqual(10);
    expect(after).toBeLessThanOrEqual(before / 3);
  });

  it('remembers a trim per conversation, keyed by its first message', () => {
    const c = ctx([user('a task'), toolResult('t1', 10)]);
    const key = conversationKey(c);
    expect(key).not.toBeNull();
    expect(stickyTrimTarget(key)).toBe(0);
    rememberTrimTarget(key, 5_000);
    expect(stickyTrimTarget(key)).toBe(5_000);
    expect(stickyTrimTarget(conversationKey(ctx([user('another task')])))).toBe(0);
  });
});

describe('stream error words', () => {
  it('names the computer when the server is not this Mac', () => {
    expect(serverWords('http://127.0.0.1:8080/v1')).toBe('The local model server');
    expect(serverWords('http://100.64.0.7:8101/v1')).toBe('The model server on 100.64.0.7');
    expect(streamErrorMessage('boom', 'http://box.tail:8101/v1')).toBe(
      'The model server on box.tail stopped with an error: boom. Please try again.',
    );
  });
  it('says plainly when the model asked for a tool that is not there', () => {
    expect(
      streamErrorMessage(
        'got exception: Unexpected empty grammar stack after accepting piece: coordinate (86912)',
      ),
    ).toBe(
      'The model asked for a tool that does not exist ("coordinate"), and the server stopped the reply. Please try again.',
    );
  });
});

describe('a picture is counted at its encoder cost, not its base64', () => {
  // MEASURED 2026-11-21: a 1.2 MB PNG from `read` counted as ~400K tokens, the window
  // looked full, and the trim dropped the image before the model ever saw it.
  const big = `data:image/png;base64,${'A'.repeat(1_600_000)}`;
  it('in the request estimate', () => {
    const body = {
      messages: [
        { role: 'user', content: 'Look at this picture.' },
        { role: 'user', content: [{ type: 'image_url', image_url: { url: big } }] },
      ],
    };
    const tokens = requestChars(body) / 4;
    expect(tokens).toBeGreaterThan(IMAGE_TOKEN_ESTIMATE);
    expect(tokens).toBeLessThan(IMAGE_TOKEN_ESTIMATE + 200);
  });
  it('and a small prompt with one picture never needs trimming', () => {
    const context = {
      systemPrompt: 'You are Bobble.',
      messages: [
        { role: 'user', content: 'What is in fox.png?', timestamp: 1 },
        {
          role: 'toolResult',
          toolCallId: 'c1',
          toolName: 'read',
          content: [
            { type: 'text', text: 'Read image file [image/png]' },
            { type: 'image', data: 'A'.repeat(1_600_000), mimeType: 'image/png' },
          ],
          isError: false,
          timestamp: 2,
        },
      ],
    } as unknown as Parameters<typeof trimContextForOverflow>[0];
    // Asking for no room back trims nothing; the picture stays.
    const r = trimContextForOverflow(context, 0);
    expect(r.trimmedCount).toBe(0);
  });
});
