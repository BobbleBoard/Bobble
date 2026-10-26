import type { ChatMsg } from '@bobble/engine';
import { describe, expect, it } from 'vitest';
import { replyTokensPerSecond } from './reply-speed';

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
