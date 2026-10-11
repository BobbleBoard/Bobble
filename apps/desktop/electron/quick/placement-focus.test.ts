import { describe, expect, it } from 'vitest';
import { focusReturnDecision, type PreviousApp } from './focus-return';
import {
  bottomGap,
  PANEL_CONTENT,
  PANEL_INSET,
  PANEL_SIZES,
  panelBounds,
  resizeInPlace,
} from './placement';

describe('panelBounds', () => {
  const laptop = { x: 0, y: 25, width: 1512, height: 875 };
  /** The visible panel's foot: the frame's bottom less its transparent inset. */
  const foot = (b: { y: number; height: number }) => b.y + b.height - PANEL_INSET.bottom;

  it('centres horizontally, the field near the bottom (the answer grows up from it)', () => {
    const b = panelBounds(laptop, 'compact');
    expect(b.width).toBe(PANEL_SIZES.compact.width);
    expect(b.x).toBe(Math.round((1512 - b.width) / 2));
    expect(foot(b)).toBe(25 + 875 - bottomGap(laptop));
    expect(bottomGap(laptop)).toBe(88);
  });

  it('compact and expanded are one frame: nothing resizes when an answer arrives', () => {
    expect(PANEL_SIZES.compact).toEqual(PANEL_SIZES.expanded);
    expect(panelBounds(laptop, 'compact')).toEqual(panelBounds(laptop, 'expanded'));
    expect(PANEL_SIZES.expanded.width).toBe(PANEL_CONTENT.normal.width + PANEL_INSET.side * 2);
  });

  it('lands on a display left of the main one', () => {
    const area = { x: -1920, y: -120, width: 1920, height: 1055 };
    const b = panelBounds(area, 'expanded');
    expect(b.x).toBe(-1920 + Math.round((1920 - PANEL_SIZES.expanded.width) / 2));
    expect(foot(b)).toBe(-120 + 1055 - bottomGap(area));
  });

  it('cuts a tall frame at the top rather than moving the field', () => {
    const b = panelBounds(laptop, 'large');
    expect(foot(b)).toBe(25 + 875 - bottomGap(laptop));
    expect(b.height).toBeLessThan(PANEL_SIZES.large.height);
    expect(b.y + PANEL_INSET.top).toBe(25 + 16);
  });

  it('keeps the visible panel on a tiny display', () => {
    const small = { x: 0, y: 0, width: 800, height: 600 };
    const b = panelBounds(small, 'large');
    expect(foot(b)).toBeLessThanOrEqual(600 - 16);
    expect(b.y + PANEL_INSET.top).toBeGreaterThanOrEqual(16);
    expect(b.x + PANEL_INSET.side).toBeGreaterThanOrEqual(16);
    expect(b.x + b.width - PANEL_INSET.side).toBeLessThanOrEqual(800 - 16);
  });
});

describe('resizeInPlace', () => {
  const area = { x: 0, y: 25, width: 1512, height: 875 };

  it('keeps the field (the bottom) and the horizontal centre going large', () => {
    const normal = panelBounds(area, 'expanded');
    const grown = resizeInPlace(normal, 'large', area);
    expect(grown.y + grown.height).toBe(normal.y + normal.height);
    expect(grown.x + grown.width / 2).toBeCloseTo(normal.x + normal.width / 2, 0);
    expect(grown.width).toBe(PANEL_SIZES.large.width);
  });

  it('slides a panel dragged to the very top down so it stays on screen', () => {
    const high = { x: 400, y: -200, width: PANEL_SIZES.expanded.width, height: 400 };
    const grown = resizeInPlace(high, 'large', area);
    expect(grown.y + PANEL_INSET.top).toBeGreaterThanOrEqual(25 + 16);
  });
});

describe('focusReturnDecision', () => {
  const textEdit: PreviousApp = { pid: 4242, name: 'TextEdit' };
  const base = { previous: textEdit, ownPids: [100], frontmostPid: 4242, background: false };

  it('does nothing on Esc when the app in front never changed (the panel never activated Bobble)', () => {
    expect(focusReturnDecision({ ...base, reason: 'escape' })).toEqual({ kind: 'none' });
  });

  it('hands the keyboard back on Esc if Bobble became the active app meanwhile', () => {
    expect(focusReturnDecision({ ...base, reason: 'escape', frontmostPid: 100 })).toEqual({
      kind: 'activate-previous',
      pid: 4242,
      name: 'TextEdit',
    });
  });

  it('never fights a click elsewhere', () => {
    expect(focusReturnDecision({ ...base, reason: 'blur', frontmostPid: 100 })).toEqual({
      kind: 'none',
    });
  });

  it('always puts the app in front for a paste', () => {
    expect(focusReturnDecision({ ...base, reason: 'paste' })).toEqual({
      kind: 'activate-previous',
      pid: 4242,
      name: 'TextEdit',
    });
  });

  it('goes to the main window for "Open in Bobble"', () => {
    expect(focusReturnDecision({ ...base, reason: 'open-in-main' })).toEqual({
      kind: 'focus-main',
    });
  });

  it('summoned over Bobble itself, or not knowing what was in front: nothing to give back', () => {
    expect(
      focusReturnDecision({ ...base, reason: 'paste', previous: { pid: 100, name: 'Bobble' } }),
    ).toEqual({ kind: 'none' });
    expect(
      focusReturnDecision({ ...base, reason: 'escape', previous: null, frontmostPid: 100 }),
    ).toEqual({ kind: 'none' });
  });

  it('a test run never moves focus, whatever the reason', () => {
    for (const reason of ['escape', 'blur', 'open-in-main', 'paste', 'capture'] as const) {
      expect(focusReturnDecision({ ...base, reason, background: true })).toEqual({ kind: 'none' });
    }
  });
});
