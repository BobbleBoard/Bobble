import { describe, expect, it } from 'vitest';
import { historyOf } from './hook.js';
import {
  fallbackTerms,
  healthClosing,
  healthOpening,
  healthQuestion,
  healthSystem,
  parseTerms,
  wantsHealthRoute,
} from './route.js';
import type { HealthSource } from './sources.js';

describe('which messages go to the health model', () => {
  it('takes a plain health question', () => {
    expect(wantsHealthRoute('How much ibuprofen can an adult take in a day?')).toBe(true);
    expect(wantsHealthRoute('What are the common side effects of sertraline?')).toBe(true);
    expect(wantsHealthRoute('I took too many pills, what do I do')).toBe(true);
  });
  it('leaves work with the chat’s model, which has the tools', () => {
    expect(wantsHealthRoute('Write my notes on sertraline side effects into notes.md')).toBe(false);
    expect(wantsHealthRoute('Research the prognosis of glaucoma and make a deck')).toBe(false);
    expect(wantsHealthRoute('Does this function have side effects?')).toBe(false);
  });
  it('leaves what is not about health, and anything longer than a question', () => {
    expect(wantsHealthRoute('How tall is the Eiffel Tower?')).toBe(false);
    expect(wantsHealthRoute(`What is the dosage of aspirin? ${'x'.repeat(700)}`)).toBe(false);
  });
});

describe('search terms', () => {
  it('reads the model’s line', () => {
    expect(parseTerms('ibuprofen, maximum daily dose, adult\nmore')).toEqual([
      'ibuprofen',
      'maximum daily dose',
      'adult',
    ]);
    expect(parseTerms('1. "Sertraline"; side effects; Sertraline')).toEqual([
      'sertraline',
      'side effects',
    ]);
  });
  it('drops a sentence, which is not a search term', () => {
    expect(parseTerms('My mother Ana has been taking sertraline since May')).toEqual([]);
  });
  it('falls back on the question’s own words', () => {
    expect(fallbackTerms('How much ibuprofen can an adult take in a day?')).toEqual(['ibuprofen']);
  });
});

const SOURCE: HealthSource = {
  title: 'Pain Relievers',
  url: 'https://medlineplus.gov/painrelievers.html',
  publisher: 'MedlinePlus (NIH)',
  text: 'Pain relievers reduce pain.',
};

describe('what the health model is told', () => {
  it('numbers the sources, and asks for citations last', () => {
    const s = healthSystem([SOURCE], false);
    expect(s).toContain('Source [1] Pain Relievers (MedlinePlus (NIH)):');
    expect(s).toContain('over-the-counter limit first');
    expect(healthQuestion('How much?', [SOURCE])).toContain('like [1]');
  });
  it('nothing found is never hidden', () => {
    expect(healthSystem([], false)).toContain('from memory');
    expect(healthQuestion('How much?', [])).toBe('How much?');
  });
  it('an emergency opens in the app’s own words', () => {
    expect(healthOpening(true)).toContain('Call your local emergency number now');
    expect(healthOpening(false)).toBeUndefined();
  });
});

describe('how the reply ends', () => {
  it('lists only what it cited', () => {
    const other = { ...SOURCE, title: 'Other', url: 'https://x.test/' };
    const c = healthClosing('Take with food [2].', [other, SOURCE], 'MedGemma');
    expect(c).toContain('2. [Pain Relievers](https://medlineplus.gov/painrelievers.html)');
    expect(c).not.toContain('Other');
    expect(c).toContain('Answered by MedGemma');
  });
  it('says so when nothing was cited or nothing was found', () => {
    expect(healthClosing('Take with food.', [SOURCE], 'M')).toContain('did not cite');
    expect(healthClosing('Take with food.', [], 'M')).toContain('has nothing on this');
  });
});

describe('the last few turns', () => {
  it('text only, the last four messages, without tool results', () => {
    const entry = (role: string, content: unknown) => ({
      type: 'message',
      message: { role, content },
    });
    const said = historyOf([
      entry('user', 'one'),
      entry('assistant', [
        { type: 'text', text: 'two' },
        { type: 'toolCall', name: 'bash' },
      ]),
      entry('toolResult', [{ type: 'text', text: 'hidden' }]),
      entry('user', [{ type: 'text', text: 'three' }]),
      entry('assistant', [{ type: 'thinking', thinking: 'hm' }]),
      entry('assistant', [{ type: 'text', text: 'four' }]),
      entry('user', 'five'),
      { type: 'compaction' },
    ]);
    expect(said.map((s) => s.content)).toEqual(['two', 'three', 'four', 'five']);
  });
});
