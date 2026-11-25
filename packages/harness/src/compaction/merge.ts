/**
 * THE INCREMENTAL UPDATE: a new summary merged into the anchored checkpoint by rule.
 *
 * Re-summarising a summary is a game of telephone, and a small model is a lossy
 * player: each pass rewrites every line and drops whatever it did not think was
 * important this time. So the model is asked only for what is NEW (summary.ts), and
 * this file folds it in mechanically:
 *
 *   - `accumulate` sections (goal, constraints, done, decisions, files, errors) are a
 *     union: earlier lines stay, new lines are added, exact repeats are dropped. A
 *     constraint the user stated in step 3 is still there after the tenth compaction,
 *     whatever the tenth summary forgot. Capped sections keep their newest lines.
 *   - `replace` sections (open tasks, next step) are the current state: the newer
 *     summary wins, and an empty one keeps the older lines, minus any that "done"
 *     now covers.
 *   - files from the tool calls are unioned by path; the user's own words are
 *     appended verbatim within a budget, newest kept whole.
 */
import { textTokens } from './estimate.js';
import type { ConversationFacts } from './facts.js';
import { emptySections, SUMMARY_SECTIONS } from './sections.js';
import type { FileTouch, SectionKey, SummaryRecord, SummarySections } from './types.js';

/** How a line is compared for repeats: case, bullets and spacing do not count. */
export function lineKey(line: string): string {
  return line
    .toLowerCase()
    .replace(/^[\s\-*+•[\]x]+/, '')
    .replace(/[\s.;,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function union(older: readonly string[], newer: readonly string[]): string[] {
  const seen = new Set(older.map(lineKey));
  const out = [...older];
  for (const line of newer) {
    const k = lineKey(line);
    if (k === '' || seen.has(k)) continue;
    seen.add(k);
    out.push(line);
  }
  return out;
}

/** Merge a new summary's sections into the anchored ones. Pure. */
export function mergeSections(previous: SummarySections, next: SummarySections): SummarySections {
  const out = emptySections();
  const done = union(previous.done, next.done);
  const doneKeys = done.map(lineKey);
  for (const spec of SUMMARY_SECTIONS) {
    const key: SectionKey = spec.key;
    let lines: string[];
    if (spec.mode === 'accumulate') {
      lines = key === 'done' ? done : union(previous[key], next[key]);
    } else if (next[key].length > 0) {
      lines = [...next[key]];
    } else {
      // Nothing new said: the older state stands, less what has since been done.
      lines = previous[key].filter((l) => !doneKeys.some((d) => d.includes(lineKey(l))));
    }
    if (spec.cap !== undefined && lines.length > spec.cap) lines = lines.slice(-spec.cap);
    out[key] = lines;
  }
  return out;
}

/** Union two file lists by path, keeping first-touch order and every operation seen. */
export function mergeFiles(older: readonly FileTouch[], newer: readonly FileTouch[]): FileTouch[] {
  const byPath = new Map<string, Set<FileTouch['ops'][number]>>();
  for (const f of [...older, ...newer]) {
    const ops = byPath.get(f.path) ?? new Set();
    for (const op of f.ops) ops.add(op);
    byPath.set(f.path, ops);
  }
  return [...byPath].map(([path, ops]) => ({ path, ops: [...ops] }));
}

/** How long an older message is kept when the user's words run over budget. */
export const OLDER_WORDS_CHARS = 240;

/**
 * The user's words within a token budget: the newest whole, older ones cut to their
 * start, and the oldest dropped last of all with a count. Pure.
 */
export function budgetUserWords(
  words: readonly string[],
  budgetTokens: number,
  alreadyDropped = 0,
): string[] {
  const out: string[] = [];
  let used = 0;
  let dropped = 0;
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i] ?? '';
    const whole = textTokens(w);
    if (used + whole <= budgetTokens) {
      out.unshift(w);
      used += whole;
      continue;
    }
    const cut = w.length > OLDER_WORDS_CHARS ? `${w.slice(0, OLDER_WORDS_CHARS)}…` : w;
    if (used + textTokens(cut) <= budgetTokens) {
      out.unshift(cut);
      used += textTokens(cut);
      continue;
    }
    dropped = i + 1;
    break;
  }
  const total = dropped + alreadyDropped;
  if (total > 0) {
    out.unshift(`(${total} earlier message${total === 1 ? '' : 's'} from the user not kept here)`);
  }
  return out;
}

const DROPPED_COUNT = /^\((\d+) earlier messages? from the user not kept here\)$/;

/**
 * The checkpoint after this compaction: the model's parsed sections and the
 * transcript's facts for the folded range, merged into the previous record when
 * there is one. Pure.
 */
export function recordFromSummary(
  sections: SummarySections,
  facts: ConversationFacts,
  previous: SummaryRecord | null,
  userWordsTokens: number,
): SummaryRecord {
  const merged = previous === null ? sections : mergeSections(previous.sections, sections);
  // A previous record's "(N earlier … not kept)" line is a count, not the user's words.
  const kept = previous?.userWords ?? [];
  const count = Number(DROPPED_COUNT.exec(kept[0] ?? '')?.[1] ?? 0);
  const words = [...(count > 0 ? kept.slice(1) : kept), ...facts.userWords];
  return {
    version: 1,
    checkpoint: (previous?.checkpoint ?? 0) + 1,
    sections: merged,
    userWords: budgetUserWords(words, userWordsTokens, count),
    files: mergeFiles(previous?.files ?? [], facts.files),
  };
}
