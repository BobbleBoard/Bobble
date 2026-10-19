/**
 * THE LAYOUT SWITCH REMEMBERS, PER WORKSPACE, ACROSS LAUNCHES.
 *
 * "Across launches" is the part a component test cannot see, so the store is
 * re-imported fresh (vi.resetModules) over the same storage: what the first
 * "launch" wrote is what the second one opens in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasEditor,
  LAYOUT_KEY,
  type LayoutStorage,
  layoutOf,
  parseLayouts,
  readLayouts,
  writeLayouts,
} from './workspace-layout';

class MemoryStorage implements LayoutStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

describe('parseLayouts', () => {
  it('reads what it wrote', () => {
    expect(parseLayouts('{"image":"editor"}')).toEqual({ image: 'editor' });
  });

  it('drops anything it cannot trust rather than throwing', () => {
    expect(parseLayouts(null)).toEqual({});
    expect(parseLayouts('')).toEqual({});
    expect(parseLayouts('not json')).toEqual({});
    expect(parseLayouts('[1,2]')).toEqual({});
    expect(parseLayouts('"editor"')).toEqual({});
    // A layout name from some future build, and a workspace with no editor.
    expect(parseLayouts('{"image":"grid","video":"editor"}')).toEqual({});
  });
});

describe('layoutOf', () => {
  it('opens a workspace in Simple until it is switched', () => {
    expect(layoutOf({}, 'image')).toBe('simple');
    expect(layoutOf({ image: 'editor' }, 'image')).toBe('editor');
  });

  it('keeps a workspace with no editor Simple whatever is stored', () => {
    expect(hasEditor('video')).toBe(false);
    expect(layoutOf({ video: 'editor' } as never, 'video')).toBe('simple');
    expect(layoutOf({}, '3d')).toBe('simple');
  });
});

describe('readLayouts / writeLayouts', () => {
  it('round-trips through storage under its own key', () => {
    const storage = new MemoryStorage();
    writeLayouts(storage, { image: 'editor' });
    expect(storage.data.get(LAYOUT_KEY)).toBe('{"image":"editor"}');
    expect(readLayouts(storage)).toEqual({ image: 'editor' });
  });

  it('survives a storage that throws, and no storage at all', () => {
    const broken: LayoutStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(readLayouts(broken)).toEqual({});
    expect(() => writeLayouts(broken, { image: 'editor' })).not.toThrow();
    expect(readLayouts(null)).toEqual({});
  });
});

describe('useWorkspaceLayout — across launches', () => {
  let storage: MemoryStorage;
  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens in what the last launch chose', async () => {
    const first = await import('./workspace-layout');
    expect(first.useWorkspaceLayout.getState().layouts).toEqual({});
    first.useWorkspaceLayout.getState().setLayout('image', 'editor');
    expect(first.layoutOf(first.useWorkspaceLayout.getState().layouts, 'image')).toBe('editor');

    // A second launch: a fresh module over the same storage.
    vi.resetModules();
    const second = await import('./workspace-layout');
    expect(second.layoutOf(second.useWorkspaceLayout.getState().layouts, 'image')).toBe('editor');

    second.useWorkspaceLayout.getState().setLayout('image', 'simple');
    vi.resetModules();
    const third = await import('./workspace-layout');
    expect(third.layoutOf(third.useWorkspaceLayout.getState().layouts, 'image')).toBe('simple');
  });

  it('ignores a switch for a workspace with no editor', async () => {
    const mod = await import('./workspace-layout');
    mod.useWorkspaceLayout.getState().setLayout('video', 'editor');
    expect(mod.useWorkspaceLayout.getState().layouts).toEqual({});
    expect(storage.data.has(LAYOUT_KEY)).toBe(false);
  });
});
