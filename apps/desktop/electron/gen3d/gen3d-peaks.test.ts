import { describe, expect, it } from 'vitest';
import { generatePeakGB } from './gen3d-peaks';

describe('the 3D chain admits on its measured peaks', () => {
  it('512: TRELLIS alone, or with Hi3D (whose texture pass can paint from the picture)', () => {
    expect(generatePeakGB('low', false)).toBe(8.4);
    expect(generatePeakGB(undefined, false)).toBe(8.4);
    expect(generatePeakGB('low', true)).toBe(14.4);
  });

  it('1024 cascade: geometry is the peak, with or without Hi3D', () => {
    expect(generatePeakGB('medium', false)).toBe(15.2);
    expect(generatePeakGB('medium', true)).toBe(15.2);
  });

  it('1536 was not measured: no peak, so it keeps the estimate', () => {
    expect(generatePeakGB('high', false)).toBeNull();
  });
});
