/**
 * WORDS IN THE PICTURE, CHECKED. When a prompt asks for words — "a neon sign
 * that reads "BOBBLE"" — the picture is read back with macOS's own text
 * recognition (Apple Vision through the pi-mac helper: in-process, no model)
 * and drawn again with a new seed when the words are wrong. The user
 * (2026-11-27): a new seed beat an edit (the default's edit turned the sign
 * green and did not add the word), and a fix loop only pays when the fast model
 * is at least ~2x faster, because the check and the retry cost time.
 *
 * Pure: what a prompt wants, and whether a reading has it. The reading and the
 * redraw live in gen-manager's handleGenerate.
 */

/** Redraws after the first picture, at most (the user's cap). */
export const TEXT_CHECK_RETRIES = 2;

/**
 * The models the check redraws for: where a redraw is cheap enough to pay.
 * MEASURED 2026-11-28, 13 quoted-word prompts, 1024², M5 Pro:
 * - Qwen-Image 2.1 Turbo (8 steps): ~38–41 s a draw; with the check, 13 of 13
 *   right by eye, a mean of 44 s per prompt including redraws.
 * - Qwen-Image 2.1 (24 steps): ~112 s a draw; its stylised lettering (curved
 *   type, serifs) fooled the reader on 3 of 13 RIGHT pictures (BREW read
 *   PREW, QUIET read OUTET) — each false alarm two needless 112 s redraws.
 * The user's rule: a fix loop pays only on a model at least ~2x faster.
 */
export const TEXT_CHECK_MODELS: ReadonlySet<string> = new Set(['qwen-image-2.1-turbo']);

/** A seed far from the first, so a redraw is a different picture, not a neighbour. */
export function retrySeed(base: number, attempt: number): number {
  return (base + attempt * 7_919_311) % 1_000_000_000;
}

/**
 * The words a prompt asks to SEE: every double-quoted phrase ("…", “…”).
 * Single quotes are left alone — they are apostrophes far more often than
 * quotations ("the user's sign").
 */
export function quotedWords(prompt: string): string[] {
  const out: string[] = [];
  for (const m of prompt.matchAll(/"([^"\n]{1,80})"|“([^”\n]{1,80})”/g)) {
    const phrase = (m[1] ?? m[2] ?? '').trim();
    if (normalise(phrase) !== '' && !out.includes(phrase)) out.push(phrase);
  }
  return out;
}

/** Letters and digits only, upper case: what a painted word is judged by. */
export function normalise(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * The wanted phrases the reading does not have. A phrase counts as present
 * when some run of CONSECUTIVE recognised words spells it exactly (spaces and
 * punctuation aside): "VISIT KYOTO" matches the words VISIT, KYOTO or the one
 * word VISITKYOTO, and "BOBBLE" does not match "BOBBBLE" or "BOBBLES" — a
 * substring test would pass both, and the second is a wrong sign.
 *
 * `lines` is the recognised text as lines of words, in reading order.
 */
/**
 * Letters a painted font does not tell apart, made one: O and 0, I and 1.
 * MEASURED 2026-11-28: Vision read a cake's correct "30TH" as "3OTH" — a
 * false alarm and a needless redraw. Applied to both sides, so a real
 * misspelling still differs.
 */
export function fold(s: string): string {
  return s.replace(/O/g, '0').replace(/I/g, '1');
}

export function missingWords(
  wanted: readonly string[],
  lines: readonly (readonly string[])[],
): string[] {
  const words = lines.flatMap((l) => l.map((w) => fold(normalise(w))).filter((w) => w !== ''));
  return wanted.filter((phrase) => {
    const target = fold(normalise(phrase));
    for (let i = 0; i < words.length; i++) {
      let run = '';
      for (let j = i; j < words.length && run.length < target.length; j++) {
        run += words[j];
        if (run === target) return false;
      }
    }
    // OUT OF READING ORDER. A title set over several lines comes back in the
    // order the recogniser found the lines, not the order they read ("QUIET",
    // "THE", "FOREST" for a cover whose small THE sits above QUIET — MEASURED
    // 2026-11-28). Every word of the phrase painted exactly, each matched to a
    // word of its own, is the same answer; a misspelt word still fails.
    const parts = phrase
      .split(/\s+/)
      .map((w) => fold(normalise(w)))
      .filter((w) => w !== '');
    if (parts.length > 1) {
      const pool = [...words];
      const all = parts.every((part) => {
        const at = pool.indexOf(part);
        if (at < 0) return false;
        pool.splice(at, 1);
        return true;
      });
      if (all) return false;
    }
    return true;
  });
}

/** Edits (insert, delete, substitute) between two short words. */
function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const here = row[j] ?? 0;
      row[j] = Math.min(here + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = here;
    }
  }
  return row[b.length] ?? 0;
}

/**
 * A reading that cannot judge the picture: the prompt asks for plain Latin
 * text, a wanted word is missing, the recogniser answered with letters of
 * another script, and no Latin word it read comes close to the missing one.
 * MEASURED 2026-11-28: a cake's "HAPPY 30TH" with a raised TH read as
 * Cyrillic "ЗОм", "З0ш", "ЗОТH" in pictures that were all right, with English
 * forced or not and at 0.5x or 2x — two needless redraws each time.
 *
 * The near-miss test is what keeps a real misspelling a misspelling: a cover
 * that really said "THE QUIET FOREAST" read as FOREAST plus a garbled
 * Cyrillic token elsewhere, and an earlier version of this rule kept it.
 */
export function unreadable(
  wanted: readonly string[],
  lines: readonly (readonly string[])[],
): boolean {
  if (!wanted.every((w) => /^[\x20-\x7e]*$/.test(w))) return false;
  const read = lines.flat();
  const foreign = (w: string) => /[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(w);
  if (!read.some(foreign)) return false;
  const latin = read
    .filter((w) => !foreign(w))
    .map((w) => fold(normalise(w)))
    .filter((w) => w !== '');
  for (const phrase of missingWords(wanted, lines)) {
    for (const part of phrase.split(/\s+/).map((w) => fold(normalise(w)))) {
      if (part === '' || latin.includes(part)) continue;
      const near = Math.max(1, Math.floor(part.length / 4));
      if (latin.some((w) => editDistance(w, part) <= near)) return false;
    }
  }
  return true;
}

/** What a reading said, for the line the user sees ("the sign reads “BOBBBLE”"). */
export function readingSummary(lines: readonly (readonly string[])[], max = 40): string {
  const text = lines
    .map((l) => l.join(' '))
    .join(' · ')
    .trim();
  if (text === '') return 'no readable words';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Read the picture; while the words are wrong, redraw (at most `retries`
 * times) and read again. Resolves with the outputs to keep: the first that
 * reads right, else the last drawn. `read` resolving null means nothing can
 * read pictures here — the first draw stands, unchecked; so does a picture
 * whose reading is `unreadable`.
 */
export async function checkAndRedraw<O extends { readonly outputPath: string }>(args: {
  readonly wanted: readonly string[];
  readonly first: readonly O[];
  readonly read: (imagePath: string) => Promise<readonly (readonly string[])[] | null>;
  readonly redraw: (attempt: number) => Promise<readonly O[]>;
  readonly onRedraw?: (attempt: number, reading: string) => void;
  readonly stopped?: () => boolean;
  readonly retries?: number;
}): Promise<readonly O[]> {
  const retries = args.retries ?? TEXT_CHECK_RETRIES;
  let outputs = args.first;
  if (args.wanted.length === 0) return outputs;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const shown = outputs[0];
    if (shown === undefined || args.stopped?.() === true) break;
    const lines = await args.read(shown.outputPath).catch(() => null);
    if (lines === null || missingWords(args.wanted, lines).length === 0) break;
    if (unreadable(args.wanted, lines)) break;
    args.onRedraw?.(attempt, readingSummary(lines));
    outputs = await args.redraw(attempt);
  }
  return outputs;
}
