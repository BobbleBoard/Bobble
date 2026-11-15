/**
 * THE READING LAYER: a long document comes back as its outline and the passages
 * that match the request, with the whole text one `read` away.
 *
 * The user (2026-11-15), on SparseRead (Liu et al., "Read Less, Solve More:
 * Token-Efficient Sparse Reading for AI Agents", arXiv 2608.22237, MIT): "a good
 * idea for things like web search/fetch page reading, generally reading big
 * things, just a good context managing layer."
 *
 * WHAT WAS THERE. pi's `read` hands back up to 2,000 lines or 50 KB in one go
 * (~12.5K tokens), and `web_fetch` up to 40,000 characters (~10K). On a 16K
 * window one of those is most of the chat, a long prefill, and it stays for
 * every later turn. Past those caps the rest of the document is simply not seen:
 * a fact on line 2,400 or in the page's last third does not exist for the model.
 *
 * WHAT THIS DOES (SparseRead's shape, written for a small local model):
 *  - a GATE: only a result bigger than this chat's reading budget is changed
 *    (the budget is a share of the window, smaller as the window fills);
 *  - a PREVIEW: the document's size and its outline (headings with line numbers);
 *  - EVIDENCE: the passages that best match the request, VERBATIM and whole-line
 *    (so an edit can copy them), each under its line range and heading — scored
 *    over the WHOLE document, not the first 50 KB;
 *  - a RAW FALLBACK that is the tool the model already has: the full text sits in
 *    a file, and `read` with an offset and a limit (or grep) gets any part.
 * It adds no tool. SparseRead's own Pi extension adds six and refuses a plain
 * read until the model calls one of them; a 4B follows a tool's result, not a
 * protocol (see `moment-of-action` in the harness notes), so the result IS the
 * protocol here. Nothing leaves the Mac: this is string work on text already read.
 *
 * Pure: no fs, no clock. The caller reads files, writes the saved copy and knows
 * the window; everything here is unit-tested.
 */

/** A run of whole lines: 1-based, inclusive. */
export interface Unit {
  readonly start: number;
  readonly end: number;
  /** The nearest heading above (or at) the unit, as written; '' when none. */
  readonly heading: string;
  readonly text: string;
}

export interface Heading {
  readonly line: number;
  readonly level: number;
  readonly text: string;
}

export interface Segmented {
  readonly lineCount: number;
  readonly units: readonly Unit[];
  readonly headings: readonly Heading[];
}

/** ~chars per token, as tool-output-truncate.ts counts (conservative). */
export const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** A unit's soft cap: a paragraph longer than this splits at a line break. */
const UNIT_CHARS = 1200;
/** One line longer than this is clipped in a passage (minified text, a data dump). */
const LINE_CLIP = 2000;

// ---------------------------------------------------------------- the budget

/**
 * The most one reading may take, in tokens: a tenth of the window, between 1,200
 * and 4,000 — and never more than a quarter of what is still free. 16K → 1,638;
 * 32K → 3,277; 128K → 4,000.
 */
export function readingBudget(windowTokens: number, usedTokens = 0): number {
  const window = Number.isFinite(windowTokens) && windowTokens > 0 ? windowTokens : 32_768;
  const share = Math.min(4000, Math.max(1200, Math.round(window * 0.1)));
  const free = Math.max(0, window - Math.max(0, usedTokens));
  return Math.max(800, Math.min(share, Math.round(free * 0.25)));
}

/** True when the text is worth replacing: clearly bigger than the budget. */
export function overBudget(text: string, budget: number): boolean {
  return estimateTokens(text) > budget * 1.25;
}

// ------------------------------------------------------------- what to touch

/**
 * Code and configuration stay native: the model edits them, and an edit needs
 * the file as it is. HTML is here too — in a workspace it is a page being built.
 */
const CODE_EXTS = new Set(
  (
    'ts tsx js jsx mjs cjs py pyi rb go rs java kt kts swift c h cc cpp cxx hpp hh m mm cs php ' +
    'sh bash zsh fish ps1 bat css scss sass less html htm vue svelte astro json jsonc json5 yaml ' +
    'yml toml ini cfg conf env xml plist sql gd gdshader glsl hlsl wgsl metal lua r jl dart scala ' +
    'ex exs erl hs ml clj el vim nix tf proto graphql gql ipynb lock gradle cmake mk make dockerfile'
  ).split(' '),
);

/** Documents: prose, notes, logs, subtitles, tables. */
const DOC_EXTS = new Set(
  'md markdown mdx txt text rst adoc asciidoc org tex log out srt vtt csv tsv'.split(' '),
);

export function extensionOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return base.toLowerCase() === 'dockerfile' || base === 'Makefile' ? 'make' : '';
  return base.slice(dot + 1).toLowerCase();
}

/**
 * Whether a file read goes through the layer. Code and config never; known
 * documents always; anything else only when it reads as prose (long lines, few
 * braces and semicolons), so a stray script with no extension stays native.
 */
export function isDocumentPath(path: string, sample: string): boolean {
  const ext = extensionOf(path);
  if (CODE_EXTS.has(ext)) return false;
  if (DOC_EXTS.has(ext)) return true;
  return looksLikeProse(sample);
}

export function looksLikeProse(text: string): boolean {
  const head = text.slice(0, 20_000);
  const lines = head.split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 5) return false;
  const code = (head.match(/[{};]|=>|\b(function|const|import|def|return)\b/g) ?? []).length;
  const words = (head.match(/[A-Za-z]{2,}/g) ?? []).length;
  return words > 0 && code / words < 0.04;
}

export function isTablePath(path: string): boolean {
  const ext = extensionOf(path);
  return ext === 'csv' || ext === 'tsv';
}

// --------------------------------------------------------------- segmenting

function headingOf(line: string, next: string | undefined): Heading | null {
  const t = line.trim();
  const atx = /^(#{1,6})\s+(\S.*?)\s*#*\s*$/.exec(t);
  if (atx) return { line: 0, level: atx[1]?.length ?? 1, text: t };
  if (t !== '' && next !== undefined && t.length <= 100) {
    if (/^=+\s*$/.test(next.trim()) && next.trim().length >= 3)
      return { line: 0, level: 1, text: t };
    if (/^-+\s*$/.test(next.trim()) && next.trim().length >= 3 && !/^[-*+]\s/.test(t)) {
      return { line: 0, level: 2, text: t };
    }
  }
  // "3.2 Results", "IV. METHODS" — short, no full stop at the end, starts with a capital.
  if (
    t.length >= 4 &&
    t.length <= 80 &&
    /^(\d+(\.\d+)*\.?|[IVXLC]+\.)\s+[A-Z]/.test(t) &&
    !/[.:;,]$/.test(t) &&
    t.split(/\s+/).length <= 10
  ) {
    return { line: 0, level: 2, text: t };
  }
  // ALL CAPS lines: "INCIDENT SUMMARY".
  if (t.length >= 4 && t.length <= 60 && /^[A-Z][A-Z0-9 &/:'()-]+$/.test(t) && /[A-Z]{3}/.test(t)) {
    return { line: 0, level: 2, text: t };
  }
  return null;
}

/**
 * Lines into units: a heading starts one, a blank line ends one, and a run of
 * text longer than {@link UNIT_CHARS} ends at a line break. Every unit is whole
 * lines, so a passage can be quoted exactly.
 */
export function segment(text: string): Segmented {
  const lines = text.split('\n');
  const units: Unit[] = [];
  const headings: Heading[] = [];
  let buf: string[] = [];
  let start = 1;
  let heading = '';
  let setextUnderline = -1;

  const flush = (end: number): void => {
    const raw = buf.join('\n');
    if (raw.trim() !== '') units.push({ start, end, heading, text: raw.replace(/\s+$/, '') });
    buf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const line = lines[i] ?? '';
    if (i === setextUnderline) {
      buf.push(line);
      continue;
    }
    const h = headingOf(line, lines[i + 1]);
    if (h !== null) {
      flush(n - 1);
      heading = h.text;
      headings.push({ ...h, line: n });
      start = n;
      buf = [line];
      if (/^[=-]+\s*$/.test((lines[i + 1] ?? '').trim()) && !/^#/.test(line.trim())) {
        setextUnderline = i + 1;
      }
      continue;
    }
    if (line.trim() === '') {
      // A heading keeps the paragraph under it: "### Root cause", a blank, the text.
      const justHeading =
        buf.length > 0 && buf.length <= 2 && headingOf(buf[0] ?? '', buf[1] ?? lines[i]) !== null;
      if (
        justHeading &&
        buf.every((l, k) => k === 0 || /^[=-]+\s*$/.test(l.trim()) || l.trim() === '')
      ) {
        buf.push(line);
        continue;
      }
      flush(n - 1);
      start = n + 1;
      continue;
    }
    if (buf.length === 0) start = n;
    buf.push(line);
    if (buf.join('\n').length > UNIT_CHARS) {
      flush(n);
      start = n + 1;
    }
  }
  flush(lines.length);
  return { lineCount: lines.length, units, headings };
}

// -------------------------------------------------------------------- terms

const STOP = new Set(
  (
    'a an the and or but if then else of to in on at by for with from into onto about above below ' +
    'over under between through during before after up down out off again further once here there ' +
    'when where why how what which who whom whose this that these those is are was were be been ' +
    'being am do does did doing done have has had having can could should would will shall may ' +
    'might must not no nor so than too very just also only own same such both each few more most ' +
    'other some any all every i me my mine we us our ours you your yours he him his she her hers ' +
    'it its they them their theirs please tell show find give get got make made let lets look ' +
    'read reading page file document doc article text site website url link web search fetch open ' +
    'say says said know want need like use using used one two thing things way much many well ' +
    "yes ok okay hi hey thanks thank whats it's i'm don't can't isn't"
  ).split(' '),
);

/** A light stemmer: enough that "heights" meets "height" and "measured" "measure". */
export function stem(word: string): string {
  let w = word.toLowerCase().replace(/['’]s$/, '');
  if (/^\d/.test(w)) return w;
  if (w.length > 5 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 5 && /(ches|shes|sses|xes|zes)$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us'))
    w = w.slice(0, -1);
  if (w.length > 6 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 5 && w.endsWith('ed')) w = w.slice(0, -2);
  return w;
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}_'’.-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu;

function words(text: string): string[] {
  return (text.match(WORD) ?? []).map((w) => w.replace(/[.'’-]+$/, ''));
}

/**
 * The request's searchable words: no stop words, stemmed, deduplicated, at most
 * 24. Numbers stay as written ("1889", "330m", the 4 of "run 4"); a one-letter word is dropped.
 */
export function queryTerms(query: string): string[] {
  const out: string[] = [];
  for (const raw of words(query)) {
    const lower = raw.toLowerCase();
    if (STOP.has(lower)) continue;
    // A lone digit stays: "run 4" is what tells Run 4 from Runs 1–7.
    if (lower.length < 2 && !/^\d$/.test(lower)) continue;
    if (/^https?$|^www$|^com$|^org$/.test(lower)) continue;
    const s = stem(lower);
    if (!out.includes(s)) out.push(s);
    if (out.length >= 24) break;
  }
  return out;
}

// ------------------------------------------------------------------ scoring

export interface Scored {
  readonly unit: Unit;
  readonly index: number;
  readonly score: number;
}

/**
 * BM25 over the units (k1 1.2, b 0.75), the heading's words counted with the
 * unit's, plus a little for two query words side by side. Units that match no
 * term are left out.
 */
export function scoreUnits(units: readonly Unit[], terms: readonly string[]): Scored[] {
  if (terms.length === 0 || units.length === 0) return [];
  const bags = units.map((u) => {
    const ws = words(`${u.heading}\n${u.text}`).map(stem);
    const tf = new Map<string, number>();
    for (const w of ws) tf.set(w, (tf.get(w) ?? 0) + 1);
    return { tf, len: ws.length, seq: ws };
  });
  const avg = bags.reduce((a, b) => a + b.len, 0) / bags.length || 1;
  const df = new Map<string, number>();
  for (const t of terms) df.set(t, bags.filter((b) => b.tf.has(t)).length);
  const N = units.length;
  const k1 = 1.2;
  const b = 0.75;
  const out: Scored[] = [];
  bags.forEach((bag, index) => {
    let score = 0;
    let hits = 0;
    for (const t of terms) {
      const f = bag.tf.get(t) ?? 0;
      if (f === 0) continue;
      hits++;
      const n = df.get(t) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * bag.len) / avg)));
    }
    if (hits === 0) return;
    // Two request words next to each other: "eiffel tower", "root cause".
    for (let i = 0; i + 1 < bag.seq.length; i++) {
      const a = bag.seq[i] ?? '';
      const c = bag.seq[i + 1] ?? '';
      const ia = terms.indexOf(a);
      if (ia >= 0 && terms[ia + 1] === c) score += 0.6;
    }
    // A unit that matches more of the request beats one that repeats one word.
    score *= 1 + 0.25 * (hits - 1);
    out.push({ unit: units[index] as Unit, index, score });
  });
  return out.sort((x, y) => y.score - x.score || x.index - y.index);
}

// ---------------------------------------------------------------- shaping

export interface ReadingSource {
  /** What the document is called in the note: a path, or a page's title. */
  readonly label: string;
  /** Where the whole text is: the file itself, or the saved copy of a page. */
  readonly fullPath: string;
  /** 'file' when fullPath is the original; 'page' when it is a saved copy. */
  readonly kind: 'file' | 'page';
  /** The page's address, for a page. */
  readonly url?: string;
}

export interface Reading {
  readonly text: string;
  /** Tokens of the document, and of what is shown instead. */
  readonly fullTokens: number;
  readonly shownTokens: number;
  readonly passages: number;
}

function clipLine(line: string): string {
  return line.length > LINE_CLIP ? `${line.slice(0, LINE_CLIP)} … [line clipped]` : line;
}

function quote(text: string): string {
  return text.split('\n').map(clipLine).join('\n');
}

function outlineOf(headings: readonly Heading[], maxEntries: number): string[] {
  let picked = headings;
  if (picked.length > maxEntries) {
    const top = headings.filter((h) => h.level <= 2);
    picked = top.length > 0 && top.length <= maxEntries ? top : top.length > 0 ? top : headings;
    if (picked.length > maxEntries) {
      const step = picked.length / maxEntries;
      picked = Array.from(
        { length: maxEntries },
        (_, i) => picked[Math.floor(i * step)] as Heading,
      );
    }
  }
  const width = String(headings.at(-1)?.line ?? 1).length;
  return picked.map((h) => {
    const t = h.text.length > 90 ? `${h.text.slice(0, 90)}…` : h.text;
    return `  ${String(h.line).padStart(width)}  ${t}`;
  });
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

function kTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
}

/** Adjacent or overlapping picked units, joined: one passage, one header. */
function mergeRuns(picked: readonly Unit[]): Unit[] {
  const sorted = [...picked].sort((a, b) => a.start - b.start);
  const out: Unit[] = [];
  for (const u of sorted) {
    const last = out.at(-1);
    if (last !== undefined && u.start <= last.end + 2 && u.heading === last.heading) {
      const gap = u.start - last.end - 1;
      out[out.length - 1] = {
        start: last.start,
        end: Math.max(last.end, u.end),
        heading: last.heading,
        text: `${last.text}${gap > 0 ? '\n'.repeat(gap + 1) : '\n'}${u.text}`,
      };
    } else out.push(u);
  }
  return out;
}

/**
 * The note that replaces a long result. `query` is what the person asked this
 * turn (and the search that led to a page); `budget` is in tokens.
 */
export function shapeReading(
  fullText: string,
  source: ReadingSource,
  query: string,
  budget: number,
): Reading {
  const seg = segment(fullText);
  const fullTokens = estimateTokens(fullText);
  const what = source.kind === 'page' ? 'This page' : source.label;
  const where =
    source.kind === 'page'
      ? `The whole page${source.url ? ` (${source.url})` : ''} is saved at ${source.fullPath}`
      : `The whole file is ${source.fullPath}`;
  const head =
    `${what} is long: ${fmt(fullText.length)} characters in ${fmt(seg.lineCount)} lines, about ` +
    `${kTokens(fullTokens)} tokens — more than this chat should take in at once. Below are its ` +
    'outline and the passages that match the request, quoted exactly. ' +
    `${where}: to see any other part, \`read\` it with \`offset\` (a line number from below) and ` +
    '`limit` (how many lines), or grep it.';

  const outline = seg.headings.length >= 2 ? outlineOf(seg.headings, 28) : [];
  const outlineText =
    outline.length > 0 ? `\n\nOutline (line number, heading):\n${outline.join('\n')}` : '';

  const terms = queryTerms(query);
  const scored = scoreUnits(seg.units, terms);
  const room =
    Math.max(400, budget - estimateTokens(head) - estimateTokens(outlineText) - 40) *
    CHARS_PER_TOKEN;

  const picked: Unit[] = [];
  let used = 0;
  const take = (u: Unit): boolean => {
    const cost = Math.min(u.text.length, LINE_CLIP * 2) + 60;
    if (picked.length > 0 && used + cost > room) return false;
    picked.push(u);
    used += cost;
    return true;
  };
  for (const s of scored) {
    if (used >= room || picked.length >= 12) break;
    if (picked.includes(s.unit)) continue;
    take(s.unit);
    // A heading alone says little: bring the text under it.
    const next = seg.units[s.index + 1];
    if (
      s.unit.text.split('\n').length <= 2 &&
      next !== undefined &&
      next.heading === s.unit.heading
    ) {
      if (!picked.includes(next)) take(next);
    }
  }
  const matched = picked.length > 0;
  // What the document is: its opening, when there is room and it is not already shown.
  const opening = seg.units[0];
  if (opening !== undefined && !picked.includes(opening) && used + opening.text.length < room) {
    picked.push(opening);
    used += opening.text.length;
  }
  if (!matched) {
    for (const u of seg.units.slice(1)) {
      if (!take(u) || used >= room) break;
    }
  }
  const runs = mergeRuns(picked);
  const label = matched
    ? 'Passages that match the request'
    : "Nothing in it matches the request's words, so here is how it starts";
  const body = runs
    .map((r) => {
      const under =
        r.heading !== '' && !r.text.startsWith(r.heading)
          ? ` (under "${r.heading.slice(0, 80)}")`
          : '';
      return `--- lines ${r.start}-${r.end}${under} ---\n${quote(r.text)}`;
    })
    .join('\n\n');
  const text = `${head}${outlineText}\n\n${label}:\n\n${body}`;
  return { text, fullTokens, shownTokens: estimateTokens(text), passages: runs.length };
}

/**
 * A long table: its shape, its first and last rows, and the rows that match the
 * request — then where it is, and that sums and counts are a job for code.
 */
export function shapeTable(
  fullText: string,
  source: ReadingSource,
  query: string,
  budget: number,
): Reading {
  const all = fullText.split('\n');
  const header = all[0] ?? '';
  /** Data rows with their line numbers in the file (line 1 is the header). */
  const rows = all
    .slice(1)
    .map((row, i) => ({ n: i + 2, row }))
    .filter((r) => r.row.trim() !== '');
  const sep = extensionOf(source.fullPath) === 'tsv' || header.includes('\t') ? '\t' : ',';
  const columns = header.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
  const terms = queryTerms(query);
  const room = Math.max(400, budget - 160) * CHARS_PER_TOKEN;
  const firstRows = rows.slice(0, 8);
  const lastRows = rows.length > 10 ? rows.slice(-2) : [];
  const shown = new Set([...firstRows, ...lastRows].map((r) => r.n));
  const matches: { n: number; row: string }[] = [];
  if (terms.length > 0) {
    for (const r of rows) {
      if (shown.has(r.n)) continue;
      const ws = new Set(words(r.row).map(stem));
      if (terms.some((t) => ws.has(t))) matches.push(r);
    }
  }
  let used = [header, ...firstRows.map((r) => r.row), ...lastRows.map((r) => r.row)].join(
    '\n',
  ).length;
  const matchLines: string[] = [];
  for (const m of matches) {
    const line = `line ${m.n}: ${clipLine(m.row)}`;
    if (used + line.length > room) break;
    matchLines.push(line);
    used += line.length;
  }
  const head =
    `${source.label} is a table of ${fmt(rows.length)} rows and ${columns.length} columns ` +
    `(${columns.slice(0, 24).join(', ')}${columns.length > 24 ? ', …' : ''}) — too long to show ` +
    `whole. The whole file is ${source.fullPath}: \`read\` it with \`offset\` and \`limit\` for ` +
    'more rows, and compute sums, counts or averages with code over the file rather than by eye.';
  const parts = [
    head,
    `\n\nFirst rows (line 1 is the header):\n${[header, ...firstRows.map((r) => r.row)].map(clipLine).join('\n')}`,
    lastRows.length > 0
      ? `\n\nLast rows (lines ${lastRows[0]?.n}-${lastRows.at(-1)?.n}):\n${lastRows.map((r) => clipLine(r.row)).join('\n')}`
      : '',
    matchLines.length > 0
      ? `\n\nRows that match the request (${matches.length > matchLines.length ? `${matchLines.length} of ${matches.length}` : matchLines.length}):\n${matchLines.join('\n')}`
      : '',
  ];
  const text = parts.join('');
  return {
    text,
    fullTokens: estimateTokens(fullText),
    shownTokens: estimateTokens(text),
    passages: matchLines.length,
  };
}

/**
 * A second unbounded read of the same document in one request: the model asked
 * again, so it gets the text itself — the first lines that fit twice the budget,
 * and where to go on from. Bounded like this, a repeat cannot overflow the window.
 */
export function pageOf(fullText: string, source: ReadingSource, budget: number): Reading {
  const lines = fullText.split('\n');
  const room = budget * 2 * CHARS_PER_TOKEN;
  let used = 0;
  let n = 0;
  while (n < lines.length && used + (lines[n]?.length ?? 0) + 1 <= room) {
    used += (lines[n]?.length ?? 0) + 1;
    n++;
  }
  n = Math.max(1, n);
  const shown = lines.slice(0, n).map(clipLine).join('\n');
  const more =
    n < lines.length
      ? `\n\n[Lines 1-${n} of ${fmt(lines.length)}. The rest is in ${source.fullPath}: \`read\` it with offset=${n + 1} and a limit to go on.]`
      : '';
  const text = `${shown}${more}`;
  return {
    text,
    fullTokens: estimateTokens(fullText),
    shownTokens: estimateTokens(text),
    passages: 1,
  };
}
