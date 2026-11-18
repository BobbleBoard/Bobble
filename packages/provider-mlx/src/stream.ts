/**
 * MLX `mlx_lm.server` `streamSimple` for pi.
 *
 * `mlx_lm.server` speaks the SAME OpenAI `/v1/chat/completions` SSE shape
 * @bobble/provider-llamacpp already parses, so this REUSES that package's
 * pure pieces verbatim — the request builder (`buildChatCompletionsRequest`),
 * the SSE line parser (`parseSSE`), and the tool-call repair ladder
 * (`repairToolCallArguments` + `validateAgainstSchema`, rungs 1–2 + the harness's
 * rungs 3–5 via `extraRungs`). The repair ladder matters MORE here: MLX's
 * per-model-family tool-call parsing is weaker than llama.cpp's (e.g. Gemma4
 * leaks calls as raw text — mlx-lm #1096), so a malformed `tool_calls` is more
 * likely and the ladder is the safety net.
 *
 * The ONE real difference from the llamacpp stream: MLX emits **no `timings`
 * block**, so throughput is timed CLIENT-side — first-token wall clock →
 * stream-end over `usage.completion_tokens` — and reported via `onTps`.
 *
 * Electron-free; `fetchImpl` is injectable so tests feed fixture SSE without a
 * live server.
 */

import {
  buildChatCompletionsRequest,
  buildRequestHeaders,
  createFetchWhenBack,
  createLiveTpsReporter,
  headersToRecord,
  httpProgressProbe,
  linkAbort,
  parseContextOverflow,
  parseSSE,
  type RepairRung,
  rapidMlxWorkCounter,
  reconstructToolCallFromContent,
  repairToolCallArguments,
  replyReserveTokens,
  requestChars,
  resolveUnknownToolName,
  SERVER_RETURN_POLL_MS,
  SERVER_RETURN_WAIT_MS,
  STALL_RETRIES,
  StreamStalledError,
  type StreamWatch,
  settleNote,
  settleReply,
  stallErrorMessage,
  stallLogLine,
  stallPolicyFromEnv,
  streamErrorMessage,
  type ToolCallFixer,
  type ToolSchemaLike,
  tapRequest,
  tapUsage,
  trimContextForOverflow,
  type UnknownToolResolver,
  validateAgainstSchema,
  watchStream,
  withoutWrittenToolCall,
} from '@bobble/provider-llamacpp';
import {
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Context,
  calculateCost,
  createAssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type ToolCall,
} from '@mariozechner/pi-ai';
import { blindWindowFor, withPatientBody } from './patient-fetch';
import { fitPicturesToVisionBudget } from './picture-budget.js';

/** The engine closed the stream without finishing it and without a word in it. */
class EngineDroppedError extends Error {
  constructor() {
    super('the engine ended the request with nothing');
  }
}

/** What the turn's problem card reads when a dropped request fails twice. */
export const ENGINE_DROPPED_MESSAGE =
  'The engine stopped in the middle of the reply without finishing it; on a Mac this full that usually means it ran out of memory. Try again, or use a lighter engine for this model.';

export interface MlxStreamDeps {
  /** Injectable fetch (tests / proxies). Defaults to global fetch. */
  readonly fetchImpl?: typeof fetch;
  /** How long a refused request waits for the server to come back (tests: 0). */
  readonly serverReturnWaitMs?: number;
  readonly serverReturnPollMs?: number;
  /** Rung-2 fixer-model call (optional; injected by the harness in prod). */
  readonly fixer?: ToolCallFixer;
  /** The harness's rungs 3–5. */
  readonly extraRungs?: readonly RepairRung[];
  /**
   * Called with CLIENT-side tokens/sec at stream end (MLX emits no `timings`, so
   * this is the only throughput signal). `tokens` = completion tokens; `ms` =
   * first-token → stream-end wall clock.
   */
  readonly onTps?: (info: { tps: number; tokens: number; ms: number }) => void;
  /** Called when a tool call needed repair (observability). */
  readonly onRepair?: (info: { toolName: string; rung: number | undefined; ok: boolean }) => void;
  /**
   * Live repair wiring resolved at stream time (the harness pushes this via the
   * `pi.events` repair bridge). Takes precedence over the static deps above, so
   * effort-slider changes + rungs 3–5 take effect without re-registering.
   */
  readonly repairProvider?: () =>
    | {
        fixer?: ToolCallFixer;
        extraRungs?: readonly RepairRung[];
        onRepair?: (info: { toolName: string; rung: number | undefined; ok: boolean }) => void;
        /** A command line typed as a tool name → the `bash` call that runs it. */
        resolveUnknownTool?: UnknownToolResolver;
      }
    | undefined;
}

/** streamSimple signature required by pi's ProviderConfig. */
export type MlxStreamFn = (
  model: Model<Api>,
  context: Context,
  options?: SimpleStreamOptions,
) => AssistantMessageEventStream;

interface OAIToolCallDelta {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}
interface OAIDelta {
  content?: string | null;
  reasoning_content?: string | null;
  /** mlx_lm.server's name for the same thing (0.31: `delta.reasoning`). */
  reasoning?: string | null;
  tool_calls?: OAIToolCallDelta[];
}
interface OAIChoice {
  delta?: OAIDelta;
  finish_reason?: string | null;
}
interface OAIChunk {
  choices?: OAIChoice[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    /** What the engine's prefix cache served (rapid-mlx, mlx_lm.server). */
    prompt_tokens_details?: { cached_tokens?: number } | null;
  } | null;
  /** A failure after the response began — an error, never an empty reply. */
  error?: unknown;
}

interface ToolState {
  contentIndex: number;
  id: string;
  name: string;
  argStr: string;
}

function mapFinishReason(reason: string | null | undefined): 'stop' | 'length' | 'toolUse' {
  if (reason === 'length') return 'length';
  if (reason === 'tool_calls' || reason === 'function_call') return 'toolUse';
  return 'stop';
}

async function readBody(res: Response): Promise<AsyncIterable<Uint8Array>> {
  if (res.body === null) throw new Error('mlx_lm.server returned no response body');
  return res.body as unknown as AsyncIterable<Uint8Array>;
}

/**
 * ONLY WHAT AN OPENAI-SHAPED SERVER ACCEPTS.
 *
 * The request body is built for llama-server and then handed to every hook
 * that runs on it. Two of those speak llama.cpp's dialect: the intent bias
 * writes `logit_bias` as `[["_click", 4.5]]` — an ARRAY, with STRING keys the
 * server tokenizes itself — and the OpenAI shape is `{ "<token id>": bias }`.
 * MEASURED (2026-09-13, engine-matrix probe on Qwen3.5-4B): rapid-mlx answered
 * `HTTP 400 Invalid request body: logit_bias: Value error, logit_bias must be
 * a mapping of token-id (str) → …` on the second turn of a chat, which the
 * chat showed as "The local model server returned an error" — the user's report.
 *
 * No tokenizer lives here to turn a string into an id, so the llama.cpp forms
 * are DROPPED for these engines (the bias is a nudge, never a requirement);
 * an object already keyed by numeric ids passes through. `return_progress` is
 * llama-server's prefill-progress opt-in and is stripped for the same reason,
 * even though today's engines ignore it.
 */
export function shapeForOpenAiServer(
  body: Record<string, unknown>,
  target: { readonly engine?: string; readonly maxTokens?: number } = {},
): Record<string, unknown> {
  const out = { ...body };
  /*
   * NO OUTPUT CAP BY DEFAULT — the reply ends when the model ends it, like
   * llama.cpp's `n_predict -1`. Four of the engines cap a request that names
   * no `max_tokens` at a few hundred tokens (mlx_lm.server and dflash-mlx 512,
   * oMLX and mlx-dspark 2048), which cuts a thought mid-sentence and ends the
   * turn with nothing said (the user: "never put any cap that by default"). Those
   * get the model's own ceiling (pi's `maxTokens`: the context less a reply
   * margin; mlx-dspark clamps it to its `--max-tokens-cap`). rapid-mlx keeps
   * its own default: it checks `prompt + max_tokens` against the model's
   * context on every request and would refuse a large one outright.
   */
  if (
    out.max_tokens === undefined &&
    target.maxTokens !== undefined &&
    target.maxTokens > 0 &&
    engineCapsByDefault(target.engine)
  ) {
    out.max_tokens = Math.floor(target.maxTokens);
  }
  /*
   * THINKING ON, AND KEPT, LIKE LLAMA.CPP.
   *
   * llama.cpp passes `enable_thinking=true` to any template that supports it
   * (`--reasoning auto`) and `preserve_thinking` under `--reasoning-preserve`.
   * The MLX engines get it per request, and they disagree when asked nothing:
   * MEASURED 2026-09-13 on Qwen3.5-4B — rapid-mlx answers WITHOUT thinking
   * unless told (its own default), mlx-lm / oMLX / mlx-dspark / dflash-mlx
   * follow the template (on). A caller that set `enable_thinking` itself (the
   * calibration bench, the titler) is left alone. `preserve_thinking` (and the
   * spellings Ling's and froggeric's templates use) keeps every past turn's
   * think block in the rendered history, so the prefix cache holds across turns
   * — see patchPreserveThinking in @bobble/inference. Templates that never
   * read a variable ignore it.
   */
  const kwargs =
    out.chat_template_kwargs !== null && typeof out.chat_template_kwargs === 'object'
      ? { ...(out.chat_template_kwargs as Record<string, unknown>) }
      : {};
  if (kwargs.enable_thinking === undefined) kwargs.enable_thinking = true;
  for (const key of ['preserve_thinking', 'preserved_thinking', 'preserve_reasoning']) {
    if (kwargs[key] === undefined) kwargs[key] = true;
  }
  out.chat_template_kwargs = kwargs;
  const bias = out.logit_bias;
  if (Array.isArray(bias)) {
    delete out.logit_bias;
  } else if (bias !== null && typeof bias === 'object') {
    const kept = Object.fromEntries(
      Object.entries(bias as Record<string, unknown>).filter(
        ([k, v]) => /^\d+$/.test(k) && typeof v === 'number',
      ),
    );
    if (Object.keys(kept).length === 0) delete out.logit_bias;
    else out.logit_bias = kept;
  }
  delete out.return_progress;
  /*
   * THE THINKING CAP, in each engine's own words. The body arrives with
   * llama.cpp's `thinking_budget_tokens` + `reasoning_budget_message`.
   * rapid-mlx takes the number as `reasoning_max_tokens` (an int of 1 or
   * more), and the message comes from its launch (BOBBLE_THINK_END_MESSAGE,
   * resources/engine-patches). The other MLX engines have no cap to give it.
   */
  const budget = out.thinking_budget_tokens;
  if (target.engine === 'rapid-mlx' && typeof budget === 'number' && budget >= 1) {
    out.reasoning_max_tokens = Math.floor(budget);
  }
  delete out.thinking_budget_tokens;
  delete out.reasoning_budget_message;
  return out;
}

/**
 * rapid-mlx's cut-mid-think notice — "[truncated — reasoning incomplete;
 * raise max_tokens]" followed by the tail of the thought — arrives as content
 * (or, on some builds, as reasoning). The launch env turns it off
 * (RAPID_MLX_REASONING_CUTOFF_NOTICE=disabled); this is for an engine that
 * sends it anyway: the sentence goes, and what follows it is the THOUGHT's
 * tail, not an answer. finish_reason "length" already says the reply was cut.
 */
const CUTOFF_SENTINEL = /\[truncated — reasoning incomplete; raise max_tokens\]\s*/g;
export function stripCutoffNotice(text: string): { text: string; hit: boolean } {
  const out = text.replace(CUTOFF_SENTINEL, '');
  return { text: out, hit: out !== text };
}

/**
 * The engine behind a served id: `<catalog>@<engine>` for rapid-mlx, oMLX and
 * vLLM; the others (mlx_lm.server, dflash-mlx, mlx-dspark) serve the model
 * under its directory path, which is `mlx` here.
 */
function engineOf(model: { id: string }): string {
  return model.id.includes('@') ? model.id.slice(model.id.lastIndexOf('@') + 1) : 'mlx';
}

/**
 * One picture, described by the model on the same server — the stand-in for a
 * picture in a conversation too long for rapid-mlx's vision lane (see
 * picture-budget.ts). Thinking off and a short reply: this is a caption.
 */
async function describePicture(
  baseUrl: string,
  modelId: string,
  url: string,
  deps: { fetch: typeof fetch; headers: Record<string, string>; signal?: AbortSignal },
): Promise<string | null> {
  const res = await deps.fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: deps.headers,
    body: JSON.stringify({
      model: modelId,
      stream: false,
      max_tokens: 320,
      temperature: 0,
      chat_template_kwargs: { enable_thinking: false },
      messages: [
        {
          role: 'system',
          content: 'You describe pictures exactly, for someone who cannot see them.',
        },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url } },
            {
              type: 'text',
              text:
                'Describe this picture in 3 to 6 plain sentences: what it shows, its layout and ' +
                'any text on it, and anything that looks blank, broken, cut off or wrong.',
            },
          ],
        },
      ],
    }),
    ...(deps.signal !== undefined ? { signal: deps.signal } : {}),
  });
  if (!res.ok) return null;
  const j = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  } | null;
  const text = j?.choices?.[0]?.message?.content ?? '';
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  return clean === '' ? null : clean;
}

/** Engines that cut a reply short when the request names no `max_tokens`. */
function engineCapsByDefault(engine: string | undefined): boolean {
  return engine !== undefined && engine !== 'rapid-mlx' && engine !== 'vllm';
}

/**
 * Create the streamSimple function for an `mlx_lm.server` provider. Mirrors the
 * llamacpp stream's delta→AssistantMessageEventStream translation + repair, but
 * times TPS on the client (MLX sends no `timings`).
 */
export function createMlxStream(deps: MlxStreamDeps = {}): MlxStreamFn {
  // No 300 s body timeout on the local server (patient-fetch.ts); a test's fetch is used as given.
  const rawFetch = deps.fetchImpl ?? withPatientBody(fetch);
  /** This provider's last measured reply speed (client-side), for the blind window. */
  let lastReplyTps: number | undefined;
  /*
   * WAIT FOR A SERVER ON ITS WAY BACK, as llama.cpp does. A parked or
   * respawning MLX engine refused the connection and the turn ended at once in
   * a raw "fetch failed" (the user's "our dreaded 'fetch failed'"). Only the chat
   * request waits; the status probe below fails fast as before.
   */
  const doFetch = createFetchWhenBack(rawFetch, {
    waitMs: deps.serverReturnWaitMs ?? SERVER_RETURN_WAIT_MS,
    pollMs: deps.serverReturnPollMs ?? SERVER_RETURN_POLL_MS,
    healthFor: (url) => url.replace(/\/chat\/completions$/, '/models'),
    label: 'pi-mlx',
  });
  /** Tokens per request character, from the engine's own prompt count (headroom below). */
  let tokensPerChar: number | undefined;

  return (model, context, options) => {
    const stream = createAssistantMessageEventStream();
    /** The prompt characters of the request this reply answers. */
    let sentChars = 0;

    const output: AssistantMessage = {
      role: 'assistant',
      content: [],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: 'stop',
      timestamp: Date.now(),
    };

    void (async () => {
      let textIndex: number | undefined;
      let thinkingIndex: number | undefined;
      const toolStates = new Map<number, ToolState>();
      /** Tool calls that reached `toolcall_end` (by identity, for the error path). */
      const finalizedTools = new Set<ToolCall>();
      let finishReason: 'stop' | 'length' | 'toolUse' = 'stop';
      // Client-side TPS timing: first content byte → stream end.
      let firstTokenAt: number | undefined;
      /** rapid-mlx's cut-mid-think notice arrived: content from here on is the thought's tail. */
      let cutoffTail = false;

      const schemaFor = (name: string): ToolSchemaLike | undefined => {
        const tool = context.tools?.find((t) => t.name === name);
        return tool?.parameters as ToolSchemaLike | undefined;
      };

      /**
       * Close the blocks this attempt opened. Called at the normal finish, before
       * a stalled attempt starts over, and on the error path (after pruning).
       * Idempotent per attempt, and it reads the indices live, so it quotes
       * whatever is open at that moment (rung 0 below still reads `textIndex`).
       */
      let blocksClosed = false;
      const closeOpenBlocks = (): void => {
        if (blocksClosed) return;
        blocksClosed = true;
        if (thinkingIndex !== undefined) {
          const block = output.content[thinkingIndex];
          stream.push({
            type: 'thinking_end',
            contentIndex: thinkingIndex,
            content: block?.type === 'thinking' ? block.thinking : '',
            partial: output,
          });
        }
        if (textIndex !== undefined) {
          const block = output.content[textIndex];
          stream.push({
            type: 'text_end',
            contentIndex: textIndex,
            content: block?.type === 'text' ? block.text : '',
            partial: output,
          });
        }
      };

      /**
       * A STALLED ATTEMPT'S OUTPUT DOES NOT SURVIVE IT. The request is sent again
       * from the same prompt and the new reply is a new sample, so the message
       * starts over: what the first attempt streamed is closed and dropped, and
       * the next block starts at index 0 again — which is how the thread knows to
       * clear what it showed (engine/renderer/event-router.ts).
       */
      /** Whether the engine ended this attempt properly (a finish_reason arrived). */
      let sawFinish = false;

      const restart = (): void => {
        closeOpenBlocks();
        blocksClosed = false;
        thinkingIndex = undefined;
        textIndex = undefined;
        output.content = [];
        output.usage.input = 0;
        output.usage.output = 0;
        output.usage.cacheRead = 0;
        toolStates.clear();
        finishReason = 'stop';
        sawFinish = false;
        firstTokenAt = undefined;
        cutoffTail = false;
      };

      /** Read one attempt's SSE body into `output`, telling the watchdog what arrives. */
      const consume = async (res: Response, watch: StreamWatch | undefined): Promise<void> => {
        // The live readout, read by the app off stderr (provider-llamacpp/live-tps).
        const liveTps = createLiveTpsReporter();
        try {
          for await (const payload of parseSSE(await readBody(res))) {
            let chunk: OAIChunk;
            try {
              chunk = JSON.parse(payload) as OAIChunk;
            } catch {
              continue; // skip non-JSON keep-alives
            }
            if (chunk.error != null) {
              // eslint-disable-next-line no-console
              console.error(
                `[pi-ctx] ${engineOf(model)} stream error: ${JSON.stringify(chunk.error).slice(0, 500)}`,
              );
              throw new Error(streamErrorMessage(chunk.error));
            }
            if (chunk.usage != null) {
              output.usage.input = chunk.usage.prompt_tokens ?? output.usage.input;
              if (sentChars > 0 && (chunk.usage.prompt_tokens ?? 0) > 0) {
                tokensPerChar = (chunk.usage.prompt_tokens ?? 0) / sentChars;
              }
              output.usage.output = chunk.usage.completion_tokens ?? output.usage.output;
              const cached = chunk.usage.prompt_tokens_details?.cached_tokens;
              if (typeof cached === 'number') output.usage.cacheRead = cached;
              tapUsage(engineOf(model), {
                prompt: chunk.usage.prompt_tokens,
                cached: typeof cached === 'number' ? cached : undefined,
              });
            }

            const choice = chunk.choices?.[0];
            if (choice === undefined) continue;
            const delta = choice.delta;
            // `reasoning_content` (llama.cpp, rapid-mlx, oMLX, mlx-dspark,
            // dflash-mlx) or `reasoning` (mlx_lm.server) — one stream of thought.
            const rawReasoning =
              delta?.reasoning_content != null && delta.reasoning_content.length > 0
                ? delta.reasoning_content
                : delta?.reasoning != null && delta.reasoning.length > 0
                  ? delta.reasoning
                  : undefined;
            const reasoningDelta =
              rawReasoning === undefined
                ? undefined
                : stripCutoffNotice(rawReasoning).text || undefined;
            // Content that opens with the notice is the thought's tail: it and
            // everything after it in this stream belong to the thinking block.
            let contentDelta =
              delta?.content != null && delta.content.length > 0 ? delta.content : undefined;
            if (contentDelta !== undefined) {
              const stripped = stripCutoffNotice(contentDelta);
              if (stripped.hit) cutoffTail = true;
              contentDelta = stripped.text.length > 0 ? stripped.text : undefined;
            }
            const tailDelta = cutoffTail && contentDelta !== undefined ? contentDelta : undefined;
            if (tailDelta !== undefined) contentDelta = undefined;
            if (
              contentDelta !== undefined ||
              reasoningDelta !== undefined ||
              tailDelta !== undefined ||
              (delta?.tool_calls?.length ?? 0) > 0
            ) {
              liveTps.tick();
            }
            // Only a real delta tells the watchdog the stream is alive — never
            // a keepalive (parseSSE drops those), a role or a usage chunk.
            if ((delta?.tool_calls?.length ?? 0) > 0) watch?.delta('tool');
            else if (contentDelta !== undefined) watch?.delta('content');
            else if (reasoningDelta !== undefined || tailDelta !== undefined) {
              watch?.delta('reasoning');
            }

            const thoughtDelta =
              reasoningDelta !== undefined && tailDelta !== undefined
                ? reasoningDelta + tailDelta
                : (reasoningDelta ?? tailDelta);
            if (thoughtDelta !== undefined) {
              if (firstTokenAt === undefined) firstTokenAt = Date.now();
              if (thinkingIndex === undefined) {
                output.content.push({ type: 'thinking', thinking: '' });
                thinkingIndex = output.content.length - 1;
                stream.push({
                  type: 'thinking_start',
                  contentIndex: thinkingIndex,
                  partial: output,
                });
              }
              const block = output.content[thinkingIndex];
              if (block?.type === 'thinking') block.thinking += thoughtDelta;
              stream.push({
                type: 'thinking_delta',
                contentIndex: thinkingIndex,
                delta: thoughtDelta,
                partial: output,
              });
            }

            if (contentDelta !== undefined) {
              /*
               * oMLX, cut off by max_tokens INSIDE the think block, hands the
               * whole thought back once more as content (MEASURED 2026-09-13:
               * one closing delta equal to everything it had streamed as
               * reasoning_content). That is not an answer; it is the thought
               * again, and it would render twice.
               */
              const thought =
                thinkingIndex !== undefined ? output.content[thinkingIndex] : undefined;
              if (
                textIndex === undefined &&
                thought?.type === 'thinking' &&
                thought.thinking.length > 0 &&
                contentDelta === thought.thinking
              ) {
                continue;
              }
              if (firstTokenAt === undefined) firstTokenAt = Date.now();
              if (textIndex === undefined) {
                output.content.push({ type: 'text', text: '' });
                textIndex = output.content.length - 1;
                stream.push({ type: 'text_start', contentIndex: textIndex, partial: output });
              }
              const block = output.content[textIndex];
              if (block?.type === 'text') block.text += contentDelta;
              stream.push({
                type: 'text_delta',
                contentIndex: textIndex,
                delta: contentDelta,
                partial: output,
              });
            }

            for (const tc of delta?.tool_calls ?? []) {
              if (firstTokenAt === undefined) firstTokenAt = Date.now();
              const key = tc.index ?? toolStates.size;
              let state = toolStates.get(key);
              if (state === undefined) {
                const block: ToolCall = {
                  type: 'toolCall',
                  id: tc.id ?? `call_${key}`,
                  name: tc.function?.name ?? '',
                  arguments: {},
                };
                output.content.push(block);
                state = {
                  contentIndex: output.content.length - 1,
                  id: block.id,
                  name: block.name,
                  argStr: '',
                };
                toolStates.set(key, state);
                stream.push({
                  type: 'toolcall_start',
                  contentIndex: state.contentIndex,
                  partial: output,
                });
              }
              if (tc.function?.name !== undefined && state.name.length === 0) {
                state.name = tc.function.name;
                const block = output.content[state.contentIndex];
                if (block?.type === 'toolCall') block.name = state.name;
              }
              const argDelta = tc.function?.arguments;
              if (argDelta !== undefined && argDelta.length > 0) {
                state.argStr += argDelta;
                const block = output.content[state.contentIndex];
                if (block?.type === 'toolCall') {
                  try {
                    block.arguments = JSON.parse(state.argStr) as Record<string, unknown>;
                  } catch {
                    // partial JSON; finalized at toolcall_end
                  }
                }
                stream.push({
                  type: 'toolcall_delta',
                  contentIndex: state.contentIndex,
                  delta: argDelta,
                  partial: output,
                });
              }
            }

            if (choice.finish_reason != null) {
              finishReason = mapFinishReason(choice.finish_reason);
              sawFinish = true;
            }
          }
        } finally {
          liveTps.end();
        }
      };

      try {
        stream.push({ type: 'start', partial: output });

        /*
         * THE HOST'S HOOKS, which this provider was not calling.
         *
         * `onPayload` is pi's `before_provider_request` and `onResponse` its
         * `after_provider_response`. Four mechanisms hang off them and were all
         * silently inert on MLX while working on llama.cpp: the user's advanced
         * sampling overrides, the prose loop detector, intent-bias tool
         * activation, and the corp's hang watchdog — which is armed per call and
         * DISARMED by `onResponse`, so on this engine it could arm and never
         * disarm. A user switching engines lost four behaviours and was told
         * nothing.
         */
        let body = buildChatCompletionsRequest(model, context, options);
        /* HEADROOM FOR THE ANSWER (provider-llamacpp replyReserveTokens): MLX had no
           trimming at all, so a conversation that filled the window ended in a
           reply cut off mid-thought or mid-call. Trimmed before it goes. */
        const window = model.contextWindow;
        if (window > 0) {
          const estimate = Math.ceil(requestChars(body) * (tokensPerChar ?? 0.25));
          const room = window - replyReserveTokens(window);
          if (estimate > room) {
            const trim = trimContextForOverflow(context, estimate - room);
            if (trim.trimmedCount > 0) {
              body = buildChatCompletionsRequest(model, trim.context, options);
              // eslint-disable-next-line no-console
              console.log(
                `[pi-mlx] headroom: ~${estimate}/${window} tok leaves the reply under ${window - room} — trimmed ~${trim.removedTokens} tok from ${trim.trimmedCount} item(s) before sending`,
              );
            }
          }
        }
        sentChars = requestChars(body);
        const replaced = await options?.onPayload?.(body, model);
        if (replaced !== null && replaced !== undefined && typeof replaced === 'object') {
          body = replaced as typeof body;
        }
        // After the hooks, since it is the hooks' llama.cpp-isms this removes.
        body = shapeForOpenAiServer(body, { engine: engineOf(model), maxTokens: model.maxTokens });
        // rapid-mlx's vision lane: a conversation too long to carry its pictures
        // gets their descriptions instead of a refusal or an out-of-memory crash.
        if (engineOf(model) === 'rapid-mlx') {
          const headers = buildRequestHeaders(model, options);
          body = (await fitPicturesToVisionBudget(body, {
            describe: (url) =>
              describePicture(model.baseUrl, model.id, url, {
                fetch: doFetch,
                headers,
                ...(options?.signal !== undefined ? { signal: options.signal } : {}),
              }),
          })) as typeof body;
        }
        /*
         * A STREAM THAT STOPS IS SENT AGAIN, ONCE (provider-llamacpp/stall-watchdog.ts).
         * rapid-mlx answers `/v1/status` with a step counter, which is how a
         * tool call its parser is holding back (minutes of silence, measured) is
         * told apart from an engine that stopped. Other MLX servers 404 there
         * and get the watchdog's longer, blind window.
         */
        const stallPolicy = stallPolicyFromEnv();
        const progressProbe =
          stallPolicy === null
            ? undefined
            : httpProgressProbe(
                `${model.baseUrl}/status`,
                rapidMlxWorkCounter,
                rawFetch,
                buildRequestHeaders(model, options),
              );
        let overflowRetried = false;
        for (let attempt = 1; ; attempt++) {
          // The attempt's own abort: the person's Stop still reaches it, and the
          // watchdog can cancel this request without touching pi's signal.
          const attemptAbort = new AbortController();
          const unlink = linkAbort(options?.signal, attemptAbort);
          let watch: StreamWatch | undefined;
          try {
            tapRequest(body, engineOf(model));
            const res = await doFetch(`${model.baseUrl}/chat/completions`, {
              method: 'POST',
              // models.json headers / apiKey arrive in `options`, not on the model.
              headers: buildRequestHeaders(model, options),
              body: JSON.stringify(body),
              signal: attemptAbort.signal,
            });
            await options?.onResponse?.(
              { status: res.status, headers: headersToRecord(res.headers) },
              model,
            );
            if (!res.ok) {
              const detail = await res.text().catch(() => '');
              /* OVER THE WINDOW: the estimate above counts ~4 characters a token, and a
                 page of code packs closer to 3, so a request can still go over. The
                 engine says by how much: trim that, with the reply's room, and send it
                 once more (provider-llamacpp does the same for llama-server). */
              const overflow = res.status === 400 ? parseContextOverflow(detail) : undefined;
              if (overflow !== undefined && !overflowRetried) {
                overflowRetried = true;
                const over =
                  overflow.nPromptTokens - (overflow.nCtx - replyReserveTokens(overflow.nCtx));
                const trim = trimContextForOverflow(context, Math.max(over, 1));
                if (trim.trimmedCount > 0) {
                  body = buildChatCompletionsRequest(model, trim.context, options);
                  const again = await options?.onPayload?.(body, model);
                  if (again !== null && again !== undefined && typeof again === 'object') {
                    body = again as typeof body;
                  }
                  body = shapeForOpenAiServer(body, {
                    engine: engineOf(model),
                    maxTokens: model.maxTokens,
                  });
                  sentChars = requestChars(body);
                  process.stderr.write(
                    `[pi-ctx] ${engineOf(model)}: ${overflow.nPromptTokens} tokens over a ${overflow.nCtx} window; trimmed ~${trim.removedTokens} from ${trim.trimmedCount} item(s), sending again\n`,
                  );
                  restart();
                  continue;
                }
              }
              throw new Error(`mlx_lm.server HTTP ${res.status}: ${detail.slice(0, 500)}`);
            }
            if (stallPolicy !== null) {
              watch = watchStream({
                // A server that cannot report progress may be writing the whole reply
                // as one held-back tool call: give it the reply's budget at this speed.
                policy: {
                  ...stallPolicy,
                  blindStallMs: blindWindowFor(
                    typeof body.max_tokens === 'number' ? body.max_tokens : undefined,
                    lastReplyTps,
                    stallPolicy.blindStallMs,
                  ),
                },
                probe: progressProbe,
                // The HTTP request only — never the engine's process.
                onStall: (info) => attemptAbort.abort(new StreamStalledError(info)),
              });
            }
            await consume(res, watch);
            /*
             * AN ENGINE THAT DIES MID-REQUEST IS NOT AN EMPTY ANSWER.
             *
             * MEASURED 2026-10-09 (the 27B on dflash-mlx, a FLIP Fluids run in
             * Blender): the engine ran out of GPU memory after answering 200, so
             * the stream just ended — no finish_reason, nothing in it — and this
             * provider called that a finished reply. The turn ended on an empty
             * assistant message with no word to the person. A stream that ends
             * with no finish_reason AND nothing produced is a dropped request:
             * sent again once, then an error the turn's problem card can read.
             */
            if (!sawFinish && output.content.length === 0 && output.usage.output === 0) {
              throw new EngineDroppedError();
            }
            break;
          } catch (error) {
            if (error instanceof EngineDroppedError && options?.signal?.aborted !== true) {
              const retrying = attempt <= STALL_RETRIES;
              process.stderr.write(
                `[pi-ctx] ${engineOf(model)} ended the request with nothing (attempt ${attempt})${retrying ? '; sending it again' : ''}\n`,
              );
              if (!retrying) throw new Error(ENGINE_DROPPED_MESSAGE);
              restart();
              continue;
            }
            const stall = watch?.stalled;
            if (stall === undefined || options?.signal?.aborted === true) throw error;
            const retrying = attempt <= STALL_RETRIES;
            process.stderr.write(`${stallLogLine(stall, attempt, retrying)}\n`);
            if (!retrying) throw new Error(stallErrorMessage(stall, attempt));
            restart();
          } finally {
            watch?.stop();
            unlink();
          }
        }

        // --- finalize blocks ------------------------------------------------
        closeOpenBlocks();

        /*
         * RUNG 0 — a tool call WRITTEN INTO THE CONTENT, the same rung
         * provider-llamacpp has and this provider did not.
         *
         * MEASURED 2026-09-13 (engine-matrix probe, MiniCPM5 2B): on mlx-lm,
         * rapid-mlx and oMLX the model's call came back as the text
         * `<function name="bash"><param name="command">echo …</param></function>`
         * — MiniCPM5's own contract, which those engines' parsers do not know
         * (rapid-mlx auto-picked hermes) — so no tool ran and the model then
         * made the output up. llama.cpp and mlx-dspark parsed it. The heuristics
         * are guarded to a registered tool name + parseable args, so prose that
         * merely mentions a tool never fires; the synthesized call then goes
         * through the same validate → repair path as a structured one.
         */
        const registeredNames = context.tools?.map((t) => t.name) ?? [];
        if (toolStates.size === 0 && registeredNames.length > 0 && textIndex !== undefined) {
          const textBlock = output.content[textIndex];
          const assistantText = textBlock?.type === 'text' ? textBlock.text : '';
          const reconstructed = reconstructToolCallFromContent(assistantText, registeredNames);
          if (reconstructed !== undefined) {
            // The call is a real tool call now, so the text stops carrying it
            // (see provider-llamacpp: no raw markup in the thread, and the next
            // prompt carries the call once).
            if (textBlock?.type === 'text') {
              textBlock.text = withoutWrittenToolCall(assistantText, reconstructed);
            }
            const block: ToolCall = {
              type: 'toolCall',
              id: `call_rung0_${output.content.length}`,
              name: reconstructed.toolName,
              arguments: {},
            };
            output.content.push(block);
            const contentIndex = output.content.length - 1;
            toolStates.set(toolStates.size, {
              contentIndex,
              id: block.id,
              name: reconstructed.toolName,
              argStr: reconstructed.argsText,
            });
            stream.push({ type: 'toolcall_start', contentIndex, partial: output });
            const live = deps.repairProvider?.();
            (live?.onRepair ?? deps.onRepair)?.({
              toolName: reconstructed.toolName,
              rung: 0,
              ok: true,
            });
          }
        }

        for (const state of toolStates.values()) {
          const block = output.content[state.contentIndex];
          if (block?.type !== 'toolCall') continue;
          /*
           * An unknown structured tool name — the same step provider-llamacpp
           * takes, which this provider did not: a command line typed as a name
           * (`media generate image`, bash-CLI mode) becomes the `bash` call that
           * runs it, a misspelling maps to the nearest registered tool, and
           * anything else is left for pi's "not found". MEASURED here first:
           * qwen3.5-4b on rapid-mlx named the command instead of running it.
           */
          if (!registeredNames.includes(state.name)) {
            const live = deps.repairProvider?.();
            const resolvedName = resolveUnknownToolName(
              state.name,
              state.argStr,
              registeredNames,
              live?.resolveUnknownTool,
            );
            if (resolvedName !== undefined) {
              state.name = resolvedName.name;
              state.argStr = resolvedName.argStr;
              block.name = resolvedName.name;
              (live?.onRepair ?? deps.onRepair)?.({
                toolName: resolvedName.name,
                rung: 0,
                ok: true,
              });
            }
          }
          const schema = schemaFor(state.name);

          let parsed: Record<string, unknown> | undefined;
          let parseOk = true;
          try {
            parsed =
              state.argStr.length > 0 ? (JSON.parse(state.argStr) as Record<string, unknown>) : {};
          } catch {
            parseOk = false;
          }
          const schemaInvalid =
            parseOk && parsed !== undefined && schema !== undefined
              ? !validateAgainstSchema(parsed, schema).valid
              : false;

          let finalArgs: Record<string, unknown>;
          if (!parseOk || schemaInvalid) {
            const live = deps.repairProvider?.();
            const result = await repairToolCallArguments(state.argStr, {
              toolName: state.name,
              schema,
              fixer: live?.fixer ?? deps.fixer,
              extraRungs: live?.extraRungs ?? deps.extraRungs,
            });
            (live?.onRepair ?? deps.onRepair)?.({
              toolName: state.name,
              rung: result.rung,
              ok: result.ok,
            });
            finalArgs = result.value ?? parsed ?? {};
          } else {
            finalArgs = parsed ?? {};
          }
          block.arguments = finalArgs;
          if (finishReason === 'stop') finishReason = 'toolUse';
          // COMPLETE — an error later in this loop must not prune it.
          finalizedTools.add(block);
          stream.push({
            type: 'toolcall_end',
            contentIndex: state.contentIndex,
            toolCall: { type: 'toolCall', id: state.id, name: state.name, arguments: finalArgs },
            partial: output,
          });
        }

        output.usage.totalTokens = output.usage.input + output.usage.output;
        calculateCost(model, output.usage);

        // Client-side TPS: MLX sends no timings, so time first-token → now over
        // the completion-token count. Guard against a zero/negative window.
        if (firstTokenAt !== undefined && output.usage.output > 0) {
          const ms = Math.max(1, Date.now() - firstTokenAt);
          const tps = (output.usage.output / ms) * 1000;
          if (output.usage.output >= 64) lastReplyTps = tps;
          deps.onTps?.({ tps, tokens: output.usage.output, ms });
        }

        // The final message is what the thread shows and the next prompt
        // carries: settle it (provider-llamacpp/settle-reply.ts — the newlines
        // after </think>, a flushed call fragment, a reply that is only a
        // thought the model ended itself).
        const settled = settleReply(output.content, finishReason);
        const settling = settleNote(output.content, settled, output.usage.output, finishReason);
        // eslint-disable-next-line no-console
        if (settling !== null) console.log(`[pi-ctx] ${settling}`);
        output.content = settled;
        output.stopReason = finishReason;
        stream.push({ type: 'done', reason: finishReason, message: output });
        stream.end();
      } catch (error) {
        const aborted = options?.signal?.aborted === true;
        /*
         * NO HALF A MESSAGE BEHIND — the rule provider-llamacpp's error path
         * explains. A tool call still accumulating arguments would be replayed
         * next turn as a `tool_calls` entry with no result after it; a stalled
         * stream ends here mid-call more often than not (the call is exactly
         * what rapid-mlx holds back). Prune what never completed, then close
         * what stayed open.
         */
        for (let i = output.content.length - 1; i >= 0; i--) {
          const block = output.content[i];
          if (block === undefined || block.type !== 'toolCall' || finalizedTools.has(block)) {
            continue;
          }
          output.content.splice(i, 1);
          if (thinkingIndex !== undefined && i < thinkingIndex) thinkingIndex--;
          if (textIndex !== undefined && i < textIndex) textIndex--;
        }
        closeOpenBlocks();
        output.stopReason = aborted ? 'aborted' : 'error';
        output.errorMessage = error instanceof Error ? error.message : String(error);
        stream.push({ type: 'error', reason: output.stopReason, error: output });
        stream.end();
      }
    })();

    return stream;
  };
}
