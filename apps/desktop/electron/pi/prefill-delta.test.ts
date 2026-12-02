/**
 * A prime sends only the messages after the ones main already holds, and main
 * rebuilds exactly the messages the renderer meant.
 */
import { describe, expect, it } from 'vitest';
import { type HeldPrime, primeMessagesFrom, primeRequestParts } from './prefill-delta';

const system = { role: 'system', content: 'sys' };
const turn1 = { role: 'user', content: 'hi' };
const reply1 = { role: 'assistant', content: 'hello' };

describe('a prime and the next', () => {
  it('the first goes whole', () => {
    const parts = primeRequestParts(null, [system, turn1, reply1], 'a:1');
    expect(parts).toEqual({ messages: [system, turn1, reply1], token: 'a:1' });
    expect(primeMessagesFrom(undefined, parts)).toEqual([system, turn1, reply1]);
  });

  it('a typed prime sends only the draft, and main rebuilds the same objects', () => {
    const history = [system, turn1, reply1];
    const first = primeRequestParts(null, history, 'a:1');
    const held: HeldPrime = { token: 'a:1', messages: primeMessagesFrom(undefined, first) ?? [] };
    const draft = { role: 'user', content: 'What abo' };
    const next = primeRequestParts({ token: 'a:1', messages: history }, [...history, draft], 'a:2');
    expect(next.base).toEqual({ token: 'a:1', keep: 3 });
    expect(next.messages).toEqual([draft]);
    const whole = primeMessagesFrom(held, next);
    expect(whole).toEqual([system, turn1, reply1, draft]);
    // The kept messages are the very objects main held: their encodings are kept too.
    expect(whole?.[0]).toBe(held.messages[0]);
  });

  it('a new turn shares only what is the same object', () => {
    const before = [system, turn1, reply1];
    const after = [system, { ...turn1 }, reply1, { role: 'user', content: 'next' }];
    const parts = primeRequestParts({ token: 'a:1', messages: before }, after, 'a:2');
    expect(parts.base).toEqual({ token: 'a:1', keep: 1 });
    expect(parts.messages).toHaveLength(3);
  });

  it('nothing shared: whole again', () => {
    const parts = primeRequestParts({ token: 'a:1', messages: [system] }, [{ ...system }], 'a:2');
    expect(parts.base).toBeUndefined();
    expect(parts.messages).toHaveLength(1);
  });

  it('a base main does not hold is refused, so the renderer sends the whole', () => {
    const req = { messages: [turn1], base: { token: 'a:1', keep: 1 } };
    expect(primeMessagesFrom(undefined, req)).toBeNull();
    expect(primeMessagesFrom({ token: 'other:1', messages: [system] }, req)).toBeNull();
    expect(
      primeMessagesFrom(
        { token: 'a:1', messages: [system] },
        { ...req, base: { token: 'a:1', keep: 2 } },
      ),
    ).toBeNull();
  });
});
