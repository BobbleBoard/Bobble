/**
 * The power-user "advanced params" seam, in the pi CHILD.
 *
 * The main desktop chat runs pi as a spawned child, so the request body is only
 * assembled inside that child (buildChatCompletionsRequest). This module registers
 * ONE `before_provider_request` handler there that does two things on every turn:
 *
 *   1. SAMPLING — stamps the user's per-request sampling overrides (temperature,
 *      top_p, …) onto the outgoing body, so a slider change takes effect on the
 *      NEXT turn with no relaunch. Overrides are read from a small JSON file the
 *      main process rewrites on every settings change (path via env), mtime-cached
 *      so the hot path doesn't re-read on every request. Sampling fields are body
 *      params, NOT prompt text, so stamping them never disturbs the KV/prefix cache.
 *
 *   2. GROUND TRUTH — captures the EXACT system prompt + tool defs + messages the
 *      model is about to receive and pushes them to the renderer over the existing
 *      `ctx.ui.setStatus` seam (same channel the harness uses for prefill/plan), so
 *      the panel shows what pi actually assembled rather than a reconstruction.
 *
 * Pure helpers are exported for unit tests; the file read + registration are the
 * only impure parts.
 */
import { appendFileSync, readFileSync, statSync } from 'node:fs';
import { thinkingEndMessage } from '@bobble/inference/reasoning-budget';
import type { ExtensionAPI } from '@mariozechner/pi-coding-agent';

/**
 * setStatus key the panel reads (via pi-slice `extensionStatus`). Kept in sync
 * with the renderer literal in apps/desktop/src/state/advanced-store.ts.
 */
export const ADVANCED_GROUNDTRUTH_KEY = 'advanced-params-groundtruth';

/** Per-request sampling overrides (camelCase mirror of the desktop settings). */
export interface SamplingOverride {
  temperature?: number;
  topP?: number;
  topK?: number;
  minP?: number;
  repetitionPenalty?: number;
  presencePenalty?: number;
  /** 0 / absent = leave `max_tokens` unset (use the model/server default). */
  maxTokens?: number;
  /**
   * The user's own thinking cap, present only when they set one: N >= 0 caps
   * thinking at N tokens, -1 lifts the cap. Absent = the automatic cap the
   * request already carries (buildChatCompletionsRequest).
   */
  reasoningBudget?: number;
  /** The user's own thinking-end message, present only when it is not Bobble's. */
  reasoningBudgetMessage?: string;
}

/** The captured ground-truth shape pushed to the renderer (JSON-stringified). */
export interface GroundTruthPayload {
  systemPrompt: string;
  tools: Array<{ name: string; description?: string; parameters?: unknown }>;
  messages: Array<Record<string, unknown>>;
  model: string;
}

/**
 * Stamp sampling overrides onto an OpenAI-shaped chat body IN PLACE, using the
 * llama.cpp/OpenAI field names. Undefined fields are skipped so the server/CLI
 * default stands; `maxTokens` of 0 is treated as "unset". Returns the same body.
 */
export function applySamplingOverride(
  body: Record<string, unknown>,
  o: SamplingOverride | null,
): Record<string, unknown> {
  if (o === null) return body;
  if (o.temperature !== undefined) body.temperature = o.temperature;
  if (o.topP !== undefined) body.top_p = o.topP;
  if (o.topK !== undefined) body.top_k = o.topK;
  if (o.minP !== undefined) body.min_p = o.minP;
  if (o.repetitionPenalty !== undefined) body.repeat_penalty = o.repetitionPenalty;
  if (o.presencePenalty !== undefined) body.presence_penalty = o.presencePenalty;
  if (o.maxTokens !== undefined && o.maxTokens > 0) body.max_tokens = o.maxTokens;
  // Only on a request that thinks (it already carries the end message).
  if ('reasoning_budget_message' in body) {
    if (o.reasoningBudget !== undefined && o.reasoningBudget >= 0) {
      body.thinking_budget_tokens = Math.trunc(o.reasoningBudget);
    } else if (o.reasoningBudget !== undefined && o.reasoningBudget < 0) {
      delete body.thinking_budget_tokens;
    }
    if (o.reasoningBudgetMessage !== undefined) {
      body.reasoning_budget_message = thinkingEndMessage(o.reasoningBudgetMessage);
    }
  }
  return body;
}

/**
 * A MODEL FAMILY'S OWN SAMPLING, WHERE THE PERSON KEPT THE APP'S DEFAULTS.
 *
 * The app's defaults (temperature 0.8, top-p 0.9, top-k 50, min-p 0, no
 * repeat penalty, DRY on the server) were tuned to break Qwen's repetition
 * grooves. LiquidAI's LFM2 cards recommend temperature 0.3, min-p 0.15 and a
 * 1.05 repetition penalty. MEASURED 2026-10-14 (FLIP Fluids run 23,
 * LFM2.5-24B-A2B on llama.cpp): at 0.8 it once wrote a tool call as text in
 * another model's XML, then produced output llama.cpp's LFM2 parser rejected
 * ("does not match the expected peg-native format") and the task ended.
 * Only a field still at the app default is replaced — a value the person set
 * is theirs.
 */
const APP_DEFAULT_SAMPLING = { temperature: 0.8, top_p: 0.9, min_p: 0, repeat_penalty: 1 } as const;
const FAMILY_SAMPLING: ReadonlyArray<{
  readonly match: RegExp;
  readonly set: Partial<Record<keyof typeof APP_DEFAULT_SAMPLING, number>>;
}> = [
  { match: /lfm2/i, set: { temperature: 0.3, min_p: 0.15, repeat_penalty: 1.05 } },
  // LFM3's card, for chat, tools and agents (2026-10-27).
  { match: /lfm3/i, set: { temperature: 0.1, repeat_penalty: 1.1 } },
  /* Thinking Machines' generation_config for Inkling 2: sample at temperature 1.0,
     nothing truncated (2026-11-25). It ran at the app's Qwen-tuned 0.8 / 0.9 before. */
  { match: /inkling/i, set: { temperature: 1.0, top_p: 1.0 } },
];

export function applyFamilySampling(body: Record<string, unknown>): Record<string, unknown> {
  const model = typeof body.model === 'string' ? body.model : '';
  const family = FAMILY_SAMPLING.find((f) => f.match.test(model));
  if (family === undefined) return body;
  for (const [key, value] of Object.entries(family.set) as [
    keyof typeof APP_DEFAULT_SAMPLING,
    number,
  ][]) {
    const now = body[key];
    if (now === undefined || now === APP_DEFAULT_SAMPLING[key]) body[key] = value;
  }
  return body;
}

/**
 * Pull the ground truth out of an OpenAI-shaped chat body. Returns null when the
 * payload isn't a chat body (e.g. a non-llamacpp provider) so the hook stays a
 * safe no-op there.
 */
export function extractGroundTruth(payload: unknown): GroundTruthPayload | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const body = payload as Record<string, unknown>;
  const messages = body.messages;
  if (!Array.isArray(messages)) return null;
  const first = messages[0] as Record<string, unknown> | undefined;
  const systemPrompt =
    first !== undefined && first.role === 'system' && typeof first.content === 'string'
      ? first.content
      : '';
  const rawTools = Array.isArray(body.tools) ? body.tools : [];
  const tools = rawTools.map((t) => {
    const fn = (t as { function?: Record<string, unknown> }).function ?? {};
    return {
      name: typeof fn.name === 'string' ? fn.name : '(unnamed)',
      description: typeof fn.description === 'string' ? fn.description : undefined,
      parameters: fn.parameters,
    };
  });
  return {
    systemPrompt,
    tools,
    messages: withoutPictureData(messages as Array<Record<string, unknown>>),
    model: typeof body.model === 'string' ? body.model : '',
  };
}

/** A picture sent inline (`data:` URL), as the OpenAI-shaped body carries one. */
function inlinePicture(part: unknown): string | null {
  if (typeof part !== 'object' || part === null) return null;
  const p = part as { type?: unknown; image_url?: { url?: unknown } };
  const url = p.image_url?.url;
  return p.type === 'image_url' && typeof url === 'string' && url.startsWith('data:') ? url : null;
}

/**
 * THE COPY CARRIES NO PICTURES. The ground truth goes to the renderer as a status
 * line — out of this child on stdout, parsed whole by main, cloned again into the
 * renderer — on EVERY request, and an agent turn makes one per step. With the
 * conversation's screenshots inline that was the whole chat as base64: MEASURED
 * 2026-11-29 (focus-stall probe, the b14-l chat, 59 screenshots), one request's
 * copy was 78.5 MB and main was blocked 286 ms parsing it (the d57 freeze report,
 * item 4). A picture becomes a stand-in of the same type, so whatever counts them
 * (the context card) still counts them, with how big it was; the request itself
 * is never touched.
 */
export function withoutPictureData(
  messages: ReadonlyArray<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  return messages.map((m) => {
    const content = m.content;
    if (!Array.isArray(content) || !content.some((p) => inlinePicture(p) !== null)) return m;
    return {
      ...m,
      content: content.map((p) => {
        const url = inlinePicture(p);
        return url === null
          ? p
          : { type: 'image_url', image_url: { url: '' }, left_out_bytes: url.length };
      }),
    };
  });
}

/** An mtime-cached reader for the sampling-override file (main rewrites it). */
export function createSamplingReader(
  filePath: string | undefined,
  deps: { readFile?: typeof readFileSync; stat?: typeof statSync } = {},
): () => SamplingOverride | null {
  const readFile = deps.readFile ?? readFileSync;
  const stat = deps.stat ?? statSync;
  let cachedMtime = -1;
  let cached: SamplingOverride | null = null;
  return () => {
    if (filePath === undefined) return null;
    try {
      const mtime = stat(filePath).mtimeMs;
      if (mtime === cachedMtime) return cached;
      cached = JSON.parse(String(readFile(filePath, 'utf8'))) as SamplingOverride;
      cachedMtime = mtime;
      return cached;
    } catch {
      // Missing/corrupt file → no overrides (server CLI defaults stand).
      return null;
    }
  };
}

/**
 * Register the advanced-params `before_provider_request` hook on the child pi.
 * `samplingFilePath` (from env, set by the desktop main) points at the override
 * file; absent → sampling is left to the server defaults but ground truth is
 * still captured.
 */
export function registerAdvancedParamsHook(
  pi: ExtensionAPI,
  opts: { samplingFilePath?: string; readSampling?: () => SamplingOverride | null } = {},
): void {
  const readSampling = opts.readSampling ?? createSamplingReader(opts.samplingFilePath);
  pi.on('before_provider_request', (e, ctx) => {
    const payload = e.payload;
    if (typeof payload !== 'object' || payload === null) return payload;
    const body = payload as Record<string, unknown>;
    applySamplingOverride(body, readSampling());
    applyFamilySampling(body);
    const gt = extractGroundTruth(body);
    // Diagnostic (off by default): with PI_ADV_DEBUG_TOOLS set to a file path,
    // append the ACTIVE tool names the model is actually being sent each request.
    // The ground truth for "does the model know all tools or only its preset?".
    const dbg = process.env.PI_ADV_DEBUG_TOOLS;
    if (dbg !== undefined && dbg.length > 0 && gt !== null) {
      try {
        const names = gt.tools.map((t) => t.name);
        // The exact active tool set + system-prompt size the model receives — the
        // reproducer for "does the model know only its initial tools?". Set
        // PI_ADV_DEBUG_TOOLS to a file path to capture it per request.
        const cwdLine = gt.systemPrompt.match(/Current working directory: (.+)/)?.[1] ?? '?';
        /*
         * IS THE TEAM FRAMING ACTUALLY THERE? The tool being advertised and the
         * instructions for it being present are two different things, and they
         * have already come apart once: two max-effort runs carried a prompt
         * byte-identical to a default-effort one, with the TEAM section nowhere
         * in it, so the CEO kept building alone. `syncTeamPrompt` fixes that —
         * but "the tool is in the list" was never evidence for it, and this line
         * existed while that bug was live and could not have caught it.
         * Literal rather than an import: this is a diagnostic in the provider
         * package, and it must not create a dependency on the harness.
         */
        // Kept in sync with MANAGER_PROMPT_MARKER (harness capability-prompt.ts).
        // It read 'You lead a TEAM' long after that section was deleted, so it
        // reported team=false on every run and nobody read it as the finding it
        // was — the CEO was never told it had a manager, for three runs.
        const team = gt.systemPrompt.includes('YOU HAVE A MANAGER AND A TEAM');
        appendFileSync(
          dbg,
          `cwd=${cwdLine} team=${team} tools[${names.length}] sysPromptChars=${gt.systemPrompt.length}: ${names.join(', ')}\n`,
        );
        /*
         * THE PROMPT ITSELF, not a measurement of it.
         *
         * The user: "often the issue is that the instructions we for whatever
         * reason actually just [are] not appended to the system prompt. ensure
         * you have a reliable way to pull the raw ground truth context."
         *
         * The line above has counted the prompt's characters since it was
         * written, which can tell you it CHANGED and never what it SAYS — and
         * the comment two paragraphs up records a marker that read `false` for
         * three runs because the text it looked for had been deleted. Counting
         * a prompt is not reading one. With PI_ADV_DEBUG_PROMPT set to a path,
         * every request appends the whole thing as JSON: system prompt
         * verbatim, tool names, message roles, sampling.
         */
        const promptFile = process.env.PI_ADV_DEBUG_PROMPT;
        if (promptFile !== undefined && promptFile.length > 0) {
          appendFileSync(
            promptFile,
            `${JSON.stringify({
              at: Date.now(),
              pid: process.pid,
              model: body.model ?? null,
              system: gt.systemPrompt,
              tools: names,
              roles: gt.messages.map((m) => m.role),
              sampling: {
                temperature: body.temperature ?? null,
                top_p: body.top_p ?? null,
                top_k: body.top_k ?? null,
              },
            })}\n`,
            'utf8',
          );
        }
      } catch {
        // never break a turn for a diagnostic write.
      }
    }
    if (gt !== null && ctx.hasUI === true) {
      try {
        ctx.ui.setStatus(ADVANCED_GROUNDTRUTH_KEY, JSON.stringify(gt));
      } catch {
        // A status push must never break a turn.
      }
    }
    return body;
  });
}
