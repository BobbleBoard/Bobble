/**
 * AN SVG IS PARSED THE MOMENT IT IS WRITTEN.
 *
 * MEASURED twice on Flash-Next (2026-11-21 and 11-22, the animated pelican): a
 * 25-minute run ended on an SVG that does not parse. The second time it was one
 * comment — `<!-- … -- … -->`, a double hyphen inside a comment, which XML forbids —
 * at line 268, and the browser drew the sky above it and nothing below: no pier,
 * no bicycle, no pelican. `see` described the error page as "a page, 0 wide", so the
 * model built its own renderer in Python to find out why, and ran out of time.
 *
 * The Godot scene check (godot-write-check.ts) is the shape: the write itself
 * answers. A `.svg` written or edited is parsed by a strict XML parser there and
 * then; when it fails, the write's result says the line, the column and the reason,
 * and names the comment case outright because no browser error explains it.
 */
import { readFile } from 'node:fs/promises';
import { SaxesParser } from 'saxes';

export interface SvgParseProblem {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

/** The first well-formedness error in this text, or null when it parses. */
export function svgParseProblem(text: string): SvgParseProblem | null {
  const parser = new SaxesParser({ xmlns: false, position: true });
  let problem: SvgParseProblem | null = null;
  parser.on('error', (err) => {
    if (problem === null) {
      problem = { line: parser.line, column: parser.column, message: String(err.message) };
    }
  });
  try {
    parser.write(text).close();
  } catch {
    /* the error handler above already kept the first one */
  }
  return problem;
}

/** The note for a broken SVG on disk, or null when it parses (or cannot be read). */
export async function svgWriteCheck(file: string): Promise<string | null> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return null;
  }
  const p = svgParseProblem(text);
  if (p === null) return null;
  const sourceLine = text.split('\n')[p.line - 1] ?? '';
  const inComment = /<!--(?:(?!-->)[\s\S])*--(?!>)/.test(text);
  const why = inComment
    ? ' A comment contains "--", which XML does not allow inside <!-- … -->: use a single hyphen or an en dash there.'
    : '';
  const reason = p.message.replace(/^\d+:\d+:\s*/, '');
  return (
    `[This SVG does not parse: line ${p.line}, column ${p.column}: ${reason}.${why} ` +
    `A browser draws only what comes before that line. The line: ${sourceLine.trim().slice(0, 160)}]`
  );
}
