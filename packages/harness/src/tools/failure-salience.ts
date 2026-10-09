/**
 * A FAILURE IN THE OUTPUT IS SAID IN WORDS, AT THE MOMENT OF THE CALL.
 *
 * MEASURED 2026-10-09, the user's FLIP Fluids test (Qwen3.8 27B, Blender):
 *   - `curl -o flip-fluids-1.8.8.zip <a made-up URL> -w "HTTP %{http_code}…"`
 *     printed "HTTP 404, size 9 bytes";
 *   - `file …; unzip -l …` printed "ASCII text" and "End-of-central-directory
 *     signature not found … not a zipfile" — and the model's next words were
 *     "Valid add-on zip. Let me extract it";
 *   - the install script's result was "Blender raised an error" — "Enabled.";
 *   - then twenty-five greps and reads of files that were never extracted,
 *     each answered "No such file or directory", explained away as "`find`
 *     seems restricted here".
 * The failure was on the page every time, in a tool's own words, among other
 * output. A guideline in the system prompt does not move a model at that point
 * (pi-desktop's moment-of-action finding); a sentence in the result does.
 *
 * Only signatures that cannot mean anything else are read, so a note never
 * calls a success a failure: an HTTP status line at the start of a line (curl's
 * -w), curl's own error, unzip's "not a zip", a path that does not exist, a
 * missing command, a Python traceback, Blender's own "raised an error", and a
 * non-zero exit the bash tool reported.
 */

interface Signature {
  readonly test: RegExp;
  /** The fact, in a few words; `m` is the match. */
  readonly say: (m: RegExpMatchArray) => string;
}

const SIGNATURES: readonly Signature[] = [
  {
    test: /^\s*HTTP[\s:/]*(?:\d(?:\.\d)?\s+)?([45]\d\d)\b/m,
    say: (m) =>
      `the download answered HTTP ${m[1]}, so what was saved is an error page, not the file`,
  },
  {
    test: /curl: \(\d+\) [^\n]*?(?:error:? ?([45]\d\d)|Could not resolve host|Failed to connect)[^\n]*/i,
    say: (m) =>
      m[1] !== undefined ? `curl failed with HTTP ${m[1]}` : 'curl could not reach the server',
  },
  {
    test: /End-of-central-directory signature not found|cannot find zipfile directory|is not a zip ?file|not a zipfile/i,
    say: () => 'that file is not a zip archive, so nothing was extracted from it',
  },
  {
    test: /(?:^|\s)([^\s:'"]+): No such file or directory/m,
    say: (m) => `"${m[1]}" does not exist`,
  },
  {
    test: /([\w.-]+): command not found/,
    say: (m) => `there is no "${m[1]}" command on this Mac`,
  },
  {
    test: /Blender raised an error/,
    say: () => 'Blender raised an error, so that code did not finish',
  },
  {
    test: /Traceback \(most recent call last\):[\s\S]*?\n(\w*(?:Error|Exception)[^\n]*)/,
    say: (m) => `Python stopped with ${(m[1] ?? 'an error').slice(0, 120)}`,
  },
  {
    test: /Command exited with code ([1-9]\d*)/,
    say: (m) => `the command exited with code ${m[1]}`,
  },
];

/** The facts a bash result reports as failures, deduplicated, in order. */
export function failuresIn(output: string): string[] {
  const facts: string[] = [];
  for (const sig of SIGNATURES) {
    const m = output.match(sig.test);
    if (m === null) continue;
    const fact = sig.say(m);
    // "Blender raised an error" carries a traceback too: one fact is enough.
    if (sig.test.source.startsWith('Traceback') && facts.some((f) => f.startsWith('Blender'))) {
      continue;
    }
    if (!facts.includes(fact)) facts.push(fact);
  }
  return facts;
}

/**
 * The sentence appended to a bash result that reports a failure, or null.
 * Short on purpose: it states what the output says and asks for nothing but
 * that the next step start from it.
 */
export function failureNote(output: string): string | null {
  const facts = failuresIn(output);
  if (facts.length === 0) return null;
  return (
    `[What this output says: ${facts.join('; ')}. ` +
    'Whatever depended on that did not happen; start from this, not from what you expected.]'
  );
}
