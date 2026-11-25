/**
 * THE CHECKPOINT TEMPLATE: eight sections, each with the one question it answers.
 *
 * The section list is the union of what the strongest public templates converge on
 * (pi's own SUMMARIZATION_PROMPT; Claude Code's nine-part compact prompt; Factory's
 * anchored summary with intent, file modifications, decisions and next steps), cut to
 * what a small model reliably fills. Each is REQUIRED: the parser rejects a summary
 * missing one, because a silently dropped section is how goals and constraints get
 * lost. "(none)" is a valid answer and says the section was considered.
 *
 * `mode` is the incremental-update rule (merge.ts). An `accumulate` section only ever
 * grows across compactions — a later summary adds lines, it cannot delete earlier
 * ones, so ten compactions cannot "telephone" a constraint away. A `replace` section
 * is the current state and the newer summary wins.
 */
import type { SectionKey } from './types.js';

export interface SectionSpec {
  readonly key: SectionKey;
  /** The heading as written, after "## ". */
  readonly heading: string;
  /** Other headings a model writes for the same section (lowercase, no punctuation). */
  readonly aliases: readonly string[];
  /** What the section must hold, as the summariser is asked. */
  readonly ask: string;
  readonly mode: 'accumulate' | 'replace';
  /** Most lines kept after a merge (the newest win); undefined = no cap. */
  readonly cap?: number;
}

export const SUMMARY_SECTIONS: readonly SectionSpec[] = [
  {
    key: 'goal',
    heading: 'Goal',
    aliases: ['goal', 'goals', 'task', 'primary request', 'primary request and intent', 'intent'],
    ask: "What the user wants, in one or two lines, in the user's own words where you can.",
    mode: 'accumulate',
    cap: 6,
  },
  {
    key: 'constraints',
    heading: 'Constraints',
    aliases: ['constraints', 'constraints and preferences', 'requirements', 'preferences'],
    ask: 'Every requirement, preference and limit the user stated, exactly: names, numbers, formats, and what NOT to do.',
    mode: 'accumulate',
  },
  {
    key: 'done',
    heading: 'Done',
    aliases: ['done', 'progress', 'completed', 'finished'],
    ask: 'What is finished, one line each, and how you know it works.',
    mode: 'accumulate',
    cap: 40,
  },
  {
    key: 'decisions',
    heading: 'Decisions',
    aliases: ['decisions', 'key decisions'],
    ask: 'Each choice made and the reason for it, one line each.',
    mode: 'accumulate',
  },
  {
    key: 'files',
    heading: 'Files',
    aliases: ['files', 'files and code', 'files touched', 'files and code sections', 'artifacts'],
    ask: 'Each file created or changed: its exact path, and what it holds now.',
    mode: 'accumulate',
  },
  {
    key: 'errors',
    heading: 'Errors and fixes',
    aliases: ['errors and fixes', 'errors', 'errors and fixes so far', 'problems'],
    ask: 'Each error met: the exact message, and what fixed it, or that it is still open.',
    mode: 'accumulate',
    cap: 20,
  },
  {
    key: 'open',
    heading: 'Open tasks',
    aliases: ['open tasks', 'pending tasks', 'todo', 'remaining', 'in progress'],
    ask: 'Everything still to do, in order. The whole current list, not only what is new.',
    mode: 'replace',
  },
  {
    key: 'next',
    heading: 'Next step',
    aliases: ['next step', 'next steps', 'next', 'current work'],
    ask: 'The single next action, concretely: which file, which command.',
    mode: 'replace',
  },
];

/** A heading as the parser compares it: lowercase, letters and spaces only. */
export function normalHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The section a heading names, or undefined. */
export function sectionFor(heading: string): SectionSpec | undefined {
  const h = normalHeading(heading);
  return SUMMARY_SECTIONS.find((s) => s.aliases.includes(h) || normalHeading(s.heading) === h);
}

export function emptySections(): Record<SectionKey, string[]> {
  return {
    goal: [],
    constraints: [],
    done: [],
    decisions: [],
    files: [],
    errors: [],
    open: [],
    next: [],
  };
}
