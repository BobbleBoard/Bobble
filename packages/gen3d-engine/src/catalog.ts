/**
 * The gen3d model catalog — the single TypeScript source of truth for which
 * repos each engine model needs, their REAL download sizes (verified against
 * the HF API, 2026-07-23), and how installed-ness is detected on disk.
 *
 * The Python sidecar receives this registry as JSON at startup (written by
 * gen3d-main via {@link toSidecarRegistry}), so repo lists / allow-patterns /
 * byte totals are never duplicated in Python.
 *
 * Notable engineering facts encoded here (see packages/gen3d-engine/FEASIBILITY.md):
 *  - TRELLIS.2's true structure presets are 512 / 1024 / 1536 (the checkpoint
 *    set ships 512+1024 DiTs; 1536 runs as the `1536_cascade` pipeline type).
 *  - `facebook/dinov3-*` and `briaai/RMBG-2.0` are GATED on HF. When the user
 *    has no HF token we download byte-identical public mirrors instead
 *    (camenduru / 1038lab — sizes verified equal) and patch the cached
 *    pipeline.json to reference them.
 *  - The Hunyuan Paint download is ONLY the paintpbr subfolders of
 *    tencent/Hunyuan3D-2.1 (6.9 GB), not the whole 14.9 GB repo.
 *  - AutoRemesher is the official 1.0.0 arm64 release binary (17 MB), driven
 *    headlessly via its CLI — no weights.
 *  - Mage-Flow's `microsoft/*` repos were WITHDRAWN (401 to everyone, checked
 *    2026-09-23). Both Mage-Flow checkpoints now come from Comfy-Org/Mage-Flow
 *    (transformer + VAE) and Qwen/Qwen3-VL-4B-Instruct (the text encoder),
 *    byte-identical to the release, and the sidecar assembles the diffusers
 *    directory the workers load — see mage-flow-release.ts.
 */
import * as os from 'node:os';
import * as path from 'node:path';
import { mageFlowSource } from './mage-flow-release';

export type Gen3dModelId =
  | 'trellis2'
  | 'mageflow'
  | 'mageflow-edit'
  | 'cubepart'
  | 'autoremesher'
  | 'skintokens'
  | 'qwen3-tts'
  | 'parakeet-asr'
  | 'dasheng-sfx'
  | 'fluid-1-cleanup'
  | 'ardy-motion'
  | 'humanoid-rig'
  | 'hi3d';
export type Gen3dRole =
  | 'geometry'
  | 'image'
  /** Geometry -> the same shape with a finer, cleaner surface (Hi3D), between
   * the geometry and texture stages of a generation. */
  | 'refine'
  | 'texture'
  | 'segment'
  | 'retopo'
  | 'rig'
  /** Text -> an animation clip. Not a studio stage that advances a mesh: it
   * produces a MOTION for a skeleton the rig stage already made, which is why
   * it sits alongside the pipeline rather than inside it. */
  | 'motion'
  /** Text -> speech, text -> sound effect, speech -> text. Not a studio stage
   * either: these produce audio files (and transcripts) rather than advancing a
   * mesh through the pipeline. */
  | 'audio';
export type Gen3dResolution = 'low' | 'medium' | 'high';

/** A file pinned by CONTENT. For an LFS file the hub's etag is the sha256 of
 * its bytes, and the hub cache names the blob after it. */
export interface Gen3dPinnedFile {
  /** Path inside the repo. */
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

/** One HF repo (or subset of it) a model needs on disk. */
export interface Gen3dRepoSpec {
  readonly repo: string;
  /** hf snapshot allow-patterns; undefined = whole repo. */
  readonly allowPatterns?: readonly string[];
  /** Byte total for exactly the allowed patterns (HF API, blobs=true). */
  readonly bytes: number;
  /**
   * The large files, pinned by content. With these the sidecar (a) judges the
   * repo complete from exactly these blobs, (b) counts download progress from
   * them alone — a repo two models share (Comfy-Org/Mage-Flow) must not read as
   * done because the OTHER model's 8 GB is already there — and (c) refuses a
   * download whose bytes differ, so a repo that changes its weights fails
   * loudly instead of loading something else.
   */
  readonly pinned?: readonly Gen3dPinnedFile[];
}

/**
 * One entry of a checkpoint directory the sidecar assembles from other repos'
 * files: a symlink to one file of a repo's snapshot, a folder of symlinks to
 * every file of a snapshot, or a small file written verbatim.
 */
export type Gen3dLayoutEntry =
  | {
      readonly kind: 'file';
      readonly path: string;
      readonly repo: string;
      /** Path inside the repo's snapshot. */
      readonly source: string;
    }
  | { readonly kind: 'dir'; readonly path: string; readonly repo: string }
  | { readonly kind: 'text'; readonly path: string; readonly text: string };

export interface Gen3dModelSpec {
  readonly id: Gen3dModelId;
  readonly label: string;
  readonly role: Gen3dRole;
  readonly note: string;
  readonly repos: readonly Gen3dRepoSpec[];
  /**
   * The checkpoint directory the workers load, when no single repo is one: the
   * sidecar builds it under `<cache>/assembled/<id>/` from `repos`' snapshots.
   */
  readonly layout?: readonly Gen3dLayoutEntry[];
  /**
   * Where this model USED to download from. A complete copy of one of these on
   * disk still counts as installed and is what the workers load; they are never
   * fetched (Mage-Flow's withdrawn `microsoft/*` repos).
   */
  readonly legacyRepos?: readonly Gen3dRepoSpec[];
  /**
   * Which runtime environment the sidecar must provision for this model.
   * MUST stay in step with `_provision_env`'s `env_kind` branches in
   * python/engine/envs.py — that is the code that has to recognise the string.
   */
  readonly env:
    | 'trellis'
    | 'mageflow'
    | 'cubepart'
    | 'paint'
    | 'binary'
    | 'meshtools'
    | 'skintokens'
    /** ARDY's own venv: it pins transformers==5.8.1 for the LLM2Vec text
     * encoder it vendors, and the audio stack runs 5.12. */
    | 'ardy'
    | 'audio'
    /** Hi3D's MLX runtime: Python 3.12 with its own mlx/torch/transformers pins. */
    | 'hi3d';
}

/**
 * TRELLIS.2's VERIFIED structure-resolution presets. The repo's checkpoints
 * are `*_512` and `*_1024` DiTs; upstream `pipeline_type` accepts
 * '512' | '1024' | '1024_cascade' | '1536_cascade' (trellis2_image_to_3d.py).
 * So low/medium/high = 512/1024/1536 — NOT 768/1024/1536.
 */
export const TRELLIS_RESOLUTIONS: Readonly<Record<Gen3dResolution, number>> = {
  low: 512,
  medium: 1024,
  high: 1536,
};

/** How each preset maps onto an upstream pipeline type on this hardware.
 * medium uses `1024_cascade` (the upstream default — better quality than the
 * direct 1024 path at similar cost); high is `1536_cascade`, which is the
 * true 1536 preset but is memory-hungry — the engine attempts it and reports an
 * honest error if the 24 GB watchdog kills it. */
export const TRELLIS_PIPELINE_TYPES: Readonly<Record<Gen3dResolution, string>> = {
  low: '512',
  medium: '1024_cascade',
  high: '1536_cascade',
};

/** Gated-repo → public substitutions used when the machine has no HF token
 * (patched into the cached pipeline.json). DINOv3 uses a byte-identical
 * mirror. For rembg, RMBG-2.0's remote code is stale against modern
 * transformers ('Config' lacks model_type/get_text_config — VERIFIED broken
 * with both 5.14.1 and 4.57.1 here), so we substitute the original author's
 * maintained ZhengPeng7/BiRefNet (same architecture RMBG-2.0 trains from,
 * MIT, not gated) — verified loading cleanly under transformers 4.57.1. */
export const GATED_MIRRORS: Readonly<Record<string, string>> = {
  'facebook/dinov3-vitl16-pretrain-lvd1689m': 'camenduru/dinov3-vitl16-pretrain-lvd1689m',
  'briaai/RMBG-2.0': 'ZhengPeng7/BiRefNet',
};

/** Official AutoRemesher 1.0.0 release (native arm64 binary, MIT). */
export const AUTOREMESHER_DMG_URL =
  'https://github.com/huxingyi/autoremesher/releases/download/1.0.0/autoremesher-1.0.0.dmg';
export const AUTOREMESHER_DMG_BYTES = 17_259_387;

/**
 * The models that make the 3D studio USEFUL — the "module" the app offers as one
 * download. Deliberately not every spec: a machine with geometry but no motion
 * model can still generate, retopologise, segment and rig, and calling that "not
 * installed" would hide a working studio behind a 40GB wall. Motion, the learned
 * rig, image editing and audio are optional extras with their own in-panel
 * downloads.
 *
 * Lives here so BOTH the main process (which answers the sidebar's cheap
 * disk-only check) and the renderer judge the module by the same list.
 */
export const CORE_MODULE_MODELS: readonly Gen3dModelId[] = [
  'mageflow',
  'trellis2',
  'autoremesher',
  'humanoid-rig',
];

/** Which Hi3D weights a chip runs. `w8a8` (native int8 GEMMs, signed-H64)
 * runs only on the M5 family — the runtime refuses anything else — and is the
 * M5's fastest; `int8` (affine 8-bit weights, fp16 compute) runs on every
 * Apple Silicon chip. Pure, so the choice is testable without the chip. */
export function hi3dVariantFor(cpuModel: string): 'w8a8' | 'int8' {
  return /\bApple M5\b/.test(cpuModel) ? 'w8a8' : 'int8';
}

/** The CPU brand of the Mac this process runs on ("Apple M5 Pro"). */
function hostCpuModel(): string {
  try {
    return typeof os.cpus === 'function' ? (os.cpus()[0]?.model ?? '') : '';
  } catch {
    return '';
  }
}

const HI3D_SHARED_REPO = 'devin-lai/Hi3Dv1.0-mlx-shared';
const HI3D_VARIANTS = {
  w8a8: {
    repo: 'devin-lai/Hi3Dv1.0-mlx-w8a8',
    bytes: 4_358_605_644,
    t512: {
      bytes: 2_179_285_776,
      sha256: '0300f90a68cc2ee32092a5a20b56a8009b710909ed460e0729b4f145494408d7',
    },
    t1024: {
      bytes: 2_179_285_776,
      sha256: '25945ae51791ea7044d981d35ca558095c0c75423b590b87e10337827be0ba6a',
    },
  },
  int8: {
    repo: 'devin-lai/Hi3Dv1.0-mlx-int8',
    bytes: 4_152_051_723,
    t512: {
      bytes: 2_076_009_137,
      sha256: '5d9a2d2cfd6ddcf00f5a2e6a68bb08247c5834eab3d825c8638b658694af720d',
    },
    t1024: {
      bytes: 2_076_009_137,
      sha256: '3be84f0c4161deac49f06be0bde0e7907d47c1d8bdedbfd9bcb08e6b36cad4c3',
    },
  },
} as const;

/**
 * Hi3D v1.0 (Sparc3D refiner), devin-lai's MLX port — the DEFAULT middle stage
 * of image → 3D: TRELLIS.2 geometry → Hi3D → TRELLIS texturing (the user,
 * 2026-11-27). Weights only here; the runtime code is fetched at its pinned
 * commit by the provisioner (python/engine/envs.py `_provision_hi3d`).
 *
 * The assembled folder is exactly the layout the runtime's `--model-dir`
 * expects: the shared VAE/configs at the root, the chosen variant's two
 * transformers under `models/<variant>/`. The two image encoders are the
 * revisions the runtime pins — today those ARE their repos' `main`, which is
 * what the downloader fetches; the runtime looks them up by revision in the hub.
 */
export function hi3dSpec(variant: 'w8a8' | 'int8'): Gen3dModelSpec {
  const v = HI3D_VARIANTS[variant];
  const shared = (path: string) =>
    ({ kind: 'file', path, repo: HI3D_SHARED_REPO, source: path }) as const;
  return {
    id: 'hi3d',
    label: 'Hi3D (surface refine)',
    role: 'refine',
    note: `Refines a model's surface from the same picture before it is painted (Hi3D v1.0, MLX ${variant}; Hi3D Open License)`,
    env: 'hi3d',
    repos: [
      {
        repo: HI3D_SHARED_REPO,
        allowPatterns: [
          'model_index.json',
          'scheduler/scheduler_config.json',
          'vae/config.json',
          'vae/model.safetensors',
          'transformer_512/config.json',
          'transformer_1024/config.json',
          'LICENSE',
          'NOTICE',
        ],
        bytes: 376_662_870,
        pinned: [
          {
            path: 'vae/model.safetensors',
            bytes: 376_629_712,
            sha256: '605d207c77f8db0b33c567a5861252f0090cf3c3604dfda1cfee09e8f0b53f3e',
          },
        ],
      },
      {
        repo: v.repo,
        allowPatterns: [`models/${variant}/*`, 'LICENSE', 'NOTICE'],
        bytes: v.bytes,
        pinned: [
          { path: `models/${variant}/transformer_512.safetensors`, ...v.t512 },
          { path: `models/${variant}/transformer_1024.safetensors`, ...v.t1024 },
        ],
      },
      {
        repo: 'facebook/dinov2-large',
        allowPatterns: ['config.json', 'model.safetensors', 'preprocessor_config.json'],
        bytes: 1_217_523_873,
        pinned: [
          {
            path: 'model.safetensors',
            bytes: 1_217_522_888,
            sha256: '399fba97a95f22c36834418bc69373364a99af3a1153da1c0fb31db567c92e23',
          },
        ],
      },
      {
        repo: 'openai/clip-vit-large-patch14',
        allowPatterns: ['config.json', 'model.safetensors', 'preprocessor_config.json'],
        bytes: 1_710_545_415,
        pinned: [
          {
            path: 'model.safetensors',
            bytes: 1_710_540_580,
            sha256: 'a2bf730a0c7debf160f7a6b50b3aaf3703e7e88ac73de7a314903141db026dcb',
          },
        ],
      },
    ],
    layout: [
      shared('model_index.json'),
      shared('scheduler/scheduler_config.json'),
      shared('vae/config.json'),
      shared('vae/model.safetensors'),
      shared('transformer_512/config.json'),
      shared('transformer_1024/config.json'),
      {
        kind: 'file',
        path: `models/${variant}/transformer_512.safetensors`,
        repo: v.repo,
        source: `models/${variant}/transformer_512.safetensors`,
      },
      {
        kind: 'file',
        path: `models/${variant}/transformer_1024.safetensors`,
        repo: v.repo,
        source: `models/${variant}/transformer_1024.safetensors`,
      },
    ],
  };
}

export const GEN3D_MODEL_SPECS: readonly Gen3dModelSpec[] = [
  {
    id: 'trellis2',
    label: 'TRELLIS-2 (4B)',
    role: 'geometry',
    note: 'Image → 3D with native PBR texturing (microsoft/TRELLIS.2-4B, Metal/MPS port)',
    env: 'trellis',
    repos: [
      { repo: 'microsoft/TRELLIS.2-4B', bytes: 16_237_485_044 },
      {
        repo: 'microsoft/TRELLIS-image-large',
        allowPatterns: ['ckpts/ss_dec_conv3d_16l8_fp16*'],
        bytes: 147_592_217,
      },
      // Public substitutes for the two gated aux models (see GATED_MIRRORS).
      { repo: 'camenduru/dinov3-vitl16-pretrain-lvd1689m', bytes: 1_212_584_680 },
      {
        repo: 'ZhengPeng7/BiRefNet',
        // Exactly what AutoModelForImageSegmentation(trust_remote_code) pulls —
        // a glob like '*.py' would demand handler.py, which is never fetched.
        allowPatterns: ['config.json', 'birefnet.py', 'BiRefNet_config.py', 'model.safetensors'],
        bytes: 444_566_195,
      },
    ],
  },
  {
    id: 'mageflow',
    label: 'Mage-Flow Turbo',
    role: 'image',
    // The card's attribution line (tp-dlcard-note): Microsoft's model, MIT —
    // still true, whichever repo the bytes now come from.
    note: 'Text → image in 4 steps, the first hop of text → 3D (microsoft/Mage-Flow-Turbo, MIT)',
    env: 'mageflow',
    // The withdrawn microsoft/Mage-Flow-Turbo, rebuilt from Comfy-Org + Qwen
    // byte for byte (mage-flow-release.ts). 17.46 GB alone; the text encoder
    // and VAE (9.2 GB) are shared with the editor, the encoder with CubePart.
    ...mageFlowSource('turbo'),
  },
  {
    id: 'mageflow-edit',
    label: 'Mage-Flow Edit',
    role: 'image',
    note: 'Edit a generated image from an instruction before turning it into 3D (9s per edit on MLX)',
    env: 'mageflow',
    // Same pieces as the generator but its own transformer, so beside it the
    // editor is an 8.2 GB download rather than 17.5.
    ...mageFlowSource('edit-turbo'),
  },
  {
    id: 'cubepart',
    label: 'CubePart',
    role: 'segment',
    note: 'Mesh + part names → per-part meshes (Roblox/cubepart, OpenRAIL)',
    env: 'cubepart',
    repos: [
      { repo: 'Roblox/cubepart', bytes: 9_903_730_587 },
      // Its prompt encoder (configs/shape_denoiser_multimesh.yaml
      // base_model_type) — fetched at first run if absent, so the catalog
      // owns it up front. Not gated; loaded fp16 with sdpa. The pattern set
      // matches exactly what from_pretrained+AutoProcessor cache (verified),
      // so offline installed-checks pass.
      {
        repo: 'Qwen/Qwen3-VL-4B-Instruct',
        allowPatterns: ['*.json', '*.safetensors', '*.txt'],
        bytes: 8_887_284_080,
      },
    ],
  },
  {
    id: 'autoremesher',
    // The id stays for settings/stamp compatibility, but the TOOL is QuadriFlow:
    // AutoRemesher could not remesh TRELLIS output at any size on this machine
    // (it dies on an assertion inside its vendored geogram, even on a mesh made
    // watertight first), where QuadriFlow does it in seconds at 100% quads.
    // Calling it AutoRemesher in the UI was simply naming the wrong program.
    label: 'QuadriFlow',
    role: 'retopo',
    note: 'Quad retopology (hjwdzh/QuadriFlow, MIT — compiled CLI, nothing to download)',
    env: 'binary',
    repos: [],
  },
  {
    id: 'skintokens',
    label: 'SkinTokens',
    role: 'rig',
    // A LEARNED rig: it predicts the skeleton AND the skin weights for an
    // arbitrary mesh, where humanoid-rig fits a fixed 27-joint template by
    // measuring the shape. Runs here in fp32 on MPS in ~76s — upstream's
    // "NVIDIA GPU with 14 GB required" is about flash-attn and a capability
    // probe, not the maths (see python/shims/skintokens/).
    note: 'Learned rig — predicts a skeleton + skin weights for any mesh (VAST-AI SkinTokens, ~76s)',
    env: 'skintokens',
    repos: [
      {
        repo: 'VAST-AI/SkinTokens',
        bytes: 3_900_000_000,
      },
    ],
  },
  {
    id: 'parakeet-asr',
    label: 'Parakeet (speech → text)',
    role: 'audio',
    // The user asked for "FluidVoice". FluidVoice is a macOS APP (GPLv3) that
    // wraps other engines, not a model — vendoring it would put copyleft on
    // this codebase. Parakeet is what it runs underneath, and it has a
    // first-class MLX port. MEASURED: 0.26s for 15s of speech (~55x real
    // time), and it already emits punctuation, capitalisation and numerals
    // ("three hundred and eighty four" -> "384").
    note: 'On-device dictation — 15s of speech in 0.26s, already punctuated (NVIDIA Parakeet TDT, MLX)',
    env: 'audio',
    repos: [
      {
        repo: 'mlx-community/parakeet-tdt-0.6b-v3',
        bytes: 2_300_000_000,
      },
    ],
  },
  {
    id: 'fluid-1-cleanup',
    label: 'Fluid-1 (dictation cleanup)',
    role: 'audio',
    // Fixes what Parakeet MISHEARS, and only that. Parakeet already gets
    // punctuation, capitalisation and numerals right, so this is scoped to
    // homophones ("weather"/"whether") and jargon ("Retapa" -> "retopo") — with
    // a similarity guard that falls back to the raw transcript rather than
    // ever showing words the user did not say.
    //
    // MEASURED on an M5 Pro: 2.7s to load, 0.25-0.93s per correction with
    // thinking disabled (3.7s with it on, for the same answer). Optional —
    // dictation works without it, just with "Retapa" in it.
    note: 'Corrects misheard words in dictation — ~0.5s per transcript (Fluid-1, Gemma-4 nvfp4 MLX)',
    env: 'audio',
    repos: [
      {
        repo: 'altic-dev/FluidIntelligence',
        allowPatterns: ['models/fluid-1-nvfp4-mlx/*'],
        bytes: 3_583_000_000,
      },
    ],
  },
  {
    id: 'qwen3-tts',
    label: 'Qwen3-TTS (text → speech)',
    role: 'audio',
    // Verified by ROUND TRIP rather than by "the file is not silent":
    // Parakeet transcribed this model's own output back word for word.
    note: 'On-device speech — a sentence in ~2s warm (Qwen3-TTS 12Hz 0.6B, MLX)',
    env: 'audio',
    repos: [
      {
        repo: 'mlx-community/Qwen3-TTS-12Hz-0.6B-Base-bf16',
        bytes: 2_516_000_000,
      },
    ],
  },
  {
    id: 'dasheng-sfx',
    label: 'Dasheng-AudioGen (text → sound)',
    role: 'audio',
    // Runs through thinksound.cpp on GGML **Metal**. The DiT ships as f32,
    // which is most of the 10 GB; thinksound can quantise it locally if that
    // matters more than fidelity. Note the model predicts its OWN clip length
    // from a content-adapter head, so there is no duration control to expose —
    // every clip is ~10s.
    note: 'Sound effects from a description — ~11s per clip on Metal (Dasheng-AudioGen, GGUF)',
    env: 'audio',
    repos: [
      {
        repo: 'ilintar/Dasheng-AudioGen-GGUF',
        bytes: 10_803_000_000,
      },
    ],
  },
  {
    id: 'ardy-motion',
    label: 'ARDY (text → motion)',
    role: 'motion',
    // Autoregressive diffusion over a hybrid motion representation (NVIDIA).
    // It speaks cskel27, which is the SAME skeleton the rig stage already
    // emits — verified joint-for-joint at runtime, so a generated clip drives
    // a rig this app produced with no retargeting step.
    //
    // MEASURED on an M5 Pro: 12s of motion in 2.2s on Metal (5.6x real time),
    // gated against CPU before it was allowed to default there. Most of the
    // download is the LLM2Vec text encoder, which turns one sentence into one
    // vector and is then dropped; its output is cached per prompt, so only the
    // first use of a given wording pays for it.
    note: 'Text → human motion — 12s of animation in 2.2s on Metal (NVIDIA ARDY, cskel27)',
    env: 'ardy',
    repos: [
      { repo: 'nvidia/ARDY-Core-RP-20FPS-Horizon40', bytes: 771_000_000 },
      { repo: 'McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp', bytes: 184_000_000 },
      { repo: 'McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp-supervised', bytes: 172_000_000 },
      {
        // The LLM2Vec adapters are LoRA on this base, which is gated on HF
        // (manual approval). Nothing here can grant that; a user without it
        // gets a download error naming the repo, which is the honest failure.
        repo: 'meta-llama/Meta-Llama-3-8B-Instruct',
        allowPatterns: ['*.safetensors', '*.json', '*.model', 'tokenizer*'],
        bytes: 16_060_000_000,
      },
    ],
  },
  {
    id: 'humanoid-rig',
    label: 'Humanoid Auto-Rig',
    role: 'rig',
    // A geometric fit, and now the FALLBACK: SkinTokens runs here after all
    // (fp32 on MPS, ~76s) and jobs.py prefers it when its checkout is present.
    // The earlier "CUDA-only, cannot run here" claim in this comment was wrong.
    // This still matters for the shape PROBE, which SkinTokens has no
    // equivalent for, and on machines without that checkout.
    note: 'Geometric humanoid rig — fits a 27-joint skeleton + skin weights by measuring the mesh. Local, nothing to download.',
    env: 'meshtools',
    repos: [],
  },
  // The weights this Mac's chip runs (see hi3dVariantFor).
  hi3dSpec(hi3dVariantFor(hostCpuModel())),
];

/** What a hub repo on disk is, for Manage Storage's card. */
export interface Gen3dRepoAttribution {
  /** The model's name — only when exactly one model uses the repo. */
  readonly label?: string;
  readonly blurb: string;
  readonly roles: readonly Gen3dRole[];
}

/**
 * Which model a downloaded repo belongs to — or, for a repo several models
 * share, that it is shared. Qwen3-VL-4B-Instruct is CubePart's prompt encoder
 * AND both Mage-Flow text encoders, Comfy-Org/Mage-Flow holds both Mage-Flow
 * transformers: naming the first model that lists one would tell a CubePart
 * user that their encoder is "Mage-Flow Turbo". A legacy repo (Mage-Flow's old
 * `microsoft/*` copies) still belongs to its model.
 */
export function repoAttribution(repo: string): Gen3dRepoAttribution | undefined {
  const users = GEN3D_MODEL_SPECS.filter((m) =>
    [...m.repos, ...(m.legacyRepos ?? [])].some((r) => r.repo === repo),
  );
  const only = users.length === 1 ? users[0] : undefined;
  if (only !== undefined) return { label: only.label, blurb: only.note, roles: [only.role] };
  if (users.length === 0) return undefined;
  const names = users.map((u) => u.label);
  const list = `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return { blurb: `Shared by ${list}.`, roles: [...new Set(users.map((u) => u.role))] };
}

/** Total bytes the download dialog shows for a model (weights only; the
 * AutoRemesher binary is its release dmg). */
export function specTotalBytes(spec: Gen3dModelSpec): number {
  if (spec.id === 'autoremesher') return AUTOREMESHER_DMG_BYTES;
  if (spec.id === 'humanoid-rig') return 0;
  return spec.repos.reduce((sum, r) => sum + r.bytes, 0);
}

/** Root for everything the engine stores: weights (hf/), tool sources+venvs
 * (src/), binaries (bin/), install stamps (installed/). */
export function engineCacheDir(home: string = os.homedir()): string {
  const override = process.env.BOBBLE_CACHE_DIR;
  if (override !== undefined && override.length > 0) return path.join(override, 'gen3d');
  return path.join(home, '.cache', 'bobble', 'gen3d');
}

/** Job artifacts must live inside the renderer-readable sandbox fence:
 * `~/.bobble/sandbox/gen3d/<jobId>/` (see fs-handlers allowedWriteRoots). */
export function gen3dSandboxDir(home: string = os.homedir()): string {
  return path.join(home, '.bobble', 'sandbox', 'gen3d');
}

/** The sidecar writes `installed/<id>.json` after weights + env are verified;
 * this is the cheap TS-side installed probe used before the sidecar is up. */
export function installStampPath(cacheDir: string, id: Gen3dModelId): string {
  return path.join(cacheDir, 'installed', `${id}.json`);
}

/** Pure installed-state reducer over an injectable exists() (tests). */
export function detectInstalled(
  existsFn: (p: string) => boolean,
  cacheDir: string,
): Record<Gen3dModelId, boolean> {
  const out = {} as Record<Gen3dModelId, boolean>;
  for (const spec of GEN3D_MODEL_SPECS) {
    // Tools with nothing to download earn no stamp — probe what they actually
    // need on disk instead (mirrors Registry.is_installed on the Python side).
    if (spec.repos.length === 0) {
      out[spec.id] = spec.env === 'binary' ? existsFn(autoremesherCli(cacheDir)) : true;
      continue;
    }
    out[spec.id] = existsFn(installStampPath(cacheDir, spec.id));
  }
  return out;
}

/** The AutoRemesher CLI inside the installed .app bundle. */
export function autoremesherCli(cacheDir: string): string {
  return path.join(cacheDir, 'bin', 'autoremesher.app', 'Contents', 'MacOS', 'autoremesher');
}

/** A repo as the sidecar reads it: optional fields only when set, so a model
 * without them serializes exactly as it always has. */
interface SidecarRepo {
  repo: string;
  allowPatterns?: readonly string[];
  bytes: number;
  pinned?: readonly Gen3dPinnedFile[];
}

function sidecarRepo(r: Gen3dRepoSpec): SidecarRepo {
  return {
    repo: r.repo,
    ...(r.allowPatterns !== undefined ? { allowPatterns: r.allowPatterns } : {}),
    bytes: r.bytes,
    ...(r.pinned !== undefined ? { pinned: r.pinned } : {}),
  };
}

/** The JSON registry handed to the Python sidecar (single source of truth —
 * Python never hardcodes repos/sizes). */
export function toSidecarRegistry(prebuiltDir?: string): {
  /** The app's shipped prebuilt tree (packages/gen3d-engine/prebuilt) — the
   * Metal wheels and QuadriFlow a fresh Mac cannot build. Absent = build. */
  prebuiltDir?: string;
  models: {
    id: Gen3dModelId;
    env: Gen3dModelSpec['env'];
    totalBytes: number;
    repos: SidecarRepo[];
    layout?: readonly Gen3dLayoutEntry[];
    legacyRepos?: SidecarRepo[];
  }[];
  gatedMirrors: Record<string, string>;
  autoremesher: { dmgUrl: string; dmgBytes: number };
  pipelineTypes: Record<Gen3dResolution, string>;
} {
  return {
    ...(prebuiltDir === undefined ? {} : { prebuiltDir }),
    models: GEN3D_MODEL_SPECS.map((s) => ({
      id: s.id,
      env: s.env,
      totalBytes: specTotalBytes(s),
      repos: s.repos.map(sidecarRepo),
      ...(s.layout !== undefined ? { layout: s.layout } : {}),
      ...(s.legacyRepos !== undefined ? { legacyRepos: s.legacyRepos.map(sidecarRepo) } : {}),
    })),
    gatedMirrors: { ...GATED_MIRRORS },
    autoremesher: { dmgUrl: AUTOREMESHER_DMG_URL, dmgBytes: AUTOREMESHER_DMG_BYTES },
    pipelineTypes: { ...TRELLIS_PIPELINE_TYPES },
  };
}
