import { describe, expect, it } from 'vitest';
import { foldTurnNotes } from './fold-notes.js';

const TYPES = new Set(['harness-workspace', 'harness-skill']);
const user = (content: unknown) => ({ role: 'user', content, timestamp: 1 });
const note = (customType: string, content: unknown) => ({
  role: 'custom',
  customType,
  content,
  display: false,
  timestamp: 2,
});
const fold = (m: unknown[]) =>
  foldTurnNotes(m as never, TYPES) as unknown as Record<string, unknown>[];

describe('a turn note joins the person’s message (2026-11-26, "there is no task")', () => {
  it('folds the workspace note into the request before it', () => {
    const out = fold([
      user('Make a 45-second launch film.'),
      note('harness-workspace', '<harness>\nYou work in `workspace`.\n</harness>'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.role).toBe('user');
    expect(out[0]?.content).toBe(
      'Make a 45-second launch film.\n\n<harness>\nYou work in `workspace`.\n</harness>',
    );
  });

  it('keeps a picture the person attached, and adds the note as text after it', () => {
    const out = fold([
      user([
        { type: 'text', text: 'Match this.' },
        { type: 'image', data: 'x', mimeType: 'image/png' },
      ]),
      note('harness-skill', [{ type: 'text', text: '<harness>teach</harness>' }]),
    ]);
    expect(out[0]?.content).toEqual([
      { type: 'text', text: 'Match this.' },
      { type: 'image', data: 'x', mimeType: 'image/png' },
      { type: 'text', text: '\n\n<harness>teach</harness>' },
    ]);
  });

  it('leaves other custom messages, and notes not after the person, alone', () => {
    const steer = note('harness-steer', 'keep going');
    const first = fold([note('harness-workspace', 'alone'), user('hi')]);
    expect(first).toHaveLength(2);
    const afterTool = fold([{ role: 'toolResult', content: [] }, note('harness-workspace', 'x')]);
    expect(afterTool).toHaveLength(2);
    const input = [user('hi'), steer];
    expect(foldTurnNotes(input as never, TYPES)).toBe(input);
  });

  it('gives the same messages for the same history (the cache prefix holds)', () => {
    const history = [user('a'), note('harness-workspace', 'n'), { role: 'assistant', content: [] }];
    expect(JSON.stringify(fold(history))).toBe(JSON.stringify(fold(history)));
  });
});
