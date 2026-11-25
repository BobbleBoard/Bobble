/**
 * THE LOSSLESS HALF OF A CHECKPOINT: facts read straight off the transcript.
 *
 * What a small model's summary loses first is exactly what can be read off the
 * transcript without a model: which files the tool calls touched, what the user
 * actually wrote, which calls failed. Codex keeps the user's own messages verbatim
 * through a compaction (up to ~20K tokens) and summarises only the rest; Claude
 * Code's summary prompt asks for "all user messages". Here they are copied by code,
 * so no summariser, however small, can paraphrase a constraint away.
 */
import type { Message } from '@mariozechner/pi-ai';
import { CHECKPOINT_TAG } from './render.js';
import type { FileTouch } from './types.js';

export interface ConversationFacts {
  /** The user's messages in the range, verbatim, oldest first. */
  readonly userWords: readonly string[];
  /** Files the tool calls touched, in order of first touch. */
  readonly files: readonly FileTouch[];
  /** The first line of each failed result, oldest first. */
  readonly errors: readonly string[];
}

/** Which tool names mean which file operation. Others with a path count as reads. */
const OPS: Record<string, FileTouch['ops'][number]> = {
  read: 'read',
  write: 'wrote',
  edit: 'edited',
};

/** A user message's words; a picture becomes "[picture]". */
export function userText(m: Message): string {
  if (m.role !== 'user') return '';
  if (typeof m.content === 'string') return m.content;
  return m.content.map((c) => (c.type === 'text' ? c.text : '[picture]')).join('\n');
}

/**
 * Facts from `messages[start, end)`. `isUserWords` tells the user's own messages from
 * the harness's nudges and the app's notes, which are user-role too; by default
 * every user message counts. Pure.
 */
export function extractFacts(
  messages: readonly Message[],
  start = 0,
  end = messages.length,
  isUserWords: (m: Message) => boolean = () => true,
): ConversationFacts {
  const userWords: string[] = [];
  const files = new Map<string, Set<FileTouch['ops'][number]>>();
  const errors: string[] = [];
  for (let i = Math.max(0, start); i < Math.min(end, messages.length); i++) {
    const m = messages[i];
    if (m === undefined) continue;
    if (m.role === 'user') {
      const text = userText(m);
      if (!text.startsWith(CHECKPOINT_TAG) && isUserWords(m) && text.trim() !== '') {
        userWords.push(text);
      }
    } else if (m.role === 'assistant') {
      for (const part of m.content) {
        if (part.type !== 'toolCall') continue;
        const args = (part.arguments ?? {}) as Record<string, unknown>;
        const path = ['path', 'file_path', 'file']
          .map((k) => args[k])
          .find((v) => typeof v === 'string');
        if (typeof path !== 'string' || path.trim() === '') continue;
        const ops = files.get(path) ?? new Set();
        ops.add(OPS[part.name] ?? 'read');
        files.set(path, ops);
      }
    } else if (m.isError) {
      const text = m.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
      const first = (text.split('\n').find((l) => l.trim() !== '') ?? '').trim();
      if (first !== '') errors.push(first.slice(0, 200));
    }
  }
  return {
    userWords,
    files: [...files].map(([path, ops]) => ({ path, ops: [...ops] })),
    errors,
  };
}
