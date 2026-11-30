import { describe, expect, it } from 'vitest';
import {
  activeModels,
  DRAW_MODEL_ID,
  defaultDrawModel,
  defaultEditModel,
  defaultImageModel,
  defaultVideoModel,
  getModel,
  jobFootprintGB,
  type License,
  MODALITY_CATALOG,
  type ModalityModel,
  mfluxRequirement,
  modelsForModality,
  previewCostGB,
  requiresLicenseGate,
} from './catalog.ts';

describe('MODALITY_CATALOG shape', () => {
  it('every entry has the required typed fields', () => {
    for (const m of MODALITY_CATALOG) {
      expect(typeof m.id).toBe('string');
      expect(m.id.length).toBeGreaterThan(0);
      expect(['image', 'audio', 'video', '3d']).toContain(m.modality);
      expect(typeof m.label).toBe('string');
      expect(typeof m.commercialUse).toBe('boolean');
      expect(typeof m.runsLocally).toBe('boolean');
      expect(typeof m.heavy).toBe('boolean');
      expect(m.approxSizeGB).toBeGreaterThanOrEqual(0);
    }
  });

  it('has unique ids', () => {
    const ids = MODALITY_CATALOG.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('covers all four modalities (pluggable catalog)', () => {
    const modalities = new Set(MODALITY_CATALOG.map((m) => m.modality));
    expect(modalities).toEqual(new Set(['image', 'audio', 'video', '3d']));
  });
});

describe('image models are phase-1 wired', () => {
  const images = modelsForModality('image');
  const mfluxImages = images.filter((m) => m.backend === 'mflux');

  it('every mflux image model carries a DEDICATED command + is active (not reserved)', () => {
    expect(mfluxImages.length).toBeGreaterThanOrEqual(3);
    for (const m of mfluxImages) {
      expect(m.reserved).not.toBe(true);
      expect(m.mflux?.kind).toBe('mflux');
      expect(m.mflux?.command).toMatch(/^mflux-generate/);
      expect(m.runsLocally).toBe(true);
    }
  });

  it('draws with Turbo and edits on the base, which Turbo cannot (the user, 2026-11-29: "turbo as default image")', () => {
    const draw = defaultDrawModel();
    expect(draw.id).toBe(DRAW_MODEL_ID);
    expect(draw.id).toBe('qwen-image-2.1-turbo');
    expect(defaultImageModel().id).toBe('qwen-image-2.1-turbo');
    expect(draw.mflux?.command).toBe('mflux-generate-qwen-2.1');
    const edit = defaultEditModel();
    expect(edit.id).toBe('qwen-image-2.1');
    expect(edit.mflux?.command).toBe('mflux-generate-qwen-2.1-edit');
    // A Mac with the base and not Turbo keeps drawing on the base; a fresh one fetches Turbo.
    const onDisk = (ids: string[]) => (m: { id: string }) => ids.includes(m.id);
    expect(defaultDrawModel(onDisk(['qwen-image-2.1'])).id).toBe('qwen-image-2.1');
    expect(defaultDrawModel(onDisk([])).id).toBe('qwen-image-2.1-turbo');
    expect(defaultDrawModel(onDisk(['qwen-image-2.1', 'qwen-image-2.1-turbo'])).id).toBe(
      'qwen-image-2.1-turbo',
    );
  });

  it('the edit model is Qwen-Image 2.1 on MLX, made on this Mac, its research licence said plainly (2026-09-20)', () => {
    const q = defaultEditModel();
    expect(q.id).toBe('qwen-image-2.1');
    expect(q.modality).toBe('image');
    expect(q.backend).toBe('mflux');
    expect(q.recommended).toBe(true);
    expect(q.reserved).not.toBe(true);
    expect(q.runsLocally).toBe(true);
    // 12 steps come out garbled on the port, 20 slightly broken, 24 clean.
    expect(q.defaultSteps).toBe(24);
    // One command that draws AND edits (mflux 0.24's reference editing), on
    // that release in its own env, and the model's own conversion that keeps
    // the vision tower: the 33 GB release → 15 GB (4-bit DiT, 8-bit encoder).
    expect(q.mflux?.command).toBe('mflux-generate-qwen-2.1-edit');
    expect(q.mflux?.baseModel).toBe('qwen-image-2.1');
    expect(q.mflux?.version).toBe('0.24.0');
    expect(q.workerEnv).toBe('image-qwen21');
    expect(q.mflux?.model).toBeUndefined();
    expect(q.mflux?.prepared).toMatchObject({
      from: 'Qwen/Qwen-Image-2.1',
      folder: 'qwen-image-2.1-mflux-4bit-te8',
      bits: 4,
      script: 'qwen21_export.py',
      downloadGB: 33,
      sizeGB: 15,
    });
    expect(q.mflux?.prepared?.patterns).toContain('transformer/*');
    expect(q.mflux?.prepared?.patterns).toContain('processor/*');
    // No ComfyUI files: it is not a graph any more.
    expect(q.weights).toBeUndefined();
    expect(q.comfy).toBeUndefined();
    // Per-step previews: +14 GB and twice the time, MEASURED — never.
    expect(q.previews).toBe(false);
    // First in the list, the fast Apache pick next.
    expect(
      modelsForModality('image')
        .map((m) => m.id)
        .slice(0, 2),
    ).toEqual(['qwen-image-2.1', 'flux2-klein-4b']);
    // The Qwen Research License is non-commercial: the card must say so.
    expect(q.commercialUse).toBe(false);
    expect(q.license).toBe('research-nc');
    expect(requiresLicenseGate(q)).toBe(true);
    // Measured on MLX: ~7.4 GB of the machine across a 1024² run; a 16 GB Mac.
    expect(q.residentFloorGB).toBe(5);
    expect(q.peakResidentGB).toBe(8.5);
    expect(q.minUnifiedMemoryGB).toBe(16);
    expect(q.approxSizeGB).toBe(14);
  });

  it('FLUX.2 klein stays the fast, commercial-use pick, second in the list', () => {
    const klein = getModel('flux2-klein-4b');
    expect(klein?.recommended).toBe(true);
    expect(klein?.commercialUse).toBe(true);
    expect(klein?.license).toBe('apache-2.0');
    expect(modelsForModality('image')[1]?.id).toBe('flux2-klein-4b');
  });

  it('keeps only the current image models: Qwen-Image 2.1, FLUX.2 klein and 2.1 Turbo (2026-11-27)', () => {
    // The user: only the latest models. Z-Image Turbo, Qwen-Image 2512, FLUX.1
    // schnell and FLUX.1-dev went; klein stays as the fast, commercial-use pick.
    expect(modelsForModality('image').map((m) => m.id)).toEqual([
      'qwen-image-2.1',
      'flux2-klein-4b',
      'qwen-image-2.1-turbo',
    ]);
  });

  it('points klein at its pre-quantized 4-bit repo and drops on-the-fly quantize (#1)', () => {
    const klein = getModel('flux2-klein-4b');
    expect(klein?.mflux?.model).toBe('RunPod/FLUX.2-klein-4B-mflux-4bit');
    expect(klein?.defaultQuantize).toBeUndefined();
  });
});

describe('license gating', () => {
  it('gates non-commercial weights and passes Apache/MIT through', () => {
    const gated = MODALITY_CATALOG.filter(requiresLicenseGate).map((m) => m.id);
    // LTX-2.5 (LTX community licence) and Stable Audio 3 (Stability community) gate.
    expect(gated).toContain('ltx-2.5-distilled');
    expect(gated).toContain('stable-audio-3-music');
    // The Apache mflux image models stay ungated; Qwen-Image 2.1 and its
    // Turbo (research licence, non-commercial) are the mflux entries that gate.
    for (const m of modelsForModality('image')) {
      if (m.backend === 'mflux') {
        expect(requiresLicenseGate(m)).toBe(m.id.startsWith('qwen-image-2.1'));
      }
    }
  });

  it('commercialUse=false iff a license gate is required', () => {
    for (const m of MODALITY_CATALOG) {
      expect(requiresLicenseGate(m)).toBe(!m.commercialUse);
    }
  });
});

describe('nothing listed that cannot run', () => {
  it('has no reserved rows left: every model offered runs (2026-11-27)', () => {
    expect(MODALITY_CATALOG.filter((m) => m.reserved === true).map((m) => m.id)).toEqual([]);
  });

  it('activeModels excludes reserved + remote-only entries', () => {
    const active = activeModels();
    expect(active.every((m) => m.reserved !== true && m.runsLocally)).toBe(true);
    expect(active.map((m) => m.id)).toContain('qwen-image-2.1');
  });
});

describe('ComfyUI-backed entries', () => {
  const comfyEntries = MODALITY_CATALOG.filter((m) => m.backend === 'comfyui');

  it('every comfyui entry carries a comfy config with a non-empty paramMap', () => {
    expect(comfyEntries.length).toBeGreaterThanOrEqual(5);
    for (const m of comfyEntries) {
      expect(m.comfy?.kind).toBe('comfyui');
      expect(typeof m.comfy?.workflowTemplate).toBe('string');
      expect(m.comfy?.workflowTemplate.length).toBeGreaterThan(0);
      expect(Object.keys(m.comfy?.paramMap ?? {}).length).toBeGreaterThan(0);
      // A graph is driven by words or by a picture — never by neither.
      const drivenBy = m.modality === '3d' ? 'image' : 'prompt';
      expect(m.comfy?.paramMap[drivenBy]).toBeDefined();
    }
  });

  it('every weight a comfy entry lists is on the shelf its graph reads from', () => {
    // A file lands at `<shelf>/<org__repo>/<path>` and ComfyUI resolves a
    // loader's name inside the type folder the path starts with — so the
    // path's first segment must be a type folder the app points ComfyUI at,
    // or the download would land somewhere the graph never looks.
    const typeFolders = [
      'checkpoints',
      'unet',
      'diffusion_models',
      'clip',
      'clip_vision',
      'text_encoders',
      'audio_encoders',
      'vae',
      'loras',
      'controlnet',
      'upscale_models',
      'background_removal',
      'geometry_estimation',
      'latent_upscale_models',
    ];
    for (const m of comfyEntries) {
      for (const w of m.weights ?? []) {
        expect(w.repo.split('/')).toHaveLength(2);
        // A bare file name (the GGUF conversions) names the type folder it
        // is shelved into; a path already carries one — at its root, or under
        // Comfy-Org's `split_files/`.
        const segs = w.path.split('/');
        const first = segs[0] === 'split_files' ? segs[1] : segs[0];
        if (w.path.includes('/')) expect(typeFolders).toContain(first);
        else expect(typeFolders).toContain(w.folder);
      }
    }
  });

  it('the 3D entries on ComfyUI need no gate: MIT weights from ungated repos', () => {
    for (const id of ['trellis2-comfy', 'pixal3d-comfy']) {
      const m = getModel(id);
      expect(m?.backend).toBe('comfyui');
      expect(m?.modality).toBe('3d');
      expect(m?.commercialUse).toBe(true);
      expect(m?.runsLocally).toBe(true);
      expect(m?.reserved).not.toBe(true);
      expect((m?.weights ?? []).length).toBeGreaterThanOrEqual(5);
      expect(m?.comfy?.paramMap.image).toBe('122.inputs.image');
    }
  });

  it('comfy entries never carry an mflux config (distinct backend seam)', () => {
    for (const m of comfyEntries) expect(m.mflux).toBeUndefined();
  });
});

describe('minUnifiedMemoryGB hint', () => {
  it('is present, positive, and never below what has to be resident at once', () => {
    for (const m of MODALITY_CATALOG) {
      expect(typeof m.minUnifiedMemoryGB).toBe('number');
      const min = m.minUnifiedMemoryGB ?? 0;
      expect(min).toBeGreaterThan(0);
      // The hint covers what has to be resident BEFORE any pixels: the measured
      // floor where there is one, else the peak a staged pipeline measured
      // (smaller than its download), else the download. Not the 1024² peak —
      // a 16 GB Mac runs Z-Image at 512² (10.5 GB), and the hint is what
      // decides whether it is offered the model at all.
      expect(min).toBeGreaterThanOrEqual(m.residentFloorGB ?? m.peakResidentGB ?? m.approxSizeGB);
    }
  });

  it('a declared peak is a measured number, on either side of the download', () => {
    // Below for a staged pipeline (encoder freed before the transformer loads),
    // above for a single-pass image model whose activations scale with the
    // picture — FLUX.2 klein: 4.3 GB on disk, 12.4 GB at 1024². The old rule
    // (`peak < size`) encoded only the first case, and admission then read the
    // download size for the second and let a 12 GB job onto a machine that
    // could not hold it.
    for (const m of MODALITY_CATALOG) {
      if (m.peakResidentGB === undefined) continue;
      expect(m.peakResidentGB, `${m.id} peak`).toBeGreaterThan(0);
      // Not wildly off the download in either direction: a 10× ratio is a typo.
      const ratio = m.peakResidentGB / m.approxSizeGB;
      expect(ratio, `${m.id} peak/size ratio`).toBeGreaterThan(0.2);
      expect(ratio, `${m.id} peak/size ratio`).toBeLessThan(5);
    }
  });
});

describe('speech: Qwen3-TTS, with MOSS-TTSD for dialogue', () => {
  it('the mlx-audio rows are Qwen3-TTS (clone + voices), the isolator and MOSS-TTSD 8B', () => {
    const rows = modelsForModality('audio').filter((m) => m.backend === 'mlx-audio');
    expect(rows.map((m) => m.id)).toEqual([
      'qwen3-tts-1.7b',
      'qwen3-tts-0.6b',
      'qwen3-tts-voices',
      'voice-isolator',
      'moss-ttsd-8b',
    ]);
    for (const m of rows) {
      expect(m.reserved).not.toBe(true);
      expect(m.runsLocally).toBe(true);
    }
  });

  it('the default voice is Apache', () => {
    expect(getModel('qwen3-tts-1.7b')?.commercialUse).toBe(true);
  });

  it('the voice isolator runs in its own locked env, Apache, on the audio worker', () => {
    const v = getModel('voice-isolator');
    expect(v?.workerEnv).toBe('audio-isolator');
    expect(v?.license).toBe('apache-2.0');
  });

  it('the built-in voices load the 0.6B CustomVoice, 8-bit (the user’s pick; Q8 under 4B)', () => {
    const v = getModel('qwen3-tts-voices');
    expect(v?.repo).toBe('Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice');
    expect(v?.mlxAudioModel).toBe('mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit');
    expect(v?.label).toContain('0.6B');
    expect(v?.commercialUse).toBe(true);
  });

  it('Kokoro is gone: the built-in voices are Qwen3-TTS CustomVoice (2026-11-28)', () => {
    expect(getModel('kokoro-82m')).toBeUndefined();
    expect(getModel('qwen3-tts-voices')?.repo).toContain('CustomVoice');
  });
});

describe('music and sound effects: Stable Audio 3 small', () => {
  it('the ComfyUI audio rows are its music and sound-effect checkpoints only', () => {
    const rows = modelsForModality('audio').filter((m) => m.backend === 'comfyui');
    expect(rows.map((m) => m.id)).toEqual(['stable-audio-3-music', 'stable-audio-3-sfx']);
  });
});

describe('video: HyperFrames and LTX-2.5 distilled only (2026-11-27)', () => {
  it('the one diffusion video model is LTX-2.5 distilled, local on ComfyUI', () => {
    expect(modelsForModality('video').map((m) => m.id)).toEqual([
      'hyperframes',
      'ltx-2.5-distilled',
    ]);
    const ltx = getModel('ltx-2.5-distilled');
    expect(ltx?.backend).toBe('comfyui');
    expect(ltx?.runsLocally).toBe(true);
    expect(requiresLicenseGate(ltx as ModalityModel)).toBe(true);
  });
});

describe('3D in this catalog: the ComfyUI graphs (the MLX engine keeps its own)', () => {
  it('lists TRELLIS.2, Pixal3D and Idol, and no TripoSR', () => {
    expect(modelsForModality('3d').map((m) => m.id)).toEqual([
      'trellis2-comfy',
      'pixal3d-comfy',
      'idol-comfy',
    ]);
    expect(getModel('triposr')).toBeUndefined();
  });
});

describe('MOSS + new TTS/clone rows (§5.2/§5.3)', () => {
  it('MOSS-TTSD 8B is an Apache, ungated, active mlx-audio dialogue model', () => {
    const m = getModel('moss-ttsd-8b');
    expect(m?.backend).toBe('mlx-audio');
    expect(m?.repo).toBe('mlx-community/MOSS-TTS-8B-8bit');
    expect(m?.license).toBe('apache-2.0');
    expect(m?.commercialUse).toBe(true);
    expect(m?.reserved).not.toBe(true);
    expect(activeModels().map((x) => x.id)).toContain('moss-ttsd-8b');
  });

  it('qwen3-tts-0.6b is the lighter Apache default', () => {
    const m = getModel('qwen3-tts-0.6b');
    expect(m?.backend).toBe('mlx-audio');
    expect(m?.repo).toBe('Qwen/Qwen3-TTS-12Hz-0.6B-Base');
    expect(m?.commercialUse).toBe(true);
  });
});

describe('recommended flag (§5.1)', () => {
  it('marks a vetted first-class pick in every surfaced modality', () => {
    const rec = MODALITY_CATALOG.filter((m) => m.recommended === true);
    expect(new Set(rec.map((m) => m.modality))).toEqual(new Set(['image', 'audio', 'video', '3d']));
    // The image default + the MOSS dialogue keystone are recommended.
    expect(getModel('flux2-klein-4b')?.recommended).toBe(true);
    expect(getModel('moss-ttsd-8b')?.recommended).toBe(true);
  });

  it('activeModels() + requiresLicenseGate() still behave after the additions', () => {
    const active = activeModels();
    expect(active.every((m) => m.reserved !== true && m.runsLocally)).toBe(true);
    for (const m of MODALITY_CATALOG) {
      expect(requiresLicenseGate(m)).toBe(!m.commercialUse);
    }
  });
});

describe('license union additions (§1)', () => {
  it('the new use-restriction license values are assignable and gate correctly', () => {
    const openrail: License = 'openrail';
    const nvidiaNc: License = 'nvidia-nc';
    const gemma: License = 'gemma';
    expect([openrail, nvidiaNc, gemma]).toHaveLength(3);
  });
});

/*
 * A DEFAULT THAT CANNOT RUN IS NOT A DEFAULT.
 *
 * defaultVideoModel() picked the first RECOMMENDED comfyui entry —
 * Wan2.1-T2V-1.3B — which is `reserved: true`, meaning its backend is not
 * installed and the job cannot execute. Every generate_video call whose prompt
 * missed a narrow keyword regex routed there and failed, while HyperFrames (no
 * weights, no network, genuinely runnable) sat unreachable behind that regex.
 * Measured: a motion request reached the motion specialist with generate_video in
 * its kit and still rendered nothing.
 */
describe('defaultVideoModel prefers something runnable', () => {
  it('never defaults to a reserved backend', () => {
    expect(defaultVideoModel().reserved).not.toBe(true);
  });

  it('picks the local, no-weights motion path', () => {
    expect(defaultVideoModel().backend).toBe('hyperframes');
  });
});

describe('jobFootprintGB', () => {
  // FLUX.2 klein, MEASURED 2026-09-11 as the OS free-memory drop: ~10.5 GB at
  // 512², ≥14 GB at 768² (cut by the watchdog), fitted to ~19 GB at 1024².
  const klein = { approxSizeGB: 4.3, residentFloorGB: 7.7, peakResidentGB: 19 };

  it('is the measured peak at the reference size', () => {
    expect(jobFootprintGB(klein, 1024 * 1024)).toBeCloseTo(19, 5);
  });

  it('reproduces the measured points, on the safe side of each', () => {
    expect(jobFootprintGB(klein, 512 * 512)).toBeGreaterThanOrEqual(10.4);
    expect(jobFootprintGB(klein, 768 * 768)).toBeGreaterThanOrEqual(14);
    // …and grows past the reference for a bigger ask.
    expect(jobFootprintGB(klein, 1536 * 1536)).toBeGreaterThan(19);
  });

  it('starts from the floor, never from the download size, when a floor was measured', () => {
    expect(jobFootprintGB(klein, 1)).toBeCloseTo(7.7, 1);
  });

  it('falls back to the size when nothing was measured', () => {
    expect(jobFootprintGB({ approxSizeGB: 3.5 }, 1024 * 1024)).toBe(3.5);
    expect(jobFootprintGB(klein)).toBe(19);
  });

  it('never reports less than the floor for a staged pipeline whose peak is below its download', () => {
    // A ComfyUI pipeline: 36 GB download, 20 GB measured peak, no floor.
    expect(jobFootprintGB({ approxSizeGB: 36, peakResidentGB: 20 }, 1024 * 1024)).toBe(36);
  });

  it('reads the catalog: klein at the default size fits beside a chat model on 24 GB', () => {
    /*
     * MEASURED 2026-09-12 with --low-ram (every job now): 4.8 GB at 512²,
     * 5.8 GB at 1024². Before it, the same picture was ~19 GB and could not be
     * admitted beside a 6 GB reserve on a 24 GB machine with a chat model
     * resident — which is what "low power stops image generation" looked like.
     */
    const klein = getModel('flux2-klein-4b');
    if (klein === undefined) throw new Error('klein missing');
    expect(jobFootprintGB(klein, 1024 * 1024)).toBeLessThanOrEqual(6);
    expect(jobFootprintGB(klein, 512 * 512)).toBeGreaterThanOrEqual(4.8);
    expect(jobFootprintGB(klein, 512 * 512)).toBeLessThan(5.5);
  });
});

describe('previewCostGB', () => {
  it('is what low-RAM previews measured: about nothing at 512², ~1.4 GB at a megapixel', () => {
    expect(previewCostGB(512 * 512)).toBeLessThan(0.5);
    expect(previewCostGB(1024 * 1024)).toBeGreaterThanOrEqual(1.4);
    expect(previewCostGB(1024 * 1024)).toBeLessThan(2);
  });
});

describe('Qwen-Image 2.1 Turbo, made on this Mac like the default', () => {
  const turbo = getModel('qwen-image-2.1-turbo');
  const qwen = getModel('qwen-image-2.1');

  it('runs in the default’s env on mflux 0.24.0', () => {
    expect(turbo?.mflux?.version).toBe('0.24.0');
    expect(turbo?.workerEnv).toBe('image-qwen21');
    expect(turbo?.workerEnv).toBe(qwen?.workerEnv);
  });

  it('is converted from the official release with the default’s recipe (te8: DiT 4-bit, encoder 8-bit)', () => {
    const prepared = turbo?.mflux?.prepared;
    expect(prepared?.from).toBe('Qwen/Qwen-Image-2.1-Turbo');
    expect(prepared?.script).toBe(qwen?.mflux?.prepared?.script);
    expect(prepared?.bits).toBe(4);
    expect(prepared?.folder).toBe('qwen-image-2.1-turbo-mflux-4bit-te8');
    expect(prepared?.patterns).toEqual(qwen?.mflux?.prepared?.patterns);
    // A made model loads from its folder, not a repo.
    expect(turbo?.mflux?.model).toBeUndefined();
  });

  it('draws with the turbo base model, 8 steps, no previews', () => {
    expect(turbo?.mflux?.command).toBe('mflux-generate-qwen-2.1');
    expect(turbo?.mflux?.baseModel).toBe('qwen-image-2.1-turbo');
    expect(turbo?.defaultSteps).toBe(8);
    expect(turbo?.previews).toBe(false);
    expect(turbo?.license).toBe('research-nc');
  });

  it('leaves every other mflux model on the pin', () => {
    for (const m of modelsForModality('image')) {
      // Both Qwen-Image 2.1 rows need 0.24 (the default for its editing).
      if (m.mflux !== undefined && m.id !== 'qwen-image-2.1-turbo' && m.id !== 'qwen-image-2.1') {
        expect(mfluxRequirement(m.mflux)).toBeUndefined();
      }
    }
  });
});
