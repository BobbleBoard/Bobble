import { describe, expect, it } from 'vitest';
import type { StorageNode, StorageOverview } from '../../electron/storage/storage-contract';
import {
  diskSegments,
  friendlyName,
  itemLine,
  itemMatches,
  leafNodes,
  storageCategories,
  storageSuggestions,
} from './storage-words';

const GB = 1e9;
const LIB = '/Users/user/Bobble/Models';
const n = (name: string, path: string, bytes: number, kind: StorageNode['kind'], extra = {}) =>
  ({ name, path, bytes, kind, ...extra }) as StorageNode;

const overview: StorageOverview = {
  libraryRoot: LIB,
  defaultLibraryRoot: LIB,
  supportRoot: '/Users/user/.cache/bobble',
  disk: { free: 61 * GB, total: 994 * GB },
  library: n('Models', LIB, 0, 'root', {
    children: [
      n('LLM', `${LIB}/LLM`, 9.7 * GB, 'modality', {
        children: [
          n('gemma-4-e4b', `${LIB}/LLM/gemma-4-e4b`, 5.9 * GB, 'model', {
            mtime: Date.parse('2026-09-09T00:00:00Z'),
            meta: { label: 'Gemma 4 E4B' },
          }),
          n('qwen3.5-4b-mtp', `${LIB}/LLM/qwen3.5-4b-mtp`, 3.8 * GB, 'model', { inUse: true }),
        ],
      }),
      n('Image', `${LIB}/Image`, 13.1 * GB, 'modality', {
        children: [
          n('Generation', `${LIB}/Image/Generation`, 13.1 * GB, 'shelf', {
            children: [
              n(
                'Comfy-Org/Mage-Flow',
                `${LIB}/Image/Generation/comfy-org__mage-flow`,
                13.1 * GB,
                'model',
                {
                  meta: { repo: 'Comfy-Org/Mage-Flow' },
                },
              ),
            ],
          }),
        ],
      }),
      n('Unsorted', `${LIB}/Unsorted`, 4.4 * GB, 'modality', {
        children: [
          n('big.gguf.part', `${LIB}/Unsorted/big.gguf.part`, 4.4 * GB, 'file'),
          n('old', `${LIB}/Unsorted/old`, 0, 'dir'),
        ],
      }),
    ],
  }),
  support: [n('engines', '/Users/user/.cache/bobble/engines', 3 * GB, 'tool')],
  features: [],
  migration: null,
  scanMs: 1,
};

const size = (b: number) => `${(b / GB).toFixed(1)} GB`;

describe('storage in words', () => {
  it('flattens the shelves between a category and its models', () => {
    const image = overview.library.children?.[1];
    expect(image === undefined ? [] : leafNodes(image).map((x) => x.name)).toEqual([
      'Comfy-Org/Mage-Flow',
    ]);
  });

  it('groups by what a model makes, with friendly names', () => {
    const cats = storageCategories(overview);
    expect(cats.map((c) => c.label)).toEqual([
      'Chat',
      'Images',
      'Leftovers',
      'App engines and tools',
    ]);
    expect(cats[0]?.items.map((i) => i.name)).toEqual(['Gemma 4 E4B', 'qwen3.5-4b-mtp']);
    // A repo the Recommended catalog knows reads as its family, not its folder.
    expect(cats[1]?.items[0]?.name).toMatch(/^Mage/);
    expect(cats[2]?.items.map((i) => i.kind)).toEqual(['unfinished', 'empty']);
  });

  it('names an interrupted download for what it is', () => {
    expect(friendlyName(n('x.gguf.part', '/x', 1, 'file'))).toBe('Unfinished download');
    expect(friendlyName(n('weights.safetensors', '/w', 1, 'file'))).toBe('weights');
  });

  it('says in use, safe to remove, or when it was added', () => {
    const cats = storageCategories(overview);
    const now = Date.parse('2026-10-19T00:00:00Z');
    const [gemma, qwen] = cats[0]?.items ?? [];
    expect(gemma === undefined ? '' : itemLine(gemma, now)).toBe('Chat model · added 40 days ago');
    expect(qwen === undefined ? '' : itemLine(qwen, now)).toBe('Chat model · in use now');
    const part = cats[2]?.items[0];
    expect(part === undefined ? '' : itemLine(part, now)).toMatch(/safe to remove/);
  });

  it('draws the whole disk: our categories, everything else, and what is free', () => {
    const segs = diskSegments(overview, storageCategories(overview));
    expect(segs.at(-1)).toEqual({ id: 'free', label: 'Available', bytes: 61 * GB });
    expect(segs.reduce((s, x) => s + x.bytes, 0)).toBeCloseTo(994 * GB, -3);
  });

  it('suggests the leftovers first, then the largest model not in use', () => {
    const s = storageSuggestions(storageCategories(overview), size);
    expect(s.map((x) => x.id)).toEqual(['leftovers', 'largest']);
    expect(s[0]?.safe).toBe(true);
    expect(s[0]?.items).toHaveLength(2);
    expect(s[1]?.items[0]?.node.inUse).not.toBe(true);
    expect(s[1]?.title).toMatch(/largest model/);
  });

  it('says empty folders hold nothing, not "0 MB"', () => {
    const empty: StorageOverview = {
      ...overview,
      library: n('Models', LIB, 0, 'root', {
        children: [
          n('Unsorted', `${LIB}/Unsorted`, 0, 'modality', {
            children: [
              n('old', `${LIB}/Unsorted/old`, 0, 'dir'),
              n('older', `${LIB}/Unsorted/older`, 0, 'dir'),
            ],
          }),
        ],
      }),
    };
    const [s] = storageSuggestions(storageCategories(empty), size);
    expect(s?.title).toBe('2 empty folders');
    expect(s?.detail).toBe('Nothing is in them. Safe to remove.');
    // With an unfinished download among them, the size is worth saying.
    const [mixed] = storageSuggestions(storageCategories(overview), size);
    expect(mixed?.detail).toMatch(/that nothing uses/);
  });

  it('searches by friendly name and by folder name', () => {
    const items = storageCategories(overview).flatMap((c) => c.items);
    expect(items.filter((i) => itemMatches(i, 'gemma')).map((i) => i.name)).toEqual([
      'Gemma 4 E4B',
    ]);
    expect(items.filter((i) => itemMatches(i, 'mage-flow'))).toHaveLength(1);
  });
});
