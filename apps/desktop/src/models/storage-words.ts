/**
 * STORAGE, SAID THE WAY A PERSON THINKS ABOUT THEIR DISK — pure, tested in
 * storage-words.test.ts.
 *
 * The user (2026-10-19): Storage "needs to be much more in line with the rest of
 * the app … more user friendly unless they want it to be technical." The scan
 * (`storage:overview`) describes FOLDERS: `LLM`, `Unsorted`, `gemma-4-e4b`,
 * `Qwen3.6-27B-UD-Q4_K_XL.gguf.part`. A person thinks in what a model makes and
 * whether something is safe to remove. This module turns the one into the
 * other, the way macOS Storage does: categories with sizes for the summary bar,
 * every model by its real name, and the leftovers a person can clear without a
 * second thought.
 *
 * Power mode still sees the folders verbatim (StorageView draws the raw tree);
 * nothing here changes what is on disk or how it is removed.
 */
import type { StorageNode, StorageOverview } from '../../electron/storage/storage-contract';
import { addedWords } from './model-words';
import {
  RECOMMENDED_FAMILIES,
  type RecommendedFamily,
  type RecommendedVariant,
} from './recommended-catalog';

export type StorageCategoryId =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | '3d'
  | 'helpers'
  | 'leftovers'
  | 'data'
  | 'engines';

/** The order categories are listed and stacked in. */
export const CATEGORY_ORDER: readonly StorageCategoryId[] = [
  'text',
  'image',
  'video',
  'audio',
  '3d',
  'helpers',
  'leftovers',
  'data',
  'engines',
];

export const CATEGORY_LABEL: Record<StorageCategoryId, string> = {
  text: 'Chat',
  image: 'Images',
  video: 'Video',
  audio: 'Audio',
  '3d': '3D',
  helpers: 'Helper models',
  leftovers: 'Leftovers',
  data: 'Bobble data',
  engines: 'App engines and tools',
};

/** What one item in a category is, for the row's second line. */
const CATEGORY_NOUN: Record<StorageCategoryId, string> = {
  text: 'Chat model',
  image: 'Image model',
  video: 'Video model',
  audio: 'Audio model',
  '3d': '3D model',
  helpers: 'Needed by other models',
  leftovers: 'Not sorted',
  data: 'Saved by Bobble',
  engines: 'Runs your models',
};

/** The library's top-level folders, by the category they are. */
const MODALITY_CATEGORY: Record<string, StorageCategoryId> = {
  LLM: 'text',
  Image: 'image',
  Video: 'video',
  Audio: 'audio',
  '3D': '3d',
  Support: 'helpers',
  Unsorted: 'leftovers',
};

export type ItemKind = 'model' | 'unfinished' | 'empty' | 'tool' | 'data';

export interface StorageItem {
  readonly node: StorageNode;
  readonly category: StorageCategoryId;
  readonly kind: ItemKind;
  /** The name a person knows it by. */
  readonly name: string;
}

export interface StorageCategory {
  readonly id: StorageCategoryId;
  readonly label: string;
  readonly bytes: number;
  readonly items: readonly StorageItem[];
}

/** The Recommended-tab entry for a repo, when there is one: names and blurbs come from it. */
export function recommendedFor(
  repo: string | undefined,
): { family: RecommendedFamily; variant: RecommendedVariant } | null {
  if (repo === undefined) return null;
  const want = repo.toLowerCase();
  for (const family of RECOMMENDED_FAMILIES) {
    const variant = family.variants.find((v) => v.repo.toLowerCase() === want);
    if (variant !== undefined) return { family, variant };
  }
  return null;
}

const UNFINISHED = /\.(part|partial|incomplete|download|tmp)$/i;

/** The name a person knows a library item by — never a folder slug when a better one is known. */
export function friendlyName(node: StorageNode): string {
  if (UNFINISHED.test(node.name)) return 'Unfinished download';
  if (node.meta?.label !== undefined && node.meta.label !== '') return node.meta.label;
  const repo = node.meta?.repo ?? (node.name.includes('/') ? node.name : undefined);
  const rec = recommendedFor(repo);
  if (rec !== null) {
    const many = rec.family.variants.filter((v) => v.draftFor === undefined).length > 1;
    return many ? `${rec.family.name} ${rec.variant.label}` : rec.family.name;
  }
  const base = node.name.includes('/') ? (node.name.split('/').pop() ?? node.name) : node.name;
  return base.replace(/\.(gguf|safetensors|bin|ckpt|pt|pth)$/i, '');
}

function kindOf(node: StorageNode, category: StorageCategoryId): ItemKind {
  if (category === 'engines') return 'tool';
  if (category === 'data') return 'data';
  if (UNFINISHED.test(node.name)) return 'unfinished';
  if (node.bytes === 0 && (node.kind === 'model' || node.kind === 'dir')) return 'empty';
  return 'model';
}

/**
 * The things in a library folder, with the shelves in between flattened away:
 * `Image › Generation › Mage-Flow` is one item under Images. A folder that holds
 * folders is walked into; a model folder, a loose file or an empty folder is an
 * item.
 */
export function leafNodes(node: StorageNode): StorageNode[] {
  const kids = node.children ?? [];
  if (node.kind === 'model' || node.kind === 'file' || node.kind === 'tool') return [node];
  if (kids.length === 0) return node.kind === 'dir' ? [node] : [];
  return kids.flatMap(leafNodes);
}

/** Every category with what is in it and how big it is, biggest item first. */
export function storageCategories(overview: StorageOverview): StorageCategory[] {
  const buckets = new Map<StorageCategoryId, StorageItem[]>();
  const put = (category: StorageCategoryId, node: StorageNode) => {
    const list = buckets.get(category) ?? [];
    list.push({ node, category, kind: kindOf(node, category), name: friendlyName(node) });
    buckets.set(category, list);
  };
  for (const top of overview.library.children ?? []) {
    const category = MODALITY_CATEGORY[top.name] ?? 'leftovers';
    for (const leaf of leafNodes(top)) put(category, leaf);
  }
  for (const f of overview.features) put('data', f);
  for (const t of overview.support) put('engines', t);
  return CATEGORY_ORDER.filter((id) => (buckets.get(id) ?? []).length > 0).map((id) => {
    const items = [...(buckets.get(id) ?? [])].sort(
      (a, b) => b.node.bytes - a.node.bytes || a.name.localeCompare(b.name),
    );
    return {
      id,
      label: CATEGORY_LABEL[id],
      bytes: items.reduce((s, i) => s + i.node.bytes, 0),
      items,
    };
  });
}

/** A row's second line, in words: what it is, and whether it is in use or safe to clear. */
export function itemLine(item: StorageItem, now: number): string {
  if (item.kind === 'unfinished') return 'An interrupted download · safe to remove';
  if (item.kind === 'empty') return 'Nothing inside · safe to remove';
  const noun = CATEGORY_NOUN[item.category];
  if (item.node.inUse === true) return `${noun} · in use now`;
  const added = addedWords(item.node.mtime, now);
  return added === '' ? noun : `${noun} · added ${added}`;
}

/** One segment of the summary bar. */
export interface DiskSegment {
  readonly id: StorageCategoryId | 'other' | 'free';
  readonly label: string;
  readonly bytes: number;
}

/**
 * The summary bar, macOS-Storage style: Bobble's categories, then everything
 * else on the disk, then what is free — so the whole bar is the whole disk.
 */
export function diskSegments(overview: StorageOverview, categories: readonly StorageCategory[]) {
  const ours = categories.reduce((s, c) => s + c.bytes, 0);
  const { total, free } = overview.disk;
  const segments: DiskSegment[] = categories.map((c) => ({
    id: c.id,
    label: c.label,
    bytes: c.bytes,
  }));
  if (total > 0) {
    segments.push({
      id: 'other',
      label: 'Everything else',
      bytes: Math.max(0, total - free - ours),
    });
    segments.push({ id: 'free', label: 'Available', bytes: free });
  }
  return segments;
}

export interface StorageSuggestion {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  /** What Remove would take — every item, as one action. */
  readonly items: readonly StorageItem[];
  readonly bytes: number;
  /** Nothing uses it: removal needs no thought (it still confirms). */
  readonly safe: boolean;
}

/**
 * "Free up space": what is safe to clear, then the biggest model not in use.
 *
 * Safe means nothing can be using it — an interrupted download or an empty
 * folder. The largest model is a suggestion, not a verdict: the line says it can
 * be downloaded again, which is the thing that makes removing it a small
 * decision rather than a scary one.
 */
export function storageSuggestions(
  categories: readonly StorageCategory[],
  sizeLabel: (bytes: number) => string,
): StorageSuggestion[] {
  const all = categories.flatMap((c) => c.items);
  const out: StorageSuggestion[] = [];
  const leftovers = all.filter((i) => i.kind === 'unfinished' || i.kind === 'empty');
  if (leftovers.length > 0) {
    const bytes = leftovers.reduce((s, i) => s + i.node.bytes, 0);
    const unfinished = leftovers.filter((i) => i.kind === 'unfinished').length;
    out.push({
      id: 'leftovers',
      title:
        unfinished > 0
          ? unfinished === leftovers.length
            ? unfinished === 1
              ? 'An unfinished download'
              : `${unfinished} unfinished downloads`
            : 'Unfinished downloads and empty folders'
          : leftovers.length === 1
            ? 'An empty folder'
            : `${leftovers.length} empty folders`,
      // Empty folders weigh nothing, and "0 MB that nothing uses" read as a
      // measuring fault. Say what they are instead.
      detail:
        bytes < 1e6 && unfinished === 0
          ? `Nothing is in ${leftovers.length === 1 ? 'it' : 'them'}. Safe to remove.`
          : `${sizeLabel(bytes)} that nothing uses. Safe to remove.`,
      items: leftovers,
      bytes,
      safe: true,
    });
  }
  const largest = all
    .filter(
      (i) =>
        i.kind === 'model' &&
        i.node.inUse !== true &&
        ['text', 'image', 'video', 'audio', '3d'].includes(i.category) &&
        i.node.bytes >= 2e9,
    )
    .sort((a, b) => b.node.bytes - a.node.bytes)[0];
  if (largest !== undefined) {
    out.push({
      id: 'largest',
      title: `${largest.name} is the largest model here`,
      detail: `${sizeLabel(largest.node.bytes)}. Remove it if you no longer use it; you can download it again from Discover.`,
      items: [largest],
      bytes: largest.node.bytes,
      safe: false,
    });
  }
  return out;
}

/** Does an item (or its category) match a search? Names, raw folder names and repos all count. */
export function itemMatches(item: StorageItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [item.name, item.node.name, item.node.meta?.repo ?? '', CATEGORY_LABEL[item.category]]
    .join(' ')
    .toLowerCase()
    .includes(q);
}
