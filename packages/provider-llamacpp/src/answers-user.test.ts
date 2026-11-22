import { describe, expect, it } from 'vitest';
import { answersTheUser } from './stream.js';

describe('answersTheUser', () => {
  it('is true for the user message and the harness notes after it', () => {
    expect(answersTheUser([{ role: 'system' }, { role: 'user', content: 'hi' }])).toBe(true);
    expect(
      answersTheUser([
        { role: 'system' },
        { role: 'user', content: 'make a texture' },
        { role: 'user', content: 'Working folder: …' },
      ]),
    ).toBe(true);
  });
  it('is false after a tool result, and after an image a tool returned', () => {
    expect(
      answersTheUser([{ role: 'user', content: 'x' }, { role: 'assistant' }, { role: 'tool' }]),
    ).toBe(false);
    expect(
      answersTheUser([
        { role: 'user', content: 'x' },
        { role: 'assistant' },
        { role: 'tool' },
        { role: 'user', content: [{ type: 'text', text: '[image returned by present]' }] },
      ]),
    ).toBe(false);
  });
});
