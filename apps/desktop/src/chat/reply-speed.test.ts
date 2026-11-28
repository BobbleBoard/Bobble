import type { ChatMsg } from '@bobble/engine';
import { describe, expect, it } from 'vitest';
import { replyStatRows, replyStats, replyTokensPerSecond } from './reply-speed';

const usage = (output: number) =>
  ({ input: 0, output, cacheRead: 0, cacheWrite: 0, totalTokens: output, cost: {} }) as never;
const step = (output: number, first: number, end: number): ChatMsg => ({
  kind: 'assistant',
  id: `a${first}`,
  blocks: [],
  timestamp: first - 500,
  usage: usage(output),
  firstTokenAt: first,
  endedAt: end,
});

describe('replyTokensPerSecond', () => {
  it("is the reply's own tokens over its own writing time", () => {
    expect(replyTokensPerSecond([step(120, 1000, 3000)])).toBeCloseTo(60);
  });

  it('leaves out the waits between steps — a tool run is not writing', () => {
    // Two steps, 1 s and 2 s of writing, with a minute of tool run between them.
    const group: ChatMsg[] = [
      step(50, 0, 1000),
      {
        kind: 'toolResult',
        id: 't',
        toolCallId: 'c',
        toolName: 'bash',
        text: '',
        isError: false,
        timestamp: 1000,
      },
      step(100, 61_000, 63_000),
    ];
    expect(replyTokensPerSecond(group)).toBeCloseTo(50);
  });

  /* "~0 tok/s" under a reply that had plainly streamed: a number nobody measured. */
  it('says nothing when it was not measured, or too little to measure', () => {
    expect(
      replyTokensPerSecond([
        { kind: 'assistant', id: 'x', blocks: [], timestamp: 0, usage: usage(300) },
      ]),
    ).toBeUndefined();
    expect(replyTokensPerSecond([step(3, 0, 100)])).toBeUndefined();
  });
});

/*
 * D50 (the user, 2026-11-27): the bar's info — "avg prefill speed, decode, time
 * per turn avg, total time, tokens, compacts (only if >0)".
 */
describe("a reply's info", () => {
  const usage = (input: number, output: number, cacheRead = 0) =>
    ({ input, output, cacheRead, cacheWrite: 0, totalTokens: input + output + cacheRead }) as never;
  // Step 1: asked at 0, reads 2,000 tokens until its first token at 1,000 ms,
  // writes 100 until 3,000 ms and calls a tool; the result lands at 3,500.
  // Step 2: reads 500 fresh (+4,000 cached) until 4,000, writes 60 until 5,000.
  const group = [
    {
      kind: 'assistant',
      id: 'a1',
      timestamp: 10,
      blocks: [{ type: 'toolCall', id: 'c1', name: 'bash', arguments: {} }],
      usage: usage(2000, 100),
      firstTokenAt: 1000,
      endedAt: 3000,
    },
    {
      kind: 'assistant',
      id: 'a2',
      timestamp: 3600,
      blocks: [{ type: 'text', text: 'done' }],
      usage: usage(500, 60, 4000),
      firstTokenAt: 4000,
      endedAt: 5000,
    },
  ] as unknown as ChatMsg[];
  const st = replyStats(group, {
    startAt: 0,
    resultAt: (id) => (id === 'c1' ? 3500 : undefined),
    compactedAt: [2500, 99_999],
  });

  it('prefill is fresh tokens over the time to first token, step by step', () => {
    // (2000 + 500) tokens over (1000 + 500) ms.
    expect(st.prefillTps).toBeCloseTo(2500 / 1.5, 3);
  });

  it('decode, steps, time per step and in all, tokens, compactions in its span', () => {
    expect(st.decodeTps).toBeCloseTo(160 / 3, 3);
    expect(st.steps).toBe(2);
    expect(st.stepMsAvg).toBe((3000 + 1500) / 2);
    expect(st.totalMs).toBe(5000);
    expect([st.inTokens, st.cachedTokens, st.outTokens]).toEqual([2500, 4000, 160]);
    expect(st.compactions).toBe(1);
  });

  it('reads as rows, and leaves out what was not measured or is nothing', () => {
    expect(replyStatRows(st)).toEqual([
      { label: 'Prefill', value: '1667 tok/s' },
      { label: 'Decode', value: '53 tok/s' },
      { label: 'Per step', value: '2.3 s avg · 2 steps' },
      { label: 'Total', value: '5.0 s' },
      { label: 'Tokens', value: '6.5k in (4.0k cached) · 160 out' },
      { label: 'Compacted', value: 'once' },
    ]);
    const none = replyStatRows(replyStats(group, {}));
    expect(none.map((r) => r.label)).not.toContain('Compacted');
    expect(none.map((r) => r.label)).not.toContain('Total');
    // Read back from disk: no windows, no speeds.
    const disk = group.map((m) => ({ ...m, firstTokenAt: undefined, endedAt: undefined }));
    expect(
      replyStatRows(replyStats(disk as ChatMsg[], { startAt: 0 })).map((r) => r.label),
    ).toEqual(['Tokens']);
  });
});
