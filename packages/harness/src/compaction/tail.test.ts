import type { Message } from '@mariozechner/pi-ai';
import { describe, expect, it } from 'vitest';
import { IMAGE_TOKENS, messageTokens, sum } from './estimate';
import { call, conversation, readStep, result, user } from './fixtures';
import { compactContext } from './fold';
import { MASK_MARKER } from './mask';
import { planCompaction, startsTurn, verbatimTail } from './plan';
import { policyFor } from './policy';

const tokensOf = (ms: readonly Message[]) => ms.map(messageTokens);
const FLOOR = { keepRecentSteps: 1, tailPictures: 99 };

/** A look step: a `read` of a picture, with the picture. */
function lookStep(n: number): Message[] {
  return [
    call(`p${n}`, 'read', { path: `frames/f${n}.png` }),
    result(`p${n}`, 'read', `frames/f${n}.png — a picture, below.`, { picture: true }),
  ];
}

describe('the verbatim tail: as much as fits, up to the cap', () => {
  it('keeps the most steps whose cost fits the budget, and not one more', () => {
    const messages = conversation(20, 4000);
    const tokens = tokensOf(messages);
    const step = sum(tokens, 2, 4);
    const tail = verbatimTail(messages, 2, tokens, step * 5 + 10, FLOOR);
    expect(messages.length - tail.start).toBe(10); // five whole steps
    expect(tail.tokens).toBeLessThanOrEqual(step * 5 + 10);
    expect(sum(tokens, tail.start - 2)).toBeGreaterThan(step * 5 + 10); // a sixth would not fit
  });

  it('keeps the floor whatever it costs', () => {
    const messages = conversation(6, 40_000);
    const tail = verbatimTail(messages, 2, tokensOf(messages), 100, { ...FLOOR, keepRecentSteps: 2 });
    expect(messages.length - tail.start).toBe(4);
  });

  it('a budget of 0 is the floor alone (the old fixed tail)', () => {
    const messages = conversation(8);
    const tail = verbatimTail(messages, 2, tokensOf(messages), 0, { ...FLOOR, keepRecentSteps: 3 });
    expect(messages.length - tail.start).toBe(6);
  });
});

describe('the verbatim tail: cut at the nearest turn end', () => {
  /** Two turns: the task with 6 steps, then the person's follow-up with 6 more. */
  function twoTurns(): Message[] {
    const out = conversation(6, 4000);
    out.push(user('Now make the header sticky.'));
    for (let i = 10; i < 16; i++) out.push(...readStep(i, 4000));
    return out;
  }

  it('snaps forward to the start of the person\'s next message when that keeps over half', () => {
    const messages = twoTurns();
    const tokens = tokensOf(messages);
    const turnStart = messages.findIndex((m, i) => i > 1 && m.role === 'user');
    // A budget that would reach two steps back into the first turn.
    const budget = sum(tokens, turnStart - 4);
    const tail = verbatimTail(messages, 2, tokens, budget, FLOOR);
    expect(tail.start).toBe(turnStart);
    expect(startsTurn(messages[tail.start])).toBe(true);
  });

  it('keeps the step cut when the turn start would give up more than half (one long agent turn)', () => {
    const messages = twoTurns();
    const tokens = tokensOf(messages);
    const turnStart = messages.findIndex((m, i) => i > 1 && m.role === 'user');
    // Only the last two steps fit; the turn start is twelve messages back, beyond the budget,
    // and the next turn start after the cut does not exist.
    const budget = sum(tokens, messages.length - 4);
    const tail = verbatimTail(messages, 2, tokens, budget, FLOOR);
    expect(tail.start).toBe(messages.length - 4);
    expect(tail.start).toBeGreaterThan(turnStart);
  });

  it('never takes the harness\'s own words, or a checkpoint, for a turn', () => {
    expect(startsTurn(user('<harness>\nThis turn you have run the same 3 commands …\n</harness>'))).toBe(false);
    expect(startsTurn(user('Now make the header sticky.'))).toBe(true);
    const messages = conversation(4, 4000);
    messages.push(user('<harness>\nkeep going\n</harness>'));
    for (let i = 10; i < 14; i++) messages.push(...readStep(i, 4000));
    const tokens = tokensOf(messages);
    const note = messages.findIndex((m, i) => i > 1 && m.role === 'user');
    const tail = verbatimTail(messages, 2, tokens, sum(tokens, note - 2), FLOOR);
    expect(tail.start).not.toBe(note); // a step boundary, not the note
  });
});

describe('the verbatim tail: only the newest pictures stay', () => {
  it('drops the older pictures in the tail to a note and counts the saving', () => {
    const messages = conversation(0);
    for (let i = 0; i < 6; i++) messages.push(...lookStep(i));
    const tokens = tokensOf(messages);
    const tail = verbatimTail(messages, 2, tokens, 1_000_000, { keepRecentSteps: 1, tailPictures: 2 });
    expect(tail.start).toBe(2);
    expect(tail.dropPictures).toEqual(['p0', 'p1', 'p2', 'p3']);
    expect(sum(tokens, 2) - tail.tokens).toBeGreaterThan(4 * (IMAGE_TOKENS - 50));
  });

  it('applies the drops: the text stays, the picture becomes a note that says how to get it back', () => {
    const messages = conversation(0);
    for (let i = 0; i < 3; i++) messages.push(...lookStep(i));
    const p = policyFor(32_768, 0, { tailPictures: 1 });
    const plan = { ...planCompaction({ messages, fixedTokens: 0 }, p), dropPictures: ['p0'] };
    const out = compactContext({ systemPrompt: 's', messages }, plan, { maskedCallIds: new Set() });
    const r = out.messages[3];
    expect(r?.role).toBe('toolResult');
    const parts = (r as { content: { type: string; text?: string }[] }).content;
    expect(parts.some((c) => c.type === 'image')).toBe(false);
    expect(parts[0]?.text).toBe('frames/f0.png — a picture, below.');
    expect(parts[1]?.text).toContain(MASK_MARKER);
    expect(parts[1]?.text).toContain('read frames/f0.png again to see it');
    expect(out.messages[7]).toBe(messages[7]); // the newest picture untouched, same object
  });
});

describe('the verbatim tail in a fold', () => {
  it('a fold on a big window keeps up to the cap verbatim, cut at a step', () => {
    const p = policyFor(184_320, 6000);
    expect(p.tailTokens).toBe(48_000);
    const messages = conversation(200, 4000);
    const plan = planCompaction({ messages, fixedTokens: 6000 }, { ...p, allowSummary: true });
    expect(plan.stage).not.toBe('none');
    const kept = sum(tokensOf(messages), plan.tailStart);
    expect(kept).toBeLessThanOrEqual(48_000);
    expect(kept).toBeGreaterThan(48_000 - sum(tokensOf(messages), 2, 4)); // within one step of the cap
  });

  it('on a small window the room under the low-water mark binds before the cap', () => {
    const p = policyFor(32_768, 6000);
    const messages = conversation(60, 4000);
    const plan = planCompaction({ messages, fixedTokens: 6000 }, p);
    const kept = sum(tokensOf(messages), plan.tailStart);
    const room = Math.floor(p.window * p.lowWater) - 6000 - sum(tokensOf(messages), 0, 2) - p.summaryTokens - p.userWordsTokens;
    expect(kept).toBeLessThanOrEqual(Math.max(room, sum(tokensOf(messages), messages.length - 2)));
    expect(kept).toBeLessThan(p.tailTokens);
  });
});
