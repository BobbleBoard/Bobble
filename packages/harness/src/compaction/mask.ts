/**
 * STAGE 1: MASK OLD TOOL OUTPUTS, KEEP THE CALLS.
 *
 * The cheapest compaction there is, and the one with the best evidence. JetBrains
 * Research compared it with LLM summarisation inside SWE-agent on SWE-bench Verified
 * across five models ("The Complexity Trap", 2025): replacing tool outputs older than
 * the last ten turns with a placeholder halved cost against the raw agent and matched
 * or beat the summariser's solve rate, and the summarised agents ran ~15% LONGER,
 * which the authors put down to summaries hiding the failure signals that end a run.
 * Tool outputs were ~84% of a turn's tokens there; in this app pictures and long
 * reads are the same bulk.
 *
 * It is nearly lossless here because most outputs can be fetched again: a file is
 * still on disk, a command can be re-run. So the placeholder SAYS how to get the
 * output back, and keeps the output's first line — an error's first line is the
 * failure signal the paper found summaries lose.
 *
 * Masks are STICKY. A tool-call id, once masked, stays masked on every later
 * request, so the prompt after a mask is append-only again (the provider's
 * "TRIM ONCE, THEN KEEP IT" lesson, context-trim.ts). Messages that do not change
 * keep their object identity, so a caller can see at a glance what moved.
 */
import type { Message, ToolCall, ToolResultMessage } from '@mariozechner/pi-ai';
import { IMAGE_TOKENS, MESSAGE_OVERHEAD_TOKENS, textTokens } from './estimate.js';

/** The phrase every placeholder carries; how an already-masked output is recognised. */
export const MASK_MARKER = 'not kept in context';
/** The output's first line is kept up to this many characters. */
export const MASK_HEAD_CHARS = 120;
/** A result that would save fewer tokens than this is left alone: not worth a change. */
export const MIN_MASK_SAVING = 48;

function resultText(m: ToolResultMessage): string {
  return m.content
    .filter((c) => c.type === 'text')
    .map((c) => (c.type === 'text' ? c.text : ''))
    .join('\n');
}

/** Every tool call in the conversation, by id — so a result's placeholder can name its arguments. */
export function callsById(messages: readonly Message[]): Map<string, ToolCall> {
  const calls = new Map<string, ToolCall>();
  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    for (const part of m.content) if (part.type === 'toolCall') calls.set(part.id, part);
  }
  return calls;
}

function pathOf(args: Record<string, unknown> | undefined): string | null {
  if (args === undefined) return null;
  for (const key of ['path', 'file_path', 'file', 'filename']) {
    const v = args[key];
    if (typeof v === 'string' && v.trim() !== '') return v.trim();
  }
  return null;
}

/** How the model gets a masked output back, in the words of the tool it used. */
export function howToGetBack(toolName: string, args?: Record<string, unknown>): string {
  const path = pathOf(args);
  if (toolName === 'read' && path !== null) return `read ${path} again to see it`;
  if (toolName === 'bash') return 'run the command again if you need its output';
  if (path !== null) return `call ${toolName} on ${path} again if you need it`;
  return `call ${toolName} again if you need it`;
}

/** Whether a result already carries a placeholder (masked on an earlier request). */
export function isMaskedResult(m: Message): boolean {
  return m.role === 'toolResult' && resultText(m).includes(MASK_MARKER);
}

/** The placeholder text for one result. Pure and deterministic: the same result always masks the same way. */
export function maskedOutputText(result: ToolResultMessage, call?: ToolCall): string {
  const text = resultText(result);
  const lines = text.split('\n');
  const first = (lines.find((l) => l.trim() !== '') ?? '').trim();
  const head = first.length > MASK_HEAD_CHARS ? `${first.slice(0, MASK_HEAD_CHARS)}…` : first;
  const pictures = result.content.filter((c) => c.type === 'image').length;
  const what = [
    lines.length > 1 ? `${lines.length - 1} more lines` : '',
    pictures > 0 ? `${pictures} picture${pictures === 1 ? '' : 's'}` : '',
  ]
    .filter((s) => s !== '')
    .join(' and ');
  const how = howToGetBack(result.toolName, call?.arguments);
  return `${head === '' ? '' : `${head}\n`}[${what === '' ? 'output' : what} ${MASK_MARKER}; ${how}]`;
}

/** About what a result costs once masked (for the planner). */
export function maskedTokens(result: ToolResultMessage, call?: ToolCall): number {
  return MESSAGE_OVERHEAD_TOKENS + textTokens(maskedOutputText(result, call));
}

/** One result with its output replaced; id, tool name and error flag kept. */
export function maskResult(result: ToolResultMessage, call?: ToolCall): ToolResultMessage {
  return { ...result, content: [{ type: 'text', text: maskedOutputText(result, call) }] };
}

/**
 * Apply every mask in `ids` to `messages`. Idempotent; unchanged messages keep their
 * identity; calls are never touched. Pure.
 */
export function applyMasks(messages: readonly Message[], ids: ReadonlySet<string>): Message[] {
  if (ids.size === 0) return messages.slice();
  const calls = callsById(messages);
  return messages.map((m) => {
    if (m.role !== 'toolResult' || !ids.has(m.toolCallId) || isMaskedResult(m)) return m;
    return maskResult(m, calls.get(m.toolCallId));
  });
}

/** The note an older picture in the verbatim tail becomes. Deterministic. */
export function pictureNote(result: ToolResultMessage, call?: ToolCall): string {
  const n = result.content.filter((c) => c.type === 'image').length;
  return `[${n === 1 ? 'picture' : `${n} pictures`} ${MASK_MARKER}; ${howToGetBack(result.toolName, call?.arguments)}]`;
}

/** About what dropping a result's pictures saves (for the planner). */
export function pictureSaving(result: ToolResultMessage, call?: ToolCall): number {
  const n = result.content.filter((c) => c.type === 'image').length;
  return n === 0 ? 0 : n * IMAGE_TOKENS - textTokens(pictureNote(result, call));
}

/**
 * Replace the pictures of the results in `ids` with one note each; their text stays.
 * Idempotent; unchanged messages keep their identity. Pure.
 */
export function applyPictureDrops(messages: readonly Message[], ids: ReadonlySet<string>): Message[] {
  if (ids.size === 0) return messages.slice();
  const calls = callsById(messages);
  return messages.map((m) => {
    if (m.role !== 'toolResult' || !ids.has(m.toolCallId)) return m;
    if (!m.content.some((c) => c.type === 'image')) return m;
    const text = m.content.filter((c) => c.type !== 'image');
    return { ...m, content: [...text, { type: 'text', text: pictureNote(m, calls.get(m.toolCallId)) }] };
  });
}
