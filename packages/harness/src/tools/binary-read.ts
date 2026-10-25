/**
 * A BINARY FILE IS NOT READ AS TEXT.
 *
 * MEASURED (corp run 1 of 2026-10-25, Spark-X2.6 4B as the manager): checking
 * that Godot was installed, it `read` /Applications/Godot.app/Contents/MacOS/Godot
 * — the executable. A page of a binary has almost no line breaks, so the read's
 * own paging let ~50 KB through: 36,324 tokens of replacement characters, and
 * the manager's context went from 6.9k to 43k in one call, for nothing it could
 * use. The next turn thought for 8,192 tokens and stopped on `length`.
 *
 * So a read that comes back mostly replacement and control characters is
 * replaced by one line that says what the file is and what to do instead. Pure.
 */

/** How much of the result is looked at, and the share of noise that makes it binary. */
const SAMPLE_CHARS = 4000;
const NOISE_SHARE = 0.1;

/** Whether a read's text is a binary file decoded as text. */
export function looksBinary(text: string): boolean {
  const head = text.slice(0, SAMPLE_CHARS);
  if (head.length < 64) return false;
  let noise = 0;
  let n = 0;
  for (const ch of head) {
    n += 1;
    const c = ch.codePointAt(0) ?? 0;
    if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)) noise += 1;
  }
  return n > 0 && noise / n > NOISE_SHARE;
}

/** What the model reads instead of the noise. */
export function binaryReadNote(path: string, chars: number): string {
  const where = path === '' ? 'That file' : path;
  return (
    `${where} is a binary file (a program, an image, an archive…), not text: reading it ` +
    `gave ${chars.toLocaleString('en-US')} characters of noise, left out here. To see what ` +
    `it is, run \`file ${path === '' ? '<path>' : path}\`; to check a program works, run it ` +
    '(for example with `--version`) — or, without a shell, ask someone who has one.'
  );
}

/*
 * A COMMAND IS NOT A PATH.
 *
 * MEASURED, the same run: the manager has `read` and `ls` but no shell, and it
 * tried to run commands through `read` six times — `/usr/local/bin/godot
 * 2>/dev/null | head -5`, `…/Godot --help 2>&1 | head -5`, `/apps 2>/dev/null;
 * true`. Each came back as a bare ENOENT for a "file" of that name, which says
 * nothing about why. So a path that is really a command line is answered, at
 * the call, with what `read` is and what to do instead.
 */
const SHELL_IN_PATH = /\s(?:\d?>|\||&&|;|--?[a-z])|\$\(|`/i;

/** The note for a `read` handed a command line, or null when it looks like a path. */
export function commandAsPathNote(path: string, exists: (p: string) => boolean): string | null {
  if (!SHELL_IN_PATH.test(path) || exists(path)) return null;
  return (
    `Not run: \`read\` opens one file by its path — it does not run commands, and ` +
    `"${path}" is a command line. To run a program and see its output you need a ` +
    'shell: use `bash` if you have it, or ask whoever on the team has one to run it ' +
    'and tell you what it printed. To look at a file, give `read` just its path.'
  );
}
