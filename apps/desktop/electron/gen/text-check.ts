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
export function missingWords(
  wanted: readonly string[],
  lines: readonly (readonly string[])[],
): string[] {
  const words = lines.flatMap((l) => l.map(normalise).filter((w) => w !== ''));
  return wanted.filter((phrase) => {
    const target = normalise(phrase);
    for (let i = 0; i < words.length; i++) {
      let run = '';
      for (let j = i; j < words.length && run.length < target.length; j++) {
        run += words[j];
        if (run === target) return false;
      }
    }
    return true;
  });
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
 * read pictures here — the first draw stands, unchecked.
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
    args.onRedraw?.(attempt, readingSummary(lines));
    outputs = await args.redraw(attempt);
  }
  return outputs;
}
