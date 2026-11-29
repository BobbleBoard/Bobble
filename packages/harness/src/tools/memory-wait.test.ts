import { describe, expect, it } from 'vitest';
import { hasMemoryWait, MEMORY_WAIT_PREFIX, memoryWaitLine } from './memory-wait';

describe('memoryWaitLine', () => {
  it('says why, that it starts by itself, and for 3D the one lever that helps', () => {
    const line = memoryWaitLine(
      'Waiting for memory — needs about 15.2 GB and only 7.8 GB is available',
      '3d',
    );
    expect(line.startsWith(MEMORY_WAIT_PREFIX)).toBe(true);
    expect(line).toContain('needs about 15.2 GB and only 7.8 GB is available');
    expect(line).toContain('It starts by itself as soon as there is room');
    expect(line).toContain(
      'A different finish needs the same memory; resolution "low" needs less.',
    );
  });

  it('a picture gets no resolution advice', () => {
    const line = memoryWaitLine('needs about 8.3 GB and only 5.1 GB is available', 'picture');
    expect(line).toBe(
      'Waiting for memory — needs about 8.3 GB and only 5.1 GB is available. It starts by itself as soon as there is room — carry on with other work meanwhile.',
    );
  });

  it('is found in output only at the start of a line', () => {
    expect(hasMemoryWait('starting\nWaiting for memory — needs 8 GB.\n')).toBe(true);
    expect(hasMemoryWait('the log says: Waiting for memory')).toBe(false);
  });
});
