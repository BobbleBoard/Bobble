/**
 * AN `edit` DOES WHAT IT CAN, AND SAYS WHAT IT COULD NOT.
 *
 * The user (2026-11-22): "noticing file writing is awkward and causing it to have to
 * rewrite heavy things". MEASURED the same day, across that day's kept runs: 10 of
 * 28 edits failed. pi applies a batch all-or-nothing, so one wrong entry threw the
 * right ones away with it — "1 of 6 would have matched … send them again
 * UNCHANGED" — and a model that has to re-send six blocks to fix one either
 * re-breaks them from memory or gives up on `edit` and rewrites the file through a
 * Python heredoc (the Flash-Next pelican run did exactly that, twice).
 *
 * Two of those failures were indentation alone: the model's
 * `··············<div class="feature-icon">` against the file's ten spaces. pi
 * already forgives trailing spaces and curly quotes, not leading ones.
 *
 * So, before pi sees the batch, each entry is placed against the file as it is:
 *   - found once (exactly, or the way pi's own fuzzy match finds it): kept;
 *   - found once when every line is compared without its indentation, and the
 *     model's indentation is the file's shifted by one fixed amount on every
 *     line: kept, with oldText replaced by the file's own lines and newText
 *     shifted by the same amount;
 *   - otherwise: left out, and reported with the exact correction.
 * The kept entries are applied; the result names what was left out. A batch where
 * nothing can be placed goes to pi unchanged, so its error and the diagnosis in
 * edit-diagnosis.ts read as before.
 */
import { missNote } from './edit-diagnosis.js';

export interface PlannedEdit {
  readonly oldText: string;
  readonly newText: string;
}

export interface EditPlan {
  /** The entries to hand the tool, in their original order. */
  readonly apply: PlannedEdit[];
  /** Original indices placed at the file's indentation. */
  readonly reindented: number[];
  /** Original indices left out, with why. */
  readonly left: Array<{ index: number; note: string }>;
}

/** pi's normalizeForFuzzyMatch, mirrored (pi does not export it). */
function fuzzy(text: string): string {
  return text
    .normalize('NFKC')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/[  -   　]/g, ' ');
}

function occurrences(haystack: string, needle: string): number {
  if (needle.length === 0) return 0;
  let n = 0;
  let at = haystack.indexOf(needle);
  while (at !== -1) {
    n += 1;
    at = haystack.indexOf(needle, at + 1);
  }
  return n;
}

/** How pi would place this entry: once, not at all, or more than once. */
function placed(fileText: string, oldText: string): 'once' | 'none' | 'many' {
  const exact = occurrences(fileText, oldText);
  if (exact === 1) return 'once';
  if (exact > 1) return 'many';
  const f = occurrences(fuzzy(fileText), fuzzy(oldText));
  return f === 1 ? 'once' : f > 1 ? 'many' : 'none';
}

const indentOf = (line: string): string => /^[ \t]*/.exec(line)?.[0] ?? '';

/**
 * The entry at the file's indentation, or null. Every line of oldText must equal a
 * run of whole file lines once both are stripped of indentation (and trailing
 * space), at exactly one place in the file; and on every non-blank line the
 * model's indentation must be the file's plus or minus the same prefix.
 */
function reindent(fileText: string, oldText: string, newText: string): PlannedEdit | null {
  const trailingNl = oldText.endsWith('\n');
  const old = (trailingNl ? oldText.slice(0, -1) : oldText).split('\n');
  if (old.every((l) => l.trim().length === 0)) return null;
  const file = fileText.split('\n');
  const key = (l: string) => fuzzy(l).trim();
  const oldKeys = old.map(key);
  let at = -1;
  for (let s = 0; s + old.length <= file.length; s++) {
    let ok = true;
    for (let k = 0; k < old.length; k++) {
      if (key(file[s + k] ?? '') !== oldKeys[k]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      if (at !== -1) return null; // more than one place: not ours to choose
      at = s;
    }
  }
  if (at === -1) return null;
  // One shift for every line: the file's indent = add + model's, or model's = remove + file's.
  let add: string | null = null;
  let remove: string | null = null;
  for (let k = 0; k < old.length; k++) {
    const m = old[k] ?? '';
    if (m.trim().length === 0) continue;
    const fi = indentOf(file[at + k] ?? '');
    const mi = indentOf(m);
    if (add === null && remove === null) {
      if (fi.endsWith(mi)) add = fi.slice(0, fi.length - mi.length);
      else if (mi.endsWith(fi)) remove = mi.slice(0, mi.length - fi.length);
      else return null;
    }
    if (add !== null && fi !== add + mi) return null;
    if (remove !== null && mi !== remove + fi) return null;
  }
  const shift = (line: string): string => {
    if (line.trim().length === 0) return line;
    if (add !== null) return add + line;
    if (remove !== null && line.startsWith(remove)) return line.slice(remove.length);
    return line;
  };
  const fileOld = file.slice(at, at + old.length).join('\n') + (trailingNl ? '\n' : '');
  return { oldText: fileOld, newText: newText.split('\n').map(shift).join('\n') };
}

/**
 * Place every entry of a batch against the file. `fileText` is the file as it is
 * on disk; line endings are compared as LF, as pi compares them.
 */
export function planEdits(fileText: string, edits: readonly unknown[]): EditPlan | null {
  const text = fileText.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const apply: PlannedEdit[] = [];
  const reindented: number[] = [];
  const left: Array<{ index: number; note: string }> = [];
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i] as { oldText?: unknown; newText?: unknown } | undefined;
    // A malformed entry is pi's to refuse, with the diagnosis's words for it.
    if (typeof e?.oldText !== 'string' || typeof e.newText !== 'string' || e.oldText.length === 0) {
      return null;
    }
    const oldText = e.oldText.replace(/\r\n?/g, '\n');
    const newText = e.newText.replace(/\r\n?/g, '\n');
    const where = placed(text, oldText);
    if (where === 'once') {
      apply.push({ oldText: e.oldText, newText: e.newText });
      continue;
    }
    if (where === 'many') {
      left.push({
        index: i,
        note: `edits[${i}]: appears more than once — include a line around it to make it unique.`,
      });
      continue;
    }
    const fixed = reindent(text, oldText, newText);
    if (fixed !== null) {
      apply.push(fixed);
      reindented.push(i);
      continue;
    }
    left.push({ index: i, note: missNote(text, oldText, i) });
  }
  return { apply, reindented, left };
}

/** The line added to an edit's result when the plan changed anything. */
export function planNote(plan: EditPlan, total: number): string {
  const lines: string[] = [];
  if (plan.reindented.length > 0) {
    const which = plan.reindented.map((i) => `edits[${i}]`).join(', ');
    lines.push(
      `${which} ${plan.reindented.length === 1 ? 'was' : 'were'} indented differently from the file; applied at the file's indentation.`,
    );
  }
  if (plan.left.length > 0) {
    const which = plan.left.map((l) => `edits[${l.index}]`).join(', ');
    lines.push(
      `Applied ${total - plan.left.length} of ${total}. NOT applied: ${which} — the rest are in the file now, so do not send them again. Send only ${plan.left.length === 1 ? 'this one' : 'these'}, corrected:`,
    );
    for (const l of plan.left) lines.push(l.note);
  }
  return lines.join('\n');
}
