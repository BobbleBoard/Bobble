/**
 * STAGE 2: THE SUMMARISER CALL, AND THE GATE ITS ANSWER MUST PASS.
 *
 * THE CALL IS A CACHE HIT. pi's own compaction serialises the history into a fresh
 * `<conversation>` user message under a different system prompt (compaction.js
 * `generateSummary`): on a one-slot local server that is a whole new prompt, so it
 * pays a full prefill AND evicts the conversation's KV, and the next real turn pays a
 * second full prefill. MEASURED in this project (compaction-settings.ts, corp run 6):
 * six such summaries in thirty minutes, every one on the only slot.
 *
 * Codex CLI's local compaction does the opposite: it appends the summarise prompt to
 * the existing history and sends that to the same model. The prompt the engine has
 * cached is then a prefix of the summary request, so only the instruction is new
 * work. {@link summariserRequest} does exactly that: the same system prompt, the same
 * tool definitions (a request that drops them changes the template's opening and
 * misses the cache at token zero), the same messages by reference, and one
 * instruction appended.
 *
 * INCREMENTAL, NOT RE-SUMMARISED. When a checkpoint already exists it is in the
 * prompt, so the instruction asks only for what is new since it (Factory's
 * "anchored iterative summarisation", which beat full re-summarisation in their probe
 * evaluation); merge.ts folds the new lines into the old record by rule, not by model.
 * Fewer output tokens matters too: at 20-40 tokens a second of local decode, a
 * 2,000-token summary is a minute or more of the user waiting.
 *
 * THE ANSWER IS CHECKED. A small model drops sections, wraps the answer in a
 * preamble, or answers with a tool call. {@link parseSummary} accepts a summary only
 * when every required section is present (or says "(none)"); a rejected answer gets
 * one retry that is ALSO a cache hit (the bad answer and the complaint are appended),
 * and then the compaction falls back to masking alone.
 */
import type { AssistantMessage, Message, UserMessage } from '@mariozechner/pi-ai';
import { emptySections, SUMMARY_SECTIONS, sectionFor } from './sections.js';
import type { SectionKey, SummaryRecord, SummarySections } from './types.js';

export interface SummariserRequest {
  /** The conversation exactly as cached, by reference, plus the instruction. */
  readonly messages: Message[];
  /** The reply's budget. Thinking should be off or capped inside it (README: failure modes). */
  readonly maxTokens: number;
  readonly instruction: string;
}

/** The instruction appended to the conversation. Pure. */
export function summariserInstruction(opts: {
  readonly previousCheckpoint: number | null;
  readonly maxWords: number;
  readonly focus?: string;
}): string {
  const anchored = opts.previousCheckpoint !== null;
  const lines: string[] = [
    'Pause the task for this one message: do not call a tool.',
    'Write a checkpoint of this conversation for yourself. The older steps will be removed and you will continue from the checkpoint, the task message and the last few steps.',
  ];
  if (anchored) {
    lines.push(
      `Checkpoint ${opts.previousCheckpoint} above already holds everything before it, and it is kept. ` +
        'Under Goal, Constraints, Done, Decisions, Files and Errors write ONLY what is new since it; do not repeat its lines. ' +
        'Under Open tasks and Next step write the whole current state.',
    );
  }
  lines.push(
    '',
    'Write exactly these sections, in this order: a "## " heading line, then short "- " lines. Write "- (none)" under a section with nothing in it.',
    '',
  );
  for (const s of SUMMARY_SECTIONS) lines.push(`## ${s.heading}`, `- ${s.ask}`, '');
  lines.push(
    'Copy file paths, names, numbers, commands and error messages exactly as they appear. ' +
      `No words before the first heading or after the last. At most ${opts.maxWords} words.`,
  );
  if (opts.focus !== undefined && opts.focus.trim() !== '')
    lines.push('', `Focus: ${opts.focus.trim()}`);
  return lines.join('\n');
}

/**
 * The summariser request: `messages` (as the engine last saw them) plus one
 * instruction. The returned array shares every element with `messages`, so the
 * prompt up to the instruction is byte-identical to the cached one. Pure.
 */
export function summariserRequest(
  messages: readonly Message[],
  opts: {
    readonly previous: SummaryRecord | null;
    readonly maxTokens: number;
    readonly focus?: string;
    readonly timestamp?: number;
  },
): SummariserRequest {
  const instruction = summariserInstruction({
    previousCheckpoint: opts.previous?.checkpoint ?? null,
    maxWords: Math.max(120, Math.floor(opts.maxTokens * 0.6)),
    focus: opts.focus,
  });
  const ask: UserMessage = {
    role: 'user',
    content: [{ type: 'text', text: instruction }],
    timestamp: opts.timestamp ?? 0,
  };
  return { messages: [...messages, ask], maxTokens: opts.maxTokens, instruction };
}

/**
 * One retry after a rejected answer: the bad answer and what was wrong with it are
 * appended, so this request too is the cached prompt plus a little. Pure.
 */
export function summariserRetry(
  request: SummariserRequest,
  badReply: string,
  rejection: { readonly missing: readonly SectionKey[]; readonly why: string },
): SummariserRequest {
  const reply = {
    role: 'assistant',
    content: [{ type: 'text', text: badReply }],
    api: 'openai-completions',
    provider: 'compaction',
    model: 'compaction',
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
  } as unknown as AssistantMessage;
  const headings = rejection.missing
    .map((k) => SUMMARY_SECTIONS.find((s) => s.key === k)?.heading ?? k)
    .map((h) => `## ${h}`)
    .join(', ');
  const again: UserMessage = {
    role: 'user',
    content: [
      {
        type: 'text',
        text: `That checkpoint is missing ${headings}. Write the whole checkpoint again with every section, each heading on its own line.`,
      },
    ],
    timestamp: 0,
  };
  return { ...request, messages: [...request.messages, reply, again] };
}

export type ParsedSummary =
  | { readonly ok: true; readonly sections: SummarySections; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly missing: readonly SectionKey[]; readonly why: string };

const HEADING = /^\s{0,3}#{1,4}\s+(.+?)\s*#*\s*$/;
const BOLD_HEADING = /^\s*\*\*(.+?):?\*\*:?\s*$/;
const BULLET = /^\s*(?:[-*+•]|\d+[.)])\s+/;
const CHECKBOX = /^\[[ xX]\]\s*/;
const NONE = new Set(['(none)', 'none', 'n/a', '(n/a)', 'nothing', '(nothing)']);

/** The text a model wrote with its thinking and any code fence around it removed. */
export function stripReply(text: string): string {
  let t = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  // A thought whose opening tag the engine swallowed: everything up to the close goes.
  const close = t.indexOf('</think>');
  if (close !== -1) t = t.slice(close + '</think>'.length);
  return t.replace(/^\s*```[a-z]*\n/i, '').replace(/\n```\s*$/, '');
}

/**
 * Parse and check a summariser's answer. Accepts it only when every section in
 * SUMMARY_SECTIONS is present with at least one line or an explicit "(none)". Words
 * before the first heading are dropped. Pure.
 */
export function parseSummary(text: string): ParsedSummary {
  const sections = emptySections();
  const answered = new Set<SectionKey>();
  const warnings: string[] = [];
  let current: SectionKey | null = null;
  let preamble = false;
  for (const raw of stripReply(text).split('\n')) {
    const heading = HEADING.exec(raw)?.[1] ?? BOLD_HEADING.exec(raw)?.[1];
    if (heading !== undefined) {
      const spec = sectionFor(heading.replace(/:$/, ''));
      current = spec?.key ?? null;
      if (spec === undefined) warnings.push(`unknown section "${heading.trim()}" ignored`);
      continue;
    }
    const line = raw.replace(BULLET, '').replace(CHECKBOX, '').trim();
    if (line === '') continue;
    if (current === null) {
      preamble = true;
      continue;
    }
    answered.add(current);
    if (!NONE.has(line.toLowerCase())) sections[current].push(line);
  }
  if (preamble) warnings.push('words outside the sections were dropped');
  const missing = SUMMARY_SECTIONS.map((s) => s.key).filter((k) => !answered.has(k));
  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      why: `missing or empty: ${missing.map((k) => SUMMARY_SECTIONS.find((s) => s.key === k)?.heading ?? k).join(', ')}`,
    };
  }
  return { ok: true, sections, warnings };
}
