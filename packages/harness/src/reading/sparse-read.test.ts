import { describe, expect, it } from 'vitest';
import {
  estimateTokens,
  isDocumentPath,
  overBudget,
  pageOf,
  queryTerms,
  readingBudget,
  scoreUnits,
  segment,
  shapeReading,
  shapeTable,
} from './sparse-read.js';

/** A long report with three facts buried far past pi's 50 KB read cap. */
function longReport(): string {
  const out: string[] = [
    '# Platform incident review, autumn',
    '',
    'Prepared for the operations group.',
    '',
  ];
  const filler =
    'The team reviewed dashboards, paging history and deploy logs for the period and found the ' +
    'usual background of alerts that resolved without action. Nothing in this part bears on the ' +
    'outage itself, and it is kept here for completeness of the record.';
  for (let s = 1; s <= 60; s++) {
    out.push(`## Section ${s}: weekly notes`, '');
    for (let p = 0; p < 6; p++) out.push(`${filler} (week ${s}, note ${p})`, '');
    if (s === 47) {
      out.push('### Root cause', '');
      out.push(
        'The root cause was an expired TLS certificate on the internal billing gateway.',
        '',
      );
      out.push('The mitigation owner is Priya Raman, who rotated the certificate at 02:14.', '');
    }
    if (s === 58) {
      out.push('### Deadlines', '');
      out.push('The final deadline for the follow-up audit is 12 December.', '');
    }
  }
  return out.join('\n');
}

describe('readingBudget', () => {
  it('is a tenth of the window between 1,200 and 4,000 tokens, at most a quarter of what is free', () => {
    expect(readingBudget(16_384)).toBe(1638);
    expect(readingBudget(32_768)).toBe(3277);
    expect(readingBudget(131_072)).toBe(4000);
    expect(readingBudget(4096)).toBe(1024); // a quarter of the free 4K
  });
  it('shrinks to a quarter of what is still free, never under 800', () => {
    expect(readingBudget(16_384, 12_000)).toBe(1096);
    expect(readingBudget(16_384, 16_000)).toBe(800);
  });
});

describe('segment', () => {
  it('finds markdown, setext, numbered and capitalised headings with their lines', () => {
    const text = [
      '# Title',
      '',
      'Intro line.',
      '',
      'Results',
      '=======',
      '',
      '3.2 Method details',
      'text under it',
      '',
      'INCIDENT SUMMARY',
      'more text',
    ].join('\n');
    const seg = segment(text);
    expect(seg.headings.map((h) => [h.line, h.text])).toEqual([
      [1, '# Title'],
      [5, 'Results'],
      [8, '3.2 Method details'],
      [11, 'INCIDENT SUMMARY'],
    ]);
  });
  it('keeps every unit as whole lines that match the file exactly', () => {
    const text = longReport();
    const lines = text.split('\n');
    for (const u of segment(text).units) {
      expect(u.text).toBe(
        lines
          .slice(u.start - 1, u.end)
          .join('\n')
          .replace(/\s+$/, ''),
      );
    }
  });
});

describe('queryTerms', () => {
  it('drops the words about reading and keeps the subject, stemmed', () => {
    expect(
      queryTerms('Read the report and tell me the root cause and who owns the mitigation'),
    ).toEqual(['report', 'root', 'cause', 'own', 'mitigation']);
    expect(queryTerms('How tall is the Eiffel Tower in 1889?')).toEqual([
      'tall',
      'eiffel',
      'tower',
      '1889',
    ]);
    expect(queryTerms('how many bash calls engineer:1 made in run 4')).toEqual([
      'bash',
      'call',
      'engineer',
      '1',
      'run',
      '4',
    ]);
  });
});

describe('scoreUnits', () => {
  it('ranks the section a digit names: Run 4, not Runs 1-3', () => {
    const doc = [1, 2, 3, 4]
      .map((n) => `## Run ${n}\n\nengineer:1 made ${100 + n} bash calls in this run.`)
      .join('\n\n');
    const terms = queryTerms('how many bash calls engineer:1 made in run 4');
    const top = scoreUnits(segment(doc).units, terms)[0];
    expect(top?.unit.text).toContain('104 bash calls');
  });
  it('puts the unit that matches more of the request first', () => {
    const seg = segment(longReport());
    const top = scoreUnits(seg.units, queryTerms('root cause of the outage'))[0];
    expect(top?.unit.text).toContain('root cause was an expired TLS certificate');
  });
});

describe('shapeReading', () => {
  const text = longReport();
  const source = { label: 'incident.md', fullPath: '/tmp/incident.md', kind: 'file' as const };

  it('finds facts past the 50 KB mark and stays inside the budget', () => {
    expect(text.length).toBeGreaterThan(80_000);
    const budget = readingBudget(16_384);
    const r = shapeReading(
      text,
      source,
      'Report ROOT_CAUSE, MITIGATION_OWNER and FINAL_DEADLINE: root cause, mitigation owner, final deadline',
      budget,
    );
    expect(r.text).toContain('expired TLS certificate on the internal billing gateway');
    expect(r.text).toContain('Priya Raman');
    expect(r.text).toContain('12 December');
    expect(r.shownTokens).toBeLessThanOrEqual(budget * 1.15);
    expect(r.fullTokens).toBeGreaterThan(20_000);
    // Says where the rest is and how to get it with the tool the model has.
    expect(r.text).toContain('The whole file is /tmp/incident.md');
    expect(r.text).toMatch(/`read` it with `offset`/);
  });

  it('labels each passage with line numbers that point at the same text', () => {
    const r = shapeReading(text, source, 'root cause', readingBudget(16_384));
    const lines = text.split('\n');
    const m = /--- lines (\d+)-(\d+)[^\n]*---\n([\s\S]*?)(?=\n\n--- lines|\s*$)/.exec(
      r.text.slice(r.text.indexOf('Passages that match')),
    );
    expect(m).not.toBeNull();
    const [, a, b, quoted] = m as RegExpExecArray;
    const want = lines.slice(Number(a) - 1, Number(b)).join('\n');
    expect(want.replace(/\n+/g, '\n')).toContain((quoted ?? '').split('\n')[0]);
  });

  it('gives an outline of headings with their line numbers', () => {
    const r = shapeReading(text, source, 'root cause', readingBudget(32_768));
    expect(r.text).toContain('Outline (line number, heading):');
    expect(r.text).toMatch(
      /\n\s+1 {2}# Platform incident review, autumn\n\s+\d+ {2}## Section \d+: weekly notes/,
    );
  });

  it('shows how the document starts when nothing matches', () => {
    const r = shapeReading(text, source, 'zebra migration patterns', readingBudget(16_384));
    expect(r.text).toContain("Nothing in it matches the request's words");
    expect(r.text).toContain('Prepared for the operations group.');
  });

  it('names a saved page by its address', () => {
    const r = shapeReading(
      text,
      { label: 'Incident', fullPath: '/x/page.md', kind: 'page', url: 'https://example.org/r' },
      'root cause',
      2000,
    );
    expect(r.text.startsWith('This page is long')).toBe(true);
    expect(r.text).toContain('The whole page (https://example.org/r) is saved at /x/page.md');
  });
});

describe('what goes through the layer', () => {
  it('leaves code and config alone, takes documents', () => {
    expect(isDocumentPath('/a/b/index.ts', '')).toBe(false);
    expect(isDocumentPath('/a/site/index.html', '')).toBe(false);
    expect(isDocumentPath('/a/config.json', '')).toBe(false);
    expect(isDocumentPath('/a/notes.md', '')).toBe(true);
    expect(isDocumentPath('/a/server.log', '')).toBe(true);
    expect(isDocumentPath('/a/README', longReport())).toBe(true);
    expect(
      isDocumentPath('/a/build-script', 'const a = 1;\nfunction f() { return a; }\n'.repeat(20)),
    ).toBe(false);
  });
  it('only replaces what is clearly bigger than the budget', () => {
    expect(overBudget('x'.repeat(4 * 1000), 1000)).toBe(false);
    expect(overBudget('x'.repeat(4 * 1300), 1000)).toBe(true);
    expect(estimateTokens('abcd')).toBe(1);
  });
});

describe('shapeTable', () => {
  const rows = ['region,month,revenue'];
  for (let i = 0; i < 900; i++) rows.push(`${i % 2 ? 'north' : 'south'},m${i % 12},${1000 + i}`);
  rows.push('atlantis,m3,77');
  const text = rows.join('\n');
  it('gives the shape, the first and last rows and the rows that match', () => {
    const r = shapeTable(
      text,
      { label: 'sales.csv', fullPath: '/t/sales.csv', kind: 'file' },
      'what did atlantis make',
      1600,
    );
    expect(r.text).toContain('a table of 901 rows and 3 columns (region, month, revenue)');
    expect(r.text).toContain('region,month,revenue\nsouth,m0,1000');
    expect(r.text).toContain('atlantis,m3,77');
    expect(r.text).toContain('compute sums, counts or averages with code');
  });
});

describe('pageOf', () => {
  it('returns the first lines that fit twice the budget and where to go on', () => {
    const text = longReport();
    const r = pageOf(
      text,
      { label: 'incident.md', fullPath: '/tmp/incident.md', kind: 'file' },
      1000,
    );
    expect(r.text.length).toBeLessThanOrEqual(1000 * 2 * 4 + 300);
    expect(r.text).toMatch(
      /\[Lines 1-\d+ of [\d,]+\. The rest is in \/tmp\/incident\.md: `read` it with offset=\d+/,
    );
  });
});
