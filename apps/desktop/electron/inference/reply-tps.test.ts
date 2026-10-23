import { describe, expect, it } from 'vitest';
import { noteReplyTpsLines, onReplyTps } from './reply-tps';

/* MEASURED 2026-10-23: the server's own timing line never reached the worker
   for the app's streamed requests, so status metrics stayed null and the
   low-power floor had nothing to read. pi's [pi-tps] lines are the source. */
describe('a finished reply’s speed from pi’s [pi-tps] lines', () => {
  it('hands on only the finished line, as tok/s', () => {
    const seen: number[] = [];
    onReplyTps((t) => seen.push(t));
    noteReplyTpsLines(
      '[pi-tps] tok=10 ms=200 done=0\nsomething else\n[pi-tps] tok=530 ms=10000 done=1\n',
    );
    expect(seen).toEqual([53]);
  });

  it('ignores a reply too short to time', () => {
    const seen: number[] = [];
    onReplyTps((t) => seen.push(t));
    noteReplyTpsLines('[pi-tps] tok=3 ms=40 done=1');
    expect(seen).toEqual([]);
  });
});
