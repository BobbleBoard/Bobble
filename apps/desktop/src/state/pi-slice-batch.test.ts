/**
 * Streamed deltas land once a frame (d57 item 5): the same thread as one update per
 * delta, in the same order, and nothing waits behind any other event.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createPiSink, usePiStore } from './pi-slice';

const userMsg = { kind: 'user' as const, id: 'u1', text: 'hi', timestamp: 1 };

/** A frame the test runs by hand. */
function handFrame() {
  const waiting: Array<() => void> = [];
  return {
    frame: (flush: () => void) => {
      waiting.push(flush);
      return () => {
        const i = waiting.indexOf(flush);
        if (i !== -1) waiting.splice(i, 1);
      };
    },
    run: () => {
      for (const f of waiting.splice(0)) f();
    },
    waiting: () => waiting.length,
  };
}

beforeEach(() => {
  usePiStore.setState({ messages: [userMsg], bgRun: null, runningToolCalls: [] });
});

const blocksOf = () => {
  const m = usePiStore.getState().messages.at(-1);
  return m?.kind === 'assistant' ? m.blocks : [];
};

describe('deltas, once a frame', () => {
  it('wait for the frame, then land as the unbatched sink would have written them', () => {
    const f = handFrame();
    const sink = createPiSink(usePiStore, { frame: f.frame });
    sink.beginAssistantTurn('a1');
    let updates = 0;
    const off = usePiStore.subscribe(() => {
      updates += 1;
    });
    sink.appendThinkingDelta('a1', 'let me ');
    sink.appendThinkingDelta('a1', 'think');
    sink.appendTextDelta('a1', 'Hel');
    sink.appendTextDelta('a1', 'lo');
    expect(updates).toBe(0);
    expect(f.waiting()).toBe(1);
    f.run();
    off();
    expect(updates).toBe(1);
    const batched = blocksOf();

    usePiStore.setState({ messages: [userMsg] });
    const plain = createPiSink();
    plain.beginAssistantTurn('a1');
    plain.appendThinkingDelta('a1', 'let me ');
    plain.appendThinkingDelta('a1', 'think');
    plain.appendTextDelta('a1', 'Hel');
    plain.appendTextDelta('a1', 'lo');
    expect(batched).toEqual(blocksOf());
    expect(batched).toEqual([
      { type: 'thinking', thinking: 'let me think' },
      { type: 'text', text: 'Hello' },
    ]);
  });

  it('any other event applies the waiting deltas first', () => {
    const f = handFrame();
    const sink = createPiSink(usePiStore, { frame: f.frame });
    sink.beginAssistantTurn('a1');
    sink.appendTextDelta('a1', 'Done.');
    sink.beginToolCall('a1', { type: 'toolCall', id: 'c1', name: 'read', arguments: {} });
    sink.appendToolCallArgs('a1', 'c1', '{"pa');
    sink.appendToolCallArgs('a1', 'c1', 'th":"x"}');
    sink.endTurn('a1', 'stop');
    // No frame ran: endTurn flushed, in order.
    const blocks = blocksOf();
    expect(blocks[0]).toEqual({ type: 'text', text: 'Done.' });
    expect(blocks[1]).toMatchObject({ type: 'toolCall', id: 'c1', argsText: '{"path":"x"}' });
    expect(f.waiting()).toBe(0);
  });

  it("starts the reply's clock at its first delta, not at the frame", async () => {
    const f = handFrame();
    const sink = createPiSink(usePiStore, { frame: f.frame });
    sink.beginAssistantTurn('a1');
    const before = Date.now();
    sink.appendTextDelta('a1', 'x');
    await new Promise((r) => setTimeout(r, 30));
    f.run();
    const m = usePiStore.getState().messages.at(-1);
    const at = m?.kind === 'assistant' ? (m.firstTokenAt ?? 0) : 0;
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThan(before + 25);
  });

  it('a background run still gets its deltas', () => {
    const f = handFrame();
    usePiStore.setState({
      bgRun: { sessionFile: '/A.jsonl', messages: [userMsg], streaming: true, title: 'A' },
    });
    const sink = createPiSink(usePiStore, { frame: f.frame });
    sink.beginAssistantTurn('a1');
    sink.appendTextDelta('a1', 'in the background');
    f.run();
    expect(JSON.stringify(usePiStore.getState().bgRun?.messages)).toContain('in the background');
    expect(JSON.stringify(usePiStore.getState().messages)).not.toContain('in the background');
  });
});
