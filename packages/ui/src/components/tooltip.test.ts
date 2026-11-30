import { describe, expect, it } from 'vitest';
import { focusCameFromTab, noteTabForTest } from './tooltip.tsx';

/**
 * A tooltip opens on focus only when Tab brought the focus (D74, the user's
 * recording, 2026-11-29: a name popped up after a menu closed, and when the window
 * came back). Focus a menu or the window hands back is not Tab's.
 */
describe('focusCameFromTab', () => {
  it('is true right after Tab', () => {
    noteTabForTest(1000);
    expect(focusCameFromTab(1010)).toBe(true);
    expect(focusCameFromTab(1500)).toBe(true);
  });

  it('is false once the moment has passed (the window returning later)', () => {
    noteTabForTest(1000);
    expect(focusCameFromTab(1700)).toBe(false);
    expect(focusCameFromTab(60_000)).toBe(false);
  });

  it('is false when there was no Tab (a menu handing focus back after a click)', () => {
    noteTabForTest(Number.NEGATIVE_INFINITY);
    expect(focusCameFromTab(5)).toBe(false);
  });
});
