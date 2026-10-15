/**
 * WHAT FILLS THE CONTEXT — the Context card's breakdown, from the exact last
 * request the app sent (the provider's ground-truth capture, advanced-store.ts).
 *
 * The user (2026-10-14), after another desktop chat app's context card: "have
 * this nice context visualization they have, it's quite useful". Every row
 * here is a part of the real request body, measured, not a guess about one:
 *
 *  - the system prompt, minus two sections whose edges pi writes as literals —
 *    the folder's instruction files (`# Project Context`) and the skills
 *    catalog (`<available_skills>`);
 *  - skills loaded into the conversation (`<skill_instructions>`, the harness's
 *    own wrapper for the teach skill and for any SKILL.md the model reads);
 *  - the tool schemas sent beside the messages;
 *  - the conversation, by who wrote it.
 *
 * Characters are counted the way the provider counts them for its headroom
 * check (`requestChars`: the JSON the server receives), except that a picture
 * counts as a fixed size rather than as its base64 — a 1 MB screenshot is
 * about a thousand tokens to a vision model, not a quarter of a million.
 *
 * Tokens: the shares are scaled so they sum to the SAME used-token count the
 * composer's ring and this card's headline show (use-context-gauge.ts), so the
 * two can be compared and agree. When the engine's own prompt-token count for
 * this exact request is known, the request's parts are converted at the
 * engine's ratio and what the gauge counts beyond the request — the reply
 * that answered it — is the latest reply's, which is where it belongs.
 */
import type { ChatMsg } from '@pi-desktop/engine';

/** What the provider captured: the system prompt, the tools, the messages. */
export interface GroundTruthLike {
  readonly systemPrompt: string;
  readonly tools: ReadonlyArray<{ name: string; description?: string; parameters?: unknown }>;
  readonly messages: ReadonlyArray<Record<string, unknown>>;
}

export type ContextPartId =
  | 'messages'
  | 'user'
  | 'replies'
  | 'toolResults'
  | 'system'
  | 'tools'
  | 'skills'
  | 'notes'
  | 'reserve'
  | 'free';

/** The request's parts, in characters. */
export interface RequestChars {
  readonly user: number;
  readonly replies: number;
  readonly toolResults: number;
  readonly system: number;
  readonly tools: number;
  readonly skills: number;
  readonly notes: number;
  /** Each tool schema, in the order sent. */
  readonly perTool: ReadonlyArray<{ readonly name: string; readonly chars: number }>;
}

/** The parts that come from the request, in legend order. */
export const REQUEST_PARTS = [
  'user',
  'replies',
  'toolResults',
  'system',
  'tools',
  'skills',
  'notes',
] as const satisfies readonly ContextPartId[];

/** A picture's stand-in size: ~1k tokens at the usual four characters a token. */
export const IMAGE_CHARS = 4_096;

/** The characters `s` takes inside the request's JSON (escapes included). */
function jsonLen(s: string): number {
  return JSON.stringify(s).length - 2;
}

// pi's own literals (pi-coding-agent system-prompt.js / skills.js).
const NOTES_HEAD = '# Project Context\n';
const SKILLS_INTRO = 'The following skills provide specialized instructions for specific tasks.';
const SKILLS_OPEN = '<available_skills>';
const SKILLS_CLOSE = '</available_skills>';
const DATE_LINE = '\nCurrent date: ';
// The harness's wrapper (skills/skill-instructions.ts, teach-skill.ts).
const SKILL_SPAN = /<skill_instructions\b[\s\S]*?<\/skill_instructions>/g;
// The provider's line before a picture a tool returned (stream.ts).
const TOOL_IMAGE_LEAD = '[image returned by ';

/** The system prompt's three parts: Bobble's own words, instruction files, the skills catalog. */
export function splitSystemPrompt(prompt: string): {
  system: number;
  notes: number;
  skills: number;
} {
  const total = jsonLen(prompt);
  let skillsStart = prompt.indexOf(SKILLS_INTRO);
  if (skillsStart < 0) skillsStart = prompt.indexOf(SKILLS_OPEN);
  const skillsEnd = prompt.indexOf(SKILLS_CLOSE);
  const skills =
    skillsStart >= 0 && skillsEnd > skillsStart
      ? jsonLen(prompt.slice(skillsStart, skillsEnd + SKILLS_CLOSE.length))
      : 0;

  let notes = 0;
  const notesStart = prompt.search(/(^|\n)# Project Context\n/);
  if (notesStart >= 0) {
    const from = prompt.indexOf(NOTES_HEAD, notesStart);
    const ends = [
      skillsStart > from ? skillsStart : -1,
      prompt.indexOf(DATE_LINE, from),
      prompt.length,
    ].filter((i) => i > from);
    notes = jsonLen(prompt.slice(from, Math.min(...ends)));
  }
  return { system: Math.max(0, total - notes - skills), notes, skills };
}

/** The text a message carries (string content or its text parts). */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((p) =>
      typeof p === 'object' && p !== null && (p as { type?: unknown }).type === 'text'
        ? String((p as { text?: unknown }).text ?? '')
        : '',
    )
    .join('');
}

function imageCount(content: unknown): number {
  if (!Array.isArray(content)) return 0;
  return content.filter(
    (p) => typeof p === 'object' && p !== null && (p as { type?: unknown }).type === 'image_url',
  ).length;
}

/** One message's characters, a picture at its stand-in size rather than its base64. */
function messageChars(m: Record<string, unknown>): number {
  const json = JSON.stringify(m, (key, value) =>
    key === 'url' && typeof value === 'string' && value.startsWith('data:') ? '' : value,
  );
  return json.length + imageCount(m.content) * IMAGE_CHARS;
}

/** Measure every part of a captured request. */
export function measureRequest(gt: GroundTruthLike): RequestChars {
  const parts = splitSystemPrompt(gt.systemPrompt);
  let system = parts.system;
  let skills = parts.skills;
  let user = 0;
  let replies = 0;
  let toolResults = 0;

  gt.messages.forEach((m, i) => {
    const role = m.role;
    // The system prompt is messages[0]; it was measured above.
    if (i === 0 && role === 'system') return;
    let chars = messageChars(m);
    for (const span of textOf(m.content).match(SKILL_SPAN) ?? []) {
      const len = jsonLen(span);
      skills += len;
      chars -= len;
    }
    chars = Math.max(0, chars);
    if (role === 'assistant') replies += chars;
    else if (role === 'tool') toolResults += chars;
    else if (role === 'system') system += chars;
    else if (role === 'user' && textOf(m.content).startsWith(TOOL_IMAGE_LEAD)) toolResults += chars;
    else user += chars;
  });

  const perTool = gt.tools.map((t) => ({
    name: t.name,
    chars: JSON.stringify({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }).length,
  }));
  const tools = perTool.reduce((sum, t) => sum + t.chars, 0);
  return { user, replies, toolResults, system, tools, skills, notes: parts.notes, perTool };
}

export function totalChars(chars: RequestChars): number {
  return REQUEST_PARTS.reduce((sum, id) => sum + chars[id], 0);
}

/**
 * Whole numbers proportional to `weights` that sum to exactly `total`
 * (largest remainder), so the legend adds up to the headline to the token.
 */
export function scaleToTotal(weights: readonly number[], total: number): number[] {
  const sum = weights.reduce((a, w) => a + Math.max(0, w), 0);
  const target = Math.max(0, Math.round(total));
  if (sum <= 0 || target === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (Math.max(0, w) / sum) * target);
  const out = exact.map(Math.floor);
  let left = target - out.reduce((a, n) => a + n, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i] = (out[i] ?? 0) + 1;
    left -= 1;
  }
  return out;
}

export type TrimState = 'clear' | 'soon' | 'trimming';

/** Within this share of the window of the trim point, "soon". */
const SOON_SHARE = 0.1;

/**
 * The window's unused part: the reply's reserve first (the provider trims a
 * prompt that would eat into it), then free space. Past the trim point the
 * reserve shrinks to what is left.
 */
export function windowRoom(
  window: number,
  used: number,
  reserve: number,
): { reserve: number; free: number; untilTrim: number; trim: TrimState } {
  const w = Math.max(0, window);
  const u = Math.min(w, Math.max(0, used));
  const shown = Math.min(Math.max(0, reserve), w - u);
  const untilTrim = w - Math.max(0, reserve) - u;
  const trim: TrimState =
    untilTrim <= 0 ? 'trimming' : untilTrim < w * SOON_SHARE ? 'soon' : 'clear';
  return { reserve: shown, free: Math.max(0, w - u - shown), untilTrim, trim };
}

/** How the token figures were arrived at. */
export type Calibration = 'engine' | 'measured' | 'estimate';

/** Ratios outside this are a mismatched pairing, not a tokenizer. */
const PLAUSIBLE_TOKENS_PER_CHAR: readonly [number, number] = [0.08, 0.8];

export interface ContextRow {
  readonly id: ContextPartId;
  readonly tokens: number;
  /** Of the whole window, 0..1. */
  readonly share: number;
}

export interface ContextBreakdown {
  /** Request parts with tokens, then the reserve and free space; empty parts dropped. */
  readonly rows: readonly ContextRow[];
  readonly used: number;
  readonly window: number;
  readonly calibration: Calibration;
  readonly tokensPerChar: number;
  readonly untilTrim: number;
  readonly trim: TrimState;
  /** Each tool schema's tokens, at the same rate. */
  readonly tools: ReadonlyArray<{ readonly name: string; readonly tokens: number }>;
}

/**
 * The breakdown: the request's parts in tokens summing to `usedTokens`, then
 * the reserve and free space, all as shares of `window`.
 *
 * - `promptTokens` (the engine's count of this request) known and plausible:
 *   each part at the engine's ratio; anything the gauge counts beyond the
 *   request is the latest reply's.
 * - otherwise, with `usedTokens`: the measured shares scaled to it.
 * - neither: four characters a token, flagged as an estimate.
 */
export function contextBreakdown(input: {
  readonly chars: RequestChars;
  readonly usedTokens: number;
  readonly window: number;
  readonly reserveTokens: number;
  readonly promptTokens?: number | undefined;
}): ContextBreakdown {
  const { chars, window } = input;
  const total = totalChars(chars);
  const weights = REQUEST_PARTS.map((id) => chars[id]);

  let calibration: Calibration = 'estimate';
  let rate = 0.25;
  let used = Math.round(total * rate);
  const engineRate =
    input.promptTokens !== undefined && input.promptTokens > 0 && total > 0
      ? input.promptTokens / total
      : 0;
  const [lo, hi] = PLAUSIBLE_TOKENS_PER_CHAR;
  if (engineRate >= lo && engineRate <= hi) {
    calibration = 'engine';
    rate = engineRate;
    used = input.usedTokens > 0 ? input.usedTokens : Math.round(input.promptTokens ?? 0);
    const prompt = input.promptTokens ?? 0;
    if (used > prompt) {
      // What the gauge counts past the request is the reply that answered it.
      const i = REQUEST_PARTS.indexOf('replies');
      weights[i] = (weights[i] ?? 0) + (used - prompt) / rate;
    }
  } else if (input.usedTokens > 0 && total > 0) {
    calibration = 'measured';
    used = input.usedTokens;
    rate = used / total;
  }

  const tokens = scaleToTotal(weights, used);
  const share = (n: number): number => (window > 0 ? n / window : 0);
  const room = windowRoom(window, used, input.reserveTokens);
  const rows: ContextRow[] = REQUEST_PARTS.map((id, i) => ({
    id,
    tokens: tokens[i] ?? 0,
    share: share(tokens[i] ?? 0),
  })).filter((r) => r.tokens > 0);
  rows.push({ id: 'reserve', tokens: room.reserve, share: share(room.reserve) });
  rows.push({ id: 'free', tokens: room.free, share: share(room.free) });

  return {
    rows,
    used,
    window,
    calibration,
    tokensPerChar: rate,
    untilTrim: room.untilTrim,
    trim: room.trim,
    tools: chars.perTool.map((t) => ({ name: t.name, tokens: Math.round(t.chars * rate) })),
  };
}

/** The conversation's parts: one Messages row in the legend, one segment in the bar. */
const CONVERSATION: readonly ContextPartId[] = ['user', 'replies', 'toolResults'];

export interface LegendRow extends ContextRow {
  /** Under Messages: who wrote it. */
  readonly children?: readonly ContextRow[];
}

/**
 * The legend's rows: the conversation as one Messages row with its parts under
 * it, then the rest in order. One accent segment reads at a glance where three
 * shades of it did not — the person's own messages are often a sliver.
 */
export function legendRows(rows: readonly ContextRow[]): LegendRow[] {
  const convo = rows.filter((r) => CONVERSATION.includes(r.id));
  const rest = rows.filter((r) => !CONVERSATION.includes(r.id));
  if (convo.length === 0) return rest;
  const messages: LegendRow = {
    id: 'messages',
    tokens: convo.reduce((a, r) => a + r.tokens, 0),
    share: convo.reduce((a, r) => a + r.share, 0),
    ...(convo.length > 1 ? { children: convo } : {}),
  };
  return [messages, ...rest];
}

/**
 * The engine's prompt-token count for the CAPTURED request, when it can be
 * paired: the thread's last row is the finished reply that request produced.
 * A tool result or a message after it means a newer request is on its way,
 * and the count would belong to the previous one.
 */
export function promptTokensForCapture(messages: readonly ChatMsg[]): number | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m === undefined || m.kind === 'notice' || m.kind === 'bashExec') continue;
    if (m.kind !== 'assistant' || m.isStreaming === true) return undefined;
    const input = m.usage?.input ?? 0;
    return input > 0 ? input : undefined;
  }
  return undefined;
}

/** The last thing the person wrote, as pi was sent it. */
export function lastUserText(messages: readonly ChatMsg[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.kind === 'user') return (m.agentText ?? m.text).trim();
  }
  return null;
}

/**
 * Is the capture this chat's? There is one pi and one capture; after a switch
 * it is still the other chat's until this one sends. The chat's last message
 * must be in it (a picture-only message cannot be checked, and passes).
 */
export function captureIsForChat(gt: GroundTruthLike, userText: string | null): boolean {
  if (userText === null) return false;
  const probe = userText.slice(0, 160);
  if (probe.length === 0) return true;
  return gt.messages.some((m) => m.role === 'user' && textOf(m.content).includes(probe));
}

/** `950` → "950", `7618` → "7.6k", `20000` → "20k", `884100` → "884.1k", `1e6` → "1M". */
export function formatTokens(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v < 1000) return String(v);
  const k = Math.round(v / 100) / 10;
  if (k < 1000) return `${String(k)}k`;
  const m = Math.round(v / 100_000) / 10;
  return `${String(m)}M`;
}

/** A share of the window: `0.884` → "88.4%", a sliver → "<0.1%". */
export function formatShare(share: number): string {
  if (share <= 0) return '0%';
  if (share < 0.0005) return '<0.1%';
  return `${(share * 100).toFixed(1)}%`;
}
