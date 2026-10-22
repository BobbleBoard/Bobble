/**
 * The quick menu is the user's list, so the tests are mostly about NOT
 * overriding them: their order is kept, their rename does not move the binding,
 * and a favourite that cannot run is not offered.
 */
import { describe, expect, it } from 'vitest';
import {
  addSlot,
  applyQuickDrop,
  bindSlot,
  bySizeDownloadedFirst,
  clearSlot,
  DEFAULT_QUICK_MENU,
  downloadedBySize,
  dropTargetOf,
  filterModels,
  isDefaultSlot,
  type MenuModel,
  nextPresetLabel,
  orgOf,
  pinnedModels,
  type QuickMenuConfig,
  quickMenuRows,
  removeSlot,
  renameSlot,
  setPresetsCollapsed,
  shouldShowSearch,
  toggleFavourite,
} from './quick-menu';

const GB = 1024 ** 3;
const model = (id: string, bytes: number, downloaded = true): MenuModel => ({
  id,
  displayName: id.split('/')[1] ?? id,
  bytes,
  org: orgOf(id),
  downloaded,
});

const MODELS: MenuModel[] = [
  model('qwen/Qwen3-27B', 18 * GB),
  model('google/gemma-4-12b', 8 * GB),
  model('liquid/LFM-2.6B', 2 * GB),
  model('qwen/Qwen3-8B', 5 * GB, false),
];

describe('quick menu', () => {
  it('lists what is on disk largest first', () => {
    const rows = downloadedBySize(MODELS);
    expect(rows.map((m) => m.displayName)).toEqual(['Qwen3-27B', 'gemma-4-12b', 'LFM-2.6B']);
    // The undownloaded one is not on disk, so it is not in the on-disk list.
    expect(rows.some((m) => m.id === 'qwen/Qwen3-8B')).toBe(false);
  });

  it('breaks size ties on name so the list cannot reshuffle itself', () => {
    const same = [model('a/zeta', GB), model('a/alpha', GB)];
    expect(downloadedBySize(same).map((m) => m.displayName)).toEqual(['alpha', 'zeta']);
  });

  it('reads the publisher out of the id, and does not invent one', () => {
    expect(orgOf('qwen/Qwen3-8B')).toBe('qwen');
    expect(orgOf('some-local-model')).toBe('');
  });

  it('takes the publisher from the HF repo when the id is a bare catalogue name', () => {
    // The built-in catalogue ids look like "qwen3.5-9b" — no publisher in them —
    // so without the repo every shipped model drew a blank avatar.
    expect(orgOf('qwen3.5-9b', 'unsloth/Qwen3.5-9B-GGUF')).toBe('unsloth');
    expect(orgOf('qwen3.5-9b')).toBe('');
  });

  it('only offers search once a search would help', () => {
    expect(shouldShowSearch(3)).toBe(false);
    expect(shouldShowSearch(20)).toBe(true);
  });

  it('searches by org as well as name, because that is how people look', () => {
    expect(filterModels(MODELS, 'qwen').length).toBe(2);
    expect(filterModels(MODELS, 'gemma').map((m) => m.org)).toEqual(['google']);
    expect(filterModels(MODELS, '   ').length).toBe(MODELS.length);
  });

  it('keeps favourites in the order the user made them', () => {
    let cfg = DEFAULT_QUICK_MENU;
    cfg = toggleFavourite(cfg, 'liquid/LFM-2.6B');
    cfg = toggleFavourite(cfg, 'qwen/Qwen3-27B');
    expect(cfg.favourites).toEqual(['liquid/LFM-2.6B', 'qwen/Qwen3-27B']);
    cfg = toggleFavourite(cfg, 'liquid/LFM-2.6B');
    expect(cfg.favourites).toEqual(['qwen/Qwen3-27B']);
  });

  it('renaming a slot does not move which model it runs', () => {
    let cfg = bindSlot(DEFAULT_QUICK_MENU, 'balanced', 'google/gemma-4-12b');
    cfg = renameSlot(cfg, 'balanced', 'Daily');
    const slot = cfg.slots.find((s) => s.id === 'balanced');
    expect(slot?.label).toBe('Daily');
    expect(slot?.modelId).toBe('google/gemma-4-12b');
  });

  it('refuses an empty rename rather than leaving a nameless row', () => {
    const cfg = renameSlot(DEFAULT_QUICK_MENU, 'fast', '   ');
    expect(cfg.slots.find((s) => s.id === 'fast')?.label).toBe('Fast');
  });

  it('gives an added slot a unique id, since ids are what selections persist against', () => {
    let cfg = addSlot(DEFAULT_QUICK_MENU, 'Night run', null);
    cfg = addSlot(cfg, 'Night run', null);
    const ids = cfg.slots.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('night-run');
    expect(ids).toContain('night-run-2');
  });

  it('will not delete the capability tiers', () => {
    let cfg = addSlot(DEFAULT_QUICK_MENU, 'Extra', null);
    cfg = removeSlot(cfg, 'balanced');
    expect(cfg.slots.some((s) => s.id === 'balanced')).toBe(true);
    cfg = removeSlot(cfg, 'extra');
    expect(cfg.slots.some((s) => s.id === 'extra')).toBe(false);
  });

  it('puts favourites above the slots', () => {
    const cfg = toggleFavourite(DEFAULT_QUICK_MENU, 'qwen/Qwen3-27B');
    const rows = quickMenuRows(cfg, MODELS, {});
    expect(rows[0]?.kind).toBe('favourite');
    expect(rows[0]?.label).toBe('Qwen3-27B');
    expect(rows.filter((r) => r.kind === 'slot').length).toBe(3);
  });

  it('shows a pin that is not on disk, marked, after the ones that run', () => {
    // More models now lists every model, so a pin on one not fetched yet is a
    // real thing to have; a pin that vanished when made would read as broken.
    let cfg = toggleFavourite(DEFAULT_QUICK_MENU, 'qwen/Qwen3-8B'); // not downloaded
    cfg = toggleFavourite(cfg, 'liquid/LFM-2.6B');
    const pins = quickMenuRows(cfg, MODELS, {}).filter((r) => r.kind === 'favourite');
    expect(pins.map((r) => [r.modelId, r.downloaded])).toEqual([
      ['liquid/LFM-2.6B', true],
      ['qwen/Qwen3-8B', false],
    ]);
  });

  it('hides a pin the catalog no longer knows, but keeps it in the config', () => {
    const cfg = toggleFavourite(DEFAULT_QUICK_MENU, 'gone/Vanished-1B');
    const rows = quickMenuRows(cfg, MODELS, {});
    expect(rows.some((r) => r.kind === 'favourite')).toBe(false);
    expect(cfg.favourites).toContain('gone/Vanished-1B');
  });

  it('sorts pins downloaded first, then largest first — not in the order pinned', () => {
    let cfg = DEFAULT_QUICK_MENU;
    for (const id of ['qwen/Qwen3-8B', 'liquid/LFM-2.6B', 'qwen/Qwen3-27B', 'google/gemma-4-12b']) {
      cfg = toggleFavourite(cfg, id);
    }
    expect(pinnedModels(cfg, MODELS).map((m) => m.id)).toEqual([
      'qwen/Qwen3-27B',
      'google/gemma-4-12b',
      'liquid/LFM-2.6B',
      'qwen/Qwen3-8B',
    ]);
    // The config keeps the user's own order.
    expect(cfg.favourites[0]).toBe('qwen/Qwen3-8B');
  });

  it('shows the app-chosen model under a slot the user has not pinned', () => {
    const rows = quickMenuRows(DEFAULT_QUICK_MENU, MODELS, {
      balanced: { displayName: 'gemma-4-12b', downloaded: true, bytes: 8 * GB },
    });
    const balanced = rows.find((r) => r.key === 'slot:balanced');
    expect(balanced?.secondary).toBe('gemma-4-12b');
    expect(balanced?.downloaded).toBe(true);
  });

  it('prefers the pinned model over the app-chosen one', () => {
    const cfg = bindSlot(DEFAULT_QUICK_MENU, 'balanced', 'qwen/Qwen3-27B');
    const rows = quickMenuRows(cfg, MODELS, {
      balanced: { displayName: 'gemma-4-12b', downloaded: true, bytes: 8 * GB },
    });
    expect(rows.find((r) => r.key === 'slot:balanced')?.secondary).toBe('Qwen3-27B');
  });

  it('says which model a following slot runs, and takes its org from the catalog', () => {
    const rows = quickMenuRows(DEFAULT_QUICK_MENU, MODELS, {
      fast: {
        displayName: 'LFM-2.6B',
        downloaded: true,
        bytes: 2 * GB,
        modelId: 'liquid/LFM-2.6B',
      },
    });
    const fast = rows.find((r) => r.key === 'slot:fast');
    expect(fast?.following).toBe(true);
    expect(fast?.modelId).toBeNull();
    expect(fast?.runsModelId).toBe('liquid/LFM-2.6B');
    expect(fast?.org).toBe('liquid');
  });

  it('keeps the presets in the order the user arranged them', () => {
    let cfg = addSlot(DEFAULT_QUICK_MENU, 'Writing', 'qwen/Qwen3-27B');
    cfg = bindSlot(cfg, 'fast', 'qwen/Qwen3-27B');
    const order = quickMenuRows(cfg, MODELS, {})
      .filter((r) => r.kind === 'slot')
      .map((r) => r.label);
    expect(order).toEqual(['Fast', 'Balanced', 'Intelligent', 'Writing']);
  });
});

describe('the More models list', () => {
  it('lists every model, downloaded first, each half largest first', () => {
    const all = [...MODELS, model('mistral/Small-4', 14 * GB, false)];
    expect(bySizeDownloadedFirst(all).map((m) => [m.displayName, m.downloaded])).toEqual([
      ['Qwen3-27B', true],
      ['gemma-4-12b', true],
      ['LFM-2.6B', true],
      ['Small-4', false],
      ['Qwen3-8B', false],
    ]);
  });
});

describe('the presets group', () => {
  it('folds and unfolds, and folding twice changes nothing', () => {
    const folded = setPresetsCollapsed(DEFAULT_QUICK_MENU, true);
    expect(folded.presetsCollapsed).toBe(true);
    expect(setPresetsCollapsed(folded, true)).toBe(folded);
    expect(setPresetsCollapsed(folded, false).presetsCollapsed).toBe(false);
    expect(setPresetsCollapsed(DEFAULT_QUICK_MENU, false)).toBe(DEFAULT_QUICK_MENU);
  });

  it('names a new preset so it never collides with one already there', () => {
    expect(nextPresetLabel(DEFAULT_QUICK_MENU)).toBe('New preset');
    let cfg = addSlot(DEFAULT_QUICK_MENU, 'New preset', null);
    expect(nextPresetLabel(cfg)).toBe('New preset 2');
    cfg = addSlot(cfg, 'New preset 2', null);
    expect(nextPresetLabel(cfg)).toBe('New preset 3');
  });
});

describe('the preset editor', () => {
  const WRITING = addSlot(DEFAULT_QUICK_MENU, 'Writing', 'qwen/Qwen3-27B');
  const slot = (cfg: QuickMenuConfig, id: string) => cfg.slots.find((s) => s.id === id);

  it('taking the model off a default preset hands it back to the app, keeping its name', () => {
    let cfg = bindSlot(DEFAULT_QUICK_MENU, 'fast', 'liquid/LFM-2.6B');
    cfg = renameSlot(cfg, 'fast', 'Quick');
    cfg = clearSlot(cfg, 'fast');
    expect(slot(cfg, 'fast')).toEqual({ id: 'fast', label: 'Quick', modelId: null, tier: 'fast' });
    // Still there: a default preset is never deleted by taking its model off.
    expect(cfg.slots.length).toBe(3);
  });

  it('taking the model off an added preset leaves it empty, not gone', () => {
    const cfg = clearSlot(WRITING, 'writing');
    expect(slot(cfg, 'writing')).toEqual({ id: 'writing', label: 'Writing', modelId: null });
  });

  it('clearing a preset with nothing on it changes nothing', () => {
    expect(clearSlot(DEFAULT_QUICK_MENU, 'fast')).toBe(DEFAULT_QUICK_MENU);
    expect(clearSlot(DEFAULT_QUICK_MENU, 'no-such')).toBe(DEFAULT_QUICK_MENU);
  });

  it('a model dragged from the list onto a preset is copied in', () => {
    const cfg = applyQuickDrop(
      DEFAULT_QUICK_MENU,
      { kind: 'model', modelId: 'google/gemma-4-12b' },
      { kind: 'preset', slotId: 'balanced' },
    );
    expect(slot(cfg, 'balanced')?.modelId).toBe('google/gemma-4-12b');
  });

  it('a model dragged from one preset onto another moves there', () => {
    const cfg = applyQuickDrop(
      WRITING,
      { kind: 'preset', slotId: 'writing', modelId: 'qwen/Qwen3-27B' },
      { kind: 'preset', slotId: 'intelligent' },
    );
    expect(slot(cfg, 'intelligent')?.modelId).toBe('qwen/Qwen3-27B');
    expect(slot(cfg, 'writing')?.modelId).toBeNull();
  });

  it('a held model dragged off everything is taken off; a list row dropped nowhere changes nothing', () => {
    const off = { kind: 'off' } as const;
    const cleared = applyQuickDrop(
      WRITING,
      { kind: 'preset', slotId: 'writing', modelId: 'qwen/Qwen3-27B' },
      off,
    );
    expect(slot(cleared, 'writing')?.modelId).toBeNull();
    const pinned = toggleFavourite(DEFAULT_QUICK_MENU, 'liquid/LFM-2.6B');
    expect(
      applyQuickDrop(pinned, { kind: 'pinned', modelId: 'liquid/LFM-2.6B' }, off).favourites,
    ).toEqual([]);
    expect(applyQuickDrop(pinned, { kind: 'model', modelId: 'qwen/Qwen3-27B' }, off)).toBe(pinned);
  });

  it('dropping into Pinned pins it; from a preset it moves out of the preset', () => {
    const fromList = applyQuickDrop(
      DEFAULT_QUICK_MENU,
      { kind: 'model', modelId: 'qwen/Qwen3-27B' },
      { kind: 'pinned' },
    );
    expect(fromList.favourites).toEqual(['qwen/Qwen3-27B']);
    const fromPreset = applyQuickDrop(
      WRITING,
      { kind: 'preset', slotId: 'writing', modelId: 'qwen/Qwen3-27B' },
      { kind: 'pinned' },
    );
    expect(fromPreset.favourites).toEqual(['qwen/Qwen3-27B']);
    expect(slot(fromPreset, 'writing')?.modelId).toBeNull();
    // Pinning a model already pinned does not pin it twice.
    expect(
      applyQuickDrop(fromList, { kind: 'model', modelId: 'qwen/Qwen3-27B' }, { kind: 'pinned' })
        .favourites,
    ).toEqual(['qwen/Qwen3-27B']);
  });

  it('a pin dragged onto a preset moves there', () => {
    const pinned = toggleFavourite(DEFAULT_QUICK_MENU, 'liquid/LFM-2.6B');
    const cfg = applyQuickDrop(
      pinned,
      { kind: 'pinned', modelId: 'liquid/LFM-2.6B' },
      { kind: 'preset', slotId: 'fast' },
    );
    expect(slot(cfg, 'fast')?.modelId).toBe('liquid/LFM-2.6B');
    expect(cfg.favourites).toEqual([]);
  });

  it('a drop back where it started, or on a preset that is gone, changes nothing', () => {
    const src = { kind: 'preset', slotId: 'writing', modelId: 'qwen/Qwen3-27B' } as const;
    expect(applyQuickDrop(WRITING, src, { kind: 'preset', slotId: 'writing' })).toBe(WRITING);
    expect(applyQuickDrop(WRITING, src, { kind: 'preset', slotId: 'deleted' })).toBe(WRITING);
    const pinned = toggleFavourite(DEFAULT_QUICK_MENU, 'liquid/LFM-2.6B');
    expect(
      applyQuickDrop(pinned, { kind: 'pinned', modelId: 'liquid/LFM-2.6B' }, { kind: 'pinned' }),
    ).toBe(pinned);
  });

  it('reads a drop target off the page marker', () => {
    expect(dropTargetOf('pinned')).toEqual({ kind: 'pinned' });
    expect(dropTargetOf('preset:long-reads')).toEqual({ kind: 'preset', slotId: 'long-reads' });
    expect(dropTargetOf('preset:')).toEqual({ kind: 'off' });
    expect(dropTargetOf(null)).toEqual({ kind: 'off' });
  });

  it('never lets an edit retarget a default preset by its label', () => {
    // Rename Fast to "Balanced": the two rows share a name, the bindings do not move.
    let cfg = bindSlot(DEFAULT_QUICK_MENU, 'balanced', 'google/gemma-4-12b');
    cfg = renameSlot(cfg, 'fast', 'Balanced');
    cfg = applyQuickDrop(
      cfg,
      { kind: 'model', modelId: 'liquid/LFM-2.6B' },
      { kind: 'preset', slotId: 'fast' },
    );
    expect(slot(cfg, 'fast')?.modelId).toBe('liquid/LFM-2.6B');
    expect(slot(cfg, 'balanced')?.modelId).toBe('google/gemma-4-12b');
    expect(isDefaultSlot('fast')).toBe(true);
    expect(isDefaultSlot('writing')).toBe(false);
  });
});
