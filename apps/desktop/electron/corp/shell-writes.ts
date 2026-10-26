/**
 * FILES WRITTEN THROUGH `bash` — seen, instead of invisible.
 *
 * The telemetry counted a file as written only when the `write`/`edit` TOOLS were
 * called. Run 19's manager wrote the entire product with
 *
 *     cat > converter.py << 'EOF'
 *     …
 *     EOF
 *
 * — 28 of its 34 tool calls — and `summary.json` recorded `files: []` for every
 * agent while a 4.7KB `converter.py` sat on disk. The run looked like nobody had
 * built anything. Every question worth asking of a transcript ("who owns this
 * file?", "did the manager write code?", "did anything change since the last
 * submission?") was answered wrongly, and the one structural regression of the
 * night was nearly missed because of it.
 *
 * A heredoc and a shell redirect are how people actually write files in a
 * terminal; treating them as anything other than a file write is the tooling
 * being precious about its own abstractions. So the common shapes are parsed and
 * reported exactly as if the write tool had been called.
 *
 * Deliberately conservative: it reports what it is SURE about. A path built from
 * a shell variable, or a python heredoc that opens a computed filename, is left
 * alone rather than guessed at — a wrong path in the ledger is worse than a
 * missing one, because it accuses the wrong agent.
 */

/** One file a shell command writes to. */
export interface ShellWrite {
  /** The path exactly as the command names it (relative to the agent's cwd). */
  readonly path: string;
  /** `>>` and python `'a'` mode — the file is extended, not replaced. */
  readonly append: boolean;
  /**
   * The body, when the command CARRIES it — a heredoc's text.
   *
   * Without this the live canvas got a path and an empty string, and the tab
   * renders no artifact for empty content, so a file the agent had just written
   * opened BLANK. The user: "when we clicked on a file it just wrote to it looked
   * blank". Tool `write`/`edit` already carried their body; a heredoc is how
   * these agents actually write, and it carried nothing.
   */
  readonly body?: string;
}

/**
 * The text of a `<< 'EOF' ... EOF` heredoc feeding a redirect.
 *
 * Quoted (`<< 'EOF'`) and bare (`<< EOF`) both count; the terminator is matched
 * at the start of a line, which is what the shell itself requires. Returns
 * undefined when the command has no heredoc — a redirect from a pipeline has no
 * body we can know without running it.
 */
export function heredocBody(command: string): string | undefined {
  const start = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(command);
  const tag = start?.[2];
  if (tag === undefined) return undefined;
  const after = command.slice((start?.index ?? 0) + (start?.[0].length ?? 0));
  const nl = after.indexOf('\n');
  if (nl < 0) return undefined;
  const rest = after.slice(nl + 1);
  const end = new RegExp(`^\\s*${tag}\\s*$`, 'm').exec(rest);
  return end === null ? rest : rest.slice(0, end.index);
}

/** Strip one layer of quoting from a shell word. */
function unquote(word: string): string {
  const m = /^(['"])(.*)\1$/.exec(word);
  return m?.[2] ?? word;
}

/** Is this a path we are confident about? Rejects anything the shell would
 * expand — variables, globs, command substitution, `~` — because we cannot know
 * what those became. */
function isLiteralPath(p: string): boolean {
  if (p === '' || p.length > 400) return false;
  if (/[$`*?~]/.test(p)) return false;
  if (p === '/dev/null' || p.startsWith('/dev/')) return false;
  return true;
}

/**
 * The command with every heredoc's BODY removed — the lines between `<< TAG`
 * and the closing `TAG`. A body is data for the program it feeds, not shell:
 * MEASURED, corp run 6 of 2026-10-25, an auditor's `python3 - <<'EOF'` with
 * `if len(r) > 0` in it was refused as "writes to 0], 5, 1, which is the product".
 */
export function withoutHeredocBodies(command: string): string {
  let rest = command;
  let out = '';
  for (;;) {
    const start = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(rest);
    const tag = start?.[2];
    if (start === null || tag === undefined) return out + rest;
    const lineEnd = rest.indexOf('\n', start.index + start[0].length);
    if (lineEnd < 0) return out + rest;
    out += rest.slice(0, lineEnd + 1);
    const body = rest.slice(lineEnd + 1);
    const end = new RegExp(`^\\s*${tag}\\s*$`, 'm').exec(body);
    if (end === null) return out;
    rest = body.slice(end.index);
  }
}

/** `> path`, `>> path`, `1> path`, and `tee [-a] path…`, ignoring `2>` and `&>`
 * (those are diagnostics, not products). Heredoc bodies are not shell. */
function redirectWrites(full: string): ShellWrite[] {
  const command = withoutHeredocBodies(full);
  const out: ShellWrite[] = [];
  // A redirect not preceded by a digit other than 1, and not part of `>&`.
  const redirect = /(^|[^0-9&>])(1?>>?)\s*("[^"]+"|'[^']+'|[^\s;|&<>]+)/g;
  for (const m of command.matchAll(redirect)) {
    const op = m[2] ?? '';
    const path = unquote(m[3] ?? '');
    if (isLiteralPath(path)) {
      const body = heredocBody(full);
      out.push({ path, append: op.includes('>>'), ...(body !== undefined ? { body } : {}) });
    }
  }
  const tee = /\btee\s+(-a\s+)?("[^"]+"|'[^']+'|[^\s;|&<>]+)/g;
  for (const m of command.matchAll(tee)) {
    const path = unquote(m[2] ?? '');
    if (isLiteralPath(path)) out.push({ path, append: m[1] !== undefined });
  }
  return out;
}

/** `open('path', 'w')` inside a python heredoc — the user's other common shape:
 * `python3 << 'EOF'` that writes files from inside the script. */
function pythonWrites(command: string): ShellWrite[] {
  if (!/\bpython[0-9.]*\b/.test(command)) return [];
  const out: ShellWrite[] = [];
  const open = /\bopen\(\s*("[^"]+"|'[^']+')\s*,\s*("[^"]*"|'[^']*')/g;
  for (const m of command.matchAll(open)) {
    const path = unquote(m[1] ?? '');
    const mode = unquote(m[2] ?? '');
    if (!/[wax]/.test(mode)) continue; // read modes write nothing
    if (isLiteralPath(path)) out.push({ path, append: mode.includes('a') });
  }
  // `Path("x").write_text(...)` / `write_bytes` — the other idiom worth knowing.
  const pathlib = /\bPath\(\s*("[^"]+"|'[^']+')\s*\)\s*\.\s*write_(?:text|bytes)\b/g;
  for (const m of command.matchAll(pathlib)) {
    const path = unquote(m[1] ?? '');
    if (isLiteralPath(path)) out.push({ path, append: false });
  }
  return out;
}

/**
 * Every file this shell command writes, deduplicated, in first-seen order.
 * Never throws — a parser that explodes would take the whole activity stream
 * with it.
 */
export function shellWrites(command: string): ShellWrite[] {
  if (typeof command !== 'string' || command === '') return [];
  try {
    const seen = new Map<string, ShellWrite>();
    for (const w of [...redirectWrites(command), ...pythonWrites(command)]) {
      // A path written twice in one command is one write; a plain `>` anywhere
      // means the file was replaced, so truncation wins over append.
      const prior = seen.get(w.path);
      if (prior === undefined) seen.set(w.path, w);
      else if (!w.append && prior.append) seen.set(w.path, w);
    }
    return [...seen.values()];
  } catch {
    return [];
  }
}

/**
 * The folder a relative path at `index` in `command` resolves against: the
 * last `cd` before it, else `cwd`. A write gate that ignored the `cd` read
 * `cd .scratch && python3 … open('case_bom.csv','wb')` as writing the
 * project's own case_bom.csv — MEASURED, corp run 7 of 2026-10-25: the tester
 * was refused eleven times for writing into the very corner the refusal told
 * it to use. Only the cds BEFORE the write count, so `echo > a.txt && cd x`
 * still writes a.txt where it started. Pure.
 */
export function cdDirBefore(command: string, index: number, cwd: string, home: string): string {
  let dir = cwd;
  for (const m of command
    .slice(0, Math.max(0, index))
    .matchAll(/(?:^|&&|;|\(|\|\||\n)\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|)]+))/g)) {
    const raw = m[1] ?? m[2] ?? m[3];
    if (raw === undefined) continue;
    const expanded = raw.replace(/^~(?=\/|$)/, home).replace(/\$\{?HOME\}?/g, home);
    dir = expanded.startsWith('/') ? expanded : `${dir.replace(/\/$/, '')}/${expanded}`;
  }
  return dir;
}
