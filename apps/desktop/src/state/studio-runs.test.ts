import { describe, expect, it } from 'vitest';
import { chatOrder, useStudioRuns } from './studio-runs';

/*
 * D44 (2026-11-27): a room's results read like a chat — oldest at the top, the
 * newest by the composer — while the store keeps the newest first for everything
 * that reads `runs[0]` as the latest.
 */
describe('studio runs in chat order', () => {
  it('the store keeps the newest first; the room draws the oldest first', () => {
    useStudioRuns.getState().clear('image');
    const run = (at: number) => ({ at }) as never;
    useStudioRuns.getState().add('image', run(1));
    useStudioRuns.getState().add('image', run(2));
    useStudioRuns.getState().add('image', run(3));
    const stored = useStudioRuns.getState().runs.image as unknown as { at: number }[];
    expect(stored.map((r) => r.at)).toEqual([3, 2, 1]);
    expect(chatOrder(stored).map((r) => r.at)).toEqual([1, 2, 3]);
    // Pure: the store's array is not turned round in place.
    expect(stored.map((r) => r.at)).toEqual([3, 2, 1]);
  });
});
