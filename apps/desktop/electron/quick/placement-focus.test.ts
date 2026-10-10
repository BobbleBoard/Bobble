import { describe, expect, it } from 'vitest';
import { focusReturnDecision, type PreviousApp } from './focus-return';
import { PANEL_CONTENT, PANEL_INSET, PANEL_SIZES, panelBounds, resizeInPlace } from './placement';

describe('panelBounds', () => {
  const laptop = { x: 0, y: 25, width: 1512, height: 875 };

  it('centres horizontally, the visible panel a fifth of the way down', () => {
    const b = panelBounds(laptop, 'compact');
    expect(b.width).toBe(PANEL_SIZES.compact.width);
    expect(b.x).toBe(Math.round((1512 - b.width) / 2));
    expect(b.y + PANEL_INSET.top).toBe(Math.round(25 + 875 * 0.2));
  });

  it('compact and expanded are one frame: nothing resizes when an answer arrives', () => {
    expect(PANEL_SIZES.compact).toEqual(PANEL_SIZES.expanded);
    expect(panelBounds(laptop, 'compact')).toEqual(panelBounds(laptop, 'expanded'));
    expect(PANEL_SIZES.expanded.width).toBe(PANEL_CONTENT.normal.width + PANEL_INSET.side * 2);
  });

  it('lands on a display left of the main one', () => {
    const b = panelBounds({ x: -1920, y: -120, width: 1920, height: 1055 }, 'expanded');
    expect(b.x).toBe(-1920 + Math.round((1920 - PANEL_SIZES.expanded.width) / 2));
    expect(b.y + PANEL_INSET.top).toBe(Math.round(-120 + 1055 * 0.2));
  });

  it('cuts a frame that would run off the bottom rather than moving the field', () => {
    const b = panelBounds(laptop, 'large');
    expect(b.y + PANEL_INSET.top).toBe(Math.round(25 + 875 * 0.2));
    expect(b.height).toBeLessThan(PANEL_SIZES.large.height);
    expect(b.y + b.height - PANEL_INSET.bottom).toBe(25 + 875 - 16);
  });

  it('keeps the visible panel on a tiny display, pushed up rather than off the bottom', () => {
    const small = { x: 0, y: 0, width: 800, height: 600 };
    const b = panelBounds(small, 'large');
    expect(b.y + b.height - PANEL_INSET.bottom).toBeLessThanOrEqual(600 - 16);
    expect(b.x + PANEL_INSET.side).toBeGreaterThanOrEqual(16);
    expect(b.x + b.width - PANEL_INSET.side).toBeLessThanOrEqual(800 - 16);
  });
});

describe('resizeInPlace', () => {
  const area = { x: 0, y: 25, width: 1512, height: 875 };

  it('keeps the top and the horizontal centre going large', () => {
    const normal = panelBounds(area, 'expanded');
    const grown = resizeInPlace(normal, 'large', area);
    expect(grown.y).toBe(normal.y);
    expect(grown.x + grown.width / 2).toBeCloseTo(normal.x + normal.width / 2, 0);
    expect(grown.width).toBe(PANEL_SIZES.large.width);
  });

  it('slides a panel with no room under it up so it stays on screen', () => {
    const low = { x: 400, y: 700, width: PANEL_SIZES.expanded.width, height: 656 };
    const grown = resizeInPlace(low, 'large', area);
    expect(grown.y).toBeLessThan(700);
    expect(grown.y + grown.height - PANEL_INSET.bottom).toBeLessThanOrEqual(25 + 875 - 16);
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
