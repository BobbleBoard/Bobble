/**
 * THE QUICK MENU, MADE THE USER'S.
 *
 * The user: "actually allow using favoriting, configuring the quick menu
 * (intelligent balanced fast, add more if you like, rename etc just do model
 * names), have the more models hover/show search bar if enough + show a
 * scrollable list of all downloaded models largest to smallest, include org
 * icons and model name."
 *
 * What existed was a fixed list: Auto, then three capability tiers the app
 * chose the models for, then a link to the full manager. Nothing about it was
 * configurable, so a user whose actual working set is two models they picked
 * themselves had to go through the manager every time.
 *
 * THREE THINGS THIS ADDS, and the reasoning behind each:
 *
 * FAVOURITES (pins) lead the menu. A favourite is a model the user named, so it
 * outranks a tier the app inferred — anything else would be the app arguing
 * with them. They are sorted, downloaded first and then largest first (see
 * pinnedModels), because with a dozen of them the order they were pinned in is
 * no order at all.
 *
 * SLOTS (the menu calls them presets) are the tiers, but editable: rename them,
 * point them at a different model, add more. THE RENAME IS A LABEL OVER A
 * BINDING, never a replacement for it — a slot always keeps the model id it
 * resolves to, so renaming "Balanced" to "Daily" cannot quietly change which
 * model runs. That is the one design rule here worth stating, because the
 * obvious shortcut (store the label and look the model up by it) breaks the
 * moment two slots share a name or a model is removed.
 *
 * THE FULL LIST is every model, DOWNLOADED FIRST, each half LARGEST FIRST.
 * Largest-first is not an arbitrary sort: size is the axis the user is trading
 * against, so descending size reads as a capability ladder, and the thing you
 * scroll past first is the most capable thing you own. A search box appears
 * only once the list is long enough to need one — a search field over four
 * rows is furniture.
 */
import type { ModelSelectionTier } from '../../electron/settings/settings-contract';

/** A configurable slot in the quick menu — a tier the user can edit. */
export interface QuickSlot {
  /** Stable id; the three defaults reuse the tier names so old settings load. */
  readonly id: string;
  /** What the user calls it. Defaults to the tier's own label. */
  readonly label: string;
  /**
   * The model this slot runs, or null to let the app keep choosing for it.
   * A slot with a model id is pinned; a slot without one follows the tier.
   */
  readonly modelId: string | null;
  /** Which capability tier this slot came from, when it is one of the defaults. */
  readonly tier?: ModelSelectionTier;
}

/** The user's quick-menu configuration, as persisted. */
export interface QuickMenuConfig {
  /** Model ids, in the order the user pinned them. */
  readonly favourites: readonly string[];
  readonly slots: readonly QuickSlot[];
  /**
   * The menu's Presets group folded to its header. Remembered, because someone
   * who folds it away is saying they pick from their pins, and the next open
   * should not unfold it at them again.
   */
  readonly presetsCollapsed?: boolean;
}

/** What the app ships with: the three capability tiers, unrenamed, unpinned. */
export const DEFAULT_SLOTS: readonly QuickSlot[] = [
  { id: 'fast', label: 'Fast', modelId: null, tier: 'fast' },
  { id: 'balanced', label: 'Balanced', modelId: null, tier: 'balanced' },
  { id: 'intelligent', label: 'Intelligent', modelId: null, tier: 'intelligent' },
];

export const DEFAULT_QUICK_MENU: QuickMenuConfig = {
  favourites: [],
  slots: DEFAULT_SLOTS,
};

/**
 * Below this many models a search box is clutter rather than help.
 * Six is about a screenful of rows in this menu.
 */
export const SEARCH_THRESHOLD = 6;

export function shouldShowSearch(modelCount: number): boolean {
  return modelCount > SEARCH_THRESHOLD;
}

/** One model as the menu renders it. */
export interface MenuModel {
  readonly id: string;
  readonly displayName: string;
  /**
   * Bytes on disk for a downloaded model; what a download would fetch for one
   * that is not. Drives the sort and the size chip either way, because the
   * question the size answers is the same: how much of the disk this is.
   */
  readonly bytes: number;
  /** Publisher handle, for the org icon (`qwen`, `google`, …). */
  readonly org: string;
  readonly downloaded: boolean;
  /** Served by another computer on the tailnet: its own group, never "On this Mac". */
  readonly remote?: boolean;
}

/**
 * The publisher handle for a model, for the org mark.
 *
 * The catalogue's own ids are bare names ("qwen3.5-9b"), so the handle has to
 * come from the HF REPO the entry names — the same derivation the model hub
 * uses (`hfRepo.split('/')[0]`), so the two surfaces cannot show different
 * logos for the same model. A discovered model whose id is already `org/name`
 * carries it directly.
 *
 * Returns '' when nothing names a publisher. Guessing one from the model NAME
 * would put the wrong logo beside it, which is worse than no logo: "qwen3.5"
 * from an unaffiliated repacker is not Qwen's.
 */
export function orgOf(id: string, hfRepo?: string): string {
  if (hfRepo?.includes('/') === true) {
    return (hfRepo.split('/')[0] ?? '').toLowerCase();
  }
  const slash = id.indexOf('/');
  return slash > 0 ? id.slice(0, slash).toLowerCase() : '';
}

/**
 * Everything on disk, largest first.
 *
 * Ties break on name so the list cannot reorder itself between renders — two
 * models of identical size are otherwise at the mercy of sort stability.
 */
export function downloadedBySize(models: readonly MenuModel[]): MenuModel[] {
  return models
    .filter((m) => m.downloaded)
    .sort((a, b) => b.bytes - a.bytes || a.displayName.localeCompare(b.displayName));
}

/**
 * EVERY model, downloaded ones first, each half largest first.
 *
 * The user: "no distinction between downloaded or not in the more". The list
 * held only what was on disk, so nothing in it could say what was NOT, and a
 * model you had not fetched yet was simply absent. Now both are listed and the
 * split is the first sort key: what runs right now is what you came for, and a
 * model that would cost a download reads as the second thing on offer, not
 * mixed in among the first. Inside each half the largest-first ladder holds.
 */
export function bySizeDownloadedFirst(models: readonly MenuModel[]): MenuModel[] {
  return [...models].sort(
    (a, b) =>
      Number(b.downloaded) - Number(a.downloaded) ||
      b.bytes - a.bytes ||
      a.displayName.localeCompare(b.displayName),
  );
}

/**
 * Filter the list by what the user typed.
 *
 * Matches the display name AND the org, because "qwen" is how people look for a
 * model whose display name is "Qwen3 8B" and "google" is how they look for
 * Gemma. Case-insensitive; whitespace-only is not a filter.
 */
export function filterModels(models: readonly MenuModel[], query: string): MenuModel[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...models];
  return models.filter(
    (m) =>
      m.displayName.toLowerCase().includes(q) ||
      m.org.includes(q) ||
      m.id.toLowerCase().includes(q),
  );
}

/** Pin a model; pinning one already pinned changes nothing. */
export function addFavourite(config: QuickMenuConfig, modelId: string): QuickMenuConfig {
  if (config.favourites.includes(modelId)) return config;
  return { ...config, favourites: [...config.favourites, modelId] };
}

/** Unpin a model. */
export function removeFavourite(config: QuickMenuConfig, modelId: string): QuickMenuConfig {
  if (!config.favourites.includes(modelId)) return config;
  return { ...config, favourites: config.favourites.filter((id) => id !== modelId) };
}

/** Add or remove a favourite, keeping the user's order. */
export function toggleFavourite(config: QuickMenuConfig, modelId: string): QuickMenuConfig {
  return config.favourites.includes(modelId)
    ? removeFavourite(config, modelId)
    : addFavourite(config, modelId);
}

/** Fold or unfold the menu's Presets group. */
export function setPresetsCollapsed(config: QuickMenuConfig, collapsed: boolean): QuickMenuConfig {
  if ((config.presetsCollapsed ?? false) === collapsed) return config;
  return { ...config, presetsCollapsed: collapsed };
}

/** Rename a slot. The binding is untouched — see the file docstring. */
export function renameSlot(
  config: QuickMenuConfig,
  slotId: string,
  label: string,
): QuickMenuConfig {
  const trimmed = label.trim();
  if (trimmed === '') return config;
  return {
    ...config,
    slots: config.slots.map((s) => (s.id === slotId ? { ...s, label: trimmed } : s)),
  };
}

/** Point a slot at a specific model, or back at the app's own choice. */
export function bindSlot(
  config: QuickMenuConfig,
  slotId: string,
  modelId: string | null,
): QuickMenuConfig {
  return {
    ...config,
    slots: config.slots.map((s) => (s.id === slotId ? { ...s, modelId } : s)),
  };
}

/** The id an added slot would get for this label: derived from it, never equal to another. */
export function slotIdFor(config: QuickMenuConfig, label: string): string {
  const base =
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'slot';
  let id = base;
  for (let n = 2; config.slots.some((s) => s.id === id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * Add a slot. Its id is derived from the label but kept unique, because ids are
 * what selections persist against and a duplicate would silently retarget one.
 */
export function addSlot(
  config: QuickMenuConfig,
  label: string,
  modelId: string | null,
): QuickMenuConfig {
  const trimmed = label.trim();
  if (trimmed === '') return config;
  const id = slotIdFor(config, trimmed);
  return { ...config, slots: [...config.slots, { id, label: trimmed, modelId }] };
}

/** One of the three shipped slots (Fast, Balanced, Intelligent). */
export function isDefaultSlot(slotId: string): boolean {
  return DEFAULT_SLOTS.some((s) => s.id === slotId);
}

/**
 * The name a new preset starts with: "New preset", then "New preset 2", … — a
 * name that is not already a slot's, so two fresh presets are never two rows
 * nobody can tell apart.
 */
export function nextPresetLabel(config: QuickMenuConfig): string {
  const taken = new Set(config.slots.map((s) => s.label.trim().toLowerCase()));
  if (!taken.has('new preset')) return 'New preset';
  for (let n = 2; ; n++) if (!taken.has(`new preset ${n}`)) return `New preset ${n}`;
}

/**
 * Take the model OFF a preset — the minus badge, or a drag off it.
 *
 * WHAT THAT MEANS FOR THE THREE DEFAULTS is the open question this answers:
 * they cannot be deleted (see removeSlot), and an empty Fast would be a row
 * that runs nothing. So taking the model off a default UNBINDS it: the slot
 * goes back to following the app's own pick for its tier, which is exactly
 * what it did before anyone touched it. An added preset has no tier to fall
 * back on, so it is left empty, ready for the next model dropped on it. Either
 * way the label is untouched — the name is the user's, the binding is what moved.
 */
export function clearSlot(config: QuickMenuConfig, slotId: string): QuickMenuConfig {
  const slot = config.slots.find((s) => s.id === slotId);
  if (slot === undefined || slot.modelId === null) return config;
  return bindSlot(config, slotId, null);
}

/** Where a drag started: a model row in a list, a preset's model, or a pin. */
export type QuickDragSource =
  | { readonly kind: 'model'; readonly modelId: string }
  | { readonly kind: 'preset'; readonly slotId: string; readonly modelId: string }
  | { readonly kind: 'pinned'; readonly modelId: string };

/** Where it ended: on a preset, on the pinned tray, or off everything. */
export type QuickDropTarget =
  | { readonly kind: 'preset'; readonly slotId: string }
  | { readonly kind: 'pinned' }
  | { readonly kind: 'off' };

/** A drop target as the editor marks it in the page (`data-qe-drop`): "preset:<id>" or "pinned". */
export function dropTargetOf(key: string | null): QuickDropTarget {
  if (key === 'pinned') return { kind: 'pinned' };
  if (key?.startsWith('preset:') === true && key.length > 7) {
    return { kind: 'preset', slotId: key.slice(7) };
  }
  return { kind: 'off' };
}

/**
 * A finished drag in the preset editor, as a config change.
 *
 * A model row from the list is a SOURCE, not a holder: dragging it copies it
 * in and the list keeps it. A model already sitting in a preset or the pinned
 * tray MOVES — it leaves where it was — because that is what dragging a thing
 * means everywhere else on a Mac, and a copy would leave the user one more
 * minus badge to press. Dropped off everything, a held model is taken off
 * (clearSlot / unpin); a list row dropped nowhere changes nothing. Dropping a
 * thing back where it came from changes nothing either.
 */
export function applyQuickDrop(
  config: QuickMenuConfig,
  source: QuickDragSource,
  target: QuickDropTarget,
): QuickMenuConfig {
  // Back where it started.
  if (source.kind === 'preset' && target.kind === 'preset' && source.slotId === target.slotId) {
    return config;
  }
  if (source.kind === 'pinned' && target.kind === 'pinned') return config;
  // Off everything.
  if (target.kind === 'off') {
    if (source.kind === 'preset') return clearSlot(config, source.slotId);
    if (source.kind === 'pinned') return removeFavourite(config, source.modelId);
    return config;
  }
  // A preset that is not there (removed while the drag was in the air).
  if (target.kind === 'preset' && !config.slots.some((s) => s.id === target.slotId)) {
    return config;
  }
  // Leave the old place first, then land.
  let next = config;
  if (source.kind === 'preset') next = clearSlot(next, source.slotId);
  if (source.kind === 'pinned') next = removeFavourite(next, source.modelId);
  if (target.kind === 'pinned') return addFavourite(next, source.modelId);
  return bindSlot(next, target.slotId, source.modelId);
}

/**
 * Remove a slot. The three defaults can be renamed and rebound but not deleted:
 * a menu with no capability tiers has no Auto behaviour left to describe, and
 * getting back from that state would mean a reset button for a mistake that is
 * one click away.
 */
export function removeSlot(config: QuickMenuConfig, slotId: string): QuickMenuConfig {
  if (isDefaultSlot(slotId)) return config;
  return { ...config, slots: config.slots.filter((s) => s.id !== slotId) };
}

/** What the app itself would run for a tier, from the recommendation. */
export interface TierPick {
  readonly displayName: string;
  readonly downloaded: boolean;
  readonly bytes: number;
  /** The catalog id, when known: the org avatar and the download read it. */
  readonly modelId?: string;
}

/** A row the menu draws, in order. */
export interface QuickMenuRow {
  readonly kind: 'favourite' | 'slot';
  readonly key: string;
  readonly label: string;
  /** Grey second line — the model behind the row, when it is known. */
  readonly secondary: string | null;
  /** The model the user BOUND (null for a slot following the app's pick). */
  readonly modelId: string | null;
  /** The model the row would actually run — the binding, or the app's pick. */
  readonly runsModelId: string | null;
  /** A slot with no binding of its own, running whatever the app picks. */
  readonly following: boolean;
  readonly org: string;
  readonly downloaded: boolean;
  readonly bytes: number;
  readonly tier?: ModelSelectionTier;
}

/**
 * The pinned models, in the order the menu shows them: DOWNLOADED FIRST, each
 * half largest first.
 *
 * The user: "these aren't sorted or indicated whether they're downloaded or
 * not". They kept the order they were pinned in, which with a dozen pins is no
 * order at all to someone scanning for one. Size is the ladder every other
 * model list here uses, so the pins read the same way.
 *
 * A pin whose model is OFF DISK used to be dropped from the menu. That held
 * while pinning was only possible from a list of downloaded models; now that
 * "More models" lists everything, a pin on a model not yet fetched is a real
 * thing to have, and a pin that vanished the moment you made it would read as
 * a broken button. So it is shown, after the ones that run, marked as not
 * downloaded and offering the download. A pin whose model the catalog no
 * longer knows at all is still hidden — there is nothing to show or fetch —
 * and stays in the config, so it comes back if the model does.
 */
export function pinnedModels(config: QuickMenuConfig, models: readonly MenuModel[]): MenuModel[] {
  const byId = new Map(models.map((m) => [m.id, m]));
  return bySizeDownloadedFirst(
    config.favourites.flatMap((id) => {
      const m = byId.get(id);
      return m === undefined ? [] : [m];
    }),
  );
}

/**
 * The menu, assembled: the pins first (see pinnedModels for their order), then
 * the slots in the order the user arranged them — a hand-made ladder (Fast,
 * Balanced, Intelligent, then theirs), which re-sorting would argue with.
 */
export function quickMenuRows(
  config: QuickMenuConfig,
  models: readonly MenuModel[],
  tierPicks: Partial<Record<string, TierPick>>,
): QuickMenuRow[] {
  const byId = new Map(models.map((m) => [m.id, m]));
  const rows: QuickMenuRow[] = [];

  for (const model of pinnedModels(config, models)) {
    rows.push({
      kind: 'favourite',
      key: `fav:${model.id}`,
      label: model.displayName,
      secondary: null,
      modelId: model.id,
      runsModelId: model.id,
      following: false,
      org: model.org,
      downloaded: model.downloaded,
      bytes: model.bytes,
    });
  }

  for (const slot of config.slots) {
    const pinned = slot.modelId === null ? undefined : byId.get(slot.modelId);
    const following = slot.modelId === null;
    const auto = following && slot.tier !== undefined ? tierPicks[slot.tier] : undefined;
    const autoModel = auto?.modelId === undefined ? undefined : byId.get(auto.modelId);
    const name = pinned?.displayName ?? auto?.displayName ?? null;
    rows.push({
      kind: 'slot',
      key: `slot:${slot.id}`,
      label: slot.label,
      // The label is the user's word for it; the model name is the truth
      // underneath, which is why both are shown rather than one replacing the
      // other.
      secondary: name,
      modelId: slot.modelId,
      runsModelId: slot.modelId ?? auto?.modelId ?? null,
      following,
      org: pinned?.org ?? autoModel?.org ?? '',
      downloaded: pinned?.downloaded ?? auto?.downloaded ?? false,
      bytes: pinned?.bytes ?? auto?.bytes ?? 0,
      ...(slot.tier === undefined ? {} : { tier: slot.tier }),
    });
  }

  return rows;
}
