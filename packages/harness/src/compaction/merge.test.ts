import { describe, expect, it } from 'vitest';
import { budgetUserWords, mergeSections, recordFromSummary } from './merge';
import { renderCheckpoint } from './render';
import { emptySections } from './sections';
import type { SummaryRecord, SummarySections } from './types';

const sections = (s: Partial<SummarySections>): SummarySections => ({ ...emptySections(), ...s });

describe('the incremental update', () => {
  const previous = sections({
    goal: ['Build a weather dashboard'],
    constraints: ['Dark theme', 'No frameworks'],
    done: ['Skeleton in weather.html'],
    open: ['Forecast panel', 'Wire the data'],
    next: ['Write the forecast panel'],
  });

  it('keeps every earlier constraint, whatever the new summary forgot', () => {
    const next = sections({ constraints: ['Celsius only'] });
    const merged = mergeSections(previous, next);
    expect(merged.constraints).toEqual(['Dark theme', 'No frameworks', 'Celsius only']);
    expect(merged.goal).toEqual(['Build a weather dashboard']);
  });

  it('drops a repeat that differs only in case and bullets', () => {
    const merged = mergeSections(previous, sections({ constraints: ['- dark theme.'] }));
    expect(merged.constraints).toEqual(['Dark theme', 'No frameworks']);
  });

  it('takes the newer open tasks and next step as the current state', () => {
    const merged = mergeSections(
      previous,
      sections({ open: ['Wire the data'], next: ['Fetch the API'] }),
    );
    expect(merged.open).toEqual(['Wire the data']);
    expect(merged.next).toEqual(['Fetch the API']);
  });

  it('keeps the older open tasks when the newer says nothing, less what is now done', () => {
    const merged = mergeSections(previous, sections({ done: ['Forecast panel'] }));
    expect(merged.open).toEqual(['Wire the data']);
    expect(merged.done).toEqual(['Skeleton in weather.html', 'Forecast panel']);
  });

  it('counts checkpoints, unions files by path and carries the user words', () => {
    const first = recordFromSummary(
      previous,
      {
        userWords: ['Make it dark.'],
        files: [{ path: 'weather.html', ops: ['wrote'] }],
        errors: [],
      },
      null,
      500,
    );
    const second = recordFromSummary(
      sections({ files: ['style.css: the theme'] }),
      {
        userWords: ['Use Celsius.'],
        files: [
          { path: 'weather.html', ops: ['edited'] },
          { path: 'style.css', ops: ['wrote'] },
        ],
        errors: [],
      },
      first,
      500,
    );
    expect(second.checkpoint).toBe(2);
    expect(second.files).toEqual([
      { path: 'weather.html', ops: ['wrote', 'edited'] },
      { path: 'style.css', ops: ['wrote'] },
    ]);
    expect(second.userWords).toEqual(['Make it dark.', 'Use Celsius.']);
  });
});

describe('the user words budget', () => {
  it('keeps the newest whole and cuts or drops the oldest, with a count', () => {
    const words = ['a'.repeat(4000), 'b'.repeat(400), 'the latest instruction'];
    const kept = budgetUserWords(words, 200);
    expect(kept.at(-1)).toBe('the latest instruction');
    expect(kept.at(-2)).toBe('b'.repeat(400));
    expect(kept[0]).toMatch(/^\(1 earlier message from the user not kept here\)$|^a+…$/);
  });
});

describe('the rendered checkpoint', () => {
  const record: SummaryRecord = {
    version: 1,
    checkpoint: 3,
    sections: sections({ goal: ['Build it'], files: ['weather.html: the page'] }),
    userWords: ['Make it dark.\nAnd quick.'],
    files: [
      { path: 'weather.html', ops: ['wrote'] },
      { path: 'src/style.css', ops: ['edited'] },
      { path: 'README.md', ops: ['read'] },
    ],
  };

  it('is the same bytes every time', () => {
    expect(renderCheckpoint(record)).toBe(renderCheckpoint(structuredClone(record)));
  });

  it('adds the files the tool calls wrote that the summary did not name', () => {
    const text = renderCheckpoint(record);
    expect(text.startsWith('[Checkpoint 3:')).toBe(true);
    expect(text).toContain('- src/style.css (edited)');
    expect(text).not.toContain('README.md'); // only read: not part of the trail
    expect(text.match(/weather\.html/g)).toHaveLength(1);
    expect(text).toContain('> Make it dark.\n> And quick.');
    expect(text).toContain('## Errors and fixes\n- (none)');
  });
});
