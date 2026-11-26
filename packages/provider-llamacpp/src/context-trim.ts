/**
 * Context-overflow recovery (the user, 2026-07-24): llama-server rejects a prompt
 * that exceeds its `n_ctx` with an HTTP 400 `exceed_context_size_error`, e.g.
 *
 *   {"error":{"code":400,"message":"request (32978 tokens) exceeds the available
 *    context size (32768 tokens), try increasing it","type":
 *    "exceed_context_size_error","n_prompt_tokens":32978,"n_ctx":32768}}
 *
 * Two things must NEVER happen when this fires:
 *   1. the raw JSON blob must not reach the chat (see stream.ts / cleanProviderError);
 *   2. the turn must not hard-fail — we recover by TRIMMING context and retrying.
 *
 * Recovery lives in the PROVIDER (the layer we own, closest to the error) rather
 * than in pi's compaction: the provider holds the full {@link Context} and can
 * re-issue the request transparently, so pi never sees the overflow and its
 * "compaction failed" path is bypassed entirely.
 *
 * The bulk of an overflowing prompt is almost always accumulated TOOL RESULTS —
 * a session that ran a stack of `find` / `grep` / `read` calls and dumped their
 * output into the history. So we drop the OLDEST tool results first (they're the
 * stalest, and typically the biggest exploration dumps), replacing each with a
 * short placeholder, while preserving every user message and the most recent
 * turns. The caller loops, re-reading the fresh token counts the server reports
 * on each retry, until the request fits or nothing is left to trim.
 *
 * All functions here are PURE (the {@link Context} is copied, never mutated) so
 * they unit-test without a live server.
 */
import type { Context, Message, TextContent, ToolResultMessage } from '@mariozechner/pi-ai';

/** Conservative chars-per-token for mixed code/CLI output — matches the harness
 * tool-output truncator. A low ratio over-counts tokens, so we trim a touch more
 * than strictly needed (safe: overshooting the trim just leaves more headroom). */
const CHARS_PER_TOKEN = 4;

/** Extra tokens to free BEYOND the raw overshoot, so the trimmed prompt leaves
 * room for the model's reply (and absorbs our char-estimate slop). */
export const REPLY_MARGIN_TOKENS = 2_048;

/** Hard cap on trim→retry passes, so a pathological prompt can't loop forever.
 * Each pass strips more tool results; in practice one or two passes suffice. */
export const MAX_OVERFLOW_RETRIES = 6;

/** Replacement text for a dropped tool result. Kept tiny + recognizable so a
 * later pass skips an already-trimmed result (idempotent) and the model still
 * sees that a tool ran here. */
export const OVERFLOW_TRIM_PLACEHOLDER = '[earlier tool output trimmed to fit context]';

/**
 * TRIM ONCE, THEN KEEP IT (the user, 2026-10-19: "there started being huge
 * prefill times between tool calls at some point").
 *
 * The headroom trim used to free exactly the overshoot, starting again from the
 * untrimmed history on every request. As a conversation grows by a tool result
 * a step, each request trimmed ONE more old result — and a newly trimmed result
 * near the start changes the prompt there, so llama.cpp re-read everything after
 * it. MEASURED (Spark-X2.6 4B cloning NYT Wordle, 2026-10-20): cache reuse fell
 * from ~100% to 19-34% per request the moment trimming began, and stayed there.
 *
 * So a conversation keeps how far it has been trimmed, and every request applies
 * exactly that much in one oldest-first pass: the trims land on the same
 * messages, the prefix is byte-identical, the cache holds. When more room is
 * needed it trims to a low-water mark ({@link TRIM_SLACK_FRACTION} of the
 * window below the line), so the prefix breaks once every several steps rather
 * than every step.
 */
export const TRIM_SLACK_FRACTION = 0.2;
const stickyTrims = new Map<string, number>();
const STICKY_KEEP = 64;

/** Forget every remembered trim (tests share first messages; real chats never do). */
export function resetStickyTrims(): void {
  stickyTrims.clear();
}

/** A conversation's identity: its first user message (content and time). */
export function conversationKey(context: Context): string | null {
  const first = context.messages.find((m) => m.role === 'user') as
    | { content?: unknown; timestamp?: unknown }
    | undefined;
  if (first === undefined) return null;
  return `${String(first.timestamp ?? '')}:${JSON.stringify(first.content ?? '').slice(0, 400)}`;
}

/** How many tokens this conversation's requests are trimmed by (0 = none yet). */
export function stickyTrimTarget(key: string | null): number {
  return key === null ? 0 : (stickyTrims.get(key) ?? 0);
}

/** Remember a conversation's trim, so the next request trims the same messages. */
export function rememberTrimTarget(key: string | null, target: number): void {
  if (key === null) return;
  stickyTrims.delete(key);
  stickyTrims.set(key, target);
  while (stickyTrims.size > STICKY_KEEP) {
    const oldest = stickyTrims.keys().next().value;
    if (oldest === undefined) break;
    stickyTrims.delete(oldest);
  }
}

/** Parsed shape of a llama-server context-overflow error. */
export interface ContextOverflow {
  /** The server's configured context window (`n_ctx`). */
  readonly nCtx: number;
  /** How many tokens the rejected prompt was (`n_prompt_tokens`). */
  readonly nPromptTokens: number;
}

/**
 * HEADROOM FOR THE ANSWER, BEFORE THE REQUEST GOES.
 *
 * Trimming used to start only when the server REFUSED a prompt as too long.
 * A prompt that fits but fills the window is not refused: the server takes it
 * and the reply runs out of room. MEASURED 2026-10-14 (FLIP Fluids run 13, the
 * 27B on a memory-tight ~12k window): the prompt grew to 12.2k tokens, the
 * thinking budget fell to 512, and two replies in a row ended at
 * `stopReason: length` — the first cut off inside a bash command ("unexpected
 * EOF"), the second inside a sentence — and the task ended there.
 *
 * So a quarter of the window (2k–8k tokens) is kept for the reply: thinking,
 * words and a tool call. A prompt estimated past the rest is trimmed first,
 * the same oldest-first way an overflow is.
 */
export function replyReserveTokens(window: number): number {
  return Math.min(8_192, Math.max(REPLY_MARGIN_TOKENS, Math.round(window * 0.25)));
}

/** The characters of a request that become prompt tokens: its messages and tools. */
export function requestChars(body: Record<string, unknown>): number {
  return JSON.stringify({ m: body.messages ?? [], t: body.tools ?? [] }, imagesAtTheirCost).length;
}

/**
 * WHAT A PICTURE COSTS IN THE PROMPT: its encoder's tokens, not its base64. A vision
 * encoder turns an image into a bounded number of tokens (Strata's reader ~1,000 at
 * most, llama.cpp's Qwen-VL ~1–4K for a 1024² picture); its base64 is ~1.37 bytes per
 * byte of file. MEASURED 2026-11-21: a 1.2 MB 1024² PNG read by `read` counted as
 * ~400K "tokens", the 64K window looked overflowing, and the trim replaced the image
 * with "[earlier tool output trimmed to fit context]" on the very first look — the
 * model never saw a pixel and described a fox from its file name. The server's own
 * count still decides a real overflow (the recovery loop reads it).
 */
export const IMAGE_TOKEN_ESTIMATE = 1536;
const IMAGE_STANDIN = 'x'.repeat(IMAGE_TOKEN_ESTIMATE * 4);
function imagesAtTheirCost(_key: string, value: unknown): unknown {
  if (typeof value === 'string' && value.startsWith('data:image/')) return IMAGE_STANDIN;
  if (
    value !== null &&
    typeof value === 'object' &&
    (value as { type?: unknown }).type === 'image' &&
    typeof (value as { data?: unknown }).data === 'string'
  ) {
    return { type: 'image', data: IMAGE_STANDIN };
  }
  return value;
}

/** ~token count of a string (chars / {@link CHARS_PER_TOKEN}, rounded up). Pure. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/**
 * Detect + parse a llama-server context-overflow error from an HTTP error body.
 * Reads the structured `exceed_context_size_error` fields first (robust to key
 * order), then falls back to the human message's token counts. Returns
 * `undefined` for any other error, so the caller only enters recovery for a real
 * overflow. Pure.
 */
export function parseContextOverflow(body: string): ContextOverflow | undefined {
  // Structured form: {"error":{"type":"exceed_context_size_error","n_ctx":…,
  // "n_prompt_tokens":…}} (the error object may also be at the top level).
  try {
    const parsed = JSON.parse(body) as {
      error?: Record<string, unknown>;
      type?: unknown;
      n_ctx?: unknown;
      n_prompt_tokens?: unknown;
    };
    const err = (parsed.error ?? parsed) as Record<string, unknown>;
    const looksOverflow =
      err.type === 'exceed_context_size_error' ||
      (typeof err.n_ctx === 'number' && typeof err.n_prompt_tokens === 'number');
    if (looksOverflow) {
      const nCtx = Number(err.n_ctx);
      const nPromptTokens = Number(err.n_prompt_tokens);
      if (nCtx > 0 && nPromptTokens > 0) return { nCtx, nPromptTokens };
    }
  } catch {
    // not JSON — fall through to the message-text regex
  }
  // Message-text fallback: "request (32978 tokens) exceeds the available context
  // size (32768 tokens)". Guards against a future server that drops the fields.
  const m = body.match(
    /\((\d+)\s*tokens?\)\s*exceeds the available context size\s*\((\d+)\s*tokens?\)/i,
  );
  if (m?.[1] !== undefined && m[2] !== undefined) {
    const nPromptTokens = Number(m[1]);
    const nCtx = Number(m[2]);
    if (nCtx > 0 && nPromptTokens > 0) return { nCtx, nPromptTokens };
  }
  /* The OpenAI wording (vLLM, Kapitsa): "This model's maximum context length is 16382
     tokens. However, your messages resulted in 16722 tokens." MEASURED 2026-11-07, the
     27B on Kapitsa writing a motion page: read as nothing, the turn ended on it. */
  const o = body.match(
    /maximum context length is\s*(\d+)\s*tokens?[\s\S]{0,80}?resulted in\s*(\d+)\s*tokens?/i,
  );
  if (o?.[1] !== undefined && o[2] !== undefined) {
    const nCtx = Number(o[1]);
    const nPromptTokens = Number(o[2]);
    if (nCtx > 0 && nPromptTokens > 0) return { nCtx, nPromptTokens };
  }
  return undefined;
}

/** Concatenated text of a tool-result message's text parts. Pure. */
function toolResultText(msg: ToolResultMessage): string {
  return msg.content
    .filter((c): c is TextContent => c.type === 'text')
    .map((c) => c.text)
    .join('');
}

/** A tool-result message with its text replaced by `text` (other fields kept).
 * Drops any image parts too — a tool result big enough to trim is text, and an
 * inline image is exactly the kind of bulk an overflowing prompt can't afford. */
function replaceToolResultText(msg: ToolResultMessage, text: string): ToolResultMessage {
  return { ...msg, content: [{ type: 'text', text }] };
}

/** Result of one {@link trimContextForOverflow} pass. */
export interface TrimResult {
  /** A new context with oldest tool results replaced by the placeholder (the
   * input is returned unchanged when nothing was trimmable). */
  readonly context: Context;
  /** Estimated tokens freed this pass. */
  readonly removedTokens: number;
  /** How many tool results were replaced. */
  readonly trimmedCount: number;
}

/** What a dropped screenshot leaves behind. Says WHY, so a model that wonders
 * where the picture went is told rather than left to infer it was never there. */
export const STALE_SHOT_PLACEHOLDER =
  '[screenshot removed — it showed the screen as it was several actions ago, ' +
  'which is no longer what is there. Take a fresh one if you need to look.]';

/** How many of the most recent screenshots are worth keeping. */
export const KEEP_RECENT_SHOTS = 1;

/**
 * A PICTURE OF A FILE IS NOT A SCREENSHOT. A `read` of an image file, or a
 * picture `media generate|edit image` made, shows a file that has not changed
 * since: nothing about it went stale. MEASURED (Inkling editing a game sheet,
 * 2026-11-25): every crop it read was replaced by "[screenshot removed — it
 * showed the screen as it was several actions ago…]" the moment it read the
 * next, so it could never hold two views at once and re-cropped the same panel
 * five times; and each removal rewrote the prompt where the last picture sat,
 * a 2-4K-token re-read per look. Told by the result's own words: `read` says
 * "<path> — a picture, below.", the picture tools "Generated|Edited N image".
 */
export function isPictureOfAFile(msg: Message): boolean {
  if (msg.role !== 'toolResult') return false;
  const text = msg.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
  return /— a picture, below\./.test(text) || /^(Generated|Edited) \d+ images?\b/m.test(text);
}

/**
 * DROP SCREENSHOTS THAT HAVE STOPPED BEING TRUE.
 *
 * Not an overflow measure — this runs on every request, because an old
 * screenshot is WRONG as well as expensive. It shows a screen that has since
 * been clicked, typed into and navigated away from, and the model has to reason
 * about which of five pictures is the current one.
 *
 * The cost is the reason it was found. MEASURED on two runs of the same Maps
 * task on the same build, differing only in how many screenshots the model
 * happened to take:
 *
 *   1 screenshot  → 42 ingests, 3 over 2s, worst 3.5s
 *   12 screenshots → 31 ingests, 14 over 2s, worst 51.1s
 *
 * and the second run's prefill grew monotonically — 0.5s, 1.0s, 2.5s, 3.0s,
 * 3.7s, 4.3s, 5.0s, 5.8s, 7.0s — because every turn re-ingests every picture
 * taken so far. A screenshot is ~200KB and on the order of a thousand vision
 * tokens; keeping twelve of them makes a computer-use conversation quadratic in
 * the number of looks.
 *
 * This was hiding behind a power-mode question. It is not a power problem: the
 * same task in "low power" was FASTER, because it took one screenshot.
 *
 * Pure, and idempotent — an already-placeholdered result has no image left to
 * drop, so repeated passes are no-ops.
 */
export function dropStaleScreenshots(context: Context, keep = KEEP_RECENT_SHOTS): TrimResult {
  const withImages: number[] = [];
  context.messages.forEach((msg, i) => {
    if (msg.role !== 'toolResult') return;
    if (isPictureOfAFile(msg)) return;
    if (msg.content.some((c) => c.type === 'image')) withImages.push(i);
  });
  // The newest `keep` stay exactly as they are.
  const stale = withImages.slice(0, Math.max(0, withImages.length - keep));
  if (stale.length === 0) return { context, removedTokens: 0, trimmedCount: 0 };

  const out: Message[] = context.messages.slice();
  let removed = 0;
  for (const i of stale) {
    const msg = out[i];
    if (msg === undefined || msg.role !== 'toolResult') continue;
    const kept = msg.content.filter((c) => c.type !== 'image');
    const text = toolResultText(msg);
    /* The TEXT of the result is kept — it is the indexed element list, which is
       small and still tells the model what was on screen. Only the picture goes. */
    out[i] = {
      ...msg,
      content: [
        ...(kept.length > 0 ? kept : [{ type: 'text' as const, text }]),
        { type: 'text' as const, text: STALE_SHOT_PLACEHOLDER },
      ],
    };
    // A screenshot at point size costs on the order of a thousand vision tokens;
    // the exact number is the model's business, so this is deliberately a floor.
    removed += 1000;
  }
  return {
    context: { ...context, messages: out },
    removedTokens: removed,
    trimmedCount: stale.length,
  };
}

/**
 * What a tool call's long argument becomes: its START, then how much more there
 * was — so the model can still recall what it ran, and the pattern it sees in
 * its own history is "a real command, cut short", never a bare marker.
 *
 * MEASURED: a bare `[701 chars elided to fit context]` in place of an older
 * command was copied back as the NEXT command — three times in FLIP run 8, twice
 * in run 11 (2026-10-14), one of those put to the person as a reviewer card. A
 * model imitates its own transcript; the transcript must not show a marker
 * standing alone where a command goes.
 */
export const ELIDED_HEAD_CHARS = 160;
export function elidedArgument(chars: number, head = ''): string {
  const kept = head.slice(0, ELIDED_HEAD_CHARS);
  return kept === ''
    ? `[${chars} chars elided to fit context]`
    : `${kept}… [${chars - kept.length} more chars elided to fit context]`;
}
const ELIDED = /\[\d+ (?:more )?chars elided to fit context\]/;

/**
 * Whether a string carries the marker {@link elidedArgument} leaves, anywhere in
 * it (a model may copy the cut-short head too). The harness refuses a NEW call
 * that carries one — see harness admitToolCall.
 */
export function isElidedArgument(value: string): boolean {
  return ELIDED.test(value);
}

/** What an older thought becomes once tool output alone could not make room. */
export const OVERFLOW_THOUGHT_PLACEHOLDER = '[earlier thinking trimmed to fit context]';

/** An argument shorter than this is the call's meaning (a path, a command), not its bulk. */
const ARG_KEEP_CHARS = 400;

/** A tool call's arguments with every long string (at any depth) elided; null when none was. */
function elideArguments(
  value: unknown,
  depth = 0,
): { value: unknown; freed: number; count: number } | null {
  if (typeof value === 'string') {
    if (value.length <= ARG_KEEP_CHARS || ELIDED.test(value)) return null;
    const placeholder = elidedArgument(value.length, value);
    return {
      value: placeholder,
      freed: estimateTokens(value) - estimateTokens(placeholder),
      count: 1,
    };
  }
  if (depth >= 3 || value === null || typeof value !== 'object') return null;
  const entries = Array.isArray(value)
    ? value.map((v, i) => [i, v] as const)
    : Object.entries(value as Record<string, unknown>);
  let out: unknown[] | Record<string, unknown> | null = null;
  let freed = 0;
  let count = 0;
  for (const [key, v] of entries) {
    const r = elideArguments(v, depth + 1);
    if (r === null) continue;
    out ??= Array.isArray(value) ? value.slice() : { ...(value as Record<string, unknown>) };
    (out as Record<string | number, unknown>)[key] = r.value;
    freed += r.freed;
    count += r.count;
  }
  return out === null ? null : { value: out, freed, count };
}

/**
 * Free ~`tokensToRemove` tokens from `context`, oldest first, stopping as soon
 * as the target is met. First the OLDEST not-yet-trimmed tool results become
 * {@link OVERFLOW_TRIM_PLACEHOLDER} — stale tool output is usually the bulk.
 *
 * When it is not — MEASURED (Ling 3.0 Tiny, 32k window, 2026-10-01): three
 * attempts at writing a hand-drawn SVG, each ~4k tokens of ARGUMENTS, each
 * refused in two lines, and the chat could never send again ("too long … even
 * after trimming older tool output") — the long arguments of older tool calls
 * are elided (their size kept, so the model knows what it wrote), then older
 * thoughts. User messages are never touched, nor the last assistant message
 * (the step the model is on). Pure — returns a fresh context, never mutates.
 *
 * Idempotent across passes: what was already replaced is skipped, so a caller
 * can loop (trim → retry → trim more) and each pass makes real progress until
 * nothing trimmable is left.
 */
export function trimContextForOverflow(context: Context, tokensToRemove: number): TrimResult {
  if (tokensToRemove <= 0) return { context, removedTokens: 0, trimmedCount: 0 };

  const placeholderTokens = estimateTokens(OVERFLOW_TRIM_PLACEHOLDER);
  const out: Message[] = context.messages.slice();
  let removed = 0;
  let trimmedCount = 0;

  let lastAssistant = -1;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i]?.role === 'assistant') {
      lastAssistant = i;
      break;
    }
  }

  /*
   * 1. OLDEST FIRST, ONE MESSAGE AT A TIME: a finished step's thought, then an old tool
   * result, in the order they were written, until the target is met.
   *
   * Thoughts are the least useful thing in the window (a step's conclusions are in
   * its calls and results). MEASURED (Inkling-2-Mini, a motion graphic, 2026-11-25):
   * 215K characters of thinking filled a 65K window, and an order that spent the trim
   * on RESULTS down to the newest one left it blind; it decided the harness was
   * swallowing output and cycled three commands 20-30 times. So a step's thought goes
   * before its result, and the newest few results are kept (below).
   *
   * BUT ONE PASS, IN MESSAGE ORDER. MEASURED (Qwen3.8 Flash-Next, the same task,
   * 2026-11-25): an order of "every older thought, then results" moved with each new
   * step (one more thought became older, so the same target needed one result fewer)
   * and a result trimmed on the last request came back on this one; the prompt
   * changed a third of the way in and the engine re-read 47K tokens a step, three
   * steps running. In message order, a step added at the end cannot change what is
   * trimmed before it, and the sticky trim keeps the prefix byte-identical.
   *
   * A thought goes whole, with no marker in its place (a model imitates its own
   * transcript: MEASURED 2026-11-22, a turn's whole reply was such a marker).
   */
  const results = out.flatMap((m, i) => (m.role === 'toolResult' ? [i] : []));
  const newest = results.at(-1) ?? out.length;
  const protectedFrom = results[Math.max(0, results.length - KEEP_RECENT_RESULTS)] ?? out.length;
  const shedThought = (i: number): void => {
    const msg = out[i];
    if (msg === undefined || msg.role !== 'assistant' || i === lastAssistant) return;
    if (!msg.content.some((b) => b.type === 'thinking' && b.thinking.length > ARG_KEEP_CHARS))
      return;
    let freed = 0;
    const content = msg.content.filter((b) => {
      if (b.type !== 'thinking' || b.thinking.length <= ARG_KEEP_CHARS) return true;
      freed += estimateTokens(b.thinking);
      return false;
    });
    removed += freed;
    trimmedCount += 1;
    out[i] = { ...msg, content };
  };
  const shedResult = (i: number): void => {
    const msg = out[i];
    if (msg === undefined || msg.role !== 'toolResult') return;
    const text = toolResultText(msg);
    if (text === OVERFLOW_TRIM_PLACEHOLDER) return; // already trimmed on a prior pass
    const cost = estimateTokens(text);
    if (cost <= placeholderTokens) return; // nothing meaningful to reclaim
    out[i] = replaceToolResultText(msg, OVERFLOW_TRIM_PLACEHOLDER);
    removed += cost - placeholderTokens;
    trimmedCount++;
  };
  /* A call's long arguments (their size kept, so the model knows what it wrote) go in
     the same pass, right after its thought: a later stage for them moved with the
     newest results' window and flipped them back and forth (MEASURED, Flash-Next's
     motion run at 270 steps, 2026-11-25: an elision a third of the way in changed
     every other request). */
  const elideArgsAt = (i: number): void => {
    const msg = out[i];
    if (msg === undefined || msg.role !== 'assistant' || i === lastAssistant) return;
    let changed = false;
    const content = msg.content.map((block) => {
      if (removed >= tokensToRemove || block.type !== 'toolCall') return block;
      const r = elideArguments(block.arguments);
      if (r === null) return block;
      removed += r.freed;
      trimmedCount += r.count;
      changed = true;
      return { ...block, arguments: r.value as Record<string, unknown> };
    });
    if (changed) out[i] = { ...msg, content };
  };
  for (let i = 0; i < out.length && removed < tokensToRemove; i++) {
    shedThought(i);
    if (removed < tokensToRemove && i < protectedFrom) shedResult(i);
    if (removed < tokensToRemove && i < protectedFrom) elideArgsAt(i);
  }
  /*
   * 2. The newest few results only when nothing older is left; the very newest, never:
   * what the model just ran is what it is deciding the next step from. A result it
   * cannot see is a command it will run again.
   */
  for (let i = protectedFrom; i < newest && removed < tokensToRemove; i++) shedResult(i);

  // 3. The newest steps' long arguments, only when nothing older is left.
  for (let i = protectedFrom; i < out.length && removed < tokensToRemove; i++) elideArgsAt(i);

  // 4. Last: whole older steps, when the model's own carried text is the bulk.
  if (removed < tokensToRemove) {
    const dropped = dropOldestSteps(out, tokensToRemove - removed);
    if (dropped !== null) {
      removed += dropped.freed;
      trimmedCount += dropped.steps;
      out.splice(0, out.length, ...dropped.messages);
    }
  }

  if (trimmedCount === 0) return { context, removedTokens: 0, trimmedCount: 0 };
  return { context: { ...context, messages: out }, removedTokens: removed, trimmedCount };
}

/** The newest tool results the overflow trim never replaces. */
export const KEEP_RECENT_RESULTS = 4;

/** Steps are dropped this many at a time, so the cut stays put across requests. */
export const STEP_DROP_BLOCK = 8;
/** What stands where older steps were dropped (followed by what they ran). */
export const DROPPED_STEPS_NOTE = '[Earlier steps trimmed to fit context.';

function messageTokens(m: Message): number {
  return estimateTokens(JSON.stringify(m.content ?? '', imagesAtTheirCost));
}

/**
 * THE LAST STAGE: WHOLE OLDER STEPS.
 *
 * MEASURED 2026-10-14 (FLIP Fluids run 18, the 27B on a 12,288-token window):
 * 49 tool results already placeholders and 9 long arguments cut, and the
 * prompt still filled the window — 54 of the model's own steps, each a
 * command under 400 characters, plus an 11.5k-character system prompt. A
 * 55-step task cannot fit a 12k window however its OUTPUT is trimmed; the
 * reply ran out of room and the task ended.
 *
 * So the oldest steps after the first user message go whole — an assistant
 * call with every result that answers it, never half of a pair — in blocks of
 * {@link STEP_DROP_BLOCK} so the cut point (and with it the prompt cache) stays
 * put while the conversation grows. In their place one short assistant note
 * says what they ran, so the model knows they happened. The first user message
 * (the task), every later user message and the latest steps stay.
 */
function dropOldestSteps(
  messages: Message[],
  tokensToRemove: number,
): { messages: Message[]; freed: number; steps: number } | null {
  /*
   * The task is the LEADING run of user messages — the ask and the notes the app
   * puts beside it ("Working folder: …"). MEASURED (FLIP run 22): the first
   * version stopped at the first user message after the ask, which was that
   * note, so it dropped nothing and the turn ended "too long … even after
   * trimming". A later user message (a person's words or a harness nudge) is
   * kept where it is; the steps around it can still go.
   */
  let begin = messages.findIndex((m) => m.role === 'user');
  if (begin === -1) return null;
  while (begin < messages.length && messages[begin]?.role === 'user') begin += 1;
  // Steps: an assistant message and the tool results that follow it.
  const steps: { start: number; end: number; tokens: number; ran: string[] }[] = [];
  let lastAssistant = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'assistant') {
      lastAssistant = i;
      break;
    }
  }
  for (let i = begin; i < lastAssistant; ) {
    const m = messages[i];
    if (m?.role !== 'assistant' || typeof m.content !== 'object') {
      i += 1; // a user message or a stray result: kept in place
      continue;
    }
    const ran = m.content
      .filter((b) => b.type === 'toolCall')
      .map((b) => {
        const a = b.type === 'toolCall' ? b.arguments : {};
        const first = Object.values(a ?? {}).find((v) => typeof v === 'string') as
          | string
          | undefined;
        const head = (first ?? '').replace(/\s+/g, ' ').slice(0, 70);
        return `${b.type === 'toolCall' ? b.name : ''}: ${head}`;
      });
    let end = i + 1;
    while (end < messages.length && messages[end]?.role === 'toolResult') end += 1;
    let tokens = 0;
    for (let k = i; k < end; k++) tokens += messageTokens(messages[k] as Message);
    steps.push({ start: i, end, tokens, ran });
    i = end;
  }
  if (steps.length === 0) return null;
  // How many to drop: enough to free the target, rounded UP to a whole block.
  let freed = 0;
  let n = 0;
  while (n < steps.length && freed < tokensToRemove) {
    freed += steps[n]?.tokens ?? 0;
    n += 1;
  }
  n = Math.min(steps.length, Math.ceil(n / STEP_DROP_BLOCK) * STEP_DROP_BLOCK);
  freed = steps.slice(0, n).reduce((t, st) => t + st.tokens, 0);
  if (n === 0) return null;
  const ran = steps.slice(0, n).flatMap((st) => st.ran);
  const shown = ran.slice(-12);
  const noteText =
    `${DROPPED_STEPS_NOTE} ${n} of them ran ${ran.length} command(s)` +
    (shown.length > 0 ? `; the last few: ${shown.map((r) => `\n- ${r}`).join('')}` : '') +
    ']';
  const note = {
    role: 'assistant',
    content: [{ type: 'text', text: noteText }],
    api: 'openai-completions',
    provider: 'trim',
    model: 'trim',
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp: 0,
  } as unknown as Message;
  // Out go the dropped steps; the note stands where the first of them was, and
  // any user message between them stays in its place.
  const gone = new Set<number>();
  for (const st of steps.slice(0, n)) for (let k = st.start; k < st.end; k++) gone.add(k);
  const first = steps[0]?.start ?? 0;
  const next: Message[] = [];
  messages.forEach((m, k) => {
    if (k === first) next.push(note);
    if (!gone.has(k)) next.push(m);
  });
  return { messages: next, freed: Math.max(0, freed - estimateTokens(noteText)), steps: n };
}

/**
 * A short, human, NON-RAW message for a provider error that reached the chat.
 * We never surface the HTTP status + JSON body verbatim — that blob is log-only.
 * An overflow that survived recovery (retries exhausted / nothing left to trim)
 * gets its own guidance; anything else gets a generic retry nudge. Pure.
 */
export function cleanProviderError(status: number, overflow: ContextOverflow | undefined): string {
  if (overflow !== undefined) {
    return "This conversation is too long for the model's context window, even after trimming older tool output. Start a new chat or switch to a larger-context model.";
  }
  return `The local model server returned an error (HTTP ${status}). Please try again.`;
}

/**
 * An error the server sent INSIDE the stream — `data: {"error": …}` after a
 * 200 — which is how llama-server reports a generation that failed once the
 * response had begun. MEASURED (Qwen 3.8 27B beside another model, 2026-10-02):
 * a launch short of memory answered `/health` and then sent "Compute error." to
 * every request. Read as nothing it became an empty reply; it is an error the
 * person should see, with the one thing that helps. Pure.
 */
/** Who served the reply, in words: this Mac's own server, or the one on another computer. */
export function serverWords(baseUrl?: string): string {
  if (baseUrl === undefined) return 'The local model server';
  try {
    const host = new URL(baseUrl).hostname;
    if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1') {
      return 'The local model server';
    }
    return `The model server on ${host}`;
  } catch {
    return 'The local model server';
  }
}

export function streamErrorMessage(error: unknown, baseUrl?: string): string {
  const raw =
    typeof error === 'string'
      ? error
      : typeof (error as { message?: unknown })?.message === 'string'
        ? (error as { message: string }).message
        : '';
  /* Kapitsa, when an image comes in and the Mac has no room for its encoder (MEASURED
     2026-11-07: the 27B on a 24 GB Mac with other apps open; the same picture read fine
     on a quieter Mac). The engine is still up; only this picture was turned away. */
  if (/insufficient memory for the image/i.test(raw)) {
    return 'The model could not read the picture: reading one takes about 1 GB more memory than is free on this Mac with this model loaded. Close an app or two and send it again, or switch to a smaller model for pictures.';
  }
  if (/compute error/i.test(raw)) {
    return 'The local model could not run ("Compute error.") — it is short of memory. Close other apps or choose a smaller model, then try again.';
  }
  /* The server's tool grammar refused a tool name the model wrote (MEASURED 2026-11-21:
     Inkling-2-Mini wrote `coordinate`, a shell command, as a tool's name). */
  const tool = /empty grammar stack after accepting piece: (\S+)/i.exec(raw);
  if (tool !== null) {
    return `The model asked for a tool that does not exist ("${tool[1]}"), and the server stopped the reply. Please try again.`;
  }
  const said = raw.trim() !== '' ? `: ${raw.trim().slice(0, 200)}` : '';
  return `${serverWords(baseUrl)} stopped with an error${said}. Please try again.`;
}
