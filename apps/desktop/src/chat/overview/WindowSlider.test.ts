import { describe, expect, it } from 'vitest';
import { formatWindow, windowRungs } from './WindowSlider';

describe('windowRungs', () => {
  it('runs from the floor to what fits, with the live window placed in order', () => {
    expect(windowRungs(262_144, [131_072])).toEqual([
      8_192, 12_288, 16_384, 24_576, 32_768, 49_152, 65_536, 98_304, 131_072, 196_608, 262_144,
    ]);
    // A window off the ladder (an override clamped to fit) still has a notch.
    expect(windowRungs(65_536, [40_000])).toContain(40_000);
  });
  it('never offers more than fits', () => {
    expect(Math.max(...windowRungs(32_768, [65_536]))).toBe(32_768);
  });
});

describe('formatWindow', () => {
  it('says a rung the way people do', () => {
    expect(formatWindow(131_072)).toBe('128k');
    expect(formatWindow(196_608)).toBe('192k');
    expect(formatWindow(49_152)).toBe('48k');
    expect(formatWindow(1_048_576)).toBe('1M');
  });
});
