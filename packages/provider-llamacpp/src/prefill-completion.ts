/**
 * ATTACHMENT PREFILL for llama-server — the separated, self-contained llama.cpp
 * adapter (sibling to the resume adapter).
 *
 * When the user attaches a large block to the message they're composing (a big
 * paste, a dropped text file), that block sits at the FIXED START of the next
 * user message and is known the moment it's attached — there is nothing to
 * "predict". This primes the model's KV with exactly that prefix
 * (`[system][tools][…history][user: attachment]`) BEFORE the turn is sent, so when
 * it IS sent the prompt reuses the resident KV and only prefills the short typed
 * tail — collapsing send TTFT from seconds to ~instant on a multi-thousand-token
 * paste (MEASURED: a ~5k-token attachment's send 3747ms → ~290ms, and it holds
 * across a multi-second idle while the user finishes typing).
 *
 * ## Why /apply-template + raw /completion (not /chat/completions)
 * The attachment and the typed tail live in the SAME user message. Priming the
 * attachment via /chat/completions would CLOSE that message after it (append the
 * turn-end token), so the primed prompt would DIVERGE from the real turn at the
 * close — the real turn's message continues past the attachment with the tail.
 * That divergence forces the server to fall back to a coarse context checkpoint
 * and re-prefill the tail region (MEASURED: only partial reuse). Instead we render
 * the exact prompt with /apply-template, TRUNCATE it right after the attachment
 * (dropping the message close), and prime that raw string over /completion with
 * `cache_prompt` — a TRUE prefix of the real turn's rendered prompt, so the turn's
 * longest-common-prefix match is the whole thing. This is the same raw-/completion
 * KV-reuse mechanic the resume adapter uses (there for a partial assistant reply;
 * here for a partial user message).
 *
 * The render sends no `enable_thinking` of its own: it renders as the turn
 * renders, with the server's default. That it only shapes the generation framing
 * (after the truncation point) was MEASURED on templates where that is so — and
 * is not so everywhere: froggeric's Qwen 3.8 template writes its tool
 * instructions differently with thinking off, and Gemma 4 marks thinking at the
 * top of the system turn. MEASURED (Qwen 3.8 27B, 2026-10-02): a prime rendered
 * with thinking off parted from the turn right after the tool list.
 *
 * Pictures are primed too (2026-11-29): on b9934 the vision encode re-ran on
 * every request, so priming one bought nothing; since the picture's chunk is
 * hashed (b11960) a picture read once stays read, and it leads its message
 * (stream.ts `picturesFirst`) so it is a fixed prefix from the moment it is
 * attached. They go to /completion as `multimodal_data` beside the string. Deliberately
 * isolated (only global fetch, no pi runtime, no node built-ins) so it is easy to
 * update as llama.cpp's endpoints evolve. Fire-and-forget: a caller abort (the
 * attachment changed, or the turn was sent) resolves cleanly `{aborted:true}` and
 * NEVER throws.
 */

/** A tool definition in the harness's neutral shape (mapped to OpenAI below). */
import { tapRequest } from './request-tap.js';

/** The marker user turn a reply-ended history is rendered with (never primed). */
const PRIME_MARK = '\u2063pi-desktop-prime-mark\u2063';

export interface PrefillTool {
  readonly name: string;
  readonly description?: string;
  readonly parameters?: unknown;
}

export interface PrefillCompletionOptions {
  /** OpenAI-compat base URL (may end in `/v1`; the raw root is derived from it). */
  readonly baseUrl: string;
  /** `[system, ...history, {role:'user', content: <fixed attachment prefix>}]`,
   * OpenAI-shaped, text only. The LAST message's content is the fixed prefix the
   * render is truncated to (the real turn's user message begins with it). */
  readonly messages: ReadonlyArray<Record<string, unknown>>;
  /** The turn's tools, in the SAME order the turn renders them (chat templates
   * emit tools positionally, so order is part of the prefix identity). */
  readonly tools?: readonly PrefillTool[];
  /** The id the server answers to — needed only by the chat-endpoint prime an
   * engine without `/apply-template` gets (rapid-mlx and the other MLX servers). */
  readonly model?: string;
  /** Injected fetch (tests). Defaults to global fetch. */
  readonly fetchImpl?: typeof fetch;
  /** Aborts the request; an abort resolves `{aborted:true}` and never throws. */
  readonly signal?: AbortSignal;
}

export interface PrefillCompletionResult {
  /** True when the caller aborted (attachment changed / turn sent) — a clean,
   * expected outcome, not an error. */
  readonly aborted: boolean;
  /** Prompt tokens the server actually prefilled this call (`/completion`
   * `tokens_evaluated`). Telemetry only; the reuse that matters is the later turn. */
  readonly promptN?: number;
  /** Tokens the server actually had to read (cache hits excluded). */
  readonly processedN?: number;
  /** Milliseconds it spent reading them. With {@link processedN}, a rate. */
  readonly processedMs?: number;
}

/** Map the neutral tool shape to OpenAI `{type:'function',function:{…}}` — the
 * SAME mapping the harness callModel/warm-up uses, so the rendered prefix matches. */
function toOpenAiTools(tools: readonly PrefillTool[]): Array<Record<string, unknown>> {
  return tools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

/**
 * Strip a trailing `/v1` (and any trailing slashes) to reach the RAW server root
 * that hosts `/apply-template` and `/completion`. Pure.
 */
function llamaServerRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
}

/*
 * EACH MESSAGE IS ENCODED ONCE, AND SENT AS BYTES.
 *
 * A prime goes out often — after a turn, while someone types, on a return to the
 * window — and its history is the same each time; in a chat with screenshots that
 * history is tens of megabytes of base64. JSON-encoding it twice a prime (the
 * template request, then the pictures beside the prompt) and handing fetch a string
 * it must convert to bytes was what a prime cost main: MEASURED on a 630-message
 * chat with 59 screenshots (87 MB), ~190 ms of main per prime, a 74-158 ms block at
 * worst (the d57 freeze report, item 4). The caller keeps the history's message
 * objects from one prime to the next (desktop prefill-delta.ts), so each one's
 * encoding is kept beside it as bytes (off the JS heap, dropped with the message),
 * and a body is a Blob of those bytes: nothing is copied into a string again.
 * A message is a value: nothing changes one after it is handed here.
 */
const utf8 = new TextEncoder();
const messageBytes = new WeakMap<object, Uint8Array>();
const messagePictures = new WeakMap<object, { data: string[] | null; bytes: Uint8Array | null }>();

/** `JSON.stringify(messages)` as Blob parts, each message's bytes kept. */
function messagesParts(messages: ReadonlyArray<Record<string, unknown>>): BlobPart[] {
  const parts: BlobPart[] = ['['];
  messages.forEach((m, i) => {
    let bytes = messageBytes.get(m);
    if (bytes === undefined) {
      bytes = utf8.encode(JSON.stringify(m));
      messageBytes.set(m, bytes);
    }
    if (i > 0) parts.push(',');
    parts.push(bytes as BlobPart);
  });
  parts.push(']');
  return parts;
}

/**
 * `JSON.stringify(body)` as a Blob, its `messages` from each message's kept bytes.
 * Key order kept.
 */
export function encodeBody(body: Record<string, unknown>): Blob {
  const messages = body.messages;
  if (!Array.isArray(messages)) return new Blob([JSON.stringify(body)]);
  const parts: BlobPart[] = ['{'];
  let first = true;
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined) continue;
    parts.push(`${first ? '' : ','}${JSON.stringify(key)}:`);
    first = false;
    if (key === 'messages') parts.push(...messagesParts(messages));
    else parts.push(JSON.stringify(value));
  }
  parts.push('}');
  return new Blob(parts);
}

/** base64 needs no JSON escaping: it is quoted as it is. */
const BASE64 = /^[A-Za-z0-9+/=]*$/;

/** One message's inline pictures (null when one is not inline data), kept. */
function picturesOf(m: Record<string, unknown>): {
  data: string[] | null;
  bytes: Uint8Array | null;
} {
  const held = messagePictures.get(m);
  if (held !== undefined) return held;
  const data: string[] = [];
  let inline = true;
  if (Array.isArray(m.content)) {
    for (const part of m.content as Array<{ type?: unknown; image_url?: unknown }>) {
      if (part?.type !== 'image_url') continue;
      const ref = part.image_url;
      const url =
        typeof ref === 'string'
          ? ref
          : typeof (ref as { url?: unknown } | undefined)?.url === 'string'
            ? (ref as { url: string }).url
            : '';
      const match = /^data:[^;,]+;base64,/.exec(url);
      if (match === null || url.length === match[0].length) {
        inline = false;
        break;
      }
      data.push(url.slice(match[0].length));
    }
  }
  const out = inline
    ? {
        data,
        bytes:
          data.length === 0
            ? null
            : utf8.encode(
                data.map((d) => (BASE64.test(d) ? `"${d}"` : JSON.stringify(d))).join(','),
              ),
      }
    : { data: null, bytes: null };
  messagePictures.set(m, out);
  return out;
}

/**
 * Truncate the rendered prompt to END right after the fixed prefix — the last
 * message's verbatim content — so the primed KV is a true prefix of the real
 * turn's prompt (the message close + assistant framing are dropped). If the
 * marker can't be located (a template that transforms content), fall back to the
 * full render: still primes system+tools+history+the-closed-message, which the
 * turn reuses up to a checkpoint — worse, but never wrong. Pure.
 */
export function truncateToPrefix(
  rendered: string,
  messages: ReadonlyArray<Record<string, unknown>>,
): string {
  const last = messages[messages.length - 1];
  const content = last?.content;
  const marker =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? ((content as Array<{ type?: unknown; text?: unknown }>).findLast(
            (p) => p?.type === 'text',
          )?.text ?? '')
        : '';
  if (typeof marker === 'string' && marker.length > 0) {
    const idx = rendered.lastIndexOf(marker);
    return idx >= 0 ? rendered.slice(0, idx + marker.length) : rendered;
  }
  // Pictures and no words yet: the cut goes right after the last picture.
  if (Array.isArray(content)) {
    let end = -1;
    for (const m of rendered.matchAll(MEDIA_MARKER)) end = (m.index ?? 0) + m[0].length;
    if (end >= 0) return rendered.slice(0, end);
  }
  return rendered;
}

/**
 * Where llama-server's render puts a picture: `<__media__>`, or since the
 * marker became per-server `<__media_<random>__>` (b11960). Global, for counting.
 */
const MEDIA_MARKER = /<__media(?:_[A-Za-z0-9]+)?__>/g;

/** How many pictures a rendered prompt has a place for. Pure. */
export function countMediaMarkers(rendered: string): number {
  return [...rendered.matchAll(MEDIA_MARKER)].length;
}

/**
 * The base64 of every picture in the messages, in order — what /completion's
 * `multimodal_data` takes. Null when one is not inline data (a link, a file
 * path): the server would have to fetch it, which only the chat endpoint does. Pure.
 */
export function pictureData(messages: ReadonlyArray<Record<string, unknown>>): string[] | null {
  const out: string[] = [];
  for (const m of messages) {
    const pictures = picturesOf(m);
    if (pictures.data === null) return null;
    out.push(...pictures.data);
  }
  return out;
}

/** The pictures of `messages` as JSON array parts, from each message's kept bytes. */
function picturesParts(messages: ReadonlyArray<Record<string, unknown>>): BlobPart[] {
  const parts: BlobPart[] = ['['];
  for (const m of messages) {
    const bytes = picturesOf(m).bytes;
    if (bytes === null) continue;
    if (parts.length > 1) parts.push(',');
    parts.push(bytes as BlobPart);
  }
  parts.push(']');
  return parts;
}

/** True when an error is (or the signal reports) a caller-initiated abort. */
function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted === true) return true;
  return error instanceof Error && (error.name === 'AbortError' || /abort/i.test(error.message));
}

/**
 * Render `[system, tools, …history, {user: attachment}]`, truncate to the raw
 * attachment prefix, and prime it into the slot's KV over `/completion`
 * (`cache_prompt`, one token). Resolves with KV telemetry; a caller abort resolves
 * cleanly (`aborted:true`). Callers should NOT block the UI on this.
 */
export async function prefillCompletion(
  opts: PrefillCompletionOptions,
): Promise<PrefillCompletionResult> {
  const doFetch = opts.fetchImpl ?? fetch;
  const root = llamaServerRoot(opts.baseUrl);
  const signalInit = opts.signal !== undefined ? { signal: opts.signal } : {};
  try {
    /*
     * A HISTORY THAT ENDS ON THE REPLY gets a marker user turn appended and is
     * cut just before the marker. Without it llama.cpp takes the trailing
     * assistant message as an "assistant prefill" (continue-the-reply) and
     * renders its reasoning RAW — MEASURED 2026-09-13 as `.\n\n</think>` where
     * the turn's own history rendering trims to `.\n</think>`; primed that way,
     * the slot's last tokens were wrong and the next turn re-read the reply. Cut
     * before the marker, the prime ends `…<|im_end|>\n<|im_start|>user\n`: the
     * exact bytes the next message begins with.
     */
    const lastRole = (opts.messages[opts.messages.length - 1] as { role?: unknown } | undefined)
      ?.role;
    const endsOnReply = lastRole === 'assistant';
    const messages = endsOnReply
      ? [...opts.messages, { role: 'user', content: PRIME_MARK }]
      : opts.messages;
    // 1. Render the EXACT prompt for [system, tools, ...history, {user: attachment}].
    const tmplRes = await doFetch(`${root}/apply-template`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: encodeBody({
        messages,
        // No generation prompt: we prime up to (and truncate within) the user
        // message; the assistant framing belongs to the real turn.
        add_generation_prompt: false,
        // Rendered as the turn renders: the server's own thinking default, and
        // every past turn keeps its think block (the server's --reasoning-preserve
        // default; said explicitly so the prime cannot drift from the turn on an
        // engine without that default).
        chat_template_kwargs: {
          preserve_thinking: true,
          preserved_thinking: true,
          preserve_reasoning: true,
        },
        ...(opts.tools !== undefined && opts.tools.length > 0
          ? { tools: toOpenAiTools(opts.tools) }
          : {}),
      }),
      ...signalInit,
    });
    /*
     * NOT LLAMA-SERVER: prime over the chat endpoint instead.
     *
     * rapid-mlx (and every MLX server) has neither `/apply-template` nor
     * `/completion`, so this prime failed on them every time — the composer
     * logged "primed" and nothing was read (MEASURED by the idle-unload probe:
     * a model loaded back on the first keystroke still re-read the whole
     * conversation at send). Their prefix caches key on the rendered prompt,
     * so the closed `/chat/completions` shape still leaves everything up to the
     * point where it differs from the turn resident: a history ending on a
     * reply differs only after that reply (the turn adds a user message, the
     * prime a generation prompt), and an attachment prefix is resident up to
     * the end of the attachment.
     */
    if (tmplRes.status === 404 && opts.model !== undefined) {
      return await primeOverChat(opts, doFetch, signalInit);
    }
    /*
     * A PICTURE IS NOT TEXT. The render writes a marker where each picture goes;
     * /completion reads the picture itself there when it is handed the picture's
     * bytes beside the string (`multimodal_data`, in order). Cut where the words
     * end, that is a true prefix of the turn with the picture in it, read once
     * and reused (its chunk is hashed). MEASURED 2026-11-29, LFM3-Omni 2B: a
     * prime closed as a chat message left the turn 289 of 536 tokens to read
     * (the server keeps only a checkpoint from before the picture); this one
     * left 19. A picture that is not inline data goes the closed way.
     */
    const pictures = hasPicture(messages) ? pictureData(messages) : [];
    if (pictures === null) return await primePicturesOverChat(opts, messages, doFetch, signalInit);
    if (!tmplRes.ok) throw new Error(`prefill apply-template: server returned ${tmplRes.status}`);
    const rendered = (await tmplRes.json()) as { prompt?: unknown };
    if (typeof rendered.prompt !== 'string' || rendered.prompt.length === 0) {
      throw new Error('prefill: empty apply-template prompt');
    }
    const rawPrefix = endsOnReply
      ? rendered.prompt.slice(0, Math.max(0, rendered.prompt.indexOf(PRIME_MARK)))
      : truncateToPrefix(rendered.prompt, opts.messages);
    if (rawPrefix.length === 0) throw new Error('prefill: the marker turn did not render');
    // Every picture must have its place in the cut, or the server would pair them wrong.
    if (pictures.length > 0 && countMediaMarkers(rawPrefix) !== pictures.length) {
      return await primePicturesOverChat(opts, messages, doFetch, signalInit);
    }
    tapRequest(
      {
        messages,
        ...(opts.tools !== undefined && opts.tools.length > 0
          ? { tools: toOpenAiTools(opts.tools) }
          : {}),
        prefill: { renderedChars: rendered.prompt.length, primedChars: rawPrefix.length },
      },
      'prefill',
    );

    // 2. Prime the raw prefix into the slot's KV (one token, discarded).
    const compRes = await doFetch(`${root}/completion`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body:
        pictures.length > 0
          ? // As JSON.stringify would write it, each message's pictures from its kept bytes.
            new Blob([
              `{"prompt":{"prompt_string":${JSON.stringify(rawPrefix)},"multimodal_data":`,
              ...picturesParts(messages),
              '},"cache_prompt":true,"stream":false,"n_predict":1}',
            ])
          : JSON.stringify({ prompt: rawPrefix, cache_prompt: true, stream: false, n_predict: 1 }),
      ...signalInit,
    });
    if (!compRes.ok) throw new Error(`prefill completion: server returned ${compRes.status}`);
    const j = (await compRes.json()) as {
      tokens_evaluated?: number;
      timings?: { prompt_n?: number; prompt_ms?: number };
    };
    /*
     * HOW FAST THIS MACHINE READS A PROMPT, straight from the server.
     *
     * `timings.prompt_n` is what it actually had to process (cache hits are not
     * in it) and `prompt_ms` how long that took, so the pair is a real, local
     * tokens-per-second — the only honest basis for telling someone a switch
     * will cost them eighteen seconds. Measuring it from wall time here would
     * count a fully-cached prime as infinitely fast and quote nonsense.
     */
    return {
      aborted: false,
      ...(typeof j.tokens_evaluated === 'number' ? { promptN: j.tokens_evaluated } : {}),
      ...(typeof j.timings?.prompt_n === 'number' ? { processedN: j.timings.prompt_n } : {}),
      ...(typeof j.timings?.prompt_ms === 'number' ? { processedMs: j.timings.prompt_ms } : {}),
    };
  } catch (error) {
    if (isAbort(error, opts.signal)) return { aborted: true };
    throw error;
  }
}

/** Does any message carry a picture (an OpenAI `image_url` part)? Pure. */
export function hasPicture(messages: ReadonlyArray<Record<string, unknown>>): boolean {
  return messages.some(
    (m) =>
      Array.isArray(m.content) &&
      (m.content as Array<{ type?: unknown }>).some((p) => p?.type === 'image_url'),
  );
}

/**
 * A picture-carrying prime that cannot go raw (a picture that is not inline
 * data, or a render that lost a picture's place): one token over the chat endpoint,
 * with the same template switches the raw path renders with (the server's
 * thinking default, every past think block kept), so the text around the
 * picture renders as the turn renders it.
 */
async function primePicturesOverChat(
  opts: PrefillCompletionOptions,
  messages: ReadonlyArray<Record<string, unknown>>,
  doFetch: typeof fetch,
  signalInit: { signal?: AbortSignal },
): Promise<PrefillCompletionResult> {
  const body = {
    ...(opts.model !== undefined ? { model: opts.model } : {}),
    messages,
    ...(opts.tools !== undefined && opts.tools.length > 0
      ? { tools: toOpenAiTools(opts.tools) }
      : {}),
    max_tokens: 1,
    stream: false,
    temperature: 0,
    cache_prompt: true,
    chat_template_kwargs: {
      preserve_thinking: true,
      preserved_thinking: true,
      preserve_reasoning: true,
    },
  };
  tapRequest(body, 'prefill');
  const res = await doFetch(`${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: encodeBody(body),
    ...signalInit,
  });
  if (!res.ok) throw new Error(`prefill chat (picture): server returned ${res.status}`);
  const j = (await res.json()) as {
    timings?: { prompt_n?: number; prompt_ms?: number; cache_n?: number };
    usage?: { prompt_tokens?: number };
  };
  return {
    aborted: false,
    ...(typeof j.usage?.prompt_tokens === 'number' ? { promptN: j.usage.prompt_tokens } : {}),
    ...(typeof j.timings?.prompt_n === 'number' ? { processedN: j.timings.prompt_n } : {}),
    ...(typeof j.timings?.prompt_ms === 'number' ? { processedMs: j.timings.prompt_ms } : {}),
  };
}

/**
 * The prime for an engine without llama-server's raw endpoints: one token over
 * `/v1/chat/completions`, rendered exactly as the MLX provider renders a turn —
 * the same messages and tools, and the same template variables
 * (provider-mlx `shapeForOpenAiServer`: thinking on, every past think block
 * kept). A different `enable_thinking` alone parts the prompt from the turn at
 * the top of the system message on some templates.
 */
async function primeOverChat(
  opts: PrefillCompletionOptions,
  doFetch: typeof fetch,
  signalInit: { signal?: AbortSignal },
): Promise<PrefillCompletionResult> {
  const body = {
    model: opts.model,
    messages: opts.messages,
    ...(opts.tools !== undefined && opts.tools.length > 0
      ? { tools: toOpenAiTools(opts.tools) }
      : {}),
    max_tokens: 1,
    stream: false,
    temperature: 0,
    chat_template_kwargs: {
      enable_thinking: true,
      preserve_thinking: true,
      preserved_thinking: true,
      preserve_reasoning: true,
    },
  };
  tapRequest(body, 'prefill');
  const res = await doFetch(`${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: encodeBody(body),
    ...signalInit,
  });
  if (!res.ok) throw new Error(`prefill chat: server returned ${res.status}`);
  const j = (await res.json()) as {
    usage?: { prompt_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
  };
  const prompt = j.usage?.prompt_tokens;
  const cached = j.usage?.prompt_tokens_details?.cached_tokens;
  return {
    aborted: false,
    ...(typeof prompt === 'number' ? { promptN: prompt } : {}),
    ...(typeof prompt === 'number' && typeof cached === 'number'
      ? { processedN: Math.max(0, prompt - cached) }
      : {}),
  };
}
