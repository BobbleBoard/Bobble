import { describe, expect, it } from 'vitest';
import { answersTheUser, thinkCap } from './stream.js';

describe('thinkCap', () => {
  it('defaults, overrides, and turns off', () => {
    expect(thinkCap(undefined, 3072)).toBe(3072);
    expect(thinkCap('', 3072)).toBe(3072);
    expect(thinkCap('2048', 3072)).toBe(2048);
    expect(thinkCap('0', 3072)).toBe(0);
    expect(thinkCap('nope', 3072)).toBe(0);
  });
});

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
