import { afterEach, describe, expect, it } from 'vitest';
import {
  CATALOG,
  DEFAULT_RECOMMENDED_AUTHORS,
  GEMMA4_E2B,
  getCatalogFile,
  getCatalogModel,
  hfEndpoint,
  hfResolveUrl,
  isReliablePublisher,
  MLX_MODELS,
  MODEL_TIERS,
  modelEngine,
  RELIABLE_PUBLISHERS,
  reliableAuthorsForDomains,
  runnableFile,
} from './catalog.js';
import { PINNED_LLAMACPP } from './llamacpp-manifest.js';
import { variantForArchitecture } from './llamacpp-variants.js';
import { modelSupportsVision } from './mmproj.js';

describe('catalog', () => {
  it('contains the required models (Gemma4 + Qwen3.6 MTP)', () => {
    const ids = CATALOG.map((m) => m.id);
    expect(ids).toContain('gemma-4-e2b-it');
    expect(ids).toContain('gemma-4-e4b-it');
    expect(ids).toContain('gemma-4-12b-it');
    expect(ids).toContain('qwen3.6-27b-mtp');
    expect(ids).toContain('qwen3.6-35b-a3b-mtp');
  });

  it('has an exact, verified Gemma4 E2B entry (the integration model), Q8_0 default', () => {
    const m = getCatalogModel('gemma-4-e2b-it');
    expect(m).toBe(GEMMA4_E2B);
    expect(m?.verified).toBe(true);
    expect(m?.hfRepo).toBe('unsloth/gemma-4-E2B-it-GGUF');
    // Sub-12B quant policy: Q8_0 default + UD-Q6_K_XL dynamic floor, no Q4.
    const q8 = getCatalogFile(GEMMA4_E2B, 'Q8_0');
    expect(q8?.name).toBe('gemma-4-E2B-it-Q8_0.gguf');
    // Sizes as the hub serves them since unsloth's 2026-07-17 chat-template
    // re-upload (+2,016 B each); the old values made every fresh download fail
    // its size assert.
    expect(q8?.bytes).toBe(5_048_352_864);
    expect(getCatalogFile(GEMMA4_E2B, 'UD-Q6_K_XL')?.bytes).toBe(4_710_088_800);
    expect(getCatalogFile(GEMMA4_E2B, 'Q4_K_M')).toBeUndefined();
  });

  it('sub-12B llama.cpp models default to Q8_0 with a dynamic Q6 floor — never Q4', () => {
    // Under 12B params: Q4 adds too much quality uncertainty, so the curated
    // ladder is Q8_0 (default) + a dynamic Q6 (UD-Q6_K_XL, else Q6_K) floor, and
    // NO Q4. Q8_0 is always the first (default) file.
    const sub12b = [
      'gemma-4-e2b-it',
      'gemma-4-e4b-it',
      'qwen3.5-0.8b-mtp',
      'qwen3.5-2b-mtp',
      'qwen3.5-4b-mtp',
      'qwen3.5-9b-mtp',
    ];
    for (const id of sub12b) {
      const m = getCatalogModel(id);
      expect(m, id).toBeDefined();
      const quants = (m?.files ?? []).map((f) => f.quant);
      expect(quants[0], `${id} default quant`).toBe('Q8_0');
      expect(
        quants.some((q) => q === 'UD-Q6_K_XL' || q === 'Q6_K'),
        `${id} has a Q6 floor`,
      ).toBe(true);
      expect(quants, `${id} has no Q4`).not.toContain('Q4_K_M');
      expect(quants, `${id} has no Q4`).not.toContain('Q4_K_S');
    }
    // Gemma-4-12B is exactly 12B (NOT "under 12B") → keeps its Q4_K_M ladder.
    expect(getCatalogModel('gemma-4-12b-it')?.files.map((f) => f.quant)).toContain('Q4_K_M');
  });

  it('points Qwen3.6-27B at the MTP repo with an embedded MTP head', () => {
    const m = getCatalogModel('qwen3.6-27b-mtp');
    expect(m?.hfRepo).toBe('unsloth/Qwen3.6-27B-MTP-GGUF');
    expect(m?.mtpEmbedded).toBe(true);
    expect(m?.spec).toBe('mtp');
    expect(getCatalogModel('qwen3.6-35b-a3b-mtp')?.mtpEmbedded).toBe(true);
    expect(getCatalogModel('qwen3.6-35b-a3b-mtp')?.hfRepo).toBe('unsloth/Qwen3.6-35B-A3B-MTP-GGUF');
  });

  it('carries the round-11 speed variants across the 8→128GB tiers', () => {
    const ids = CATALOG.map((m) => m.id);
    for (const id of [
      'qwen3.5-4b-mtp',
      'qwen3.5-9b-mtp',
      'gemma-4-26b-a4b-it',
      'gemma-4-31b-it',
      'qwen3.6-27b-eagle3',
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('Qwen3.5 MTP entries embed the head (no sibling), Gemma4 uses a sibling file', () => {
    for (const id of ['qwen3.5-4b-mtp', 'qwen3.5-9b-mtp']) {
      const m = getCatalogModel(id);
      expect(m?.spec).toBe('mtp');
      expect(m?.mtpEmbedded).toBe(true);
      expect(m?.mtpFile).toBeUndefined();
    }
    // Gemma4 ships a separate Q8_0 MTP head sibling in the same repo.
    for (const id of ['gemma-4-e2b-it', 'gemma-4-e4b-it', 'gemma-4-12b-it', 'gemma-4-31b-it']) {
      const m = getCatalogModel(id);
      expect(m?.spec).toBe('mtp');
      expect(m?.mtpEmbedded).not.toBe(true);
      expect(m?.mtpFile?.name).toMatch(/^mtp-gemma-4-.*\.gguf$/);
      expect(m?.mtpFile?.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('encodes the EAGLE-3 pairing: plain base + a draft from a separate repo', () => {
    const m = getCatalogModel('qwen3.6-27b-eagle3');
    expect(m?.spec).toBe('eagle3');
    expect(m?.hfRepo).toBe('unsloth/Qwen3.6-27B-GGUF'); // plain base, not the MTP repo
    expect(m?.mtpEmbedded).not.toBe(true);
    expect(m?.draftRepo).toBe('gelim/Qwen3.6-27B-PRISM-EAGLE3-GGUF');
    expect(m?.draftModel?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((m?.draftModel?.bytes ?? 0) > 0).toBe(true);
  });

  it('has the headline models HF-verified with non-zero, sha-backed bytes', () => {
    for (const id of ['qwen3.6-27b-mtp', 'gemma-4-e2b-it']) {
      const m = getCatalogModel(id);
      expect(m?.verified).toBe(true);
      expect(m?.files.length ?? 0).toBeGreaterThan(0);
      for (const f of m?.files ?? []) {
        expect(f.bytes).toBeGreaterThan(0);
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });

  it('every VERIFIED entry carries bytes>0 + a sha; reserved entries may be bytes:0', () => {
    for (const m of CATALOG) {
      if (m.verified && m.mlxServer !== undefined) {
        // A whole MLX repo, not one file: the store checks every file against
        // the sha Hugging Face lists for it (download-repo.ts).
        for (const f of m.files) expect(f.bytes).toBeGreaterThan(0);
      } else if (m.verified) {
        for (const f of m.files) {
          expect(f.bytes).toBeGreaterThan(0);
          if (f.madeFrom !== undefined) {
            // Made on this machine from a sibling, which IS checked. Its own
            // digest belongs to the build that made it, so it lives in `made`,
            // never as a top-level sha a later engine's make would fail.
            const source = m.files.find((s) => s.quant === f.madeFrom?.quant);
            expect(source?.madeFrom).toBeUndefined();
            expect(source?.sha256).toMatch(/^[0-9a-f]{64}$/);
            expect(f.sha256).toBeUndefined();
            if (f.madeFrom.made !== undefined) {
              expect(f.madeFrom.made.sha256).toMatch(/^[0-9a-f]{64}$/);
            }
            continue;
          }
          expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
        }
      } else {
        // Reserved (not HEAD-verified) entries: no size assertion (bytes:0), no sha.
        for (const f of m.files) {
          expect(f.bytes).toBe(0);
          expect(f.sha256).toBeUndefined();
        }
      }
    }
  });

  // --- Round-12 expansion -----------------------------------------------------

  it('adds the round-12 models (Qwen3.5 0.8B/2B/122B + Nemotron-3)', () => {
    const ids = CATALOG.map((m) => m.id);
    for (const id of [
      'qwen3.5-0.8b-mtp',
      'qwen3.5-2b-mtp',
      'qwen3.5-122b-a10b-mtp',
      'nemotron-3-nano-30b-a3b',
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('marks the 122B entry sharded and the Nemotron entry NVIDIA-licensed', () => {
    expect(getCatalogModel('qwen3.5-122b-a10b-mtp')?.sharded).toBe(true);
    const nemo = getCatalogModel('nemotron-3-nano-30b-a3b');
    expect(nemo?.license).toMatch(/NVIDIA/i);
    expect(nemo?.input).toEqual(['text']); // text-only
  });

  it('fixes the vision understatement: E2B + every Qwen -MTP ship mmproj + image input', () => {
    for (const id of [
      'gemma-4-e2b-it',
      'qwen3.5-0.8b-mtp',
      'qwen3.5-2b-mtp',
      'qwen3.5-4b-mtp',
      'qwen3.5-9b-mtp',
      'qwen3.6-27b-mtp',
      'qwen3.6-35b-a3b-mtp',
    ]) {
      const m = getCatalogModel(id);
      expect(m?.input).toContain('image');
      expect(m?.mmproj?.name).toBe('mmproj-F16.gguf');
    }
  });

  it('keeps the mmproj FIELD and image input in lockstep for every entry (lazy invariant)', () => {
    // The lazy-mmproj policy relies on this biconditional: a model advertises
    // image input IFF it ships an mmproj projector to lazily load. Neither can
    // drift — an image model with no projector could never satisfy a vision turn,
    // and a projector on a text-only model would be dead weight.
    for (const m of CATALOG) {
      const claimsImage = m.input.includes('image');
      expect(modelSupportsVision(m)).toBe(claimsImage);
      expect(m.mmproj !== undefined).toBe(claimsImage);
    }
  });

  it('exposes DFlash as a shippable spec variant for the models that have a draft', () => {
    for (const id of [
      'gemma-4-12b-it',
      'gemma-4-26b-a4b-it',
      'gemma-4-31b-it',
      'qwen3.5-4b-mtp',
      'qwen3.5-9b-mtp',
      'qwen3.6-27b-mtp',
      'qwen3.6-35b-a3b-mtp',
    ]) {
      const dflash = getCatalogModel(id)?.variants?.find((v) => v.method === 'dflash');
      expect(dflash, id).toBeDefined();
      expect(dflash?.draftRepo).toBeTruthy();
    }
    // No DFlash draft exists for the <4B tier — MTP only.
    for (const id of ['gemma-4-e2b-it', 'qwen3.5-0.8b-mtp', 'qwen3.5-2b-mtp']) {
      const methods = getCatalogModel(id)?.variants?.map((v) => v.method) ?? [];
      expect(methods).toEqual(['mtp']);
    }
  });

  it('every entry has the new shape fields (engine, publisher, tier, valid variants)', () => {
    for (const m of CATALOG) {
      expect(['llamacpp', 'mlx']).toContain(modelEngine(m));
      expect(m.publisher?.handle).toBeTruthy();
      expect(m.publisher?.reliable).toBe(isReliablePublisher(m.publisher?.handle ?? ''));
      expect(MODEL_TIERS).toContain(m.tier);
      for (const v of m.variants ?? []) {
        expect(['mtp', 'eagle3', 'dflash', 'dspark']).toContain(v.method);
      }
    }
  });

  it('the reliable-publisher allowlist matches the round-12 handles', () => {
    expect(isReliablePublisher('unsloth')).toBe(true);
    expect(isReliablePublisher('Qwen')).toBe(true);
    expect(isReliablePublisher('mradermacher')).toBe(false); // community re-quanter
    expect(RELIABLE_PUBLISHERS).toContain('ggml-org');
    expect(RELIABLE_PUBLISHERS).not.toContain('ggml'); // bare ggml org does not exist
  });

  it('adds the round-12 MLX (Apple-Silicon) foundation entries', () => {
    // 3 mlx-community entries across the tiers, all engine:'mlx'.
    expect(MLX_MODELS.length).toBeGreaterThanOrEqual(3);
    const tiers = new Set(MLX_MODELS.map((m) => m.tier));
    expect(tiers).toEqual(new Set(['fast', 'balanced', 'intelligent']));
    for (const m of MLX_MODELS.filter((x) => x.mlxServer === undefined)) {
      expect(modelEngine(m)).toBe('mlx');
      expect(m.hfRepo).toMatch(/^mlx-community\//);
      expect(m.publisher?.handle).toBe('mlx-community');
      expect(m.publisher?.reliable).toBe(true);
      // MLX text engine: no vision, no MTP/EAGLE variants, reserved (bytes 0).
      expect(m.input).toEqual(['text']);
      expect(m.variants).toBeUndefined();
      expect(m.verified).toBe(false);
      for (const f of m.files) expect(f.bytes).toBe(0);
    }
  });

  it('runs DiffusionGemma on mlx-vlm’s server, downloaded like a GGUF', () => {
    const dg = getCatalogModel('diffusiongemma-26b-a4b');
    expect(dg?.engine).toBe('mlx');
    expect(dg?.mlxServer).toBe('mlx-vlm');
    expect(dg?.hfRepo).toBe('mlx-community/diffusiongemma-26B-A4B-it-4bit');
    // The repo's real size, so the fit check and the download bar have a total.
    expect(dg?.files[0]?.bytes).toBe(16_575_472_949);
    expect(dg?.verified).toBe(true);
  });

  it('carries the canonical base repo for the Gemma-4 family (chat-template source)', () => {
    expect(getCatalogModel('gemma-4-e2b-it')?.baseRepo).toBe('google/gemma-4-E2B-it');
    expect(getCatalogModel('gemma-4-e4b-it')?.baseRepo).toBe('google/gemma-4-E4B-it');
    expect(getCatalogModel('gemma-4-12b-it')?.baseRepo).toBe('google/gemma-4-12b-it');
    expect(getCatalogModel('gemma-4-26b-a4b-it')?.baseRepo).toBe('google/gemma-4-26B-A4B-it');
    expect(getCatalogModel('gemma-4-31b-it')?.baseRepo).toBe('google/gemma-4-31B-it');
    // Every Gemma-4 entry declares one; the promoted Qwen3.5-4B default also
    // declares its (non-gated) Qwen base for the same tool-call-parser routing.
    // Other non-Gemma entries do not (mechanism is general/opt-in, not hardcoded).
    for (const m of CATALOG) {
      if (m.id.startsWith('gemma-4-')) expect(m.baseRepo).toMatch(/^google\/gemma-4-/);
    }
    expect(getCatalogModel('qwen3.5-4b-mtp')?.baseRepo).toBe('Qwen/Qwen3.5-4B');
    expect(getCatalogModel('qwen3.6-27b-mtp')?.baseRepo).toBeUndefined();
    expect(getCatalogModel('nemotron-3-nano-30b-a3b')?.baseRepo).toBeUndefined();
  });

  it('builds HF resolve URLs', () => {
    expect(hfResolveUrl('unsloth/gemma-4-E2B-it-GGUF', 'gemma-4-E2B-it-Q4_K_M.gguf')).toBe(
      'https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/main/gemma-4-E2B-it-Q4_K_M.gguf',
    );
  });
});

describe('the reputable-org fan-out selector', () => {
  it('returns the cross-domain default set when no domain is asked for', () => {
    expect(reliableAuthorsForDomains([])).toEqual([...DEFAULT_RECOMMENDED_AUTHORS]);
  });

  it('returns image labs for the image domain, not the LLM labs', () => {
    const authors = reliableAuthorsForDomains(['image']);
    expect(authors).toContain('black-forest-labs');
    expect(authors).toContain('stabilityai');
    expect(authors).not.toContain('deepseek-ai');
  });

  it('returns the video labs the user named for video', () => {
    const authors = reliableAuthorsForDomains(['video']);
    expect(authors).toContain('Lightricks');
  });

  it('every author it can return is itself on the allowlist', () => {
    const all = reliableAuthorsForDomains(
      ['text', 'image', 'video', 'audio', 'embeddings', '3d'],
      100,
    );
    for (const a of all) expect(RELIABLE_PUBLISHERS).toContain(a);
  });

  it('respects the cap so one browse cannot fan out to everyone', () => {
    expect(reliableAuthorsForDomains(['text'], 5)).toHaveLength(5);
  });
});

describe('hfEndpoint — pointing the app at a mirror', () => {
  const saved = process.env.HF_ENDPOINT;
  afterEach(() => {
    if (saved === undefined) delete process.env.HF_ENDPOINT;
    else process.env.HF_ENDPOINT = saved;
  });

  it('defaults to Hugging Face itself', () => {
    delete process.env.HF_ENDPOINT;
    expect(hfEndpoint()).toBe('https://huggingface.co');
    expect(hfResolveUrl('org/repo', 'a.gguf')).toBe(
      'https://huggingface.co/org/repo/resolve/main/a.gguf',
    );
  });

  it('follows HF_ENDPOINT, the variable huggingface_hub itself honours', () => {
    process.env.HF_ENDPOINT = 'http://127.0.0.1:8080';
    expect(hfResolveUrl('org/repo', 'a.gguf')).toBe(
      'http://127.0.0.1:8080/org/repo/resolve/main/a.gguf',
    );
  });

  it('trims a trailing slash, which a pasted mirror URL always has', () => {
    process.env.HF_ENDPOINT = 'https://mirror.internal/hf/';
    expect(hfResolveUrl('org/repo', 'a.gguf')).toBe(
      'https://mirror.internal/hf/org/repo/resolve/main/a.gguf',
    );
  });

  it('treats an empty value as unset rather than as an empty host', () => {
    process.env.HF_ENDPOINT = '   ';
    expect(hfEndpoint()).toBe('https://huggingface.co');
  });

  it('is read per call, so setting it later still takes', () => {
    delete process.env.HF_ENDPOINT;
    const before = hfResolveUrl('o/r', 'f');
    process.env.HF_ENDPOINT = 'http://localhost:1';
    expect(hfResolveUrl('o/r', 'f')).not.toBe(before);
  });
});

describe('Qwen3.8 27B thinks at medium effort (the user, 2026-10-02)', () => {
  it("pins the template's reasoning_effort to medium, not its xhigh default", () => {
    expect(getCatalogModel('qwen3.8-27b-mtp')?.chatTemplateKwargs).toEqual({
      reasoning_effort: 'medium',
    });
  });
});

describe('the 6-bit fast defaults, made here (the user, 2026-11-29: "yes 6 bit default")', () => {
  const spark = getCatalogModel('spark-x2.6-4b');
  const nanbeige = getCatalogModel('nanbeige4.2-3b');
  if (spark === undefined || nanbeige === undefined) throw new Error('fast models missing');

  it('lead with a Q6_K made from the verified Q8, which stays listed', () => {
    for (const m of [spark, nanbeige]) {
      expect(m.files[0]?.quant).toBe('Q6_K');
      expect(m.files[0]?.madeFrom?.quant).toBe('Q8_0');
      expect(getCatalogFile(m, 'Q8_0')?.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    // Spark 1.7B stays at Q8 (the quant floor under 4B).
    expect(getCatalogModel('spark-x2.6-1.7b')?.files[0]?.quant).toBe('Q8_0');
  });

  it('record what the engine that runs each one made on 2026-11-30', () => {
    // The build the app makes it with is the one that runs it: the catalog's
    // named variant, else its architecture's, else the pin. A digest under any
    // other build would never be checked.
    for (const m of [spark, nanbeige]) {
      const runs =
        m.engineVariant ??
        (m.architecture === undefined ? undefined : variantForArchitecture(m.architecture)?.id) ??
        PINNED_LLAMACPP.tag;
      expect(m.files[0]?.madeFrom?.made?.by, m.id).toBe(runs);
    }
    expect(spark.files[0]?.bytes).toBe(3_379_172_864);
    expect(nanbeige.files[0]?.bytes).toBe(3_424_947_360);
  });

  it('run the Q8 until the Q6_K is made, then the Q6_K', () => {
    const q6 = getCatalogFile(spark, 'Q6_K');
    if (q6 === undefined) throw new Error('no Q6_K');
    const onDisk = (names: string[]) => (f: { name: string }) => names.includes(f.name);
    expect(runnableFile(spark, q6, onDisk(['Spark-X2.6-4B-Q8_0.gguf'])).quant).toBe('Q8_0');
    expect(
      runnableFile(spark, q6, onDisk(['Spark-X2.6-4B-Q8_0.gguf', 'Spark-X2.6-4B-Q6_K.gguf'])).quant,
    ).toBe('Q6_K');
    // Neither on disk: the Q6_K is what gets asked for (and downloaded, then made).
    expect(runnableFile(spark, q6, onDisk([])).quant).toBe('Q6_K');
  });
});

describe('Inkling 2 Mini', () => {
  const inkling = getCatalogModel('inkling-2-mini');
  if (inkling === undefined) throw new Error('inkling-2-mini missing');

  it('runs on Unsloth’s llama.cpp by name, with its own architecture as the routing key', () => {
    expect(inkling.engineVariant).toBe('unsloth');
    expect(inkling.architecture).toBe('inkling2_loop');
  });

  it('lists its quants smallest first, and asks for 32 GB', () => {
    const bytes = inkling.files.map((f) => f.bytes);
    expect(bytes).toEqual([...bytes].sort((a, b) => a - b));
    expect(inkling.files[0]?.quant).toBe('UD-IQ4_XS');
    // Measured 2026-11-30: even the IQ4_XS took a 24 GB Mac to 6% free.
    expect(inkling.minRamGB).toBe(32);
  });

  it('sees pictures and offers its DSpark drafter without making it the default', () => {
    expect(inkling.input).toContain('image');
    expect(inkling.mmproj?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(inkling.spec).toBeUndefined();
    expect(inkling.variants?.map((v) => v.method)).toEqual(['dspark']);
  });
});
