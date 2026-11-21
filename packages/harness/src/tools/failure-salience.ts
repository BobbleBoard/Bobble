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

/**
 * "grep: <path>: No such file or directory", "bash: line 1: cd: <path>: …":
 * the path is what follows the last "tool:" prefix, spaces and all (macOS
 * paths have them: "Application Support").
 */
const MISSING_PATH = /^(?:[^:\n]*: )*?([^:\n]+): No such file or directory/m;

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
    test: MISSING_PATH,
    say: (m) => `"${m[1]}" does not exist`,
  },
  {
    // The shell's own `read` (a variable reader), handed a file to read. MEASURED
    // 2026-10-14 (FLIP run 14, the 27B): `read /tmp/…/x.py` as a bash command,
    // three times — the file tool's name, run as the shell builtin.
    test: /read: `([^']+)': not a valid identifier/,
    say: (m) =>
      `"read" in bash is the shell's variable reader, not a file reader; to see ${m[1]}, run cat ${m[1]} (or use the read tool)`,
  },
  {
    test: /([\w.-]+): command not found/,
    say: (m) => `there is no "${m[1]}" command on this Mac`,
  },
  {
    // A connector's own word that its app is gone (blender.ts notListeningMessage).
    test: /\b([A-Z][\w.]+(?: [A-Z][\w.]+)?) isn't open\b/,
    say: (m) =>
      `${m[1]} is not running, so nothing you sent it ran; open it again before anything else`,
  },
  {
    // The read tool's own missing file (it is not bash, so no "No such file" line).
    test: /ENOENT: no such file or directory, (?:access|open|stat) '([^']+)'/,
    say: (m) => `"${m[1]}" does not exist, so there is nothing there to look at`,
  },
  {
    // The connector leads with the exception now ("Blender raised FileNotFoundError: …").
    test: /Blender raised (?:an error|(\w[\w.]*(?:Error|Exception)\b[^\n]*))/,
    say: (m) =>
      `Blender raised ${m[1] !== undefined ? m[1].slice(0, 200) : 'an error'}, so that code did not finish`,
  },
  {
    // MEASURED 2026-11-21 (Inkling-2-Mini, the pelican): it rendered its own SVG and
    // tried three times to crop the render with PIL to look closer — this Mac's
    // python3 has no Pillow, so every look failed and it never zoomed. sips ships
    // with macOS and crops and enlarges.
    test: /No module named '(PIL|cv2)'/,
    say: () =>
      "this Mac's python3 has no image library (Pillow / OpenCV); to crop or enlarge a picture " +
      'use sips, which macOS has: sips -c <height> <width> --cropOffset <y> <x> in.png --out crop.png, ' +
      'then sips -Z 1600 crop.png and read crop.png',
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
 * A SEARCH THAT FOUND NOTHING HAS ANSWERED.
 *
 * grep (and rg, ag, ugrep) exit 1 when the pattern is not there. That is the
 * answer, not a failure — but the note above said "the command exited with
 * code 1. Whatever depended on that did not happen", and MEASURED 2026-10-14
 * (FLIP run 11, the 27B): fifteen greps for a function the add-on does not
 * contain, each answered that way, then an invented "the file is UTF-16 and
 * confusing grep" and a dozen Python scripts re-reading a 7 KB ASCII file.
 * The model read "grep failed", not "it is not there".
 *
 * True when the command ends in a search tool (its exit code is the
 * pipeline's) and the only thing wrong in the output is that exit 1.
 */
const SEARCH_LAST = /(?:^|[|;&]\s*|&&\s*)(?:grep|egrep|fgrep|rg|ag|ugrep)\b[^|;&]*$/;
export function isEmptySearch(output: string, command: string): boolean {
  if (!/Command exited with code 1\b/.test(output)) return false;
  const facts = failuresIn(output);
  return facts.length === 1 && SEARCH_LAST.test(command.trim());
}

/**
 * The sentence appended to a bash result that reports a failure, or null.
 * Short on purpose: it states what the output says and asks for nothing but
 * that the next step start from it. `command` is the bash command, when known.
 */
export function failureNote(output: string, command = ''): string | null {
  if (isEmptySearch(output, command)) {
    return (
      '[What this output says: the search found no match — exit code 1 is how grep says ' +
      '"not there". The search worked; what you looked for is not in what you searched.]'
    );
  }
  const facts = failuresIn(output);
  if (facts.length === 0) return null;
  return (
    `[What this output says: ${facts.join('; ')}. ` +
    'Whatever depended on that did not happen; start from this, not from what you expected.]'
  );
}

/*
 * A PATH ASKED FOR AGAIN GETS WHAT IS ACTUALLY THERE.
 *
 * MEASURED 2026-10-09 (the same FLIP run, after the note above was in): the
 * 27B grepped `operators/flip_bake.py` ten times. Each result said the file
 * did not exist, and the note said so in words, but nothing said what DID
 * exist, so the guess stayed the same. The folder's listing is the one thing
 * that ends that loop: it turns "not this" into "one of these".
 */

/** Every path an output reports missing ("X: No such file or directory"). */
export function missingPaths(output: string): string[] {
  const out: string[] = [];
  for (const m of output.matchAll(new RegExp(MISSING_PATH.source, 'gm'))) {
    const p = m[1];
    if (p !== undefined && !out.includes(p)) out.push(p);
  }
  return out;
}

/** The folder a command's relative paths resolve against: its last `cd`, else `fallback`. */
export function workingDirOf(command: string, fallback: string, home: string): string {
  let dir = fallback;
  for (const m of command.matchAll(
    /(?:^|&&|;|\(|\|\|)\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|)]+))/g,
  )) {
    const raw = m[1] ?? m[2] ?? m[3];
    if (raw === undefined) continue;
    const expanded = raw
      .replace(/\\ /g, ' ')
      .replace(/^~(?=\/|$)/, home)
      .replace(/\$\{?HOME\}?/g, home);
    dir = expanded.startsWith('/') ? expanded : `${dir.replace(/\/$/, '')}/${expanded}`;
  }
  return dir;
}

/** The sentence for a missing path asked for `times` times. `listing` null = the folder is missing too. */
export function missingAgainNote(
  path: string,
  times: number,
  folder: string,
  listing: readonly string[] | null,
): string {
  if (listing === null) {
    return `[You have asked for "${path}" ${times} times now. It does not exist, and neither does its folder "${folder}".]`;
  }
  const shown = listing.slice(0, 60);
  const more = listing.length > shown.length ? `, and ${listing.length - shown.length} more` : '';
  return (
    `[You have asked for "${path}" ${times} times now, and it does not exist. ` +
    `What "${folder}" actually holds: ${shown.join(', ')}${more}. Use one of these names.]`
  );
}

/**
 * A SERVER STARTED WITH `&` THAT STILL WRITES TO THIS CALL'S OUTPUT.
 *
 * SEEN 2026-10-19 (Nanbeige, "start a server"): about twenty tries — `&`,
 * `& disown`, `setsid` — before `nohup … > log 2>&1 &` stuck. pi's bash call
 * ends when its output closes; a job sent to the background with the call's
 * own stdout keeps that open, so the call runs to its timeout and is killed
 * with its whole process tree, the server included. Only a job whose output
 * goes elsewhere outlives the call. Returns the note, or null.
 */
export function backgroundJobNote(command: string): string | null {
  const jobs = command
    .split(/\n|;|&&|\|\|/)
    .map((part) => part.trim())
    .filter((part) => /(?:^|[^&>|])&\s*(?:disown\b.*)?$/.test(part) || /[^&>]&\s+\S/.test(part));
  const loose = jobs.find((job) => !/(?:^|\s)\d?>{1,2}\s*\S|&>\s*\S/.test(job.split('&')[0] ?? ''));
  if (loose === undefined) return null;
  return (
    'Note: a job sent to the background with `&` while its output still comes here keeps ' +
    'this call open, and when the call ends (or times out) it is stopped with everything it ' +
    'started — a server started this way is gone by your next call. Send its output to a ' +
    'file instead: `nohup python3 server.py > server.log 2>&1 &` keeps running, and ' +
    '`cat server.log` shows what it said.'
  );
}
