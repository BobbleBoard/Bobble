/**
 * NOTHING OBVIOUSLY BROKEN IS HANDED BACK.
 *
 * The user (2026-11-22): "nothing should ever be submitting something that's
 * obviously broken because they should be visually verifying and or real testing".
 * MEASURED the same day: Flash-Next's animated pelican ended twice on an SVG that does
 * not parse, presented as finished. The write-time checks (svg-write-check.ts, the
 * syntax fence in sandbox-fs.ts) say so at the write; a model can still move on.
 *
 * So the turn's end checks again, on the files as they are NOW: every .svg, .json
 * and .html this turn wrote or edited. A drawing that does not parse, JSON that does
 * not load, or a page whose inline script has a syntax error (it would stop running
 * at that script) is not done, and the turn is sent back once with exactly what is
 * wrong and how to look at it.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { svgParseProblem } from '../tools/svg-write-check.js';

interface MessageLike {
  readonly role?: unknown;
  readonly content?: unknown;
  readonly toolCallId?: unknown;
  readonly isError?: unknown;
}
interface CallLike {
  readonly type?: unknown;
  readonly id?: unknown;
  readonly name?: unknown;
  readonly arguments?: unknown;
}

const CHECKED = /\.(svg|json|html?)$/i;

/** Every checkable file this turn wrote or edited successfully, newest last, unique. */
export function touchedFiles(messages: readonly unknown[]): string[] {
  const failed = new Set<string>();
  for (const m of messages as MessageLike[]) {
    if (m?.role === 'toolResult' && m.isError === true && typeof m.toolCallId === 'string') {
      failed.add(m.toolCallId);
    }
  }
  const out: string[] = [];
  for (const m of messages as MessageLike[]) {
    if (m?.role !== 'assistant' || !Array.isArray(m.content)) continue;
    for (const b of m.content as CallLike[]) {
      if (b?.type !== 'toolCall' || (b.name !== 'write' && b.name !== 'edit')) continue;
      if (typeof b.id === 'string' && failed.has(b.id)) continue;
      const p = (b.arguments as { path?: unknown } | undefined)?.path;
      if (typeof p !== 'string' || !CHECKED.test(p)) continue;
      // A kept copy in .held/ is scratch, not the work (sandbox-fs.ts HELD_DIR).
      if (/(?:^|\/)\.held\//.test(p)) continue;
      const i = out.indexOf(p);
      if (i !== -1) out.splice(i, 1);
      out.push(p);
    }
  }
  return out;
}

/** What is wrong with this file's text, in a sentence, or null when it holds up. */
export function problemIn(file: string, text: string): string | null {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.svg') {
    const p = svgParseProblem(text);
    return p === null
      ? null
      : `it does not parse (line ${p.line}, column ${p.column}: ${p.message.replace(/^\d+:\d+:\s*/, '')}), so it draws only up to that line`;
  }
  if (ext === '.json') {
    try {
      JSON.parse(text);
      return null;
    } catch (e) {
      return `it is not valid JSON (${(e as Error).message})`;
    }
  }
  // A page: each classic inline script must at least parse, or it never runs.
  const scripts = text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi);
  let n = 0;
  for (const m of scripts) {
    n += 1;
    const attrs = m[1] ?? '';
    if (
      /\bsrc\s*=/.test(attrs) ||
      /type\s*=\s*["']?(module|importmap|application\/json|text\/template)/i.test(attrs)
    )
      continue;
    try {
      // Parses without running it.
      new Function(m[2] ?? '');
    } catch (e) {
      return `its script ${n} has a syntax error (${(e as Error).message}), so nothing after it on the page runs`;
    }
  }
  const opens = (text.match(/<script\b/gi) ?? []).length;
  const closes = (text.match(/<\/script>/gi) ?? []).length;
  if (opens > closes) return 'a <script> is never closed, so the page stops there';
  return null;
}

/** The first broken file this turn left behind, or null. `root` resolves relative paths. */
export function brokenWork(
  messages: readonly unknown[],
  root: string,
  read: (abs: string) => string | null = (abs) => {
    try {
      return readFileSync(abs, 'utf8');
    } catch {
      return null;
    }
  },
): { path: string; problem: string } | null {
  for (const p of touchedFiles(messages).reverse()) {
    const text = read(path.isAbsolute(p) ? p : path.join(root, p));
    if (text === null) continue;
    const problem = problemIn(p, text);
    if (problem !== null) return { path: p, problem };
  }
  return null;
}

/** The one steer: what is broken, and that it has to work, and be looked at, before it is handed back. */
export function brokenWorkNudge(b: { path: string; problem: string }): string {
  return (
    `\`${b.path}\` is broken: ${b.problem}. Fix it before you finish, then look at it the way the ` +
    'person will (render it to a PNG in the workspace and read it, or run it), and only then present it.'
  );
}
