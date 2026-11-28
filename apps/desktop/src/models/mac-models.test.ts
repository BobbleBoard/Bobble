import type { StoredModel } from '@bobble/model-store';
import { describe, expect, it } from 'vitest';
import type { LlmCatalogEntry } from '../../electron/ipc-contract';
import { byKind, macMatches, macModels } from './mac-models';
import { KIND_WORDS } from './model-words';

const GB = 1e9;
const entry = (over: Partial<LlmCatalogEntry>): LlmCatalogEntry => ({
  id: 'x',
  displayName: 'X',
  quants: [],
  minRamGB: 4,
  contextWindow: 8192,
  input: ['text'],
  license: 'mit',
  mtp: false,
  vision: false,
  downloaded: false,
  recommended: false,
  ...over,
});
const stored = (over: Partial<StoredModel>): StoredModel => ({
  id: 's',
  repo: 'org/s',
  name: 's',
  org: 'org',
  kind: 'image',
  dir: '/Users/user/Bobble/Models/Image/s',
  files: [],
  bytes: GB,
  installedAt: '2026-10-01T00:00:00.000Z',
  source: 'store',
  ...over,
});

const catalog = [
  entry({
    id: 'gemma',
    displayName: 'Gemma 4 E4B',
    hfRepo: 'unsloth/gemma-4-E4B-it-GGUF',
    downloaded: true,
    downloadedBytes: 5.9 * GB,
    downloadedQuants: ['UD-Q4_K_XL'],
    // The largest quant the catalog knows is NOT what is on the disk.
    quants: [
      { quant: 'UD-Q4_K_XL', bytes: 5.0 * GB },
      { quant: 'Q8_0', bytes: 8.2 * GB },
    ],
  }),
  entry({ id: 'qwen', displayName: 'Qwen3.5 4B', downloaded: true, downloadedBytes: 3.8 * GB }),
  entry({ id: 'big', displayName: 'Qwen3.8 27B', downloaded: false }),
];
const store = [
  stored({ id: 'gemma', source: 'llm', kind: 'text', dir: '/Users/user/Bobble/Models/LLM/gemma' }),
  stored({ id: 'mage', repo: 'Comfy-Org/Mage-Flow', name: 'Mage-Flow Turbo', kind: 'image' }),
  stored({
    id: 'voices',
    repo: 'Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice',
    name: 'qwen--qwen3-tts-12hz-1.7b-customvoice',
    kind: 'audio',
  }),
  stored({ id: 't5', repo: 'city96/t5', name: 't5', kind: 'video', notes: 'Needed by LTX 2B' }),
  stored({ id: 'half', repo: 'org/half', kind: 'video', incomplete: true }),
];

describe('macModels', () => {
  const list = macModels({ catalog, store, currentModelId: 'qwen' });

  it('lists every model on the disk, chat and generation alike', () => {
    expect(list.map((m) => m.name)).toEqual([
      'Qwen3.5 4B',
      'Gemma 4 E4B',
      'Mage-Flow Turbo',
      'Qwen3-TTS 1.7B',
    ]);
  });

  it('sizes a chat model by what is on the disk, not the largest quant it could fetch', () => {
    expect(list.find((m) => m.key === 'gemma')?.bytes).toBe(5.9 * GB);
  });

  it('marks the model in use and puts it first in its group', () => {
    expect(list[0]?.inUse).toBe(true);
    expect(list.filter((m) => m.inUse)).toHaveLength(1);
  });

  it('knows where a chat model lives, from the store index', () => {
    expect(list.find((m) => m.key === 'gemma')?.dir).toBe('/Users/user/Bobble/Models/LLM/gemma');
  });

  it('skips unfinished downloads and parts another model needs', () => {
    expect(list.some((m) => m.key === 'half' || m.key === 't5')).toBe(false);
  });

  it('groups by kind in order and searches by name or kind', () => {
    expect(byKind(list).map((g) => g.kind)).toEqual(['text', 'image', 'audio']);
    expect(
      list.filter((m) => macMatches(m, 'gemma', KIND_WORDS[m.kind])).map((m) => m.key),
    ).toEqual(['gemma']);
    expect(
      list.filter((m) => macMatches(m, 'audio', KIND_WORDS[m.kind])).map((m) => m.key),
    ).toEqual(['voices']);
  });
});
