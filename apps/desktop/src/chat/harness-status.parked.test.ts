import { describe, expect, it } from 'vitest';
import { prefillLabel } from './harness-status';

describe('prefillLabel', () => {
  it('names a chat model parked for a generation before any other cause', () => {
    expect(prefillLabel({ parked: true, loadingCapability: 'browser' })).toBe(
      'Making room for a generation',
    );
    expect(prefillLabel({ parked: true, parkedReason: 'idle' })).toBe('Loading model');
  });

  /* The app's own waits (server boot, prompt warm-up) are the top bar's to
     name; a turn's wait never guesses them. */
  it('never names a boot wait — no "Starting up" from a guess', () => {
    expect(prefillLabel({})).toBe('Processing');
    expect(prefillLabel({ generic: 'Reading your conversation' })).toBe(
      'Reading your conversation',
    );
    expect(prefillLabel({ loadingCapability: 'browser' })).toMatch(/^Loading .* tools$/);
  });
});
