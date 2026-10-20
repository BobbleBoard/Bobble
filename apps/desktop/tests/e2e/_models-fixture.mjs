/**
 * A WHOLE MODELS PAGE WITHOUT A NETWORK, A DISK OR A DOWNLOAD.
 *
 * Every channel the Models page reads is answered here, in MAIN, from fixed
 * data: the local catalog, the store index, a Hugging Face listing for any
 * repo, a README, a search, and a Storage overview of a made-up library under
 * a generic home. Every channel that would DO something (download, trash,
 * reveal, start a model) is recorded and refused or left pending, so a probe
 * can click anything on the page and nothing real happens: no byte is fetched,
 * no file is moved, no model is loaded.
 *
 * The data is shaped like a real 24 GB Mac a few weeks in — two chat models
 * and three generation models on disk, a 27B that would be tight, a half
 * finished download left in Unsorted, and a disk with 61 GB free.
 */

const GB = 1e9;
const HOME = '/Users/user';
const LIB = `${HOME}/Bobble/Models`;
const SUPPORT = `${HOME}/.cache/bobble`;

/** The local catalog (LlmCatalogEntry[]). */
export const CATALOG = [
  {
    id: 'qwen3.5-4b-mtp',
    displayName: 'Qwen3.5 4B',
    quants: [
      { quant: 'UD-Q4_K_XL', bytes: 2.9 * GB },
      { quant: 'Q8_0', bytes: 4.6 * GB },
    ],
    minRamGB: 6,
    contextWindow: 32768,
    input: ['text', 'image'],
    license: 'apache-2.0',
    mtp: true,
    spec: 'mtp',
    vision: true,
    downloaded: true,
    downloadedBytes: 3.8 * GB,
    downloadedQuants: ['UD-Q4_K_XL'],
    recommended: true,
    hfRepo: 'unsloth/Qwen3.5-4B-MTP-GGUF',
    engine: 'llamacpp',
    publisher: { handle: 'unsloth', reliable: true },
    tier: 'fast',
    source: 'curated',
  },
  {
    id: 'gemma-4-e4b',
    displayName: 'Gemma 4 E4B',
    quants: [
      { quant: 'UD-Q4_K_XL', bytes: 5.0 * GB },
      { quant: 'Q8_0', bytes: 8.2 * GB },
    ],
    minRamGB: 7,
    contextWindow: 32768,
    input: ['text', 'image'],
    license: 'gemma',
    mtp: false,
    vision: true,
    downloaded: true,
    downloadedBytes: 5.9 * GB,
    downloadedQuants: ['UD-Q4_K_XL'],
    recommended: false,
    hfRepo: 'unsloth/gemma-4-E4B-it-GGUF',
    engine: 'llamacpp',
    publisher: { handle: 'unsloth', reliable: true },
    tier: 'balanced',
    source: 'curated',
  },
  {
    id: 'qwen3.8-27b',
    displayName: 'Qwen3.8 27B',
    quants: [
      { quant: 'UD-Q3_K_XL', bytes: 12.4 * GB },
      { quant: 'UD-Q4_K_XL', bytes: 16.8 * GB },
    ],
    minRamGB: 18,
    contextWindow: 32768,
    input: ['text', 'image'],
    license: 'apache-2.0',
    mtp: true,
    vision: true,
    downloaded: false,
    recommended: false,
    hfRepo: 'unsloth/Qwen3.8-27B-GGUF',
    engine: 'llamacpp',
    publisher: { handle: 'unsloth', reliable: true },
    tier: 'intelligent',
    source: 'curated',
  },
  {
    // What `hf:register` hands back for the 9B — the entry a Download lands in.
    id: 'hf-qwen3.5-9b-mtp',
    displayName: 'Qwen3.5 9B',
    quants: [{ quant: 'UD-Q4_K_XL', bytes: 5.9 * GB }],
    minRamGB: 9,
    contextWindow: 32768,
    input: ['text', 'image'],
    license: 'apache-2.0',
    mtp: true,
    vision: true,
    downloaded: false,
    recommended: false,
    hfRepo: 'unsloth/Qwen3.5-9B-MTP-GGUF',
    engine: 'llamacpp',
    publisher: { handle: 'unsloth', reliable: true },
    tier: 'balanced',
    source: 'hf',
  },
];

export const HARDWARE = {
  totalRamGB: 24,
  chip: 'Apple M4 Pro',
  isAppleSilicon: true,
  platform: 'darwin',
  gpuVendor: 'apple',
  unifiedMemory: true,
  usableMemoryGB: 18,
};

/**
 * The store index (StoredModel[]), which spans three sources the way the real
 * one does: the GGUF models (`source: 'llm'`, how a chat model's folder is
 * known), the store's own downloads, and the 3D engine's cache.
 */
export const STORE = [
  {
    id: 'qwen3.5-4b-mtp',
    repo: 'qwen3.5-4b-mtp',
    name: 'qwen3.5-4b-mtp',
    org: '',
    kind: 'text',
    backend: 'llamacpp',
    dir: `${LIB}/LLM/qwen3.5-4b-mtp`,
    files: [],
    bytes: 3.8 * GB,
    installedAt: new Date(0).toISOString(),
    source: 'llm',
  },
  {
    id: 'gemma-4-e4b',
    repo: 'gemma-4-e4b',
    name: 'gemma-4-e4b',
    org: '',
    kind: 'text',
    backend: 'llamacpp',
    dir: `${LIB}/LLM/gemma-4-e4b`,
    files: [],
    bytes: 5.9 * GB,
    installedAt: new Date(0).toISOString(),
    source: 'llm',
  },
  {
    id: 'gen3d:trellis2',
    repo: 'microsoft/TRELLIS.2-4B',
    name: 'trellis2',
    org: 'microsoft',
    kind: '3d',
    backend: 'gen3d',
    dir: `${LIB}/3D/Generation/microsoft__trellis.2-4b`,
    files: [],
    bytes: 16.2 * GB,
    installedAt: new Date(0).toISOString(),
    source: 'gen3d',
  },
  {
    id: 'comfy-org--mage-flow',
    repo: 'Comfy-Org/Mage-Flow',
    name: 'Mage-Flow Turbo',
    family: 'mage-flow',
    org: 'Comfy-Org',
    kind: 'image',
    tasks: ['text-to-image'],
    dir: `${LIB}/Image/Generation/comfy-org__mage-flow`,
    files: [],
    bytes: 13.1 * GB,
    installedAt: '2026-10-02T10:00:00.000Z',
    source: 'hf',
  },
  {
    id: 'hexgrad--kokoro-82m',
    repo: 'hexgrad/Kokoro-82M',
    name: 'Kokoro 82M',
    family: 'kokoro',
    org: 'hexgrad',
    kind: 'audio',
    tasks: ['text-to-speech'],
    dir: `${LIB}/Audio/Speech/hexgrad__kokoro-82m`,
    files: [],
    bytes: 0.33 * GB,
    installedAt: '2026-09-20T10:00:00.000Z',
    source: 'hf',
  },
];

const DAY = 86_400_000;
const NOW = Date.parse('2026-10-19T12:00:00.000Z');
const node = (name, path, bytes, kind, extra = {}) => ({ name, path, bytes, kind, ...extra });

function library() {
  const llm = node('LLM', `${LIB}/LLM`, 0, 'modality', {
    children: [
      node('qwen3.5-4b-mtp', `${LIB}/LLM/qwen3.5-4b-mtp`, 3.8 * GB, 'model', {
        fileCount: 2,
        mtime: NOW - 12 * DAY,
        inUse: true,
        meta: {
          org: 'unsloth',
          params: '4B',
          quant: 'UD-Q4_K_XL',
          modality: 'LLM',
          repo: 'unsloth/Qwen3.5-4B-MTP-GGUF',
          label: 'Qwen3.5 4B',
          tasks: ['text-to-text', 'image-text-to-text'],
        },
      }),
      node('gemma-4-e4b', `${LIB}/LLM/gemma-4-e4b`, 5.9 * GB, 'model', {
        fileCount: 2,
        mtime: NOW - 40 * DAY,
        meta: {
          org: 'unsloth',
          params: '4B',
          quant: 'UD-Q4_K_XL',
          modality: 'LLM',
          repo: 'unsloth/gemma-4-E4B-it-GGUF',
          label: 'Gemma 4 E4B',
          tasks: ['text-to-text'],
        },
      }),
    ],
  });
  const image = node('Image', `${LIB}/Image`, 0, 'modality', {
    children: [
      node('Generation', `${LIB}/Image/Generation`, 0, 'shelf', {
        children: [
          node(
            'Comfy-Org/Mage-Flow',
            `${LIB}/Image/Generation/comfy-org__mage-flow`,
            13.1 * GB,
            'model',
            {
              hubLinked: true,
              fileCount: 6,
              mtime: NOW - 17 * DAY,
              meta: {
                org: 'Comfy-Org',
                modality: 'Image',
                repo: 'Comfy-Org/Mage-Flow',
                label: 'Mage-Flow Turbo',
                tasks: ['text-to-image'],
              },
            },
          ),
        ],
      }),
    ],
  });
  const threeD = node('3D', `${LIB}/3D`, 0, 'modality', {
    children: [
      node('Generation', `${LIB}/3D/Generation`, 0, 'shelf', {
        children: [
          node(
            'microsoft/TRELLIS.2-4B',
            `${LIB}/3D/Generation/microsoft__trellis.2-4b`,
            16.2 * GB,
            'model',
            {
              hubLinked: true,
              fileCount: 14,
              mtime: NOW - 60 * DAY,
              meta: {
                org: 'microsoft',
                params: '4B',
                modality: '3D',
                repo: 'microsoft/TRELLIS.2-4B',
                label: 'TRELLIS.2',
                tasks: ['geometry'],
              },
            },
          ),
        ],
      }),
    ],
  });
  const audio = node('Audio', `${LIB}/Audio`, 0, 'modality', {
    children: [
      node('Speech', `${LIB}/Audio/Speech`, 0, 'shelf', {
        children: [
          node(
            'hexgrad/Kokoro-82M',
            `${LIB}/Audio/Speech/hexgrad__kokoro-82m`,
            0.33 * GB,
            'model',
            {
              hubLinked: true,
              fileCount: 3,
              mtime: NOW - 29 * DAY,
              meta: {
                org: 'hexgrad',
                modality: 'Audio',
                repo: 'hexgrad/Kokoro-82M',
                label: 'Kokoro 82M',
                tasks: ['text-to-speech'],
              },
            },
          ),
        ],
      }),
    ],
  });
  const unsorted = node('Unsorted', `${LIB}/Unsorted`, 0, 'modality', {
    children: [
      node(
        'Qwen3.6-27B-UD-Q4_K_XL.gguf.part',
        `${LIB}/Unsorted/Qwen3.6-27B-UD-Q4_K_XL.gguf.part`,
        4.4 * GB,
        'file',
        {
          mtime: NOW - 90 * DAY,
        },
      ),
      node('old-checkpoint', `${LIB}/Unsorted/old-checkpoint`, 0, 'dir', {
        mtime: NOW - 120 * DAY,
      }),
    ],
  });
  // Folder sizes are the sum of what is inside, as the real scan reports.
  const sum = (n) => {
    if (n.children === undefined) return n;
    const children = n.children.map(sum);
    return { ...n, children, bytes: children.reduce((s, c) => s + c.bytes, 0) };
  };
  const kids = [llm, image, threeD, audio, unsorted].map(sum);
  return node(
    'Models',
    LIB,
    kids.reduce((s, c) => s + c.bytes, 0),
    'root',
    { children: kids },
  );
}

function support() {
  return [
    node('engines', `${SUPPORT}/engines`, 3.1 * GB, 'tool', { mtime: NOW - 5 * DAY }),
    node('llamacpp', `${SUPPORT}/llamacpp`, 0.42 * GB, 'tool', { mtime: NOW - 5 * DAY }),
    node('gen3d', `${SUPPORT}/gen3d`, 6.4 * GB, 'tool', { mtime: NOW - 20 * DAY }),
    node('uv', `${SUPPORT}/uv`, 2.2 * GB, 'tool', { mtime: NOW - 20 * DAY }),
    node('tmp', `${SUPPORT}/tmp`, 0.9 * GB, 'tool', { mtime: NOW - 2 * DAY }),
  ];
}

export function storageOverview() {
  return {
    libraryRoot: LIB,
    defaultLibraryRoot: LIB,
    supportRoot: SUPPORT,
    disk: { free: 61 * GB, total: 994 * GB },
    library: library(),
    support: support(),
    features: [],
    migration: null,
    scanMs: 840,
  };
}

/** A believable GGUF ladder for any repo, scaled by the parameter count in its name. */
export function ladderFor(repo) {
  const b = Number.parseFloat(/(\d+(?:\.\d+)?)B/i.exec(repo)?.[1] ?? '8') || 8;
  const name = repo.split('/')[1]?.replace(/-GGUF$/i, '') ?? 'model';
  const rungs = [
    ['UD-Q2_K_XL', 0.36],
    ['Q3_K_M', 0.47],
    ['UD-Q3_K_XL', 0.5],
    ['Q4_K_M', 0.6],
    ['UD-Q4_K_XL', 0.62],
    ['Q5_K_M', 0.71],
    ['Q6_K', 0.82],
    ['Q8_0', 1.06],
    ['BF16', 2.0],
  ];
  const files = rungs.map(([quant, perB]) => ({
    path: `${name}-${quant}.gguf`,
    quant,
    sizeBytes: Math.round(b * perB * 1e9),
  }));
  files.push({ path: 'mmproj-F16.gguf', mmproj: true, sizeBytes: 900_000_000 });
  return files;
}

const CARD = `# About this model

A compact, capable model tuned for everyday chat, writing and reading images.
It runs fully on this Mac once downloaded.

## Good at

- Answering questions and drafting text
- Reading screenshots and photos
- Short coding tasks
`;

/** Search hits for the All view. */
export const HITS = [
  ['unsloth/Qwen3.8-27B-GGUF', 'unsloth', 182000, 940, ['gguf', 'image-text-to-text', 'vision']],
  ['unsloth/gemma-4-12B-it-qat-GGUF', 'unsloth', 96000, 610, ['gguf', 'text-generation']],
  ['bartowski/Ornith-1.5-8B-GGUF', 'bartowski', 41000, 120, ['gguf', 'text-generation']],
  ['LiquidAI/LFM2.5-2.6B-GGUF', 'LiquidAI', 30500, 300, ['gguf', 'text-generation']],
  ['ggml-org/Qwen3-Omni-30B-A3B-Instruct-GGUF', 'ggml-org', 12000, 210, ['gguf', 'audio']],
].map(([id, author, downloads, likes, tags]) => ({
  id,
  author,
  name: id.split('/')[1],
  downloads,
  likes,
  tags,
  gated: false,
  pipelineTag: tags.includes('image-text-to-text') ? 'image-text-to-text' : 'text-generation',
  updatedAt: '2026-10-10T00:00:00.000Z',
  createdAt: '2026-09-01T00:00:00.000Z',
}));

/**
 * Answer every Models-page channel from the data above, in MAIN.
 *
 * Returns `calls()` — every recorded action request, `{ ch, arg }`.
 */
export async function stubModelsIpc(app) {
  await app.evaluate(
    ({ ipcMain }, data) => {
      const g = globalThis;
      g.__modelsCalls = [];
      const answer = (ch, fn) => {
        ipcMain.removeHandler(ch);
        ipcMain.handle(ch, (_e, arg) => fn(arg ?? null));
      };
      const record = (ch, value) => {
        ipcMain.removeHandler(ch);
        ipcMain.handle(ch, (_e, arg) => {
          g.__modelsCalls.push({ ch, arg: arg ?? null });
          return typeof value === 'function' ? value(arg ?? null) : value;
        });
      };
      // ── reads ──
      answer('llm:list-catalog', () => ({
        models: data.catalog,
        hardware: data.hardware,
        recommendedModelId: 'qwen3.5-4b-mtp',
        recommendation: null,
      }));
      answer('store:list', () => ({
        models: data.store,
        bytes: data.store.reduce((s, m) => s + m.bytes, 0),
      }));
      // The chat model in use: Qwen3.5 4B, served right now.
      answer('llm:get-status', () => ({
        phase: 'ready',
        serverRunning: true,
        baseUrl: 'http://127.0.0.1:0',
        model: {
          id: 'qwen3.5-4b-mtp',
          displayName: 'Qwen3.5 4B',
          quant: 'UD-Q4_K_XL',
          contextWindow: 32768,
        },
        metrics: null,
        downloadedModelIds: ['qwen3.5-4b-mtp', 'gemma-4-e4b'],
      }));
      answer('storage:overview', () => data.overview);
      answer('storage:disk', () => ({ free: 61e9, total: 994e9, root: data.overview.libraryRoot }));
      answer('storage:check-space', () => ({ ok: true, refusal: null, free: 61e9 }));
      answer('modelcard:fetch', () => ({ markdown: data.card }));
      answer('hf:search', (arg) => {
        const q = String(arg?.query ?? '').toLowerCase();
        return { hits: data.hits.filter((h) => h.id.toLowerCase().includes(q)) };
      });
      answer('datasets:search', () => ({ hits: [] }));
      // ── actions: recorded, nothing real behind them ──
      record('hf:register', (arg) => {
        const repo = arg?.hit?.id ?? '';
        const entry = data.catalog.find((e) => e.hfRepo === repo) ?? data.catalog[3];
        return { modelId: entry.id, entry };
      });
      // A real download settles when it ends; this one is under way until cancelled.
      ipcMain.removeHandler('llm:download-model');
      ipcMain.handle('llm:download-model', (_e, arg) => {
        g.__modelsCalls.push({ ch: 'llm:download-model', arg });
        // The supervisor runs one download at a time and refuses a second.
        if (g.__settleDownload !== undefined) {
          return { success: false, error: 'a download is already running' };
        }
        return new Promise((resolve) => {
          g.__settleDownload = () => {
            g.__settleDownload = undefined;
            resolve({ success: false, cancelled: true });
          };
        });
      });
      record('llm:cancel-download', () => {
        g.__settleDownload?.();
        return { ok: true };
      });
      record('llm:pause-download', { ok: true });
      record('llm:start-server', { success: true });
      record('llm:stop-server', { ok: true });
      record('store:download', { ok: true });
      record('store:cancel', { ok: true });
      record('store:delete', { ok: true });
      record('llm:delete-model', { ok: true });
      record('storage:reveal', { ok: true });
      record('storage:trash', (arg) => ({ ok: true, freed: 0, failed: [], paths: arg?.paths }));
      record('storage:export', { ok: false, cancelled: true });
      record('storage:pick-root', { path: null });
      record('storage:set-root', { ok: false, error: 'refused by the probe' });
      record('canvas:open-external', { ok: true });
    },
    {
      catalog: CATALOG,
      hardware: HARDWARE,
      store: STORE,
      overview: storageOverview(),
      card: CARD,
      hits: HITS,
    },
  );
  // The ladder as a real function in main (evaluate cannot carry closures).
  await app.evaluate(({ ipcMain }, src) => {
    const ladderFor = new Function(`return (${src})`)();
    ipcMain.removeHandler('hf:list-files');
    ipcMain.handle('hf:list-files', (_e, arg) => ({ files: ladderFor(arg?.repoId ?? '') }));
  }, ladderFor.toString());
  return {
    calls: () => app.evaluate(() => globalThis.__modelsCalls ?? []),
  };
}
