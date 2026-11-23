/**
 * A RECONSTRUCTION IS BUILT, NOT PASTED.
 *
 * Data generation only (tools/harness-train/reconstruct.mjs): the teacher is given a
 * finished project in its brief and asked to make the request again from scratch, so the
 * run becomes a training example of real, iterative work. MEASURED 2026-11-22, the first
 * run (Flash-Next, HyperFrames' NYT Graph): about 45 s in, it wrote both finished files
 * whole, one write each, and spent the rest checking renders — a one-shot, the opposite of
 * what the example is for. The brief stays short and natural (the user: "not
 * micromanaging the teacher"); the one rule is held here, at the moment of the write.
 *
 * Active only while the train brief is a reconstruction brief. A write, edit or heredoc
 * that would put more than a quarter of the finished project's lines on disk at once is
 * not run; the dataset builder cuts such a refused step from the example.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** The heading brief-reconstruct.md starts with. */
export const RECONSTRUCT_HEADING = '# This request, finished';
/** The refusal's first words, which the dataset builder looks for. */
export const RECONSTRUCT_TOO_MUCH = 'Not run: that is too much at once.';
/** The finished copy a reconstruction keeps in its sandbox (`~/reference/<project>`). */
const REFERENCE_PATH = /(?:~|\$HOME|\/)\/?reference\//;
/** The most of the finished project one step may add. */
const STEP_MAX = 0.25;
/** A reference this small has no pieces to build up. */
const MIN_LINES = 40;

const norm = (l: string): string => l.trim().replace(/\s+/g, ' ');
const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map(norm)
    .filter((l) => l.length > 0);

/** The finished project's lines: everything inside the brief's code fences. */
export function referenceLines(brief: string): Set<string> | null {
  if (!brief.includes(RECONSTRUCT_HEADING)) return null;
  const out = new Set<string>();
  for (const m of brief.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    for (const l of linesOf(m[1] ?? '')) out.add(l);
  }
  return out.size >= MIN_LINES ? out : null;
}

/** The text a call would put on disk, and the file it would land in (when one is named). */
function stepText(toolName: string, input: unknown): { text: string; file?: string } | null {
  const a = (input ?? {}) as Record<string, unknown>;
  if (toolName === 'write' && typeof a.content === 'string') {
    return { text: a.content, ...(typeof a.path === 'string' ? { file: a.path } : {}) };
  }
  if (toolName === 'edit') {
    const edits = Array.isArray(a.edits) ? (a.edits as Array<{ newText?: unknown }>) : [];
    const text = [
      ...edits.map((e) => (typeof e?.newText === 'string' ? e.newText : '')),
      typeof a.newText === 'string' ? a.newText : '',
    ].join('\n');
    return { text, ...(typeof a.path === 'string' ? { file: a.path } : {}) };
  }
  if (
    toolName === 'bash' &&
    typeof a.command === 'string' &&
    /<<-?\s*['"]?\w+['"]?/.test(a.command)
  ) {
    return { text: a.command };
  }
  return null;
}

/** The share of the finished project this call adds, against what its file holds now. */
export function stepShare(
  ref: ReadonlySet<string>,
  toolName: string,
  input: unknown,
  root: string,
  read: (abs: string) => string | null = (abs) => {
    try {
      return readFileSync(abs, 'utf8');
    } catch {
      return null;
    }
  },
): number {
  const step = stepText(toolName, input);
  if (step === null) return 0;
  const before = step.file === undefined ? null : read(path.resolve(root, step.file));
  const had = new Set(before === null ? [] : linesOf(before));
  let added = 0;
  for (const l of new Set(linesOf(step.text))) if (ref.has(l) && !had.has(l)) added += 1;
  return added / ref.size;
}

/** The refusal for a step that adds too much at once, or null. */
export function reconstructRefusal(
  brief: string | null,
  toolName: string,
  input: unknown,
  root: string,
): string | null {
  if (brief === null) return null;
  const ref = referenceLines(brief);
  if (ref === null) return null;
  /* The finished copy in the sandbox (`~/reference/<project>`) is for looking and
     measuring. A command that carries it into the work — cp, mv, a redirect — is a paste
     the line count cannot see, and the dataset builder cuts every command that touches
     that folder, so the files would appear from nowhere in the example. */
  const command = (input as { command?: unknown } | null)?.command;
  if (
    toolName === 'bash' &&
    typeof command === 'string' &&
    REFERENCE_PATH.test(command) &&
    (/(?:^|[\s;&|(])(?:cp|mv|rsync|ln|tee|install|ditto)\s/.test(command) ||
      />{1,2}\s*(?!\/dev\/null|&)[^\s]/.test(command))
  ) {
    return `${RECONSTRUCT_TOO_MUCH} That folder is for looking and measuring; build the files yourself.`;
  }
  if (stepShare(ref, toolName, input, root) <= STEP_MAX) return null;
  return `${RECONSTRUCT_TOO_MUCH} Rough it in first, then build it up a part at a time, looking at it as you go.`;
}
