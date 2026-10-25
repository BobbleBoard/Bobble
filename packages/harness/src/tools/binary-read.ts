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
