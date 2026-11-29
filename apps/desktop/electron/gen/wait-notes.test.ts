import { describe, expect, it } from 'vitest';
import { isWaitingNote, memoryRefusal, waitingNote } from './wait-notes';

describe('wait-notes', () => {
  it('the card line and its test agree', () => {
    const line = waitingNote('needs about 8.3 GB and only 5.1 GB is available');
    expect(line).toBe('Waiting for memory — needs about 8.3 GB and only 5.1 GB is available');
    expect(isWaitingNote(line)).toBe(true);
    expect(isWaitingNote('Drawing the picture (step 3/8)…')).toBe(false);
    expect(isWaitingNote(undefined)).toBe(false);
  });

  it('a refusal names the cheaper resolution and says the finish is no lever', () => {
    // MEASURED 2026-11-29: a Spark 4B read the old refusal as "this Mac has only
    // ~10 GB" and retried with a lighter finish, which needs the same memory.
    const text = memoryRefusal('needs about 15.2 GB and only 7.8 GB is available', {
      resolution: 'low',
      gb: 8.4,
    });
    expect(text).toContain('needs about 15.2 GB and only 7.8 GB is available');
    expect(text).toContain('The finish (pbr, color or grey) does not change how much it needs.');
    expect(text).toContain('Resolution "low" needs about 8.4 GB.');
    expect(text).toContain('close one, or wait a minute and ask again');
  });

  it('with no cheaper resolution it names only what is left', () => {
    const text = memoryRefusal('needs about 8.4 GB and only 6.0 GB is available');
    expect(text).not.toContain('Resolution');
    expect(text).toMatch(/needs\. It also fits once other apps give memory back/);
  });
});
