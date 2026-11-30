import { describe, expect, it } from 'vitest';
import {
  clipboardPreview,
  noteQuickUse,
  pickQuickItems,
  QUICK_ITEM_DEFAULTS,
  readQuickUsage,
} from './quick-items';

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
  } as Storage;
}

describe('quick items on the bottom bar', () => {
  const all = ['window', 'pick', 'area', 'screen', 'clipboard', 'new', 'recent'];

  it('starts with the common ones', () => {
    expect(pickQuickItems(all, {})).toEqual([...QUICK_ITEM_DEFAULTS]);
  });

  it('gives the most used their places', () => {
    expect(pickQuickItems(all, { recent: 5, pick: 2 })).toEqual(['recent', 'pick', 'area']);
  });

  it('leaves out what is not available now (no app in front: no window)', () => {
    const noFront = all.filter((id) => id !== 'window');
    expect(pickQuickItems(noFront, {})).toEqual(['area', 'clipboard', 'pick']);
  });

  it('counts each use, on this Mac only', () => {
    const s = memory();
    noteQuickUse('recent', s);
    noteQuickUse('recent', s);
    noteQuickUse('area', s);
    expect(readQuickUsage(s)).toEqual({ recent: 2, area: 1 });
  });
});

describe('the clipboard preview', () => {
  it('shows short text as it is', () => {
    expect(clipboardPreview('npm run build')).toBe('npm run build');
  });

  it('cuts long text with an ellipsis', () => {
    expect(clipboardPreview('a'.repeat(60))).toBe(`${'a'.repeat(44)}…`);
  });

  it('shows the first line of several, marked as cut', () => {
    expect(clipboardPreview('\n  first line\nsecond')).toBe('first line…');
  });

  it('has nothing to show for no text', () => {
    expect(clipboardPreview(undefined)).toBeNull();
    expect(clipboardPreview('  \n ')).toBeNull();
  });
});
