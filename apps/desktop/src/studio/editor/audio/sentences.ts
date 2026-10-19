/**
 * WHERE EACH SENTENCE IS IN A READING — so its words can sit under its stretch
 * of the waveform, and a pin can pick it out to be read again.
 *
 * The speech engines here read a whole text in one run and hand back one file;
 * they do not say where each sentence starts. Word-level timing would need an
 * aligner, which this design does not ask for. Sentences are easier: a voice
 * pauses between them. So the reading's loudness is measured every 10 ms, the
 * pauses are found, and the sentences are laid on the pauses that best match
 * where each one should end by its share of the letters. With fewer pauses
 * than boundaries, the rest fall where their letters say.
 *
 * Once a sentence has been read again, its place is exact (the splice knows
 * the lengths) and is carried with the take from then on.
 */

/** A sentence's text and where it is in the take, in seconds (its voiced part). */
export interface Line {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'st',
  'prof',
  'sr',
  'jr',
  'vs',
  'etc',
  'e.g',
  'i.e',
  'no',
  'mt',
]);

/**
 * The text as sentences, in order, each with its closing punctuation. A line
 * break ends a sentence too. "Dr." and its kind do not.
 */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n+/)) {
    let buf = '';
    const parts = para.split(/(?<=[.!?…]["'”’)\]]*)\s+/);
    for (const part of parts) {
      buf = buf === '' ? part : `${buf} ${part}`;
      const last = /([A-Za-z.]+)\.["'”’)\]]*$/.exec(part)?.[1] ?? '';
      // An initial ("J. Smith") is not an end; "…and so do I." is.
      if (ABBREVIATIONS.has(last.toLowerCase()) || /^[A-HJ-Z]$/.test(last)) continue;
      if (buf.trim() !== '') out.push(buf.trim());
      buf = '';
    }
    if (buf.trim() !== '') out.push(buf.trim());
  }
  return out;
}

interface Gap {
  readonly start: number;
  readonly end: number;
}

/**
 * The pauses in a reading: stretches of at least `minGap` seconds below a
 * threshold set from the reading itself (a fraction of its loudness, never
 * under its own noise floor). Silence before the first word and after the last
 * is not a pause between sentences, so it is left out — and reported as the
 * voiced span.
 */
export function pausesOf(
  env: ArrayLike<number>,
  frameSec: number,
  minGap = 0.14,
): { readonly gaps: readonly Gap[]; readonly voiced: Gap | null } {
  const n = env.length;
  if (n === 0) return { gaps: [], voiced: null };
  const values = Array.from(env);
  const loud = Math.max(...values);
  if (!(loud > 0)) return { gaps: [], voiced: null };
  const sorted = [...values].sort((a, b) => a - b);
  const floor = sorted[Math.floor(n * 0.1)] ?? 0;
  /* The noise floor counts only when there is silence to measure: a take with
     barely a pause in it must not lift the bar over its own quiet words. */
  const threshold = Math.max(loud * 0.06, Math.min(floor * 2.5, loud * 0.2), 1e-4);
  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i++) {
    if ((values[i] ?? 0) >= threshold) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return { gaps: [], voiced: null };
  const gaps: Gap[] = [];
  let runStart = -1;
  for (let i = first; i <= last + 1; i++) {
    const quiet = i <= last && (values[i] ?? 0) < threshold;
    if (quiet && runStart < 0) runStart = i;
    if (!quiet && runStart >= 0) {
      if ((i - runStart) * frameSec >= minGap) {
        gaps.push({ start: runStart * frameSec, end: i * frameSec });
      }
      runStart = -1;
    }
  }
  return { gaps, voiced: { start: first * frameSec, end: (last + 1) * frameSec } };
}

/**
 * Lay `sentences` on a reading measured as `env` (loudness every `frameSec`).
 *
 * Each boundary between two sentences should fall where the letters before it
 * say (their share of all the letters, across the voiced span). Of the pauses
 * found, the set that keeps the order and lands nearest those places wins —
 * a longer pause winning a near tie, since the pause between sentences is
 * longer than the one between words. A dynamic programme, so it is the best
 * set, not a greedy one.
 */
export function placeSentences(
  env: ArrayLike<number>,
  frameSec: number,
  sentences: readonly string[],
): Line[] {
  const n = sentences.length;
  if (n === 0) return [];
  const { gaps, voiced } = pausesOf(env, frameSec);
  const v0 = voiced?.start ?? 0;
  const v1 = voiced?.end ?? env.length * frameSec;
  if (n === 1) return [{ text: sentences[0] ?? '', start: v0, end: v1 }];

  const weights = sentences.map((s) => Math.max(1, s.replace(/\s+/g, ' ').length));
  const total = weights.reduce((a, b) => a + b, 0);
  const targets: number[] = [];
  let acc = 0;
  for (let k = 0; k < n - 1; k++) {
    acc += weights[k] ?? 0;
    targets.push(v0 + ((v1 - v0) * acc) / total);
  }

  const span = Math.max(1e-6, v1 - v0);
  const longest = Math.max(1e-6, ...gaps.map((g) => g.end - g.start));
  const m = gaps.length;
  const need = n - 1;
  const cut: (Gap | null)[] = new Array(need).fill(null);

  if (m > 0) {
    /* cost of using gap j for boundary k: distance from its target, a little
       credit for being a long pause. */
    const cost = (k: number, j: number): number => {
      const g = gaps[j] as Gap;
      const mid = (g.start + g.end) / 2;
      return Math.abs(mid - (targets[k] ?? 0)) / span - 0.08 * ((g.end - g.start) / longest);
    };
    if (m >= need) {
      // best[k][j]: boundaries 0..k placed, boundary k on gap j.
      const best: number[][] = [];
      const from: number[][] = [];
      for (let k = 0; k < need; k++) {
        best.push(new Array(m).fill(Number.POSITIVE_INFINITY));
        from.push(new Array(m).fill(-1));
        for (let j = k; j <= m - (need - k); j++) {
          if (k === 0) {
            (best[0] as number[])[j] = cost(0, j);
            continue;
          }
          let bestPrev = Number.POSITIVE_INFINITY;
          let arg = -1;
          for (let i = k - 1; i < j; i++) {
            const c = (best[k - 1] as number[])[i] ?? Number.POSITIVE_INFINITY;
            if (c < bestPrev) {
              bestPrev = c;
              arg = i;
            }
          }
          (best[k] as number[])[j] = bestPrev + cost(k, j);
          (from[k] as number[])[j] = arg;
        }
      }
      let j = -1;
      let low = Number.POSITIVE_INFINITY;
      const lastRow = best[need - 1] as number[];
      for (let x = 0; x < m; x++) {
        if ((lastRow[x] ?? Number.POSITIVE_INFINITY) < low) {
          low = lastRow[x] ?? Number.POSITIVE_INFINITY;
          j = x;
        }
      }
      for (let k = need - 1; k >= 0 && j >= 0; k--) {
        cut[k] = gaps[j] ?? null;
        j = (from[k] as number[])[j] ?? -1;
      }
    } else {
      /* Fewer pauses than boundaries: each pause goes to the boundary it is
         nearest, in order; the others fall on their letters. */
      let k0 = 0;
      for (const g of gaps) {
        const mid = (g.start + g.end) / 2;
        let bestK = -1;
        let bestD = Number.POSITIVE_INFINITY;
        for (let k = k0; k < need; k++) {
          const d = Math.abs(mid - (targets[k] ?? 0));
          if (d < bestD) {
            bestD = d;
            bestK = k;
          }
        }
        if (bestK >= 0 && cut[bestK] === null) {
          cut[bestK] = g;
          k0 = bestK + 1;
        }
      }
    }
  }

  const lines: Line[] = [];
  let start = v0;
  for (let k = 0; k < n; k++) {
    const g = k < need ? cut[k] : null;
    const end = k === n - 1 ? v1 : g !== null && g !== undefined ? g.start : (targets[k] ?? v1);
    lines.push({ text: sentences[k] ?? '', start, end: Math.max(start, end) });
    start = k < need ? (g !== null && g !== undefined ? g.end : (targets[k] ?? v1)) : v1;
  }
  return lines;
}

/** The sentence under time `t`: the one it is in, else the nearest. -1 with none. */
export function lineAt(lines: readonly Line[], t: number): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  lines.forEach((l, i) => {
    const d = t < l.start ? l.start - t : t > l.end ? t - l.end : 0;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/**
 * The lines after sentence `index` was read again: its new reading lasts
 * `newLength` seconds and starts where the old one did; everything after
 * moves by the difference. The text is the new words.
 */
export function respliceLines(
  lines: readonly Line[],
  index: number,
  text: string,
  newLength: number,
): Line[] {
  const old = lines[index];
  if (old === undefined) return [...lines];
  const delta = newLength - (old.end - old.start);
  return lines.map((l, i) =>
    i < index
      ? l
      : i === index
        ? { text, start: l.start, end: l.start + newLength }
        : { text: l.text, start: l.start + delta, end: l.end + delta },
  );
}

/** One stretch of an old sound and where it lands in the new one. */
export interface Segment {
  readonly from: number;
  readonly to: number;
  /** Where `from` lands in the new sound. */
  readonly at: number;
}

/**
 * The lines after a sound was rebuilt from `segments` (a trim, a removed clip,
 * clips moved, a pause put in): a line moves with the segment it lies in, and
 * a line cut through by a segment's edge keeps only its part inside. A line
 * left with nothing is gone, words and all.
 */
export function remapLines(lines: readonly Line[], segments: readonly Segment[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    let best: Line | null = null;
    for (const s of segments) {
      const a = Math.max(l.start, s.from);
      const b = Math.min(l.end, s.to);
      if (b - a <= 0.02) continue;
      const moved = { text: l.text, start: s.at + (a - s.from), end: s.at + (b - s.from) };
      if (best === null || moved.end - moved.start > best.end - best.start) best = moved;
    }
    if (best !== null) out.push(best);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * The lines after `delta` seconds of silence went in at `t` (a pause): a line
 * running through `t` keeps its words and grows by the pause; the lines after
 * it move.
 */
export function growLinesAt(lines: readonly Line[], t: number, delta: number): Line[] {
  return lines.map((l) =>
    l.start >= t
      ? { text: l.text, start: l.start + delta, end: l.end + delta }
      : l.end > t
        ? { text: l.text, start: l.start, end: l.end + delta }
        : l,
  );
}
