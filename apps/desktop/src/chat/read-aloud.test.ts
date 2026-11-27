import { describe, expect, it } from 'vitest';
import { speakableText, speechChunks } from './read-aloud';

describe('speakableText', () => {
  it('reads what the reply says, not its marks', () => {
    const md = [
      '## The plan',
      '',
      'This is **bold**, *leaning* and `inline_code` with a [link](https://x.dev/a).',
      '',
      '- first point',
      '- second point',
      '',
      '1. one',
      '2) two',
      '',
      '> quoted words',
    ].join('\n');
    expect(speakableText(md)).toBe(
      [
        'The plan',
        'This is bold, leaning and inline_code with a link.',
        'first point second point',
        '1. one 2. two',
        'quoted words',
      ].join('\n\n'),
    );
  });

  it('mentions a code block instead of reading it', () => {
    const md = 'Run this:\n\n```bash\nnpm run build\nnpm test\n```\n\nThen look.';
    expect(speakableText(md)).toBe('Run this:\n\nThere is a code block here.\n\nThen look.');
  });

  it('reads a table as its cells, without the rule', () => {
    const md = '| Model | Speed |\n| --- | ---: |\n| Qwen | 37 tok/s |';
    expect(speakableText(md)).toBe('Model, Speed Qwen, 37 tok/s');
  });

  it('keeps snake_case and says a bare address is a link', () => {
    expect(speakableText('see my_file_name at https://example.com/x?y=1 now')).toBe(
      'see my_file_name at a link now',
    );
  });

  it('drops pictures and tags', () => {
    expect(speakableText('Here ![a cat](cat.png) <br/> it is.')).toBe('Here it is.');
  });
});

describe('speechChunks', () => {
  it('keeps sentences whole and pieces short', () => {
    const text = 'One sentence here. Another one! And a third? Fine.';
    expect(speechChunks(text, 30)).toEqual([
      'One sentence here.',
      'Another one! And a third?',
      'Fine.',
    ]);
  });

  it('splits a sentence too long for one breath at a space', () => {
    const long = `${'word '.repeat(60).trim()}.`;
    const pieces = speechChunks(long, 50);
    expect(pieces.every((p) => p.length <= 50)).toBe(true);
    expect(pieces.join(' ')).toBe(long);
  });

  it('starts a new piece at each paragraph', () => {
    expect(speechChunks('First.\n\nSecond.')).toEqual(['First.', 'Second.']);
  });
});
