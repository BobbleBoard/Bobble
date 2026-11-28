import { describe, expect, it } from 'vitest';
import {
  checkAndRedraw,
  missingWords,
  normalise,
  quotedWords,
  readingSummary,
  retrySeed,
  TEXT_CHECK_MODELS,
  TEXT_CHECK_RETRIES,
  unreadable,
} from './text-check';

describe('what a prompt asks to see', () => {
  it('takes double-quoted phrases, straight or curly', () => {
    expect(quotedWords('A neon shop sign that reads "BOBBLE", rainy night')).toEqual(['BOBBLE']);
    expect(quotedWords('A poster: “VISIT KYOTO” and "since 1902"')).toEqual([
      'VISIT KYOTO',
      'since 1902',
    ]);
  });

  it('leaves apostrophes and empty quotes alone', () => {
    expect(quotedWords("the baker's sign, no text")).toEqual([]);
    expect(quotedWords('a sign that reads "  " ')).toEqual([]);
  });
});

describe('whether a reading has the words', () => {
  it('passes the exact word, split or joined', () => {
    expect(missingWords(['BOBBLE'], [['BOBBLE']])).toEqual([]);
    expect(missingWords(['VISIT KYOTO'], [['VISIT'], ['KYOTO']])).toEqual([]);
    expect(missingWords(['VISIT KYOTO'], [['VISITKYOTO']])).toEqual([]);
    expect(missingWords(['Fresh Bread'], [['fresh', 'bread!']])).toEqual([]);
  });

  it('fails a doubled letter and an extra letter (a substring test would not)', () => {
    expect(missingWords(['BOBBLE'], [['BOBBBLE']])).toEqual(['BOBBLE']);
    expect(missingWords(['BOBBLE'], [['BOBBLES']])).toEqual(['BOBBLE']);
    expect(missingWords(['VISIT KYOTO'], [['VISIT']])).toEqual(['VISIT KYOTO']);
  });

  it('passes a title read out of line order, but not a misspelt word in it', () => {
    expect(missingWords(['THE QUIET FOREST'], [['QUIET'], ['THE'], ['FÖREST']])).toEqual([]);
    expect(missingWords(['THE QUIET FOREST'], [['QUIET'], ['THE'], ['FOREEST']])).toEqual([
      'THE QUIET FOREST',
    ]);
  });

  it('calls a reading in another script unreadable, not wrong, for Latin words', () => {
    expect(unreadable(['HAPPY 30TH'], [['HAPPY'], ['ЗОм']])).toBe(true);
    expect(unreadable(['BOBBLE'], [['BOBBBLE']])).toBe(false);
    expect(unreadable(['Café 24/7!'], [['Café', '24/7!']])).toBe(false);
    // a prompt that asks for another script is judged as usual
    expect(unreadable(['京都'], [['京都']])).toBe(false);
  });

  it('keeps a misspelling a misspelling when junk in another script sits beside it', () => {
    const cover = [['QUIET'], ['THE'], ['FOREAST'], ['HTГEІ']];
    expect(missingWords(['THE QUIET FOREST'], cover)).toEqual(['THE QUIET FOREST']);
    expect(unreadable(['THE QUIET FOREST'], cover)).toBe(false);
  });

  it('treats O and 0, I and 1 as the same painted letter', () => {
    expect(missingWords(['HAPPY 30TH'], [['HAPPY'], ['3OTH']])).toEqual([]);
    expect(missingWords(['LIFEGUARD'], [['L1FEGUARD']])).toEqual([]);
    expect(missingWords(['BOBBLE'], [['B0BBBLE']])).toEqual(['BOBBLE']);
  });

  it('judges letters and digits only', () => {
    expect(normalise('Café 24/7!')).toBe('CAFE247');
  });
});

describe('the loop', () => {
  it('redraws only on the fast model, where a redraw pays', () => {
    expect(TEXT_CHECK_MODELS.has('qwen-image-2.1-turbo')).toBe(true);
    expect(TEXT_CHECK_MODELS.has('qwen-image-2.1')).toBe(false);
  });

  it('redraws at most twice, each time at a different seed', () => {
    expect(TEXT_CHECK_RETRIES).toBe(2);
    const seeds = [0, 1, 2].map((a) => retrySeed(132276796, a));
    expect(new Set(seeds).size).toBe(3);
    for (const s of seeds) expect(s).toBeLessThan(1_000_000_000);
  });

  it('says what the picture read', () => {
    expect(readingSummary([['BOBBBLE']])).toBe('BOBBBLE');
    expect(readingSummary([])).toBe('no readable words');
  });
});

describe('checkAndRedraw', () => {
  const out = (p: string) => [{ outputPath: p }];

  it('keeps a first picture that reads right, and reads nothing else', async () => {
    const reads: string[] = [];
    const kept = await checkAndRedraw({
      wanted: ['BOBBLE'],
      first: out('a.png'),
      read: async (p) => {
        reads.push(p);
        return [['BOBBLE']];
      },
      redraw: async () => {
        throw new Error('no redraw expected');
      },
    });
    expect(kept).toEqual(out('a.png'));
    expect(reads).toEqual(['a.png']);
  });

  it('redraws a wrong picture and stops at the first that reads right', async () => {
    const said: string[] = [];
    const kept = await checkAndRedraw({
      wanted: ['BOBBLE'],
      first: out('a.png'),
      read: async (p) => (p === 'b.png' ? [['BOBBLE']] : [['BOBBBLE']]),
      redraw: async (attempt) => out(attempt === 1 ? 'b.png' : 'c.png'),
      onRedraw: (_a, reading) => said.push(reading),
    });
    expect(kept).toEqual(out('b.png'));
    expect(said).toEqual(['BOBBBLE']);
  });

  it('gives up after two redraws and keeps the last', async () => {
    let redraws = 0;
    const kept = await checkAndRedraw({
      wanted: ['BOBBLE'],
      first: out('a.png'),
      read: async () => [['BOBBBLE']],
      redraw: async (attempt) => {
        redraws++;
        return out(`r${attempt}.png`);
      },
    });
    expect(redraws).toBe(2);
    expect(kept).toEqual(out('r2.png'));
  });

  it('keeps a picture its reader could not read instead of redrawing it', async () => {
    const kept = await checkAndRedraw({
      wanted: ['HAPPY 30TH'],
      first: out('cake.png'),
      read: async () => [['HAPPY'], ['ЗОм']],
      redraw: async () => {
        throw new Error('no redraw expected');
      },
    });
    expect(kept).toEqual(out('cake.png'));
  });

  it('keeps the first draw unchecked where nothing can read pictures', async () => {
    const kept = await checkAndRedraw({
      wanted: ['BOBBLE'],
      first: out('a.png'),
      read: async () => null,
      redraw: async () => out('never.png'),
    });
    expect(kept).toEqual(out('a.png'));
  });
});
