import { describe, expect, it } from 'vitest';
import { type LibraryDoc, searchHealthLibrary } from './sources.js';

const DOCS: LibraryDoc[] = [
  {
    k: 'topic',
    t: 'Pain Relievers',
    a: ['Analgesics', 'Painkillers'],
    u: 'https://medlineplus.gov/painrelievers.html',
    x: 'Pain relievers reduce pain. NSAIDs such as ibuprofen can upset the stomach.',
  },
  {
    k: 'label',
    t: 'ibuprofen: over-the-counter drug label',
    n: 'ibuprofen',
    a: ['advil', 'motrin'],
    u: 'https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=a',
    x: 'Dosage: do not exceed 6 tablets in 24 hours.',
  },
  {
    k: 'label',
    t: 'ibuprofen and famotidine: prescription drug label',
    n: 'ibuprofen and famotidine',
    u: 'https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=b',
    x: 'Dosage: one tablet three times a day.',
  },
  {
    k: 'topic',
    t: 'Myopia',
    a: ['Nearsightedness'],
    u: 'https://medlineplus.gov/refractiveerrors.html',
    x: 'Myopia makes far objects blurry. Myopia can be corrected with glasses, contacts or surgery.',
  },
];

describe('searching the library', () => {
  it('a drug’s own label comes first, by name or by brand', () => {
    expect(searchHealthLibrary(DOCS, ['ibuprofen', 'daily dose'])[0]?.publisher).toBe(
      'US FDA label',
    );
    expect(searchHealthLibrary(DOCS, ['advil'])[0]?.url).toContain('setid=a');
  });
  it('a named drug: over-the-counter first, then prescription, then a plain page', () => {
    const docs: LibraryDoc[] = [
      { k: 'label', t: 'x: prescription drug label', n: 'x', u: 'rx', x: 'x dose dose dose dose' },
      { k: 'label', t: 'xz: prescription drug label', n: 'xz', u: 'typo', x: 'xx dose dose dose' },
      { k: 'label', t: 'x: over-the-counter drug label', n: 'x', u: 'otc', x: 'x' },
      { k: 'topic', t: 'Pain', a: ['xx'], u: 'topic', x: 'pain' },
    ];
    const named = searchHealthLibrary(
      docs.map((d) => ({ ...d, n: d.n === 'x' ? 'xx' : d.n, x: `${d.x} pain` })),
      ['xx', 'pain'],
    );
    expect(named.map((s) => s.url)).toEqual(['otc', 'rx', 'topic']);
  });
  it('two drugs asked about together: one label each, by brand or generic', () => {
    const docs: LibraryDoc[] = [
      { k: 'label', t: 'ibuprofen: prescription drug label', n: 'ibuprofen', u: 'i-rx', x: 'a' },
      { k: 'label', t: 'ibuprofen: over-the-counter drug label', n: 'ibuprofen', u: 'i', x: 'a' },
      {
        k: 'label',
        t: 'acetaminophen: over-the-counter drug label',
        n: 'acetaminophen',
        u: 'a',
        x: 'a',
      },
    ];
    const urls = searchHealthLibrary(docs, ['Tylenol', 'Advil']).map((s) => s.url);
    expect(urls.sort()).toEqual(['a', 'i']);
  });
  it('finds a topic by another name for it', () => {
    expect(searchHealthLibrary(DOCS, ['nearsightedness'])[0]?.title).toBe('Myopia');
    expect(searchHealthLibrary(DOCS, ['painkillers'])[0]?.title).toBe('Pain Relievers');
  });
  it('a passing mention is not a source', () => {
    const titles = searchHealthLibrary(DOCS, ['stomach']).map((s) => s.title);
    expect(titles).toEqual([]);
  });
  it('what is far behind the best is left out', () => {
    const docs: LibraryDoc[] = [
      { k: 'topic', t: 'Fever', u: 'fever', x: 'fever fever fever fever' },
      { k: 'topic', t: 'Valley Fever', u: 'valley', x: 'a fungus' },
    ];
    expect(searchHealthLibrary(docs, ['fever']).map((s) => s.url)).toEqual(['fever']);
  });
  it('a drug label only when the drug is named', () => {
    const docs: LibraryDoc[] = [
      { k: 'label', t: 'q: label', n: 'q', u: 'q', x: 'myopia myopia myopia myopia' },
    ];
    expect(searchHealthLibrary(docs, ['myopia'])).toEqual([]);
  });
  it('words that say nothing find nothing', () => {
    expect(searchHealthLibrary(DOCS, ['maximum daily dose', 'adult'])).toEqual([]);
    expect(searchHealthLibrary(DOCS, [])).toEqual([]);
  });
});

describe('nothing leaves the Mac', () => {
  it('this module has no way to reach a network', async () => {
    const { readFileSync } = await import('node:fs');
    const here = new URL('./sources.ts', import.meta.url);
    const source = readFileSync(here, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(source).not.toMatch(/\bfetch\b|node:https?|node:net|XMLHttpRequest/);
  });
});
