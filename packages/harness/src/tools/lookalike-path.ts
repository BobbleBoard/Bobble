/**
 * A PATH THAT MISSES BY A SPACE YOU CANNOT SEE.
 *
 * MEASURED 2026-11-13, the user's resize test: macOS names a screenshot
 * "Screenshot 2026-11-12 at 9.41.03 PM.png" with a NARROW NO-BREAK SPACE (U+202F)
 * before "PM". The user typed the path with a plain space, the model copied it, and
 * every read, `ls` and PIL call answered "No such file or directory" for a file that
 * was right there. Nothing on the page could tell the model why: the two names look
 * the same in every font.
 *
 * So a path that does not exist, whose every segment matches a real entry once the
 * odd spaces are read as plain ones, is that entry. Only spaces are folded (and
 * Unicode normalization, NFC vs NFD, which macOS file names also differ by), and only
 * when exactly one entry matches, so this never picks between two real files.
 */
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';

/** Spaces that look like a space: no-break, narrow no-break, thin, figure, the en/em family. */
const ODD_CLASS = '[\\u00A0\\u2000-\\u200A\\u202F\\u205F\\u3000]';
const ODD_SPACES = new RegExp(ODD_CLASS, 'g');
const ODD_SPACE = new RegExp(ODD_CLASS);

/** A name as a person reads it: odd spaces as plain ones, composed characters. */
export function foldName(name: string): string {
  return name.normalize('NFC').replace(ODD_SPACES, ' ');
}

export interface PathFs {
  exists(p: string): boolean;
  list(dir: string): readonly string[] | null;
}

const NODE_FS: PathFs = {
  exists: (p) => existsSync(p),
  list: (dir) => {
    try {
      return readdirSync(dir);
    } catch {
      return null;
    }
  },
};

/**
 * The real path `abs` means, when it does not exist as written but does once odd
 * spaces are folded; null when it exists, or nothing (or more than one thing) matches.
 * `abs` must be absolute.
 */
export function lookalikePath(abs: string, fs: PathFs = NODE_FS): string | null {
  if (!isAbsolute(abs) || fs.exists(abs)) return null;
  const parts = abs.split(sep).filter((s) => s !== '');
  let at: string = sep;
  let changed = false;
  for (const part of parts) {
    const direct = join(at, part);
    if (fs.exists(direct)) {
      at = direct;
      continue;
    }
    const want = foldName(part);
    const entries = fs.list(at);
    if (entries === null) return null;
    const hits = entries.filter((e) => foldName(e) === want);
    if (hits.length !== 1) return null;
    at = join(at, hits[0] as string);
    changed = true;
  }
  return changed && fs.exists(at) ? at : null;
}

/** `~/…` and relative paths made absolute, the way the file tools read them. */
export function absoluteOf(p: string, cwd: string, home: string = homedir()): string {
  if (p === '~') return home;
  if (p.startsWith('~/')) return join(home, p.slice(2));
  return isAbsolute(p) ? p : join(cwd, p);
}

/**
 * A bash command with its quoted paths that miss by a space made real. Only a path in
 * quotes is touched (an unquoted one with a space was already two words to the
 * shell), and only one that does not exist and has exactly one lookalike.
 */
export function fixCommandPaths(
  command: string,
  home: string = homedir(),
  fs: PathFs = NODE_FS,
  cwd?: string,
): { command: string; fixed: { from: string; to: string }[] } {
  const fixed: { from: string; to: string }[] = [];
  /* A NAME RELATIVE TO WHERE THE COMMAND IS. MEASURED 2026-11-14, Spark 4B on the resize
     test: `cd "…/Shots" && convert "Screenshot … PM.png" …` — the name, quoted, relative
     to the `cd` before it. A leading `cd` sets the folder; else the call's own. */
  const cdMatch = /^\s*cd\s+(?:"([^"]+)"|'([^']+)'|((?:\\ |[^\s;&|])+))\s*(?:&&|;)/.exec(command);
  const cdTarget =
    cdMatch === null ? undefined : (cdMatch[1] ?? cdMatch[2] ?? cdMatch[3]?.replace(/\\ /g, ' '));
  const base =
    cdTarget !== undefined
      ? (lookalikePath(absoluteOf(cdTarget, cwd ?? sep, home), fs) ??
        absoluteOf(cdTarget, cwd ?? sep, home))
      : cwd;
  const out = command.replace(/(['"])([^'"\n]*?)\1/g, (whole, q: string, p: string) => {
    if (!/\s/.test(p) && !ODD_SPACE.test(p)) return whole;
    const absolute = p.startsWith('/') || p.startsWith('~/');
    if (!absolute && (base === undefined || p.includes('\n'))) return whole;
    const abs = absolute ? absoluteOf(p, sep, home) : join(base as string, p);
    const real = lookalikePath(abs, fs);
    if (real === null) return whole;
    if (!absolute) {
      const rel = relative(base as string, real);
      fixed.push({ from: p, to: rel });
      return `${q}${rel}${q}`;
    }
    // Keep the spelling the model used for the home folder.
    const to =
      p.startsWith('~/') && real.startsWith(`${home}${sep}`)
        ? `~/${real.slice(home.length + 1)}`
        : real;
    fixed.push({ from: p, to });
    return `${q}${to}${q}`;
  });
  /* And a path with its spaces escaped (`~/Screenshots/Screenshot\ 2026…\ PM.png`), the
     other way models write one. Only a word with an escaped space is looked at. */
  const out2 = out.replace(
    /(^|[\s=(])((?:\/|~\/)(?:\\ |[^\s'"\\;|&<>()])+)/g,
    (whole, lead: string, word: string) => {
      if (!word.includes('\\ ')) return whole;
      const p = word.replace(/\\ /g, ' ');
      const real = lookalikePath(absoluteOf(p, sep, home), fs);
      if (real === null) return whole;
      const shown =
        p.startsWith('~/') && real.startsWith(`${home}${sep}`)
          ? `~/${real.slice(home.length + 1)}`
          : real;
      fixed.push({ from: p, to: shown });
      return `${lead}${shown.replace(/ /g, '\\ ')}`;
    },
  );
  return { command: out2, fixed };
}

/** What to tell the model after its path was corrected, so it uses the real name next time. */
export function lookalikeNote(from: string, to: string): string {
  const odd = [...to].filter((c) => ODD_SPACE.test(c));
  const named =
    odd.length > 0
      ? `U+${(odd[0] as string).codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0')}`
      : 'a different character';
  return (
    `[The path "${from}" does not exist as typed: the real file's name has ${named} where you ` +
    `wrote a plain space (macOS writes screenshot names that way, before AM/PM). This call ` +
    `used the real file, and a later call that spells it the same way is corrected too.]`
  );
}
