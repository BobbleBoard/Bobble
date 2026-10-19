import { describe, expect, it } from 'vitest';
import {
  growLinesAt,
  type Line,
  lineAt,
  pausesOf,
  placeSentences,
  remapLines,
  respliceLines,
  splitSentences,
} from './sentences';

/** A loudness track at 10 ms: `[seconds, loud?]` pieces, words a little uneven. */
function track(pieces: readonly [number, boolean][]): Float32Array {
  const out: number[] = [];
  for (const [secs, loud] of pieces) {
    const n = Math.round(secs * 100);
    for (let i = 0; i < n; i++) out.push(loud ? 0.3 + 0.15 * Math.sin(i * 1.7) : 0.001);
  }
  return Float32Array.from(out);
}

describe('splitSentences', () => {
  it('splits on the end of a sentence and keeps its punctuation', () => {
    expect(
      splitSentences(
        'Welcome back to Small Rooms. Today, why the simplest tools are the hardest to make. Let’s start with a sound!',
      ),
    ).toEqual([
      'Welcome back to Small Rooms.',
      'Today, why the simplest tools are the hardest to make.',
      'Let’s start with a sound!',
    ]);
  });

  it('does not end a sentence at "Dr." or an initial, and does at a line break', () => {
    expect(splitSentences('Dr. Smith met J. Doe at noon. They talked\nThen they left')).toEqual([
      'Dr. Smith met J. Doe at noon.',
      'They talked',
      'Then they left',
    ]);
  });

  it('keeps a closing quote with its sentence, and "I." ends one', () => {
    expect(splitSentences('She said "go." So do I. Fine?')).toEqual([
      'She said "go."',
      'So do I.',
      'Fine?',
    ]);
  });

  it('has nothing to say about empty text', () => {
    expect(splitSentences('   ')).toEqual([]);
  });
});

describe('pausesOf', () => {
  it('finds the pauses between the voiced parts, not the silence around them', () => {
    const env = track([
      [0.4, false],
      [1, true],
      [0.3, false],
      [1, true],
      [0.6, false],
    ]);
    const { gaps, voiced } = pausesOf(env, 0.01);
    expect(voiced?.start).toBeCloseTo(0.4, 2);
    expect(voiced?.end).toBeCloseTo(2.7, 2);
    expect(gaps.length).toBe(1);
    expect(gaps[0]?.start).toBeCloseTo(1.4, 2);
    expect(gaps[0]?.end).toBeCloseTo(1.7, 2);
  });

  it('ignores a breath too short to be a pause', () => {
    const env = track([
      [1, true],
      [0.05, false],
      [1, true],
    ]);
    expect(pausesOf(env, 0.01).gaps.length).toBe(0);
  });

  it('copes with silence', () => {
    expect(pausesOf(new Float32Array(50), 0.01)).toEqual({ gaps: [], voiced: null });
  });
});

describe('placeSentences', () => {
  const sentences = ['Short one.', 'A much longer second sentence, with a pause in it.', 'Last.'];

  it('lays each sentence on the pause that matches its share of the letters', () => {
    // A word gap inside sentence two must not be taken for a sentence's end.
    const env = track([
      [0.3, false],
      [0.8, true],
      [0.45, false], // end of 1
      [1.5, true],
      [0.2, false], // a comma
      [1.6, true],
      [0.5, false], // end of 2
      [0.5, true],
      [0.4, false],
    ]);
    const lines = placeSentences(env, 0.01, sentences);
    expect(lines.map((l) => l.text)).toEqual(sentences);
    expect(lines[0]?.start).toBeCloseTo(0.3, 2);
    expect(lines[0]?.end).toBeCloseTo(1.1, 2);
    expect(lines[1]?.start).toBeCloseTo(1.55, 2);
    expect(lines[1]?.end).toBeCloseTo(4.85, 2);
    expect(lines[2]?.start).toBeCloseTo(5.35, 2);
    expect(lines[2]?.end).toBeCloseTo(5.85, 2);
  });

  it('with fewer pauses than sentences, the rest fall where their letters say', () => {
    const env = track([[3, true]]);
    const lines = placeSentences(env, 0.01, ['One two.', 'Three four.']);
    expect(lines.length).toBe(2);
    expect(lines[0]?.start).toBe(0);
    expect(lines[1]?.end).toBeCloseTo(3, 2);
    expect(lines[0]?.end).toBeGreaterThan(1);
    expect(lines[0]?.end).toBeLessThan(2);
  });

  it('one sentence spans the voiced part', () => {
    const lines = placeSentences(
      track([
        [0.5, false],
        [2, true],
        [0.5, false],
      ]),
      0.01,
      ['All of it.'],
    );
    expect(lines).toEqual([{ text: 'All of it.', start: 0.5, end: 2.5 }]);
  });
});

describe('lines through edits', () => {
  const lines: Line[] = [
    { text: 'A.', start: 0.2, end: 1 },
    { text: 'B.', start: 1.4, end: 3 },
    { text: 'C.', start: 3.5, end: 4 },
  ];

  it('picks the sentence under a time, or the nearest', () => {
    expect(lineAt(lines, 2)).toBe(1);
    expect(lineAt(lines, 1.3)).toBe(1);
    expect(lineAt(lines, 9)).toBe(2);
    expect(lineAt([], 1)).toBe(-1);
  });

  it('a sentence read again takes its new length; the rest moves by the difference', () => {
    const out = respliceLines(lines, 1, 'B, again.', 2.1);
    expect(out[0]).toEqual(lines[0]);
    expect(out[1]).toEqual({ text: 'B, again.', start: 1.4, end: 3.5 });
    expect(out[2]?.start).toBeCloseTo(4, 5);
    expect(out[2]?.end).toBeCloseTo(4.5, 5);
  });

  it('a trim keeps what is inside and shifts it; a sentence cut off is gone', () => {
    const out = remapLines(lines, [{ from: 1.2, to: 4.2, at: 0 }]);
    expect(out.map((l) => l.text)).toEqual(['B.', 'C.']);
    expect(out[0]?.start).toBeCloseTo(0.2, 5);
  });

  it('moved clips carry their sentences with them', () => {
    const out = remapLines(lines, [
      { from: 3.2, to: 4.2, at: 0 },
      { from: 0, to: 3.2, at: 1 },
    ]);
    expect(out.map((l) => l.text)).toEqual(['C.', 'A.', 'B.']);
    expect(out[0]?.start).toBeCloseTo(0.3, 5);
    expect(out[1]?.start).toBeCloseTo(1.2, 5);
  });

  it('a pause grows the sentence it lands in and moves the ones after', () => {
    expect(growLinesAt(lines, 2, 0.5)).toEqual([
      lines[0],
      { text: 'B.', start: 1.4, end: 3.5 },
      { text: 'C.', start: 4, end: 4.5 },
    ]);
    expect(growLinesAt(lines, 1.2, 0.5)[1]).toEqual({ text: 'B.', start: 1.9, end: 3.5 });
  });
});
