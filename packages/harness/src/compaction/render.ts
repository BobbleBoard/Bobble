/**
 * THE CHECKPOINT AS THE MODEL SEES IT: one user message after the task.
 *
 * Rendering is deterministic — the same record always renders to the same bytes —
 * because the checkpoint sits near the START of every later prompt. If it were
 * re-rendered with a fresh timestamp or a reordered list on each request, every
 * request would re-read everything after it: the sliding-window cost this design
 * exists to avoid. It changes only when the next compaction replaces it.
 *
 * It opens by saying what it is and that the files on disk are current. A model
 * that cannot see its earlier steps re-does work it cannot see; told that the work
 * is on disk and how to look, it reads instead of rewriting.
 */
import type { Message, UserMessage } from '@mariozechner/pi-ai';
import { SUMMARY_SECTIONS } from './sections.js';
import type { SummaryRecord } from './types.js';

/** How a checkpoint message begins; how the planner finds the existing one. */
export const CHECKPOINT_TAG = '[Checkpoint ';

function firstText(m: Message): string {
  if (m.role !== 'user') return '';
  if (typeof m.content === 'string') return m.content;
  const part = m.content.find((c) => c.type === 'text');
  return part?.type === 'text' ? part.text : '';
}

export function isCheckpointMessage(m: Message | undefined): boolean {
  return m !== undefined && m.role === 'user' && firstText(m).startsWith(CHECKPOINT_TAG);
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The checkpoint's text. Pure and deterministic. */
export function renderCheckpoint(record: SummaryRecord): string {
  const out: string[] = [
    `${CHECKPOINT_TAG}${record.checkpoint}: earlier steps of this conversation were folded into this note to make room. ` +
      'The files on disk are current; read a file again for its details rather than rewriting it.]',
  ];
  for (const spec of SUMMARY_SECTIONS) {
    out.push('', `## ${spec.heading}`);
    const lines = [...record.sections[spec.key]];
    if (spec.key === 'files') {
      /* The tool calls' own record of what was touched, for every path the model's
         lines do not already name: the artifact trail is the weakest part of every
         summariser Factory measured, so it is never left to the summary alone. */
      for (const f of record.files) {
        if (f.ops.every((op) => op === 'read')) continue;
        const named = lines.some((l) => l.includes(f.path) || l.includes(basename(f.path)));
        if (!named) lines.push(`${f.path} (${f.ops.join(', ')})`);
      }
    }
    if (lines.length === 0) out.push('- (none)');
    for (const line of lines) out.push(`- ${line}`);
  }
  if (record.userWords.length > 0) {
    out.push('', "## The user's words, verbatim");
    for (const words of record.userWords) {
      out.push(
        '',
        ...words
          .trim()
          .split('\n')
          .map((l) => `> ${l}`),
      );
    }
  }
  return out.join('\n');
}

/** The checkpoint as a message. `timestamp` is fixed by the caller so the message is reproducible. */
export function checkpointMessage(record: SummaryRecord, timestamp = 0): UserMessage {
  return { role: 'user', content: [{ type: 'text', text: renderCheckpoint(record) }], timestamp };
}
