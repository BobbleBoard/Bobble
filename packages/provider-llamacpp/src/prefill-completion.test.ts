import { describe, expect, it } from 'vitest';
import {
  countMediaMarkers,
  encodeBody,
  hasPicture,
  pictureData,
  prefillCompletion,
  truncateToPrefix,
} from './prefill-completion.js';

/** A request body as text: a string, or the Blob the encode cache sends. */
async function bodyText(body: unknown): Promise<string> {
  return body instanceof Blob ? body.text() : String(body);
}

/** A fake fetch: a JSON /apply-template reply, then a JSON /completion reply. */
function makeFetch(opts: {
  prompt?: string;
  tokensEvaluated?: number;
  templateStatus?: number;
  completionStatus?: number;
}): { fetchImpl: typeof fetch; urls: string[]; bodies: Array<Record<string, unknown>> } {
  const urls: string[] = [];
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    urls.push(url);
    bodies.push(JSON.parse(await bodyText(init.body)) as Record<string, unknown>);
    if (url.endsWith('/apply-template')) {
      return {
        ok: (opts.templateStatus ?? 200) < 400,
        status: opts.templateStatus ?? 200,
        statusText: 'OK',
        json: async () => ({ prompt: opts.prompt ?? 'SYS<user>ATTACH<|im_end|>\nASSIST' }),
      } as unknown as Response;
    }
    return {
      ok: (opts.completionStatus ?? 200) < 400,
      status: opts.completionStatus ?? 200,
      statusText: 'OK',
      json: async () => ({ tokens_evaluated: opts.tokensEvaluated ?? 4943 }),
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return { fetchImpl, urls, bodies };
}

describe('truncateToPrefix', () => {
  it('cuts right after the last message content (drops the message close)', () => {
    const messages = [{ role: 'user', content: 'ATTACH' }];
    expect(truncateToPrefix('SYS<user>ATTACH<|im_end|>\nASSIST', messages)).toBe('SYS<user>ATTACH');
  });
  it('uses the LAST occurrence (attachment echoed earlier in history)', () => {
    const messages = [{ role: 'user', content: 'ATTACH' }];
    expect(truncateToPrefix('...ATTACH...more...ATTACH<|im_end|>', messages)).toBe(
      '...ATTACH...more...ATTACH',
    );
  });
  it('falls back to the full render when the marker is absent', () => {
    const messages = [{ role: 'user', content: 'NOPE' }];
    expect(truncateToPrefix('SYS<user>ATTACH<|im_end|>', messages)).toBe(
      'SYS<user>ATTACH<|im_end|>',
    );
  });
});

describe('prefillCompletion', () => {
  it('renders via /apply-template (with tools) then primes the raw prefix via /completion', async () => {
    const { fetchImpl, urls, bodies } = makeFetch({
      prompt: 'SYS[tools]<user>\nATTACH<|im_end|>\n<assistant>',
      tokensEvaluated: 4943,
    });
    const result = await prefillCompletion({
      baseUrl: 'http://127.0.0.1:8080/v1',
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'ATTACH' },
      ],
      tools: [{ name: 'read', description: 'r', parameters: { type: 'object' } }],
      fetchImpl,
    });
    // Hits the RAW root (no /v1) on both endpoints, in order.
    expect(urls).toEqual([
      'http://127.0.0.1:8080/apply-template',
      'http://127.0.0.1:8080/completion',
    ]);
    // apply-template body: no generation prompt, the server's own thinking
    // default (as the turn renders), tools mapped.
    expect(bodies[0]?.add_generation_prompt).toBe(false);
    expect(bodies[0]?.chat_template_kwargs).toEqual({
      preserve_thinking: true,
      preserved_thinking: true,
      preserve_reasoning: true,
    });
    expect(bodies[0]?.tools).toEqual([
      {
        type: 'function',
        function: { name: 'read', description: 'r', parameters: { type: 'object' } },
      },
    ]);
    // completion body: the TRUNCATED raw prefix (message close dropped), cache_prompt.
    expect(bodies[1]?.prompt).toBe('SYS[tools]<user>\nATTACH');
    expect(bodies[1]?.cache_prompt).toBe(true);
    expect(bodies[1]?.n_predict).toBe(1);
    expect(result).toEqual({ aborted: false, promptN: 4943 });
  });

  it("primes a history that ends on the reply up to the next user turn's opening", async () => {
    // MEASURED 2026-09-13: rendered with the reply last and no generation
    // prompt, llama.cpp took it as an assistant prefill and rendered the
    // reasoning raw (`.\n\n</think>` for a history that renders `.\n</think>`).
    const { fetchImpl, bodies } = makeFetch({
      prompt:
        'SYS<user>\nhi<|im_end|>\n<assistant>\n<think>\nhm\n</think>\n\nhello<|im_end|>\n<user>\n\u2063pi-desktop-prime-mark\u2063<|im_end|>\n',
    });
    await prefillCompletion({
      baseUrl: 'http://127.0.0.1:8080/v1',
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello', reasoning_content: 'hm\n' },
      ],
      fetchImpl,
    });
    const sent = bodies[0]?.messages as Array<{ role: string; content: string }>;
    expect(sent[sent.length - 1]).toEqual({
      role: 'user',
      content: '\u2063pi-desktop-prime-mark\u2063',
    });
    expect(bodies[1]?.prompt).toBe(
      'SYS<user>\nhi<|im_end|>\n<assistant>\n<think>\nhm\n</think>\n\nhello<|im_end|>\n<user>\n',
    );
  });

  it('omits tools from apply-template when none are given', async () => {
    const { fetchImpl, bodies } = makeFetch({});
    await prefillCompletion({
      baseUrl: 'http://127.0.0.1:8080/v1',
      messages: [{ role: 'user', content: 'ATTACH' }],
      fetchImpl,
    });
    expect(bodies[0]).not.toHaveProperty('tools');
  });

  it('resolves aborted:true (never throws) when the signal aborts', async () => {
    const controller = new AbortController();
    const fetchImpl = (async () => {
      controller.abort();
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }) as unknown as typeof fetch;
    const result = await prefillCompletion({
      baseUrl: 'http://127.0.0.1:8080/v1',
      messages: [{ role: 'user', content: 'ATTACH' }],
      fetchImpl,
      signal: controller.signal,
    });
    expect(result).toEqual({ aborted: true });
  });

  it('throws on a real apply-template error (non-abort)', async () => {
    const { fetchImpl } = makeFetch({ templateStatus: 500 });
    await expect(
      prefillCompletion({
        baseUrl: 'http://127.0.0.1:8080/v1',
        messages: [{ role: 'user', content: 'ATTACH' }],
        fetchImpl,
      }),
    ).rejects.toThrow(/apply-template: server returned 500/);
  });
});

describe('prefillCompletion on an engine without /apply-template (rapid-mlx)', () => {
  it('primes over /v1/chat/completions, rendered as the MLX turn renders', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> | null }> = [];
    const fetchImpl = (async (url: string, init?: { body?: string }) => {
      calls.push({ url, body: init?.body ? JSON.parse(await bodyText(init.body)) : null });
      if (url.endsWith('/apply-template')) return new Response('not found', { status: 404 });
      return new Response(
        JSON.stringify({
          usage: { prompt_tokens: 6000, prompt_tokens_details: { cached_tokens: 5900 } },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const r = await prefillCompletion({
      baseUrl: 'http://127.0.0.1:9/v1',
      model: 'served-id',
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello' },
      ],
      tools: [{ name: 'read', description: 'read a file', parameters: {} }],
      fetchImpl,
    });
    const chat = calls.find((c) => c.url.endsWith('/v1/chat/completions'));
    expect(chat?.body?.model).toBe('served-id');
    expect(chat?.body?.max_tokens).toBe(1);
    expect(chat?.body?.chat_template_kwargs).toMatchObject({
      enable_thinking: true,
      preserve_thinking: true,
    });
    expect((chat?.body?.messages as unknown[]).length).toBe(3);
    expect(r).toEqual({ aborted: false, promptN: 6000, processedN: 100 });
  });

  it('still fails plainly without a model id to ask for', async () => {
    const fetchImpl = (async () => new Response('nf', { status: 404 })) as unknown as typeof fetch;
    await expect(
      prefillCompletion({
        baseUrl: 'http://x/v1',
        messages: [{ role: 'user', content: 'a' }],
        fetchImpl,
      }),
    ).rejects.toThrow(/apply-template/);
  });
});

/* The user, 2026-11-29: files "should also be being prefilled ASAP when they are placed
   in". A picture is not text: the raw /completion would read its marker, not the
   picture, so a prime carrying one goes over the chat endpoint, which encodes it. */
describe('a prime that carries a picture', () => {
  const picture = 'data:image/png;base64,AAAA';
  const messages = [
    { role: 'system', content: 'SYS' },
    {
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url: picture } },
        { type: 'text', text: 'What is in' },
      ],
    },
  ];

  const serverWith = (render: string) => {
    const urls: string[] = [];
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      urls.push(url);
      bodies.push(JSON.parse(await bodyText(init.body)) as Record<string, unknown>);
      if (url.endsWith('/apply-template')) {
        return { ok: true, status: 200, json: async () => ({ prompt: render }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          tokens_evaluated: 900,
          usage: { prompt_tokens: 900 },
          timings: { prompt_n: 3, prompt_ms: 12 },
        }),
      };
    }) as unknown as typeof fetch;
    return { urls, bodies, fetchImpl };
  };

  it('goes raw to /completion: the cut ends at the words, the picture rides as data', async () => {
    // b11960 writes a per-server marker where the picture goes.
    const { urls, bodies, fetchImpl } = serverWith(
      '<|im_start|>system\nSYS<|im_end|>\n<|im_start|>user\n<__media_5sqXSB9q__>What is in<|im_end|>\n',
    );
    const r = await prefillCompletion({
      baseUrl: 'http://127.0.0.1:8080/v1',
      messages,
      tools: [{ name: 'read' }],
      fetchImpl,
    });
    const at = urls.findIndex((u) => u.endsWith('/completion') && !u.endsWith('/chat/completions'));
    expect(at).toBeGreaterThan(-1);
    expect(urls.some((u) => u.endsWith('/chat/completions'))).toBe(false);
    const sent = bodies[at] as {
      prompt: { prompt_string: string; multimodal_data: string[] };
      n_predict: number;
    };
    expect(sent.prompt.prompt_string).toBe(
      '<|im_start|>system\nSYS<|im_end|>\n<|im_start|>user\n<__media_5sqXSB9q__>What is in',
    );
    expect(sent.prompt.multimodal_data).toEqual(['AAAA']);
    expect(sent.n_predict).toBe(1);
    expect(r).toMatchObject({ aborted: false, promptN: 900, processedN: 3, processedMs: 12 });
  });

  it('with no words yet, the cut goes right after the picture', async () => {
    const { urls, bodies, fetchImpl } = serverWith('U:<__media__><|im_end|>');
    await prefillCompletion({
      baseUrl: 'http://127.0.0.1:8080',
      messages: [
        { role: 'system', content: 'SYS' },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: picture } },
            { type: 'text', text: '' },
          ],
        },
      ],
      fetchImpl,
    });
    const at = urls.findIndex((u) => u.endsWith('/completion'));
    expect((bodies[at]?.prompt as { prompt_string: string }).prompt_string).toBe('U:<__media__>');
  });

  it('a picture that is not inline data, or a render that lost its place, goes the closed way', async () => {
    const linked = serverWith('SYS<__media__>What is in');
    await prefillCompletion({
      baseUrl: 'http://127.0.0.1:8080/v1',
      messages: [
        messages[0] as Record<string, unknown>,
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: 'https://example.com/a.png' } },
            { type: 'text', text: 'What is in' },
          ],
        },
      ],
      fetchImpl: linked.fetchImpl,
    });
    expect(linked.urls.some((u) => u.endsWith('/v1/chat/completions'))).toBe(true);
    expect(linked.urls.some((u) => /\/completion$/.test(u) && !u.includes('chat'))).toBe(false);

    const lost = serverWith('SYS What is in');
    await prefillCompletion({
      baseUrl: 'http://127.0.0.1:8080/v1',
      messages,
      fetchImpl: lost.fetchImpl,
    });
    const chat = lost.urls.findIndex((u) => u.endsWith('/v1/chat/completions'));
    expect(chat).toBeGreaterThan(-1);
    const sent = lost.bodies[chat] as { messages: Array<{ content: unknown }> };
    expect((sent.messages[1]?.content as Array<{ type: string }>)[0]?.type).toBe('image_url');
  });

  it('pictureData and countMediaMarkers', () => {
    expect(pictureData(messages)).toEqual(['AAAA']);
    expect(pictureData([{ role: 'user', content: 'words' }])).toEqual([]);
    expect(countMediaMarkers('a<__media__>b<__media_x1Y2__>c')).toBe(2);
  });

  it('hasPicture tells a picture from words', () => {
    expect(hasPicture(messages)).toBe(true);
    expect(hasPicture([{ role: 'user', content: 'words' }])).toBe(false);
  });
});

describe('each message encoded once', () => {
  it('writes exactly what JSON.stringify writes, on the first prime and the next', async () => {
    const history = [
      { role: 'system', content: 'be brief "quoted" \\ and \n lines' },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA+/==' } },
          { type: 'text', text: 'ünïcödé' },
        ],
      },
      { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function' }] },
    ];
    const body = {
      messages: history,
      add_generation_prompt: false,
      skipped: undefined,
      chat_template_kwargs: { preserve_thinking: true },
    };
    expect(await encodeBody(body).text()).toBe(JSON.stringify(body));
    // Again, from the kept encodings, with a new message at the end.
    const next = { ...body, messages: [...history, { role: 'user', content: 'more' }] };
    expect(await encodeBody(next).text()).toBe(JSON.stringify(next));
    expect(pictureData(history)).toEqual(['AAAA+/==']);
    expect(pictureData(history)).toEqual(['AAAA+/==']);
  });

  it('an empty or non-base64 picture is not inline data', () => {
    const empty = [
      {
        role: 'user',
        content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' } }],
      },
    ];
    expect(pictureData(empty)).toBeNull();
  });
});
