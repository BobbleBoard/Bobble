/**
 * WHERE A HEALTH ANSWER'S FACTS COME FROM: A LIBRARY ON THIS MAC.
 *
 * The user (2026-10-27): "strive to be factually correct and ground in citable
 * reliable research at all times". A small model's memory cannot do that: MEASURED
 * 2026-10-31, MedGemma 1.5 4B alone gave 600 mg as a single ibuprofen dose, where
 * the OTC label says 200 to 400. And (2026-10-31): "nothing should be sent, linking
 * nih and fda resources or citing them is totally fine". So nothing is looked up
 * over a network: MedlinePlus's topics and FDA's drug labels ship with the app
 * (tools/health-library/build.py), this searches them, and the citations link to
 * the public pages. Pure.
 */

export interface HealthSource {
  readonly title: string;
  readonly url: string;
  /** Who publishes it, as the reply names it. */
  readonly publisher: string;
  readonly text: string;
}

/** One entry of the library file. */
export interface LibraryDoc {
  readonly k: 'topic' | 'label';
  readonly t: string;
  /** Other names: "also called", or brand names. */
  readonly a?: readonly string[];
  /** A drug label's generic name. */
  readonly n?: string;
  readonly u: string;
  readonly x: string;
}

const PUBLISHER = { topic: 'MedlinePlus (NIH)', label: 'US FDA label' } as const;

/** A label scoring this names the drug outright. */
const NAMED = 40;

const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9][a-z0-9-]+/g) ?? [];

/** Words that say nothing about which page it is. */
const NOISE = new Set(
  'the and for with what when how much many does can could should would are you your take adult adults people person day daily common from about have has not this that dose dosage maximum side effects effect symptoms treatment'.split(
    ' ',
  ),
);

/**
 * The best pages for these terms: a name matched outranks words in a body. A drug
 * named in the terms brings its labels; a topic must match its own name or carry
 * the terms many times, so a passing mention is not a source.
 */
export function searchHealthLibrary(
  docs: readonly LibraryDoc[],
  terms: readonly string[],
  limit = 3,
): HealthSource[] {
  const wanted = [...new Set(terms.flatMap(words))].filter((w) => !NOISE.has(w));
  if (wanted.length === 0) return [];
  const phrases = terms.map((t) => t.toLowerCase().trim()).filter((t) => t !== '');
  const scored: { doc: LibraryDoc; score: number }[] = [];
  for (const doc of docs) {
    const names = [doc.t, doc.n ?? '', ...(doc.a ?? [])].map((n) => n.toLowerCase());
    let score = 0;
    for (const phrase of phrases) {
      if (doc.n === phrase || (doc.n !== undefined && wanted.includes(doc.n))) score += NAMED;
      else if (names.some((n) => n === phrase)) score += NAMED - 10;
    }
    const nameWords = new Set(names.flatMap(words));
    const body = doc.x.toLowerCase();
    for (const w of wanted) {
      if (nameWords.has(w)) score += 10;
      // The body counts for what it says often, and only up to a point.
      let hits = 0;
      for (let at = body.indexOf(w); at !== -1 && hits < 4; at = body.indexOf(w, at + w.length)) {
        hits += 1;
      }
      if (hits >= 2) score += hits;
    }
    // A drug label only when that drug is named: a word in its small print is no reason.
    if (score >= 10 && (doc.k === 'topic' || score >= NAMED - 10)) scored.push({ doc, score });
  }
  scored.sort((a, b) => b.score - a.score || a.doc.t.length - b.doc.t.length);
  /* Far behind the best is off the subject. MEASURED 2026-10-31, a toddler's fever:
     the page on fever, then Valley fever and dengue, which the answer then described. */
  const best = scored[0]?.score ?? 0;
  while ((scored.at(-1)?.score ?? best) < best / 2) scored.pop();
  /*
   * A drug named outright: its over-the-counter label first, then its prescription
   * one, then the best plain page. MEASURED 2026-10-31: the sort alone gave two
   * prescription labels, and a reply saying "up to 3200 mg" where the shelf's limit
   * is 1200.
   */
  const named = scored.find(({ doc, score }) => doc.k === 'label' && score >= NAMED)?.doc.n;
  if (named !== undefined) {
    const ofDrug = scored.filter(({ doc }) => doc.n === named);
    const otc = (d: LibraryDoc): number => (d.t.includes('over-the-counter') ? 0 : 1);
    ofDrug.sort((a, b) => otc(a.doc) - otc(b.doc));
    const rest = scored.filter(({ doc }) => doc.n !== named);
    const topic = rest.filter(({ doc }) => doc.k === 'topic').slice(0, 1);
    scored.splice(0, scored.length, ...ofDrug.slice(0, 2), ...topic, ...rest);
  }
  return scored.slice(0, limit).map(({ doc }) => ({
    title: doc.t,
    url: doc.u,
    publisher: PUBLISHER[doc.k],
    text: doc.x,
  }));
}
