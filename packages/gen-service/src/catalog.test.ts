import { describe, expect, it } from 'vitest';
import {
  activeModels,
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

  it('exposes the advanced ComfyUI FLUX-GGUF image entry (reserved, no mflux command)', () => {
    const adv = getModel('flux1-dev-gguf');
    expect(adv?.modality).toBe('image');
    expect(adv?.backend).toBe('comfyui');
    expect(adv?.mflux).toBeUndefined();
    expect(adv?.comfy?.kind).toBe('comfyui');
    expect(adv?.reserved).toBe(true);
    // Correction #8: FLUX.1 [dev] is NON-COMMERCIAL (CC BY-NC), not Apache → gated.
    expect(adv?.commercialUse).toBe(false);
    expect(adv?.license).toBe('cc-by-nc-4.0');
    expect(requiresLicenseGate(adv as ModalityModel)).toBe(true);
  });

  it('the default image model is Qwen-Image 2.1 on MLX, made on this Mac, its research licence said plainly (2026-09-20)', () => {
    const q = defaultImageModel();
    expect(q.id).toBe('qwen-image-2.1');
    expect(q.modality).toBe('image');
    expect(q.backend).toBe('mflux');
    expect(q.recommended).toBe(true);
    expect(q.reserved).not.toBe(true);
    expect(q.runsLocally).toBe(true);
    // 12 steps come out garbled on the port, 20 slightly broken, 24 clean.
    expect(q.defaultSteps).toBe(24);
    // One command that draws AND edits (mflux 0.24's reference editing), on
    // that release, and the model's own conversion that keeps the vision
    // tower: the 33 GB release → 15 GB (4-bit DiT, 8-bit Qwen3-VL encoder).
    expect(q.mflux?.command).toBe('mflux-generate-qwen-2.1-edit');
    expect(q.mflux?.baseModel).toBe('qwen-image-2.1');
    expect(q.mflux?.version).toBe('0.24.0');
    expect(q.mflux?.wheel).toBeUndefined();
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
    expect(q.peakResidentGB).toBe(7.5);
    expect(q.minUnifiedMemoryGB).toBe(16);
    expect(q.approxSizeGB).toBe(13);
  });

  it('FLUX.2 klein stays the fast, commercial-use pick, second in the list', () => {
    const klein = getModel('flux2-klein-4b');
    expect(klein?.recommended).toBe(true);
    expect(klein?.commercialUse).toBe(true);
    expect(klein?.license).toBe('apache-2.0');
    expect(modelsForModality('image')[1]?.id).toBe('flux2-klein-4b');
  });

  it('the 20B Qwen-Image is no longer recommended: superseded by 2.1', () => {
    expect(getModel('qwen-image-2512')?.recommended).toBe(false);
  });

  it('includes the verified fast/smoke model z-image-turbo with its own command', () => {
    const z = getModel('z-image-turbo');
    expect(z?.mflux?.command).toBe('mflux-generate-z-image-turbo');
    // Correction #1: --model now points at the PRE-QUANTIZED 4-bit mflux repo.
    expect(z?.mflux?.model).toBe('filipstrand/Z-Image-Turbo-mflux-4bit');
  });

  it('marks the ~24GB quality model heavy (one-at-a-time)', () => {
    expect(getModel('qwen-image-2512')?.heavy).toBe(true);
  });

  it('points the pre-quant mflux rows at 4-bit repos and drops on-the-fly quantize (#1)', () => {
    const klein = getModel('flux2-klein-4b');
    expect(klein?.mflux?.model).toBe('RunPod/FLUX.2-klein-4B-mflux-4bit');
    expect(klein?.defaultQuantize).toBeUndefined();
    const z = getModel('z-image-turbo');
    expect(z?.mflux?.model).toBe('filipstrand/Z-Image-Turbo-mflux-4bit');
    expect(z?.defaultQuantize).toBeUndefined();
  });
});

describe('license gating', () => {
  it('gates non-commercial weights and passes Apache/MIT through', () => {
    const gated = MODALITY_CATALOG.filter(requiresLicenseGate).map((m) => m.id);
    // Voxtral (CC BY-NC) + LTX-2 (community) are the NC entries reserved for gating.
    expect(gated).toContain('voxtral-4b-tts');
    expect(gated).toContain('ltx-2');
    // Correction #8: FLUX.1-dev GGUF is NON-COMMERCIAL now → gated.
    expect(gated).toContain('flux1-dev-gguf');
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

describe('reserved future modalities', () => {
  it('audio/video/3d entries are present but reserved', () => {
    const reserved: ModalityModel[] = MODALITY_CATALOG.filter((m) => m.reserved === true);
    const modalities = new Set(reserved.map((m) => m.modality));
    expect(modalities).toContain('audio');
    expect(modalities).toContain('video');
    expect(modalities).toContain('3d');
  });

  it('activeModels excludes reserved + remote-only entries', () => {
    const active = activeModels();
    expect(active.every((m) => m.reserved !== true && m.runsLocally)).toBe(true);
    expect(active.map((m) => m.id)).not.toContain('ltx-2'); // reserved (ComfyUI backend pending)
    expect(active.map((m) => m.id)).toContain('z-image-turbo');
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

describe('TTS is un-reserved (mlx-audio fast-path, active)', () => {
  it('qwen3-tts / kokoro / voxtral are active mlx-audio entries', () => {
    for (const id of ['qwen3-tts-1.7b', 'kokoro-82m', 'voxtral-4b-tts']) {
      const m = getModel(id);
      expect(m?.backend).toBe('mlx-audio');
      expect(m?.reserved).not.toBe(true);
      expect(m?.runsLocally).toBe(true);
    }
    const active = activeModels().map((m) => m.id);
    expect(active).toContain('qwen3-tts-1.7b');
    expect(active).toContain('kokoro-82m');
  });

  it('default TTS is Apache; Voxtral is NC-gated', () => {
    expect(getModel('qwen3-tts-1.7b')?.commercialUse).toBe(true);
    expect(requiresLicenseGate(getModel('voxtral-4b-tts') as ModalityModel)).toBe(true);
  });
});

describe('Music / SFX rows (ComfyUI)', () => {
  it('ACE-Step is Apache, commercial-OK, heavy, comfyui', () => {
    const ace = getModel('ace-step');
    expect(ace?.modality).toBe('audio');
    expect(ace?.backend).toBe('comfyui');
    expect(ace?.license).toBe('apache-2.0');
    expect(ace?.commercialUse).toBe(true);
    expect(ace?.heavy).toBe(true);
  });

  it('Stable Audio Open is stability-community + NC-gated', () => {
    const sa = getModel('stable-audio-open');
    expect(sa?.backend).toBe('comfyui');
    expect(sa?.license).toBe('stability-community');
    expect(sa?.commercialUse).toBe(false);
    expect(requiresLicenseGate(sa as ModalityModel)).toBe(true);
  });
});

describe('LTX video flip (hyperframes → comfyui, local with tier gating)', () => {
  it('the default ltx-2 entry is now local ComfyUI (was remote-only hyperframes)', () => {
    const ltx = getModel('ltx-2');
    expect(ltx?.backend).toBe('comfyui');
    expect(ltx?.runsLocally).toBe(true);
    expect(ltx?.comfy?.kind).toBe('comfyui');
    expect(ltx?.minUnifiedMemoryGB).toBeGreaterThanOrEqual(24);
  });

  it('adds the 16GB-safe distilled fast pick and the 64GB/remote 22B quality pick', () => {
    const fast = getModel('ltx-video-2b-distilled');
    expect(fast?.backend).toBe('comfyui');
    expect(fast?.runsLocally).toBe(true);
    expect(fast?.minUnifiedMemoryGB).toBeLessThanOrEqual(16);

    const quality = getModel('ltx-2-22b');
    expect(quality?.runsLocally).toBe(false); // routes remote below 64GB
    expect(quality?.minUnifiedMemoryGB).toBeGreaterThanOrEqual(64);
  });

  it('all LTX entries stay LTX-2-Community gated', () => {
    for (const id of ['ltx-2', 'ltx-video-2b-distilled', 'ltx-2-22b']) {
      const m = getModel(id);
      expect(m?.license).toBe('ltx-2-community');
      expect(requiresLicenseGate(m as ModalityModel)).toBe(true);
    }
  });
});

describe('3D backends are direct workers, NOT ComfyUI on Mac', () => {
  it('TRELLIS.2 stays on its own MLX `trellis` worker with ~15GB weights', () => {
    const t = getModel('trellis-2-4b');
    expect(t?.backend).toBe('trellis');
    expect(t?.backend).not.toBe('comfyui');
    expect(t?.approxSizeGB).toBeGreaterThanOrEqual(15);
    expect(t?.notes).toMatch(/NOT ComfyUI/i);
    // Correction #6: real repo id + the resolvable MLX runner (not dead ports).
    expect(t?.repo).toBe('microsoft/TRELLIS.2-4B');
    expect(t?.notes).toMatch(/xocialize\/trellis2-mlx/);
  });

  it('TripoSR remains the fast/16GB fallback on its own worker', () => {
    const tri = getModel('triposr');
    expect(tri?.backend).toBe('triposr');
    expect(tri?.modality).toBe('3d');
    expect(tri?.minUnifiedMemoryGB ?? 0).toBeLessThanOrEqual(16);
  });
});

describe('the 9 real-test corrections (#3/#6/#7/#8/#9)', () => {
  it('#3 ace-step repo id is the weights repo, not the 401 org', () => {
    expect(getModel('ace-step')?.repo).toBe('ACE-Step/ACE-Step-v1-3.5B');
  });

  it('#7 Kokoro keeps provenance repo but resolves --model to prince-canuma (+ misaki aux)', () => {
    const k = getModel('kokoro-82m');
    expect(k?.repo).toBe('hexgrad/Kokoro-82M'); // provenance
    expect(k?.mlxAudioModel).toBe('prince-canuma/Kokoro-82M'); // resolved --model
    expect(k?.auxDeps).toContain('misaki[en]');
  });

  it('#9 both stable-audio rows are stability-community + gated (free <$1M)', () => {
    for (const id of ['stable-audio-open', 'stable-audio-open-small']) {
      const m = getModel(id);
      expect(m?.license).toBe('stability-community');
      expect(m?.commercialUse).toBe(false);
      expect(requiresLicenseGate(m as ModalityModel)).toBe(true);
    }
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

  it('MOSS Local 1.7B and Dia 1.6B are present, Apache, mlx-audio', () => {
    for (const id of ['moss-tts-local-1.7b', 'dia-1.6b']) {
      const m = getModel(id);
      expect(m?.backend).toBe('mlx-audio');
      expect(m?.license).toBe('apache-2.0');
      expect(m?.commercialUse).toBe(true);
    }
  });

  it('qwen3-tts-0.6b is the lighter Apache default', () => {
    const m = getModel('qwen3-tts-0.6b');
    expect(m?.backend).toBe('mlx-audio');
    expect(m?.repo).toBe('Qwen/Qwen3-TTS-12Hz-0.6B-Base');
    expect(m?.commercialUse).toBe(true);
  });

  it('Chatterbox introduces the NEW torch-tts backend (MIT, reserved, watermark note)', () => {
    const c = getModel('chatterbox');
    expect(c?.backend).toBe('torch-tts');
    expect(c?.repo).toBe('ResembleAI/chatterbox');
    expect(c?.license).toBe('mit');
    expect(c?.commercialUse).toBe(true);
    expect(c?.reserved).toBe(true);
    expect(c?.notes).toMatch(/watermark/i);
  });
});

describe('new generative rows: Wan2.1 video + Stable Audio Open Small', () => {
  it('Wan2.1 T2V 1.3B is the Apache, ungated, ComfyUI diffusion-video pick', () => {
    const w = getModel('wan2.1-t2v-1.3b');
    expect(w?.modality).toBe('video');
    expect(w?.backend).toBe('comfyui');
    expect(w?.repo).toBe('Wan-AI/Wan2.1-T2V-1.3B');
    expect(w?.license).toBe('apache-2.0');
    expect(w?.commercialUse).toBe(true);
    expect(requiresLicenseGate(w as ModalityModel)).toBe(false);
    expect(w?.comfy?.paramMap.prompt).toBeDefined();
  });

  it('Stable Audio Open Small is a tiny gated ComfyUI SFX row', () => {
    const s = getModel('stable-audio-open-small');
    expect(s?.modality).toBe('audio');
    expect(s?.backend).toBe('comfyui');
    expect(s?.approxSizeGB).toBeLessThanOrEqual(2);
    expect(s?.comfy?.paramMap.prompt).toBeDefined();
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

  it('does NOT recommend the NC-gated, secondary, or reserved-slow rows', () => {
    expect(getModel('flux1-dev-gguf')?.recommended).not.toBe(true);
    expect(getModel('voxtral-4b-tts')?.recommended).not.toBe(true);
    expect(getModel('chatterbox')?.recommended).not.toBe(true);
    expect(getModel('moss-tts-local-1.7b')?.recommended).not.toBe(true);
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

describe('Qwen-Image 2.1 Turbo, on the mflux release it needs', () => {
  const turbo = getModel('qwen-image-2.1-turbo');

  it('runs on mflux 0.23.0 from PyPI with Pillow held below 13, not on the pin', () => {
    expect(turbo?.mflux?.version).toBe('0.23.0');
    expect(turbo?.mflux && mfluxRequirement(turbo.mflux)).toBe('mflux==0.23.0');
    expect(turbo?.auxDeps).toEqual(['pillow>=12.3,<13']);
    expect(turbo?.mflux?.wheel).toBeUndefined();
  });

  it('loads OsaurusAI’s 4-bit mflux save as the turbo base model, 8 steps, no previews', () => {
    expect(turbo?.mflux?.command).toBe('mflux-generate-qwen-2.1');
    expect(turbo?.mflux?.model).toBe('OsaurusAI/Qwen-Image-2.1-Turbo-mflux-4bit');
    expect(turbo?.mflux?.baseModel).toBe('qwen-image-2.1-turbo');
    expect(turbo?.defaultSteps).toBe(8);
    expect(turbo?.previews).toBe(false);
    expect(turbo?.license).toBe('research-nc');
  });

  it('leaves every other mflux model on the pin', () => {
    for (const m of modelsForModality('image')) {
      // Turbo needs 0.23; the default needs 0.24 for its editing.
      if (m.mflux !== undefined && m.id !== 'qwen-image-2.1-turbo' && m.id !== 'qwen-image-2.1') {
        expect(mfluxRequirement(m.mflux)).toBeUndefined();
      }
    }
  });
});
