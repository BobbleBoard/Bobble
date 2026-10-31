import { describe, expect, it } from 'vitest';
import {
  lookUpHealth,
  parseFdaLabel,
  parseMedlinePlus,
  parsePubmed,
  plainText,
} from './sources.js';

const MEDLINE = `<nlmSearchResult><list>
<document rank="0" url="https://medlineplus.gov/painrelievers.html">
<content name="title">&lt;span class="qt0"&gt;Pain&lt;/span&gt; Relievers</content>
<content name="FullSummary">What are pain relievers?&lt;p&gt;They &amp;amp; others reduce aches.&lt;/p&gt;</content>
</document></list></nlmSearchResult>`;

const FDA = JSON.stringify({
  results: [
    {
      set_id: 'abc-1',
      openfda: { generic_name: ['IBUPROFEN'] },
      dosage_and_administration: ['Directions: do not exceed 6 tablets in 24 hours'],
      warnings: ['Stomach bleeding warning'],
    },
  ],
});

const PUBMED = `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">39068515</PMID>
<Article><Journal><JournalIssue><PubDate><Year>2024</Year></PubDate></JournalIssue></Journal>
<ArticleTitle>A review.</ArticleTitle><Abstract><AbstractText Label="AIM">It helps.</AbstractText><AbstractText>Sometimes.</AbstractText></Abstract></Article>
</MedlineCitation></PubmedArticle></PubmedArticleSet>`;

describe('reading the services', () => {
  it('MedlinePlus: title and summary, markup out', () => {
    expect(parseMedlinePlus(MEDLINE)).toEqual([
      {
        title: 'Pain Relievers',
        url: 'https://medlineplus.gov/painrelievers.html',
        publisher: 'MedlinePlus (NIH)',
        text: 'What are pain relievers?They & others reduce aches.',
      },
    ]);
  });
  it('an FDA label: dosing and warnings, with a page a person can open', () => {
    const s = parseFdaLabel(FDA);
    expect(s?.title).toBe('ibuprofen: drug label');
    expect(s?.url).toBe('https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=abc-1');
    expect(s?.text).toContain('do not exceed 6 tablets');
    expect(parseFdaLabel('{"error":{}}')).toBeNull();
    expect(parseFdaLabel('not json')).toBeNull();
  });
  it('PubMed: the abstract and its link', () => {
    expect(parsePubmed(PUBMED)[0]).toEqual({
      title: 'A review.',
      url: 'https://pubmed.ncbi.nlm.nih.gov/39068515/',
      publisher: 'PubMed, 2024',
      text: 'It helps. Sometimes.',
    });
  });
  it('cuts long text at a sentence', () => {
    expect(plainText(`${'a'.repeat(60)}. ${'b'.repeat(60)}`, 80)).toBe(`${'a'.repeat(60)}.`);
  });
});

describe('looking up', () => {
  const asked: string[] = [];
  const get = async (url: string): Promise<string> => {
    asked.push(url);
    if (url.includes('wsearch')) return MEDLINE;
    if (url.includes('api.fda')) return FDA;
    if (url.includes('esearch')) return '{"esearchresult":{"idlist":["39068515"]}}';
    if (url.includes('efetch')) return PUBMED;
    throw new Error('unexpected');
  };
  it('the label first, then plain pages, then papers', async () => {
    const out = await lookUpHealth(['ibuprofen', 'daily dose'], get);
    expect(out.map((s) => s.publisher)).toEqual([
      'US FDA label',
      'MedlinePlus (NIH)',
      'PubMed, 2024',
    ]);
  });
  it('sends terms only', () => {
    for (const url of asked) expect(url).not.toContain('adult%20take');
  });
  it('a service that fails is skipped', async () => {
    const out = await lookUpHealth(['ibuprofen'], async (url) => {
      if (url.includes('wsearch')) return MEDLINE;
      throw new Error('down');
    });
    expect(out.map((s) => s.publisher)).toEqual(['MedlinePlus (NIH)']);
  });
  it('no terms, no requests', async () => {
    expect(await lookUpHealth([], get)).toEqual([]);
  });
});
