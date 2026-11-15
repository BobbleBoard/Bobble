import { describe, expect, it } from 'vitest';
import { contextLine, untilAutoCompact } from './context-words';

describe('the context ring words', () => {
  it('reads used/window, the word context, and the percent', () => {
    expect(contextLine(6100, 16384, 37.2)).toBe('6.1k/16.4k context · 37%');
    expect(contextLine(940, 32768, 2.9)).toBe('940/32.8k context · 3%');
  });

  it('falls back to the percent alone when the window is unknown', () => {
    expect(contextLine(0, 0, 41)).toBe('Context · 41%');
  });

  it('counts down to the line the harness compacts at', () => {
    // 16,384: the reserve is 2,048 (an eighth), so it compacts above 14,336.
    expect(untilAutoCompact(6100, 16384)).toBe('8.2k until auto-compact');
    // 32,768: 4,096 reserved, compacts above 28,672.
    expect(untilAutoCompact(20_000, 32768)).toBe('8.7k until auto-compact');
  });

  it('says it is due once past the line, and nothing when it cannot count', () => {
    expect(untilAutoCompact(15_000, 16384)).toBe('Auto-compacts next turn');
    expect(untilAutoCompact(0, 16384)).toBeNull();
    expect(untilAutoCompact(6100, 0)).toBeNull();
  });
});
