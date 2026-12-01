/**
 * Typed GGUF model catalog.
 *
 * HF-VERIFIED 2026-07-08/-10: the "verified: true" entries below were verified
 * live against Hugging Face (repo + file + `x-linked-size` bytes +
 * `x-linked-etag` LFS sha256, or the tree `lfs.oid`/`lfs.size`). Downloads
 * enforce sha256 when present and size only when > 0, so an entry may carry
 * `bytes: 0` + no sha to mean "known repo/quant, integrity not yet HEAD-verified"
 * (marked `verified: false`) without ever failing a real download's size assert.
 *
 * ROUND-12 expansion (data from round12-models.md, HF-verified 2026-07-10):
 *   - Vision was UNDERSTATED: gemma-4-E2B and EVERY Qwen `-MTP` repo actually
 *     ship an `mmproj` sibling (`image-text-to-text`). Their `input` now includes
 *     `'image'` — the fast-text launch is still text-only, but the on-demand
 *     multimodal restart flow can target them. (mmproj ⊥ MTP per launch.)
 *   - DFlash is REAL upstream now: `--spec-type draft-dflash` merged to llama.cpp
 *     master (PR #22105, 2026-06-28, release b9831+) — no fork. It is exposed as a
 *     third {@link SpecMethod} (`'dflash'`) and, per model, as a {@link SpecVariant}
 *     paired to a late-June (or newer) community draft repo. It does NOT exist for
 *     the <4B tier (smallest DFlash target is Qwen3.5-4B).
 *   - New reserved entries: Qwen3.5-0.8B/2B (genuine <4B fast picks, MTP), the
 *     sharded Qwen3.5-122B-A10B, and NVIDIA Nemotron-3-Nano-30B-A3B (NVIDIA Open
 *     Model License, NOT Apache). These carry accurate repo + quant labels but
 *     `bytes: 0` (size/sha not hand-verified here) → `verified: false`.
 *   - Every entry now carries an `engine` (llamacpp default; MLX foundation is a
 *     later wave), a `publisher` (HF handle + reliable-allowlist flag), a coarse
 *     `tier` hint, and the available speed `variants`.
 *
 * SUB-12B QUANT POLICY (round-17): every llama.cpp entry UNDER 12B params curates
 * a two-rung ladder — `Q8_0` (the default) + a dynamic `UD-Q6_K_XL` (the hard
 * floor) — and NO `Q4_K_M`. A small model at Q4 adds too much quality uncertainty
 * (a 4B loses more, proportionally, than a 27B), so Q8 is the default and the
 * Unsloth-Dynamic Q6 is the lowest we drop to when RAM is snug. Models >=12B keep
 * their existing Q4/Q6/UD ladder. The recommender (`sub12bQuant`) does the RAM-
 * tier pick. Q8_0 4B ≈ 4.3GB vs the old Q4_K_M ≈ 2.6GB; UD-Q6_K_XL 4B ≈ 4.0GB.
 * File bytes below are HF-verified live 2026-07-16 (`tree/main` `lfs.oid`/`size`).
 */

/** Inference engine backing a catalog entry. MLX is Apple-Silicon-only and is
 * reserved for a later wave; every current entry is `'llamacpp'` (GGUF). */
export type Engine = 'llamacpp' | 'mlx';

/** Per-launch server mode. MTP (fast-text) is mutually exclusive with mmproj. */
export type LaunchMode = 'fast-text' | 'multimodal';

/**
 * Coarse model-capability tier hint. Mirrors `ModelTier` in `@bobble/harness`
 * (kept local so this low-level package does not depend on the harness). The
 * recommender's {@link resolveTierModels} is the authority for per-RAM resolution;
 * this per-model hint is a display/grouping aid for the model manager.
 */
export type ModelTier = 'fast' | 'balanced' | 'intelligent';

export const MODEL_TIERS: readonly ModelTier[] = ['fast', 'balanced', 'intelligent'];

export interface CatalogFile {
  /** GGUF file name within the HF repo (`resolve/main/<name>`). */
  readonly name: string;
  /**
   * Names this file was catalogued under before, so a copy downloaded then is
   * still found (and renamed on sight) after the catalog learns the real name.
   * Same bytes, same sha — only the spelling moved.
   */
  readonly previousNames?: readonly string[];
  /** File size in bytes; 0 = unknown/unverified (no size assertion on download). */
  readonly bytes: number;
  /** Quantization label, e.g. "Q4_K_M", "Q6_K", "UD-Q4_K_M". */
  readonly quant: string;
  /** Lowercase hex sha256, when verified. */
  readonly sha256?: string;
  /**
   * MADE ON THIS MACHINE, NOT DOWNLOADED: `llama-quantize` (from the engine that
   * runs the model) turns the named sibling quant into this one. The publisher
   * ships no such file, or the one measured here was made this way. The download
   * fetches the source, then makes this; a launch runs the source until it is
   * made ({@link runnableFile}).
   *
   * What a make comes to depends on the quantizer's build (its metadata, not
   * the weights: the 2026-10-23 bench makes differ from 2026-11-30's by 64 and
   * 320 bytes), so the file carries no top-level `sha256` — a verify would call
   * a later engine's make corrupt. `made` is what build `by` (the pinned tag or
   * a variant id, the engine that runs the model) made from the verified source
   * on 2026-11-30; a make by that build must match it, and `bytes` is its size.
   */
  readonly madeFrom?: {
    readonly quant: string;
    readonly made?: { readonly by: string; readonly sha256: string };
  };
}

/**
 * Speculative-decoding speed method a catalog entry ships (see catalog note).
 * All three run on stock upstream llama.cpp (`draft-mtp` / `draft-eagle3` /
 * `draft-dflash`); DFlash landed upstream 2026-06-28 (b9831+), no fork.
 */
export type SpecMethod = 'mtp' | 'eagle3' | 'dflash' | 'dspark';

/** One speed variant a model can launch with (surfaced in the manager's
 * [MTP / EAGLE3 / DFlash] variant dropdown). */
export interface SpecVariant {
  readonly method: SpecMethod;
  /** True when the head is embedded in the main GGUF (no separate draft file). */
  readonly embedded?: boolean;
  /** HF repo the draft GGUF lives in (EAGLE3/DFlash), when separate from `hfRepo`. */
  readonly draftRepo?: string;
  /** The draft GGUF, when its sha/size are HEAD-verified; undefined for reserved. */
  readonly draftModel?: CatalogFile;
}

/** The HF publisher hosting the GGUF + whether it is in the round-12 reliable
 * allowlist (Unsloth / Bartowski / ggml-org / NVIDIA / Qwen / Google / DeepMind /
 * mlx-community / lmstudio-community). Community re-quanters (mradermacher, etc.)
 * are NOT reliable. */
export interface ModelPublisher {
  readonly handle: string;
  readonly reliable: boolean;
}

/**
 * REPUTABLE-ORGANISATION ALLOWLIST, tagged by what each org is known for.
 *
 * The user: "the initial reccomended items should show verified organizations…
 * unsloth moonshot deepseek, qwen, nvidia, lighttricks, black forest etc. put a
 * list together starting with that that are the repuatable organizations."
 *
 * HF has no verified-org flag its search API exposes, so this IS the trust
 * signal: a hand-curated list of orgs whose repos are worth leading with. It is
 * tagged by domain because the hub is multi-modal now — when someone filters to
 * image models, "recommended" should mean black-forest-labs and stabilityai,
 * not the LLM labs. `reliableAuthorsForDomains` reads these tags.
 *
 * `gguf` marks the re-quant hosts that package OTHER labs' models to run locally
 * — how a text model actually gets used here — so they ride along with text.
 *
 * Handles are the exact HF org names (case is normalised at the lookup).
 */
export type PublisherDomain = 'text' | 'image' | 'video' | 'audio' | 'embeddings' | '3d' | 'gguf';

export interface ReliablePublisher {
  readonly handle: string;
  readonly domains: readonly PublisherDomain[];
}

export const RELIABLE_PUBLISHER_LIST: readonly ReliablePublisher[] = [
  // GGUF / local-run hosts — how text models get run in this app.
  { handle: 'unsloth', domains: ['gguf', 'text'] },
  { handle: 'bartowski', domains: ['gguf', 'text'] },
  { handle: 'ggml-org', domains: ['gguf', 'text'] },
  { handle: 'mlx-community', domains: ['gguf', 'text'] },
  { handle: 'lmstudio-community', domains: ['gguf', 'text'] },
  { handle: 'LiquidAI', domains: ['gguf', 'text'] },
  // First-party LLM / VLM labs.
  { handle: 'Qwen', domains: ['text'] },
  { handle: 'deepseek-ai', domains: ['text'] },
  { handle: 'meta-llama', domains: ['text'] },
  { handle: 'mistralai', domains: ['text'] },
  { handle: 'google', domains: ['text', 'embeddings'] },
  { handle: 'microsoft', domains: ['text', '3d'] },
  { handle: 'nvidia', domains: ['text', 'audio'] },
  { handle: 'KRAFTON', domains: ['text'] },
  { handle: 'moonshotai', domains: ['text'] },
  { handle: 'zai-org', domains: ['text', 'video'] },
  { handle: 'openai', domains: ['text', 'audio'] },
  { handle: 'allenai', domains: ['text'] },
  { handle: 'ibm-granite', domains: ['text'] },
  { handle: 'HuggingFaceTB', domains: ['text'] },
  { handle: 'tiiuae', domains: ['text'] },
  { handle: 'CohereLabs', domains: ['text'] },
  { handle: 'baidu', domains: ['text'] },
  { handle: 'openbmb', domains: ['text'] },
  { handle: 'internlm', domains: ['text'] },
  { handle: 'NousResearch', domains: ['text'] },
  // Institute of Foundation Models (MBZUAI) — K2 Horizon, Apache-2.0, weights
  // and training lifecycle published together.
  { handle: 'IFM', domains: ['text'] },
  // Prism ML — Ternary Bonsai, the model's own authors publishing their GGUFs
  // (and the llama.cpp build that reads them), Apache-2.0.
  { handle: 'prism-ml', domains: ['gguf', 'text'] },
  { handle: 'THUDM', domains: ['text', 'video'] },
  { handle: 'BAAI', domains: ['text', 'embeddings'] },
  // Image generation.
  { handle: 'black-forest-labs', domains: ['image'] },
  { handle: 'stabilityai', domains: ['image', '3d'] },
  { handle: 'playgroundai', domains: ['image'] },
  { handle: 'Kwai-Kolors', domains: ['image'] },
  { handle: 'ByteDance', domains: ['image', 'video'] },
  { handle: 'shakker-labs', domains: ['image'] },
  // Video generation.
  { handle: 'Lightricks', domains: ['video'] },
  { handle: 'Wan-AI', domains: ['video'] },
  { handle: 'genmo', domains: ['video'] },
  { handle: 'tencent', domains: ['video', '3d'] },
  { handle: 'rhymes-ai', domains: ['video'] },
  { handle: 'Skywork', domains: ['video'] },
  // Audio / speech.
  { handle: 'facebook', domains: ['audio', 'text'] },
  { handle: 'fixie-ai', domains: ['audio'] },
  { handle: 'hexgrad', domains: ['audio'] },
  { handle: 'SWivid', domains: ['audio'] },
  { handle: 'coqui', domains: ['audio'] },
  { handle: 'amphion', domains: ['audio'] },
  // Embeddings / retrieval.
  { handle: 'sentence-transformers', domains: ['embeddings'] },
  { handle: 'intfloat', domains: ['embeddings'] },
  { handle: 'mixedbread-ai', domains: ['embeddings'] },
  { handle: 'Alibaba-NLP', domains: ['embeddings', 'text'] },
  { handle: 'nomic-ai', domains: ['embeddings'] },
  { handle: 'jinaai', domains: ['embeddings'] },
  // 3D generation.
  { handle: 'VAST-AI-Research', domains: ['3d'] },
];

/** Flat handle list — what `isReliablePublisher` checks and the hub filters on. */
export const RELIABLE_PUBLISHERS: readonly string[] = RELIABLE_PUBLISHER_LIST.map((p) => p.handle);

/**
 * The default "Recommended" fan-out: a cross-domain top set for when no modality
 * filter is active. Leads with the GGUF hosts and the biggest LLM labs (the
 * common case) and seeds one image lab so the grid is not all text.
 */
export const DEFAULT_RECOMMENDED_AUTHORS: readonly string[] = [
  'unsloth',
  'bartowski',
  'ggml-org',
  'Qwen',
  'deepseek-ai',
  'meta-llama',
  'mistralai',
  'google',
  'microsoft',
  'nvidia',
  'moonshotai',
  'black-forest-labs',
];

/**
 * The reputable orgs for a set of domains, for the modality-aware fan-out.
 * Ordered by how many of the requested domains each covers, so the most relevant
 * orgs are queried first under the fan-out cap.
 */
export function reliableAuthorsForDomains(
  domains: readonly PublisherDomain[],
  limit = 16,
): string[] {
  if (domains.length === 0) return [...DEFAULT_RECOMMENDED_AUTHORS];
  const want = new Set(domains);
  const scored = RELIABLE_PUBLISHER_LIST.map((p) => ({
    handle: p.handle,
    score: p.domains.filter((d) => want.has(d)).length,
  }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((p) => p.handle);
}

/**
 * Case-insensitive on purpose: HF handles are shown with their published
 * capitalisation ('Qwen', 'BAAI') but arrive from search exactly as the author
 * typed them, and an exact-match test quietly answered "not reliable" for the
 * very orgs this list exists to name.
 */
export function isReliablePublisher(handle: string): boolean {
  const want = handle.toLowerCase();
  return RELIABLE_PUBLISHERS.some((h) => h.toLowerCase() === want);
}

/** Convenience: an `unsloth`-hosted (reliable) publisher. */
const UNSLOTH: ModelPublisher = { handle: 'unsloth', reliable: true };

/** Convenience: an `mlx-community`-hosted (reliable) publisher — the MLX org. */
const MLX_COMMUNITY: ModelPublisher = { handle: 'mlx-community', reliable: true };

export interface CatalogModel {
  readonly id: string;
  readonly displayName: string;
  /** HuggingFace repo, e.g. "unsloth/gemma-4-E2B-it-GGUF". */
  readonly hfRepo: string;
  /**
   * Canonical BASE (non-GGUF) repo that carries the authoritative
   * `chat_template.jinja`, e.g. "google/gemma-4-E2B-it". When set, the launcher
   * fetches + caches that template and passes `--jinja --chat-template-file`
   * (see `chat-template.ts`) so llama.cpp routes to the model's real chat/tool
   * parser instead of the GGUF's embedded (often stale) template. Usually gated
   * — the fetch uses the plumbed HF token. General-purpose: any model may set it.
   */
  readonly baseRepo?: string;
  /** Main GGUF file(s). Multiple entries = user picks a quant. */
  readonly files: readonly CatalogFile[];
  /** Vision projector sibling (multimodal launch). */
  readonly mmproj?: CatalogFile;
  /** Separate MTP head sibling (Gemma4 style). Undefined when embedded. */
  readonly mtpFile?: CatalogFile;
  /** True when the MTP head is embedded in the main GGUF (Qwen3.6 style). */
  readonly mtpEmbedded?: boolean;
  /**
   * Launch WITHOUT speculative decoding even though this model has a head.
   *
   * A speed head is an optimisation, not a fact about the model, and it does not
   * always pay: on Qwen3.8-27B it MEASURED 17–32% SLOWER than plain decoding
   * (see that entry). The head stays declared — `mtpEmbedded` is a true
   * statement about the file — and this says only that we choose not to use it,
   * which keeps the data honest and the reason in one place.
   */
  readonly specDisabled?: boolean;
  /**
   * Variables the model's chat template reads, fixed for every request it
   * renders — the launch's `--chat-template-kwargs` (merged with the app's
   * own), and the default the MLX twin's template is given. One value for
   * every turn, so the warm-up prime and the turn render the same prefix.
   */
  readonly chatTemplateKwargs?: Readonly<Record<string, string | number | boolean>>;
  /**
   * The model's OWN effort setting, which the effort slider sets per request (the user,
   * 2026-11-07: "if models have native effort level settings they can be reflected by
   * the effort slider"). `param` is the template variable; `levels` its value at each
   * slider level. The pinned default above stays the launch value.
   */
  readonly nativeEffort?: {
    readonly param: string;
    readonly levels: Readonly<Record<'low' | 'medium' | 'high' | 'max', string>>;
  };
  /**
   * The DEFAULT speed method used by the current launch path for a fast-text
   * launch (`--spec-type draft-<spec>`). See {@link variants} for the full set of
   * speed options a model supports (what the manager's variant dropdown offers).
   */
  readonly spec?: SpecMethod;
  /**
   * THE MLX TWIN: the same model as MLX weights (an `mlx-community` quant),
   * which is what the MLX engines — mlx-lm, rapid-mlx, DFlash, mlx-dspark,
   * oMLX — load. Fetched beside the GGUF on Apple Silicon so a calibration can
   * compare engines with no network at all (the user: "ensure this doesn't
   * require internet to run the calibration").
   */
  readonly mlxRepo?: string;
  /**
   * The model's name in Kapitsa's own catalog, `name:precision`, where Kapitsa runs it:
   * only the Qwen3.5 family, Dory and Flint so far, not Spark or LFM3. It downloads its
   * own weights and drafter, built for its kernels. Not below Q6 at 4B and under.
   */
  readonly kapitsaModel?: string;
  /**
   * The folder Kapitsa keeps those weights in (under `<models>/Kapitsa/models`). When it
   * is on disk and Kapitsa is installed, Kapitsa is this model's engine unless the user
   * or a calibration says otherwise.
   */
  readonly kapitsaPack?: string;
  /** MLX drafters for the twin, by method (z-lab DFlash adapters, DSpark heads). */
  readonly mlxDrafts?: readonly { readonly method: SpecMethod; readonly repo: string }[];
  /** HF repo the (EAGLE-3) draft lives in, when different from {@link hfRepo}. */
  readonly draftRepo?: string;
  /** EAGLE-3/DFlash draft GGUF (paired via `--model-draft`); undefined for MTP. */
  readonly draftModel?: CatalogFile;
  /** All speed variants this model can launch with (MTP / EAGLE3 / DFlash). */
  readonly variants?: readonly SpecVariant[];
  readonly license: string;
  /** Minimum system RAM (GB) to run this comfortably. */
  readonly minRamGB: number;
  readonly contextWindow: number;
  readonly input: readonly ('text' | 'image')[];
  /** True when the HF repo is gated (needs an accepted licence / token). */
  readonly gated?: boolean;
  /** True only for HEAD-verified repo/file/sha/size. */
  readonly verified: boolean;
  /** Inference engine (default 'llamacpp' when omitted). */
  readonly engine?: Engine;
  /**
   * A model ANOTHER computer serves (a Linux box on the tailnet): nothing is
   * downloaded or launched here, and pi is pointed at this OpenAI-compatible URL.
   * Only from ~/.bobble/remote-models.json (apps/desktop remote-models.ts), never
   * the curated list.
   */
  readonly remote?: { readonly baseUrl: string; readonly apiKey?: string };
  /** HF publisher + reliable-allowlist flag. */
  readonly publisher?: ModelPublisher;
  /** Coarse tier hint for grouping/sorting in the model manager. */
  readonly tier?: ModelTier;
  /**
   * What the model is FOR. Undefined means a chat model — the picker, the
   * quick menu and the model screen list it, pi registers it, a session can
   * select it. Anything else is a tool's private model: it downloads through
   * the same machinery and lives in the same directory, but never appears as a
   * thing to talk to. OmniSVG is the first — a Qwen2.5-VL fine-tune whose
   * entire output is SVG tokens, useless as a conversation partner and exactly
   * right behind the `svg` command.
   */
  readonly purpose?: 'chat' | 'svg' | 'motion' | 'health' | 'decision';
  /** True when the quants are split into multiple shards (needs shard-join on
   * download/launch — a follow-up; reserved entries only for now). */
  readonly sharded?: boolean;
  /** Human-readable available-quant range (e.g. "Q3–Q8 + UD + IQ"). */
  readonly quantRange?: string;
  /**
   * The GGUF's own `general.architecture`, when this model needs an engine the
   * shipped llama.cpp release does not have.
   *
   * Only set it when it MATTERS — it is the routing key for engine variants
   * (llamacpp-variants.ts), not documentation. A model whose architecture the
   * pinned release already knows leaves this undefined and launches on the
   * pinned binary like everything else. Read it out of the file header rather
   * than guessing from the model's name: they are frequently different, and this
   * string decides which binary runs.
   */
  readonly architecture?: string;
  /**
   * The engine variant this model runs on, by id (llamacpp-variants.ts), when
   * the architecture cannot say so. Ternary Bonsai is `qwen35`, which the pinned
   * engine knows, and its weights are a format only Prism ML's build reads. The
   * launch also reads the file's own metadata for the same answer, so a hub
   * download of the repo is covered too; this is the statement of intent.
   */
  readonly engineVariant?: string;
  /**
   * The MLX server an `engine: 'mlx'` model needs when it is not mlx-lm — see
   * `MlxServerKind` in mlx-manager.ts. Set, the model is also DOWNLOADED like a
   * GGUF (into the library, with a progress bar) rather than left for the
   * server to fetch on first launch: 16 GB with no progress is not a "select
   * it and wait". `mlx-lm` names the default server, for a model that must
   * still come down through the library (its own model code, a pinned mlx-lm).
   */
  readonly mlxServer?: 'mlx-vlm' | 'mlx-lm';
  /** The mlx-lm this model needs, when the app-wide pin is too old for its architecture. */
  readonly mlxLmPin?: string;
  /** The transformers that goes with {@link mlxLmPin}. */
  readonly transformersPin?: string;
  /**
   * The repo ships its own model code (`model_file` in its config), run with
   * `--trust-remote-code`. Only for a repo whose code was read and pinned: the
   * flag runs that file in the server.
   */
  readonly trustRemoteCode?: boolean;
}

// ---------------------------------------------------------------------------
// Gemma4 family — publisher `unsloth` (base `google`). All vision-capable.
// ---------------------------------------------------------------------------

/** Verified utility/fast model — small, fast, fits every tier. Now vision-capable
 * (mmproj sibling) so the on-demand multimodal flow can target it. */
export const GEMMA4_E2B: CatalogModel = {
  id: 'gemma-4-e2b-it',
  displayName: 'Gemma 4 E2B Instruct',
  mlxRepo: 'mlx-community/gemma-4-e2b-it-4bit',
  hfRepo: 'unsloth/gemma-4-E2B-it-GGUF',
  baseRepo: 'google/gemma-4-E2B-it',
  // SUB-12B QUANT POLICY: a model under 12B params never ships a Q4 default — a
  // small model at Q4 adds too much quality uncertainty. Q8_0 is the default; the
  // dynamic Q6 floor (Unsloth `UD-Q6_K_XL`) is the hard floor the recommender
  // drops to only when RAM is snug (see `sub12bQuant` in recommender.ts).
  files: [
    {
      name: 'gemma-4-E2B-it-Q8_0.gguf',
      bytes: 5_048_352_864,
      quant: 'Q8_0',
      sha256: '605d3c2647d7c58c1e4b5375ccb5702acf94c2611b4c8d4877812f8fdd32d053',
    },
    {
      name: 'gemma-4-E2B-it-UD-Q6_K_XL.gguf',
      bytes: 4_710_088_800,
      quant: 'UD-Q6_K_XL',
      sha256: 'ae15474bc78f68c6a44bd17cad32f672b9501d90c4a0eed2fceeb6878ed530c5',
    },
  ],
  // E2B DOES ship vision (mmproj-F16, 985,654,080 B ≈ 0.918 GiB); sha not
  // HEAD-verified here (doc gives a 16-hex prefix only) so it is omitted.
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 985_654_080,
    quant: 'F16',
  },
  // Gemma4 MTP head ships as a separate Q8_0 sibling in the same repo.
  mtpFile: {
    name: 'mtp-gemma-4-E2B-it.gguf',
    bytes: 97_817_664,
    quant: 'Q8_0',
    sha256: '9eba819938efccfd6044f8af84e3bbfddc639a2bcf32ebc36420e6a649191919',
  },
  spec: 'mtp',
  variants: [{ method: 'mtp' }],
  license: 'Gemma',
  minRamGB: 6,
  contextWindow: 32_768,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'fast',
  quantRange: 'Q3–Q8 + UD + IQ',
};

const GEMMA4_E4B: CatalogModel = {
  id: 'gemma-4-e4b-it',
  displayName: 'Gemma 4 E4B Instruct',
  mlxRepo: 'mlx-community/gemma-4-e4b-it-4bit',
  hfRepo: 'unsloth/gemma-4-E4B-it-GGUF',
  baseRepo: 'google/gemma-4-E4B-it',
  // Sub-12B quant policy (see GEMMA4_E2B): Q8_0 default, UD-Q6_K_XL dynamic floor.
  files: [
    {
      name: 'gemma-4-E4B-it-Q8_0.gguf',
      bytes: 8_192_953_472,
      quant: 'Q8_0',
      sha256: 'f8854aa4480df62585a279e7ca0a881554fc18a41c59c4f62642d16a2ae47012',
    },
    {
      name: 'gemma-4-E4B-it-UD-Q6_K_XL.gguf',
      bytes: 7_457_762_432,
      quant: 'UD-Q6_K_XL',
      sha256: '17b9c459b28b420ce20d75bcfc329db4fac1343792a964c3ae2e2680ce768932',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 990_372_672,
    quant: 'F16',
    sha256: 'ddf46c21d7078e95338cfc22306b19b276a29a5ad089023449dd54d4b6170a51',
  },
  mtpFile: {
    name: 'mtp-gemma-4-E4B-it.gguf',
    bytes: 98_653_248,
    quant: 'Q8_0',
    sha256: 'b6a723115efa510d3b3215db1e26790dae84cd08c2134a764f3d194f1f0c3376',
  },
  spec: 'mtp',
  variants: [{ method: 'mtp' }],
  license: 'Gemma',
  minRamGB: 8,
  contextWindow: 32_768,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'fast',
  quantRange: 'Q3–Q8 + UD + IQ',
};

const GEMMA4_12B: CatalogModel = {
  id: 'gemma-4-12b-it',
  displayName: 'Gemma 4 12B Instruct',
  mlxRepo: 'mlx-community/gemma-4-12B-it-4bit',
  // z-lab's DFlash adapter (1.5 GB) and DeepSeek's own DSpark head (6.9 GB —
  // mlx-dspark's registry row, 2.8× measured by them). Google's MTP "assistant"
  // head exists too (google/gemma-4-12B-it-assistant) but no engine here wires
  // it on MLX (rapid-mlx's MTP allowlist is Qwen-only), so it is not fetched.
  mlxDrafts: [
    { method: 'dflash', repo: 'z-lab/gemma4-12B-it-DFlash' },
    { method: 'dspark', repo: 'deepseek-ai/dspark_gemma4_12b_block7' },
  ],
  hfRepo: 'unsloth/gemma-4-12b-it-GGUF',
  baseRepo: 'google/gemma-4-12b-it',
  files: [
    {
      name: 'gemma-4-12b-it-Q4_K_M.gguf',
      bytes: 7_121_861_440,
      quant: 'Q4_K_M',
      sha256: '0a270ec9fe6b34f4a0d33992b6135117b484ebc4766ab76b51d4ae8c457e4c42',
    },
    {
      name: 'gemma-4-12b-it-Q6_K.gguf',
      bytes: 9_786_022_720,
      quant: 'Q6_K',
      sha256: '6f394336500bb5409bd68c31aa9d75097b5e6104f6cf30c82a09a7b64df41faf',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 175_115_840,
    quant: 'F16',
    sha256: '91f086971e56d7a7d8d39e271873fccdb49541bd259d6e02c401a4f1cb7a219e',
  },
  mtpFile: {
    name: 'mtp-gemma-4-12b-it.gguf',
    bytes: 465_109_248,
    quant: 'Q8_0',
    sha256: '145db9094bc0f85f1701e255a2ed216dcc9800fc8bc8631ad00905b456bd451b',
  },
  spec: 'mtp',
  // MTP sibling + a late-June DFlash draft (upstream draft-dflash).
  variants: [
    { method: 'mtp' },
    {
      method: 'dspark',
      draftRepo: 'williamliao/dspark_gemma4_12b-GGUF',
      draftModel: {
        name: 'gemma4_12b-DSpark-Q8_0.gguf',
        bytes: 1_379_192_960,
        quant: 'Q8_0',
        sha256: '1c9ddeb4aeae7aea95fe4998efab46c41c3731ba348c8976e07d76a153f2166e',
      },
    },
    {
      method: 'dflash',
      draftRepo: 'williamliao/gemma-4-12B-it-DFlash-GGUF',
      // Q8_0 of the draft: sized on HF 2026-09-12; fetched beside the model.
      draftModel: { name: 'gemma-4-12B-it-DFlash-Q8_0.gguf', bytes: 788_889_376, quant: 'Q8_0' },
    },
  ],
  license: 'Gemma',
  minRamGB: 16,
  contextWindow: 128_000,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'balanced',
  quantRange: 'Q3–Q8 + UD + IQ',
};

/** Gemma4 26B-A4B MoE (fast active params + MTP): a strong 32–48GB vision pick. */
const GEMMA4_26B_A4B: CatalogModel = {
  id: 'gemma-4-26b-a4b-it',
  displayName: 'Gemma 4 26B-A4B Instruct',
  mlxRepo: 'mlx-community/gemma-4-26b-a4b-it-4bit',
  mlxDrafts: [
    { method: 'dflash', repo: 'z-lab/gemma-4-26B-A4B-it-DFlash' },
    { method: 'dspark', repo: 'makora-ai/gemma4-26b-a4b-dspark' },
  ],
  hfRepo: 'unsloth/gemma-4-26B-A4B-it-GGUF',
  baseRepo: 'google/gemma-4-26B-A4B-it',
  // Repo ships only UD-quants at the Q4/Q6 tiers (no plain Q4_K_M/Q6_K).
  files: [
    {
      name: 'gemma-4-26B-A4B-it-UD-Q4_K_M.gguf',
      bytes: 16_947_541_728,
      quant: 'UD-Q4_K_M',
      sha256: 'f2c28b3dc4776931ac6f879e11f203dec637ea0f14267a86ec8f6165f63f293f',
    },
    {
      name: 'gemma-4-26B-A4B-it-UD-Q6_K.gguf',
      bytes: 23_172_478_688,
      quant: 'UD-Q6_K',
      sha256: '76bf3eee49cca5b076b34a4b575ecd505dabc470512b46f1207b4f9da08385f0',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 1_193_058_784,
    quant: 'F16',
    sha256: '418a6d8723067cd712235facbbc5cba6c8fbbd413fc1292d2aace5a027d5a42f',
  },
  mtpFile: {
    name: 'mtp-gemma-4-26B-A4B-it.gguf',
    bytes: 461_766_816,
    quant: 'Q8_0',
    sha256: '6326fb9f5e487aa8dcdd313a091e3c67724cb2a666ec3b7d2895b5b26d93ed1b',
  },
  spec: 'mtp',
  // MTP sibling + the OFFICIAL RedHatAI EAGLE3 speculator (docs-cited) + a DFlash
  // draft. DFlash on a quantized MoE target can regress on weak GPUs (#25117) —
  // MTP stays the safe default.
  variants: [
    { method: 'mtp' },
    {
      // RedHatAI's speculator is safetensors-only (vLLM's format); llama.cpp
      // needs the GGUF conversion for `--model-draft`.
      method: 'eagle3',
      draftRepo: 'williamliao/gemma-4-26B-A4B-it-speculator.eagle3-F16-GGUF',
      draftModel: {
        name: 'gemma-4-26B-A4B-it-speculator.eagle3-Q8_0.gguf',
        bytes: 992_420_384,
        quant: 'Q8_0',
        sha256: '7e4eb3e400608378b89a66a3af5707539f54ff64571697af1a8b3779bdd52a24',
      },
    },
    {
      method: 'dflash',
      draftRepo: 'Anbeeld/gemma-4-26B-A4B-it-DFlash-GGUF',
      // Q8_0 of the draft: sized on HF 2026-09-12; fetched beside the model.
      draftModel: { name: 'gemma4-26b-a4b-it-dflash-Q8_0.gguf', bytes: 472_433_632, quant: 'Q8_0' },
    },
    {
      /* Community-trained DSpark head (makora-ai), converted after llama.cpp
         #26275 merged; its converter recommends --spec-draft-n-max 5 and
         measured DFlash still ahead on this MoE — kept as a row for Calibrate. */
      method: 'dspark',
      draftRepo: 'williamliao/dspark_gemma4_26b-a4b-it-GGUF',
      draftModel: { name: 'gemma4_26b-a4b-DSpark-Q8_0.gguf', bytes: 1_297_022_720, quant: 'Q8_0' },
    },
  ],
  license: 'Gemma',
  minRamGB: 24,
  contextWindow: 128_000,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'balanced',
  quantRange: 'UD-Q4_K_M / UD-Q6_K / MXFP4_MOE / Q8_0',
};

/** Gemma4 31B dense (+ MTP): the high-tier vision-capable pick. */
const GEMMA4_31B: CatalogModel = {
  id: 'gemma-4-31b-it',
  displayName: 'Gemma 4 31B Instruct',
  mlxRepo: 'mlx-community/gemma-4-31b-it-4bit',
  // No MLX DSpark head on purpose: the only one (RedHatAI's speculator) is
  // 8.4 GB beside an 18.4 GB twin — nothing a 24 GB Mac can hold.
  mlxDrafts: [{ method: 'dflash', repo: 'z-lab/gemma-4-31B-it-DFlash' }],
  hfRepo: 'unsloth/gemma-4-31B-it-GGUF',
  baseRepo: 'google/gemma-4-31B-it',
  files: [
    {
      name: 'gemma-4-31B-it-Q4_K_M.gguf',
      bytes: 18_323_733_440,
      quant: 'Q4_K_M',
      sha256: '38bd64c852c4b460434cc7162fa9bdcf242faf86502581a754cb72956bb17f84',
    },
    {
      name: 'gemma-4-31B-it-Q6_K.gguf',
      bytes: 25_201_486_784,
      quant: 'Q6_K',
      sha256: '4660692bca96f1d9d19c550641088789c8c0c25bb07965a1e2798e3cb16885fb',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 1_198_957_024,
    quant: 'F16',
    sha256: '6edcca228213c28d3567a35d22f849eea52d8360875093851959adf5d2f270eb',
  },
  mtpFile: {
    name: 'mtp-gemma-4-31B-it.gguf',
    bytes: 514_687_104,
    quant: 'Q8_0',
    sha256: '5ae8b0117bed601e8924c6305bd5b0585de361d51f0e77091bcb4252cf1f27de',
  },
  spec: 'mtp',
  variants: [
    { method: 'mtp' },
    {
      method: 'eagle3',
      draftRepo: 'williamliao/gemma-4-31B-it-EAGLE3-Speculator-GGUF',
      draftModel: {
        name: 'gemma-4-31B-it-speculator.eagle3-Q8_0.gguf',
        bytes: 2_381_602_336,
        quant: 'Q8_0',
        sha256: '6d78c33b1dece9806a9b3d6d02ae2cd6df1c46a637bc93eedbf82639643f2370',
      },
    },
    {
      method: 'dflash',
      draftRepo: 'williamliao/gemma-4-31B-it-DFlash-GGUF',
      // Q8_0 of the draft: sized on HF 2026-09-12; fetched beside the model.
      draftModel: { name: 'gemma-4-31B-it-DFlash-Q8_0.gguf', bytes: 1_647_943_744, quant: 'Q8_0' },
    },
    {
      /* RedHat's official DSpark speculator; williamliao's llama.cpp bench on
         this model: DSpark n=3 1.70× vs DFlash 1.65× vs the native MTP head
         2.13×. 4.5 GB — the largest drafter in the catalogue. */
      method: 'dspark',
      draftRepo: 'williamliao/dspark_gemma4_31b-it-GGUF',
      draftModel: { name: 'gemma-4-31B-it-dspark-Q8_0.gguf', bytes: 4_474_371_872, quant: 'Q8_0' },
    },
  ],
  license: 'Gemma',
  minRamGB: 24,
  contextWindow: 128_000,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'intelligent',
  quantRange: 'Q3–Q8 + UD + IQ',
};

// ---------------------------------------------------------------------------
// Qwen3.5 family — publisher `unsloth`, Apache-2.0. -MTP repos embed the head
// and are all vision-capable (mmproj sibling).
// ---------------------------------------------------------------------------

/** Qwen3.5 0.8B (embedded MTP): ultra-light <4B floor for the weakest machines. */
const QWEN35_0_8B_MTP: CatalogModel = {
  id: 'qwen3.5-0.8b-mtp',
  displayName: 'Qwen3.5 0.8B (MTP)',
  hfRepo: 'unsloth/Qwen3.5-0.8B-MTP-GGUF',
  // MLX runs it plain: no `mlx-community/*-MTP-*` sidecar exists below 4B
  // (MEASURED 2026-09-13: 0.8B/2B sidecars → 401).
  mlxRepo: 'mlx-community/Qwen3.5-0.8B-MLX-8bit',
  // Sub-12B quant policy (see GEMMA4_E2B): Q8_0 default, UD-Q6_K_XL dynamic floor.
  // Reserved entry — bytes:0 / verified:false (repo ships both; not HEAD-verified).
  files: [
    {
      name: 'Qwen3.5-0.8B-Q8_0.gguf',
      bytes: 833_592_736,
      quant: 'Q8_0',
      sha256: 'c54f8b67069c70085b98440de696b44da8250250ac69a961b41133def876e262',
    },
    {
      name: 'Qwen3.5-0.8B-UD-Q6_K_XL.gguf',
      bytes: 790_846_880,
      quant: 'UD-Q6_K_XL',
      sha256: '97e5390ba91cec538a570dde30a8b659bbfaf394284427a3de093495c7982fe1',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 204_987_104,
    quant: 'F16',
    sha256: 'ea8519d0c6240e465a0265d6912f73d750a17ca7d42150281b778b8b59f05798',
  },
  mtpEmbedded: true,
  spec: 'mtp',
  // No EAGLE3/DFlash drafts exist for <4B models — MTP only.
  variants: [{ method: 'mtp', embedded: true }],
  license: 'Apache-2.0',
  minRamGB: 4,
  contextWindow: 32_768,
  input: ['text', 'image'],
  verified: true, // sizes + sha256 HEAD-verified 2026-09-13
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'fast',
  quantRange: 'Q3–Q8 + UD + IQ',
};

/** Qwen3.5 2B (embedded MTP): a genuine <4B fast pick. */
const QWEN35_2B_MTP: CatalogModel = {
  id: 'qwen3.5-2b-mtp',
  displayName: 'Qwen3.5 2B (MTP)',
  hfRepo: 'unsloth/Qwen3.5-2B-MTP-GGUF',
  mlxRepo: 'mlx-community/Qwen3.5-2B-MLX-8bit',
  // Sub-12B quant policy (see GEMMA4_E2B): Q8_0 default, UD-Q6_K_XL dynamic floor.
  // Reserved entry — bytes:0 / verified:false (repo ships both; not HEAD-verified).
  files: [
    {
      name: 'Qwen3.5-2B-Q8_0.gguf',
      bytes: 2_076_675_488,
      quant: 'Q8_0',
      sha256: 'bd1a351aa64e4ff139dc9ff365f923ddadd8915c11bc5e6edadc0132ccf3c84e',
    },
    {
      name: 'Qwen3.5-2B-UD-Q6_K_XL.gguf',
      bytes: 1_921_346_976,
      quant: 'UD-Q6_K_XL',
      sha256: '6928b47807fed7a53de88bc4a82fcaca183277415c27a77261802d92724e0bc4',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 668_227_136,
    quant: 'F16',
    sha256: '6385ece50b2c6898e417170867b5a05fb8a0bb1c205f2e7e4e0698e51c0b65c8',
  },
  mtpEmbedded: true,
  spec: 'mtp',
  variants: [{ method: 'mtp', embedded: true }],
  license: 'Apache-2.0',
  minRamGB: 4,
  contextWindow: 32_768,
  input: ['text', 'image'],
  verified: true, // sizes + sha256 HEAD-verified 2026-09-13
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'fast',
  quantRange: 'Q3–Q8 + UD + IQ',
};

/**
 * Qwen3.5 4B (embedded MTP): the DEFAULT small / worker model — the fast-tier
 * speed pick AND the harness utility/classifier model (title generation, the
 * rung-2 tool-call fixer, classifier escalation). Its Qwen3.5 hybrid attention
 * (~75% Gated DeltaNet linear layers + ~25% full GQA) gives ~4× smaller KV
 * cache and ~4× faster prefill than a dense model of similar size — a big win
 * for `-np` parallel utility workers and prompt prefill. `baseRepo` points at
 * Qwen's canonical (non-gated) `chat_template.jinja` so the launcher routes to
 * the real Qwen tool-call parser via `--jinja --chat-template-file` (see
 * chat-template.ts), the same reason the Gemma-4 family declares one.
 */
const QWEN35_4B_MTP: CatalogModel = {
  id: 'qwen3.5-4b-mtp',
  kapitsaModel: '4b:6bit',
  displayName: 'Qwen3.5 4B (MTP)',
  mlxRepo: 'mlx-community/Qwen3.5-4B-MLX-8bit',
  /* The MTP head is a SIDECAR on MLX: mlx-community's trunk conversions drop
     the `mtp.*` tensors (MEASURED: rapid-mlx refuses MTP on the twin alone),
     and publish them as a ~240 MB repo of their own. bf16 beside an 8-bit
     trunk; rapid-mlx handles the precision difference. */
  mlxDrafts: [
    { method: 'dflash', repo: 'z-lab/Qwen3.5-4B-DFlash' },
    { method: 'mtp', repo: 'mlx-community/Qwen3.5-4B-MTP-bf16' },
  ],
  hfRepo: 'unsloth/Qwen3.5-4B-MTP-GGUF',
  baseRepo: 'Qwen/Qwen3.5-4B',
  // Sub-12B quant policy (see GEMMA4_E2B): Q8_0 (~4.3GB) is the DEFAULT worker
  // quant — no Q4 for the 4B (too much quality uncertainty for the utility/
  // classifier roles). UD-Q6_K_XL (~4.0GB) is the dynamic floor when RAM is snug.
  files: [
    {
      name: 'Qwen3.5-4B-Q8_0.gguf',
      bytes: 4_610_580_800,
      quant: 'Q8_0',
      sha256: '4f40ff26e3b6e23888e520e9c33d9a309d919b940cd1375b421710c6cb6cc8dd',
    },
    {
      name: 'Qwen3.5-4B-UD-Q6_K_XL.gguf',
      bytes: 4_261_908_800,
      quant: 'UD-Q6_K_XL',
      sha256: '28bedf3269ebb40444dab71cf884d85ad639fd57cfc30757a62b7929d4e316de',
    },
  ],
  // Real size (HF content-length for unsloth/Qwen3.5-4B-MTP-GGUF), not the 0
  // placeholder this carried. `bytes: 0` was being ENFORCED as an expectation by
  // the completion check in ./download.ts, so this projector's `.part` could never
  // be promoted — and the DEFAULT model therefore had no vision at all.
  mmproj: { name: 'mmproj-F16.gguf', bytes: 672_423_488, quant: 'F16' },
  mtpEmbedded: true,
  spec: 'mtp',
  // Smallest DFlash target in-family is 4B (late-June draft).
  variants: [
    { method: 'mtp', embedded: true },
    {
      method: 'dflash',
      draftRepo: 'Anbeeld/Qwen3.5-4B-DFlash-GGUF',
      // Q8_0 of the draft: sized on HF 2026-09-12; fetched beside the model.
      draftModel: { name: 'qwen35-4b-dflash-Q8_0.gguf', bytes: 685_133_504, quant: 'Q8_0' },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 6,
  contextWindow: 32_768,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'fast',
  quantRange: 'Q3–Q8 + UD + IQ',
};

/** Qwen3.5 9B (embedded MTP): the 16GB-tier speed pick. */
const QWEN35_9B_MTP: CatalogModel = {
  id: 'qwen3.5-9b-mtp',
  kapitsaModel: '9b',
  displayName: 'Qwen3.5 9B (MTP)',
  mlxRepo: 'mlx-community/Qwen3.5-9B-MLX-8bit',
  mlxDrafts: [
    { method: 'dflash', repo: 'z-lab/Qwen3.5-9B-DFlash' },
    { method: 'mtp', repo: 'mlx-community/Qwen3.5-9B-MTP-bf16' },
  ],
  hfRepo: 'unsloth/Qwen3.5-9B-MTP-GGUF',
  // Sub-12B quant policy (see GEMMA4_E2B): Q8_0 default, UD-Q6_K_XL dynamic floor.
  files: [
    {
      name: 'Qwen3.5-9B-Q8_0.gguf',
      bytes: 9_786_061_152,
      quant: 'Q8_0',
      sha256: '107125cda29dc42d62f5ba8ffac8817d21a9d7bd06c1b35860491a00a170ad4e',
    },
    {
      name: 'Qwen3.5-9B-UD-Q6_K_XL.gguf',
      bytes: 8_987_439_456,
      quant: 'UD-Q6_K_XL',
      sha256: 'a6d6c0ace780ea91d59a3ef5050a96b6ebbf416d94e6b23c191d1f492a6276f0',
    },
  ],
  /*
   * REAL bytes + hash. This was `bytes: 0` with no sha256 — a placeholder that
   * named a file nobody had checked existed. `bytes: 0` also means "unverified"
   * elsewhere in this catalog, so the download had no size to report and no
   * integrity check to run, and the model came up vision-blind while the app
   * reported it as image-capable. Taken from the repo's paths-info, not guessed.
   */
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 918_165_984,
    quant: 'F16',
    sha256: '5a40d1f771686432172a4981018a0d30d03a5aaf5793a5badd5416573362a232',
  },
  // The MTP head ships INSIDE the weights here (hence the -MTP- repo), so there
  // is no sibling draft file to fetch and `--model-draft` must not be passed.
  mtpEmbedded: true,
  spec: 'mtp',
  variants: [
    { method: 'mtp', embedded: true },
    {
      method: 'dflash',
      draftRepo: 'Anbeeld/Qwen3.5-9B-DFlash-GGUF',
      // Q8_0 of the draft: sized on HF 2026-09-12; fetched beside the model.
      draftModel: { name: 'qwen35-9b-dflash-Q8_0.gguf', bytes: 1_383_767_744, quant: 'Q8_0' },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 12,
  contextWindow: 65_536,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'balanced',
  quantRange: 'Q3–Q8 + UD + IQ',
};

/** Qwen3.5 122B-A10B MoE (embedded MTP): the top-tier local pick. Heavily
 * SHARDED — every quant ≥ UD-IQ3_S splits into 3–5 files (shard-join is a
 * follow-up), so this is a reserved entry (bytes 0, verified false) for now. */
const QWEN35_122B_A10B_MTP: CatalogModel = {
  id: 'qwen3.5-122b-a10b-mtp',
  displayName: 'Qwen3.5 122B-A10B (MTP)',
  hfRepo: 'unsloth/Qwen3.5-122B-A10B-MTP-GGUF',
  // The 69.6 GB twin and its DFlash head are for the 96 GB+ Macs this model is
  // for; the download's disk guard drops them where they cannot fit.
  mlxRepo: 'mlx-community/Qwen3.5-122B-A10B-4bit',
  mlxDrafts: [{ method: 'dflash', repo: 'z-lab/Qwen3.5-122B-A10B-DFlash' }],
  // On the hub every quant ≥ UD-IQ3_S lives in its own FOLDER, and shard 1 is a
  // ~10 MB header (the weights are shards 2..n): the bare root names that were
  // here did not exist. Sizes stay 0 (unknown) until shard-join exists — see
  // the `sharded` guard in the supervisor.
  files: [
    {
      name: 'UD-Q4_K_M/Qwen3.5-122B-A10B-UD-Q4_K_M-00001-of-00003.gguf',
      bytes: 0,
      quant: 'UD-Q4_K_M',
    },
    { name: 'UD-Q6_K/Qwen3.5-122B-A10B-UD-Q6_K-00001-of-00004.gguf', bytes: 0, quant: 'UD-Q6_K' },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 908_724_832,
    quant: 'F16',
    sha256: 'de4405930dc6f288546e274ee41945f651fa3673b2ad9044c25fcffc5bb1c56d',
  },
  mtpEmbedded: true,
  spec: 'mtp',
  variants: [
    { method: 'mtp', embedded: true },
    {
      method: 'dflash',
      draftRepo: 'Anbeeld/Qwen3.5-122B-A10B-DFlash-GGUF',
      draftModel: {
        name: 'Qwen3.5-122B-A10B-DFlash-Q8_0.gguf',
        bytes: 833_339_712,
        quant: 'Q8_0',
      },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 80,
  contextWindow: 65_536,
  input: ['text', 'image'],
  verified: false,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'intelligent',
  sharded: true,
  quantRange: 'UD ladder + MXFP4_MOE + Q8_0 (multi-shard ≥ UD-IQ3_S)',
};

// ---------------------------------------------------------------------------
// Qwen3.6 family — publisher `unsloth`, Apache-2.0, vision via mmproj.
// ---------------------------------------------------------------------------

const QWEN36_27B_MTP: CatalogModel = {
  id: 'qwen3.6-27b-mtp',
  displayName: 'Qwen3.6 27B (MTP)',
  // The plain 4-bit (16.05 GB), not OptiQ (19.98 GB with its bundled mtp/vision):
  // it is what rapid-mlx and dflash-mlx pair their drafters with, and on a 24 GB
  // Mac the 4 GB it leaves is the KV window. OptiQ stays its own entry.
  mlxRepo: 'mlx-community/Qwen3.6-27B-4bit',
  mlxDrafts: [
    { method: 'dflash', repo: 'z-lab/Qwen3.6-27B-DFlash' },
    { method: 'mtp', repo: 'mlx-community/Qwen3.6-27B-MTP-4bit' },
  ],
  hfRepo: 'unsloth/Qwen3.6-27B-MTP-GGUF',
  files: [
    {
      name: 'Qwen3.6-27B-Q4_K_M.gguf',
      bytes: 17_106_773_120,
      quant: 'Q4_K_M',
      sha256: 'a7cbd3ecc0e3f9b333edee61ae66bc87ed713c5d49587a8355814722ed329e0f',
    },
    {
      name: 'Qwen3.6-27B-Q6_K.gguf',
      bytes: 22_884_406_400,
      quant: 'Q6_K',
      sha256: '773f1bf0be0589d056ce05476a8a135b50494a3f2ecc3f8f0c4f2c3594bba02e',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 927_607_360,
    quant: 'F16',
    sha256: 'eacf610d1ee4bd5ed0197a0777dd8f4fceb8eefa27009067c7d496cb68fbde45',
  },
  mtpEmbedded: true,
  spec: 'mtp',
  // The best-tested DFlash target (PR benchmarks it); EAGLE3 is community-only.
  variants: [
    { method: 'mtp', embedded: true },
    { method: 'eagle3', draftRepo: 'gelim/Qwen3.6-27B-PRISM-EAGLE3-GGUF' },
    {
      method: 'dflash',
      draftRepo: 'williamliao/qwen3.6-27B-DFlash-GGUF',
      // Q8_0 of the draft: sized on HF 2026-09-12; fetched beside the model.
      draftModel: { name: 'Qwen3.6-27B-DFlash-Q8_0.gguf', bytes: 1_849_481_536, quant: 'Q8_0' },
    },
    {
      /* satgeze's DSpark head (community, the converter's own example checkpoint):
         measured with llama.cpp at 1.39× on an M3 Max (12.3 → 17.2 tok/s) and
         2.5–2.7× on an RTX Pro 6000. BF16, 3.7 GB — Calibrate decides whether it
         earns its place against the embedded MTP head here. */
      method: 'dspark',
      draftRepo: 'satgeze/Qwen3.6-27B-DSpark',
      draftModel: { name: 'Qwen3.6-27B-DSpark.gguf', bytes: 3_725_787_840, quant: 'BF16' },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 24,
  contextWindow: 65_536,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'intelligent',
  quantRange: 'Q3–Q8 + UD + IQ',
};

/**
 * Qwen3.8 27B — the 24GB-tier intelligence pick, released 2026-08-14.
 *
 * MEASURED from the GGUF's own metadata (`gguf-dump` of UD-Q3_K_XL), because
 * this generation is not shaped like the last one:
 *
 *   general.architecture      = qwen35   (llama.cpp's arch id for the family)
 *   qwen35.block_count        = 65
 *   qwen35.nextn_predict_layers = 1      → the MTP head is EMBEDDED (blk.64.nextn.*)
 *   qwen35.attention.head_count_kv = 4
 *   qwen35.full_attention_interval = 4   ┐ hybrid: full attention every 4th layer,
 *   qwen35.ssm.{state_size,inner_size…}  ┘ SSM state in between
 *   qwen35.context_length     = 262144
 *
 * The hybrid SSM layers matter for sizing: only every fourth block holds a
 * growing KV cache, so the real footprint is well under what `estimateRamGB`'s
 * dense-attention heuristic predicts. The heuristic errs toward "too big",
 * which is the safe direction, so it is left alone rather than special-cased.
 *
 * QUANTS. UD-Q3_K_XL (13.4 GB) is the entry a 24 GB Mac actually wants — with a
 * 64k window it lands ≈18.5 GB of a 19.2 GB budget. UD-Q4_K_XL (17.9 GB) does
 * NOT fit here despite being the family's usual default, which is exactly the
 * case the Model Manager's per-quant fit badge exists to show.
 *
 * CHAT TEMPLATE. The user: "use this chat template", froggeric's Qwen-Fixed set (v22,
 * 2026-08-13, covers 3.5/3.6/3.8). It ships `chat_template.jinja` at the repo
 * root, which is precisely what `baseRepo` fetches — the field is documented as
 * "the repo that carries the authoritative chat_template.jinja", not necessarily
 * the base MODEL repo. It fixes KV-cache invalidation, empty-think poisoning and
 * a tool-argument parse crash; the first of those is the recurring TTFT killer
 * here, so it is not a cosmetic choice.
 */
/** Qwen3.8's `reasoning_effort` on the slider: low, medium, and xhigh only at Max (its
 * template takes low, medium and xhigh; xhigh thought 12k tokens with no call, 2026-11-07). */
const QWEN38_EFFORT = {
  param: 'reasoning_effort',
  levels: { low: 'low', medium: 'medium', high: 'medium', max: 'xhigh' },
} as const;

const QWEN38_27B_MTP: CatalogModel = {
  id: 'qwen3.8-27b-mtp',
  kapitsaModel: '27b',
  /* MEASURED 2026-11-01, 24 GB M5 Pro: 42 / 33 tok/s (code, 4K of prompt) with its MTP head
     and KFlash, against 14 / 11 on llama.cpp UD-Q3; chart 8/8, web 7/7, code 7/7 in the app.
     Its DFlash2 drafter (2.04 GB) does not fit beside a 16K conversation here. */
  kapitsaPack: 'qwen3.8-27b-4bit',
  displayName: 'Qwen3.8 27B (MTP)',
  /* The 4-bit MLX twin is what a 24 GB Mac can hold beside a KV cache; its
     MTP head is the matching 4-bit sidecar, and the DFlash2 head is z-lab's
     own (the user: "https://huggingface.co/z-lab/Qwen3.8-27B-DFlash2"). Whether
     DFlash2 beats MTP on this hybrid architecture is Calibrate's to say. */
  mlxRepo: 'mlx-community/Qwen3.8-27B-4bit',
  mlxDrafts: [
    { method: 'mtp', repo: 'mlx-community/Qwen3.8-27B-MTP-4bit' },
    { method: 'dflash', repo: 'z-lab/Qwen3.8-27B-DFlash2' },
    // mlx-dspark's own registry row for this model (3.7 GB head).
    { method: 'dspark', repo: 'RadixArk/Qwen3.8-27B-DSpark' },
  ],
  hfRepo: 'unsloth/Qwen3.8-27B-GGUF',
  baseRepo: 'froggeric/Qwen-Fixed-Chat-Templates',
  /*
   * THINKING EFFORT: MEDIUM. The user (2026-10-02): "qwen3.8-27b comes with a built
   * in settable thinking effort, it's xhigh by default, set it to medium".
   * Qwen's own template reads `reasoning_effort` (xhigh — the default — medium,
   * low); xhigh writes "Reasoning effort is set to xhigh. Please think
   * carefully…" into the system turn, medium writes nothing and leaves the
   * model at its natural depth. MEASURED the day before (the circle-area
   * student): three thoughts of 20k, 6k and 19k characters, each cut off at the
   * output limit, and no answer. froggeric's v22.5 happens to default to medium,
   * v22 and Qwen's own to xhigh — pinned here so a template refresh cannot move
   * it. Medium also keeps the warm-up prime (rendered with thinking off, so
   * without xhigh's line) byte-identical to the turn.
   */
  chatTemplateKwargs: { reasoning_effort: 'medium' },
  nativeEffort: QWEN38_EFFORT,
  files: [
    {
      name: 'Qwen3.8-27B-UD-Q3_K_XL.gguf',
      bytes: 13_146_393_504,
      quant: 'UD-Q3_K_XL',
      sha256: '8c2a45ff85e7674ca185ec8eb6cdeab0e617ed9d8018caed0b64380eb2a67a5e',
    },
    {
      name: 'Qwen3.8-27B-UD-Q2_K_XL.gguf',
      bytes: 9_828_981_664,
      quant: 'UD-Q2_K_XL',
      sha256: 'fd4730dd8aad070517978752b63d530aeb1740d2283cab9fa24f1e404032ddb0',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 927_607_488,
    quant: 'F16',
    sha256: 'cbb841a9ee0636b2ec172f5bb8df2ea8dfeb01e90fe7c6126581d662a0b4e43e',
  },
  mtpEmbedded: true,
  spec: 'mtp',
  /*
   * THE SPEED HEAD IS REAL AND IT MAKES THIS MODEL SLOWER. Measured on this M5
   * Pro, UD-Q3_K_XL, froggeric v22 template, three prompts each:
   *
   *              64k ctx     16k ctx
   *   MTP on     11.2 tok/s  14.0 tok/s
   *   MTP off    16.4 tok/s  16.8 tok/s
   *              −32%        −17%
   *
   * Speculative decoding only pays when the draft is accepted often enough to
   * cover its cost; on this hybrid attention/SSM architecture it clearly is not.
   * The head is still declared — that is a true statement about the file — and
   * `specDisabled` records that we choose not to launch with it.
   *
   * A NOTE ON A FAILURE I FIRST BLAMED ON MTP AND SHOULD NOT HAVE: this model
   * also returns HTTP 500 "Compute error." on every completion when launched
   * with `--mmproj` at a 64k window. The first failing launch happened to carry
   * both flags, so I wrote it up as an MTP/projector incompatibility. It is
   * neither — it is the MEMORY BUDGET: weights + projector + 64k KV comes to
   * ≈19.7 GB against ≈19.2 GB usable, and llama-server loads anyway and fails at
   * generation. Fixed where it belongs, by feeding the projector's bytes into
   * `chooseContextCap` so the window steps down to 48k and vision survives.
   * The tok/s numbers above were measured without a projector on both sides, so
   * they are unaffected.
   */
  specDisabled: true,
  /*
   * THE DRAFTERS FOR THIS MODEL, 2026-09-12 (research sweep, every repo
   * verified with the hub API):
   *   - DFlash2: z-lab's OWN GGUF (z-lab/Qwen3.8-27B-DFlash2-GGUF, 593k
   *     downloads). llama.cpp has no separate spec-type for DFlash2 — `draft-
   *     dflash` flips into DFlash2 mode when the GGUF carries
   *     `dflash.selector_top_k > 0` (merged 2026-08-27).
   *   - DSpark: only Anbeeld's conversion (2026-09-06) is of the CURRENT
   *     RadixArk v2 head; the magnitudedev / erlidev GGUFs are stale v1 exports
   *     (40 heads, ff 10240) and load nothing useful.
   *   - EAGLE-3: none exists for Qwen3.8 anywhere.
   * The measured head-to-head (SGLang, H200, one stream): MTP 2.2–2.6×, DSpark
   * 2.0–3.2×, DFlash2 2.7–3.4× — and on this Mac, MTP was a LOSS (above). Which
   * of the three pays on Metal is exactly what Calibrate is for.
   */
  variants: [
    { method: 'mtp', embedded: true },
    {
      method: 'dflash',
      draftRepo: 'z-lab/Qwen3.8-27B-DFlash2-GGUF',
      draftModel: { name: 'Qwen3.8-27B-DFlash2-Q8_0.gguf', bytes: 2_056_414_816, quant: 'Q8_0' },
    },
    {
      method: 'dspark',
      draftRepo: 'Anbeeld/Qwen3.8-27B-DSpark-GGUF',
      draftModel: { name: 'Qwen3.8-27B-DSpark-Q8_0.gguf', bytes: 1_984_580_288, quant: 'Q8_0' },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 24,
  /* The model allows 256k. This is what a 24 GB machine can actually hold, and
     `chooseContextCap` steps down from here anyway. */
  contextWindow: 65_536,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'intelligent',
  quantRange: 'Q2–Q8 + UD + IQ',
};

const QWEN36_35B_A3B_MTP: CatalogModel = {
  id: 'qwen3.6-35b-a3b-mtp',
  displayName: 'Qwen3.6 35B-A3B (MTP)',
  mlxRepo: 'mlx-community/Qwen3.6-35B-A3B-4bit',
  mlxDrafts: [
    { method: 'dflash', repo: 'z-lab/Qwen3.6-35B-A3B-DFlash' },
    { method: 'mtp', repo: 'mlx-community/Qwen3.6-35B-A3B-MTP-4bit' },
    // speculators-format head (1.9 GB); mlx-dspark loads that format directly.
    { method: 'dspark', repo: 'RedHatAI/Qwen3.6-35B-A3B-speculator.dspark' },
  ],
  hfRepo: 'unsloth/Qwen3.6-35B-A3B-MTP-GGUF',
  // Repo ships only UD-quants; plain Q4_K_M/Q6_K do not exist. UD-Q4_K_M is the
  // Q4-class pick, UD-Q6_K the Q6-class pick.
  files: [
    {
      name: 'Qwen3.6-35B-A3B-UD-Q4_K_M.gguf',
      bytes: 22_663_387_424,
      quant: 'UD-Q4_K_M',
      sha256: '0b21525e972670ed59e1812e170b27c26355381f0656ecc4e25617ece7dac58b',
    },
    {
      name: 'Qwen3.6-35B-A3B-UD-Q6_K.gguf',
      bytes: 30_011_242_784,
      quant: 'UD-Q6_K',
      sha256: '49935b04ad883c2f3d4da61f65b609d447dad67d0b08453b90abb09a1bb35464',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 899_283_584,
    quant: 'F16',
    sha256: '71f3cbc1f7cc0f30d09d41cfa924c0060827ebc33bf15ace7e86661e856f0160',
  },
  mtpEmbedded: true,
  spec: 'mtp',
  // DFlash on a quantized MoE target can regress on weak GPUs (#25117) — MTP safe.
  variants: [
    { method: 'mtp', embedded: true },
    {
      method: 'dflash',
      draftRepo: 'Anbeeld/Qwen3.6-35B-A3B-DFlash-GGUF',
      // Q8_0 of the draft: sized on HF 2026-09-12; fetched beside the model.
      draftModel: { name: 'qwen36-35b-a3b-dflash-Q8_0.gguf', bytes: 421_060_320, quant: 'Q8_0' },
    },
    {
      /* RedHat's official DSpark speculator (llama.cpp reads the speculators
         format since #26275); no published llama.cpp number for it — measured
         here by Calibrate, never assumed. */
      method: 'dspark',
      draftRepo: 'adriabama06/Qwen3.6-35B-A3B-speculator.dspark-GGUF',
      draftModel: {
        name: 'Qwen3.6-35B-A3B-DSpark-Q8_0.gguf',
        bytes: 1_020_631_456,
        quant: 'Q8_0',
      },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 28,
  contextWindow: 65_536,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'intelligent',
  quantRange: 'UD-Q4_K_M / UD-Q6_K / MXFP4_MOE / Q8_0',
};

/**
 * Qwen3.6 27B plain base with EAGLE-3 (and DFlash) draft-model speculative
 * decoding. The plain base (`unsloth/Qwen3.6-27B-GGUF`) is paired with a
 * community EAGLE-3 draft from a SEPARATE repo, launched as
 * `--spec-type draft-eagle3 --model-draft <draft>`. Encoded to exercise the
 * cross-repo draft-model wiring; MTP (the embedded `qwen3.6-27b-mtp` above) is
 * the simpler default for most users.
 */
const QWEN36_27B_EAGLE3: CatalogModel = {
  id: 'qwen3.6-27b-eagle3',
  displayName: 'Qwen3.6 27B (EAGLE-3)',
  hfRepo: 'unsloth/Qwen3.6-27B-GGUF',
  // The same model as qwen3.6-27b-mtp on the MLX side (EAGLE-3 is a GGUF thing).
  mlxRepo: 'mlx-community/Qwen3.6-27B-4bit',
  mlxDrafts: [
    { method: 'dflash', repo: 'z-lab/Qwen3.6-27B-DFlash' },
    { method: 'mtp', repo: 'mlx-community/Qwen3.6-27B-MTP-4bit' },
  ],
  files: [
    {
      name: 'Qwen3.6-27B-Q4_K_M.gguf',
      bytes: 16_817_244_384,
      quant: 'Q4_K_M',
      sha256: '5ed60d0af4650a854b1755bd392f9aef4872643dc25a254bc68043fa638392a0',
    },
    {
      name: 'Qwen3.6-27B-Q6_K.gguf',
      bytes: 22_523_238_624,
      quant: 'Q6_K',
      sha256: 'ec1805fe87e6519c461c1ed2d179865464a875ed241032ead65a354f979cfe14',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 927_607_360,
    quant: 'F16',
    sha256: 'eacf610d1ee4bd5ed0197a0777dd8f4fceb8eefa27009067c7d496cb68fbde45',
  },
  spec: 'eagle3',
  draftRepo: 'gelim/Qwen3.6-27B-PRISM-EAGLE3-GGUF',
  draftModel: {
    name: 'Qwen3.6-27B-PRISM-EAGLE3_Q4_K_M.gguf',
    bytes: 1_290_881_632,
    quant: 'Q4_K_M',
    sha256: '296550cca35276756a7f8c45787f0a21d53f769ea13cea4ff25e5346d75a512c',
  },
  variants: [
    {
      method: 'eagle3',
      draftRepo: 'gelim/Qwen3.6-27B-PRISM-EAGLE3-GGUF',
      draftModel: {
        name: 'Qwen3.6-27B-PRISM-EAGLE3_Q4_K_M.gguf',
        bytes: 1_290_881_632,
        quant: 'Q4_K_M',
        sha256: '296550cca35276756a7f8c45787f0a21d53f769ea13cea4ff25e5346d75a512c',
      },
    },
    {
      method: 'dflash',
      draftRepo: 'williamliao/qwen3.6-27B-DFlash-GGUF',
      // Q8_0 of the draft: sized on HF 2026-09-12; fetched beside the model.
      draftModel: { name: 'Qwen3.6-27B-DFlash-Q8_0.gguf', bytes: 1_849_481_536, quant: 'Q8_0' },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 24,
  contextWindow: 65_536,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'intelligent',
  quantRange: 'Q3–Q8 + UD + IQ',
};

// ---------------------------------------------------------------------------
// NVIDIA Nemotron — current gen Nemotron-3. NVIDIA Open Model License (NOT
// Apache). Reserved entry (bytes 0, verified false) — the full quant ladder is
// on `unsloth/`, hosted (reliable) even though NVIDIA authored the weights.
// ---------------------------------------------------------------------------

/** Nemotron-3-Nano-30B-A3B MoE (A3B active → fast for its size). Text-only. */
const NEMOTRON3_NANO_30B_A3B: CatalogModel = {
  id: 'nemotron-3-nano-30b-a3b',
  displayName: 'NVIDIA Nemotron-3 Nano 30B-A3B',
  hfRepo: 'unsloth/Nemotron-3-Nano-30B-A3B-GGUF',
  mlxRepo: 'mlx-community/NVIDIA-Nemotron-3-Nano-30B-A3B-4bit',
  // MEASURED 2026-09-13: Q4_K_M is 24.6 GB and Q4_K_S 22.0 GB — neither is a
  // 24 GB-class file. IQ4_XS (18.2 GB) leads; the two originals stay for bigger
  // machines.
  files: [
    {
      name: 'Nemotron-3-Nano-30B-A3B-IQ4_XS.gguf',
      bytes: 18_168_955_680,
      quant: 'IQ4_XS',
      sha256: '0f2cbdc4f578b5a53f521bcb1a5f5297cd54ea72ebf6c8ce80b570cc5645bac1',
    },
    {
      name: 'Nemotron-3-Nano-30B-A3B-UD-Q2_K_XL.gguf',
      bytes: 19_919_660_832,
      quant: 'UD-Q2_K_XL',
      sha256: '401ac37140bf460b4d9502972dc258ce758b2c67d61af979e9a03f1ee6c3d1a3',
    },
    {
      name: 'Nemotron-3-Nano-30B-A3B-Q4_K_S.gguf',
      bytes: 22_019_698_464,
      quant: 'Q4_K_S',
      sha256: '40eb44a5d66ade97d17285aa9f9861a75f48a3bf5c3234bbba3b8f6a8190a076',
    },
    {
      name: 'Nemotron-3-Nano-30B-A3B-Q4_K_M.gguf',
      bytes: 24_574_373_664,
      quant: 'Q4_K_M',
      sha256: '0e7f6e51fdd9039928749d07eed9e846dbfd97681646544c5406bcdd788e5940',
    },
  ],
  // Text-only; no speculative-decoding variant ships for this model.
  license: 'NVIDIA Open Model License',
  minRamGB: 24,
  contextWindow: 65_536,
  input: ['text'],
  verified: true, // sizes + sha256 HEAD-verified 2026-09-13
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'balanced',
  quantRange: 'Q4_K_M / Q4_K_S / IQ4_XS + more',
};

// ---------------------------------------------------------------------------
// MLX (Apple-Silicon) foundation — round-12. `engine:'mlx'` entries are served
// by `mlx_lm.server` (via uv), NOT llama.cpp; the artifact is an
// `mlx-community/*` safetensors repo, not a GGUF. These are gated `darwin+arm64`
// (see `isMlxSupported`) and opt-in behind the "Prefer MLX" engine preference.
// Reserved (bytes 0, verified false): `mlx_lm.server` auto-downloads the repo on
// first launch, so there is no single-file sha/size to HEAD-verify here. MLX has
// no MTP/EAGLE parity and (in the text engine) no vision → text-only, no variants.
// ---------------------------------------------------------------------------

/** Qwen3.5 4B (MLX 4-bit): the MLX fast-tier proof model. */
const MLX_QWEN35_4B: CatalogModel = {
  id: 'mlx-qwen3.5-4b-4bit',
  displayName: 'Qwen3.5 4B (MLX 4-bit)',
  hfRepo: 'mlx-community/Qwen3.5-4B-MLX-4bit',
  files: [{ name: 'Qwen3.5-4B-MLX-4bit', bytes: 0, quant: 'MLX-4bit' }],
  license: 'Apache-2.0',
  minRamGB: 6,
  contextWindow: 32_768,
  input: ['text'],
  verified: false,
  engine: 'mlx',
  publisher: MLX_COMMUNITY,
  tier: 'fast',
  quantRange: 'MLX-4bit / MLX-8bit',
};

/** Qwen3.5 9B (MLX 4-bit): the MLX balanced-tier pick. */
const MLX_QWEN35_9B: CatalogModel = {
  id: 'mlx-qwen3.5-9b-4bit',
  displayName: 'Qwen3.5 9B (MLX 4-bit)',
  hfRepo: 'mlx-community/Qwen3.5-9B-MLX-4bit',
  files: [{ name: 'Qwen3.5-9B-MLX-4bit', bytes: 0, quant: 'MLX-4bit' }],
  license: 'Apache-2.0',
  minRamGB: 12,
  contextWindow: 65_536,
  input: ['text'],
  verified: false,
  engine: 'mlx',
  publisher: MLX_COMMUNITY,
  tier: 'balanced',
  quantRange: 'MLX-4bit / MLX-8bit',
};

/** Qwen3.6 27B (MLX mixed-precision OptiQ 4-bit): the MLX intelligent-tier pick. */
const MLX_QWEN36_27B: CatalogModel = {
  id: 'mlx-qwen3.6-27b-optiq',
  displayName: 'Qwen3.6 27B (MLX OptiQ 4-bit)',
  hfRepo: 'mlx-community/Qwen3.6-27B-OptiQ-4bit',
  files: [{ name: 'Qwen3.6-27B-OptiQ-4bit', bytes: 0, quant: 'OptiQ-4bit' }],
  license: 'Apache-2.0',
  minRamGB: 24,
  contextWindow: 65_536,
  input: ['text'],
  verified: false,
  engine: 'mlx',
  publisher: MLX_COMMUNITY,
  tier: 'intelligent',
  quantRange: 'OptiQ-4bit (KL-sensitivity mixed precision)',
};

/**
 * Ling 3.0 Tiny — a 7.9B MoE with ~0.8B active (128 experts, 8 used).
 *
 * Read straight out of the GGUF header rather than trusted from a card:
 * `general.architecture = bailingmoe3`, 128 experts x 1.0B, 8 used, 24 blocks,
 * 131072 context. That architecture is why the pinned llama.cpp had to move —
 * b9934 knows `bailingmoe` and `bailingmoe2` only, so every Ling 3.0 build
 * would have failed to load with an unknown-architecture error.
 *
 * WHY IT IS WORTH A SLOT. The active-parameter count is what decides speed, and
 * 0.8B active puts it in Qwen3.5-2B territory for tokens/sec while carrying
 * 7.9B of total weights' worth of knowledge. That trade is the whole argument
 * for small MoEs, and this is the current one.
 *
 * QUANTS from bloomer010 rather than unsloth, who have not published this repo
 * — The user checked: "no direct from unsloth but this seems to have everything
 * ... dynamic 2.0 still". The UD- builds there are Unsloth Dynamic 2.0.
 */
const LING3_TINY: CatalogModel = {
  id: 'ling-3.0-tiny',
  displayName: 'Ling 3.0 Tiny',
  hfRepo: 'bloomer010/Ling-3.0-tiny-GGUF',
  // The only engine-backed MLX build: rapid-mlx vendors the `bailing_hybrid`
  // arch; PyPI mlx-lm 0.31.3 (mlx-lm / oMLX / dflash / dspark) does not know
  // it until 0.32 — those calibration rows say so rather than run.
  mlxRepo: 'rapid-mlx/Ling-3.0-tiny-MLX-4bit',
  baseRepo: 'inclusionAI/Ling-3.0-tiny',
  files: [
    {
      name: 'Ling-3.0-tiny-UD-Q6_K_XL.gguf',
      bytes: 7_274_546_528,
      quant: 'UD-Q6_K_XL',
      sha256: 'a31376fc9c56309046cff6c43888adf180c5c40fa48228ef644937ee9bd5d64b',
    },
    {
      name: 'Ling-3.0-tiny-UD-Q4_K_XL.gguf',
      bytes: 5_340_611_552,
      quant: 'UD-Q4_K_XL',
      sha256: '7faee4091379ce1c644e09dd88848a8f0bc3348a216d2ee1c90a5388de6a5b13',
    },
  ],
  license: 'MIT',
  // An MoE's resident cost is its TOTAL weights, not its active ones — the
  // router can reach any expert on any token, so all 128 have to be in memory.
  minRamGB: 12,
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'bloomer010', reliable: false },
  tier: 'fast',
  quantRange: 'Q1–Q8 + UD + IQ',
};

/**
 * K2 Horizon 0.9B (IFM) — the first catalog model that cannot run on the
 * shipped engine.
 *
 * Everything about this entry is read from the artefacts rather than the
 * announcement. The GGUF header says `general.architecture = k2-horizon`, 28
 * blocks, 1536 embedding, 32 heads over 8 KV heads, 131072 context with YaRN at
 * factor 16 — and the pinned b10603 libllama has no `k2-horizon` in it at all,
 * so this loads only on the variant built from IFM's fork
 * (llamacpp-variants.ts). That is the whole reason `architecture` exists.
 *
 * BF16 IS THE ONLY QUANT, and that is not an oversight to fix later: IFM
 * publishes exactly one file per size, in the original precision. So this is
 * 2.16GB for a 0.9B model where a Q8 would be under 1GB, and the 7B/32B/36B
 * members are 14/64/72GB — which is why only this one is here. `quantRange`
 * says so rather than implying a choice the repo does not offer.
 *
 * `baseRepo` carries the authoritative `chat_template.jinja`: the fork added its
 * own copy of the template, and pointing at the model's own is what keeps tool
 * calling honest when the two drift.
 */
export const K2_HORIZON_0_9B: CatalogModel = {
  id: 'k2-horizon-0.9b',
  displayName: 'K2 Horizon 0.9B',
  hfRepo: 'IFM/K2-Horizon-0.9B-GGUF',
  /*
   * NO `baseRepo`, DELIBERATELY — the one case where the base repo's template is
   * the wrong one to use. IFM's `chat_template.jinja` is 51KB of full-fat Jinja
   * written for transformers and vLLM, and llama.cpp's minja cannot parse it:
   * "Parser Error: Expected %} (Got true)", which makes llama-server refuse to
   * start at all. The GGUF ships a llama.cpp-compatible template of its own (the
   * fork added `models/templates/k2-horizon.jinja` alongside the conversion
   * code), so the embedded one is both correct and the only one that works.
   *
   * The launcher would now catch this anyway — it asks the engine whether a
   * template is parseable before passing it — but declaring a base repo whose
   * template is known to be unusable would be stating something false.
   */
  architecture: 'k2-horizon',
  files: [
    {
      name: 'K2-Horizon-1B-BF16.gguf',
      bytes: 2_159_424_896,
      quant: 'BF16',
      sha256: '371010db1807bb07b62e738422ee0de26c1e15a347f31108ed2c6e219095a8b8',
    },
  ],
  license: 'Apache-2.0',
  // BF16 weights (2.16GB) plus a KV cache the context-cap sizes to the machine.
  minRamGB: 8,
  contextWindow: 131_072,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'IFM', reliable: true },
  tier: 'fast',
  quantRange: 'BF16 only (no quants published)',
};

/**
 * MiniCPM5 2B — the user's first queued small model.
 *
 * TEXT ONLY. The repo publishes three GGUFs and no mmproj, so there is no
 * vision tower to load: this model cannot be given a screenshot, which is why
 * it is not in the computer-use matrix. It is here to be measured on the work
 * that does not need eyes.
 */
const MINICPM5_2B: CatalogModel = {
  id: 'minicpm5-2b',
  displayName: 'MiniCPM5 2B',
  mlxRepo: 'mlx-community/MiniCPM5-2B-8bit',
  mlxDrafts: [{ method: 'dspark', repo: 'openbmb/MiniCPM5-2B-DSpark' }],
  hfRepo: 'openbmb/MiniCPM5-2B-GGUF',
  files: [
    {
      name: 'MiniCPM5-2B-Q8_0.gguf',
      bytes: 2_679_710_688,
      quant: 'Q8_0',
      sha256: 'c5415f8989bf88a8288f1b55a3cc371af53c07b0faa220a63bd7a990cfaba078',
    },
  ],
  /* openbmb's OWN DSpark head as a GGUF (2026-09-09); their card launches it
     with `--spec-type draft-dspark --spec-draft-n-max 7`, and a community
     measurement on a 3090 is 1.66×. DSpark is CUDA-first upstream — the user:
     "dspark is a cuda first … but improvement over dflash" — so on Metal it
     is measured, not presumed. */
  spec: 'dspark',
  variants: [
    {
      method: 'dspark',
      draftRepo: 'openbmb/MiniCPM5-2B-DSpark-GGUF',
      draftModel: { name: 'MiniCPM5-2.6B-DSpark.gguf', bytes: 652_730_240, quant: 'BF16' },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 6,
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'openbmb', reliable: true },
  tier: 'fast',
  quantRange: 'Q4_K_M–F16',
};

/**
 * Nanbeige 4.2 3B — the user's second queued small model.
 *
 * Also text only, and from bartowski rather than the model's own org: Nanbeige
 * publish no GGUF themselves. Q8_0 for the same reason as MiniCPM's — at this
 * size the whole file fits several times over, so there is no reason to measure
 * a quantisation artefact and call it the model.
 */
const NANBEIGE42_3B: CatalogModel = {
  id: 'nanbeige4.2-3b',
  displayName: 'Nanbeige 4.2 3B',
  hfRepo: 'bartowski/Nanbeige_Nanbeige4.2-3B-GGUF',
  baseRepo: 'Nanbeige/Nanbeige4.2-3B',
  // Loads on mlx-dspark (its own nanbeige_lm) and mlx-lm main; the PyPI mlx-lm
  // behind mlx-lm/oMLX does not know the arch yet — those rows report so.
  mlxRepo: 'mlx-community/Nanbeige4.2-3B-OptiQ-4bit',
  mlxDrafts: [{ method: 'dspark', repo: 'Nanbeige/Nanbeige4.2-3B-DSpark' }],
  files: [
    /* 6-BIT BY DEFAULT (the user, 2026-11-29: "yes 6 bit default"), made here from
       the Q8 — an exception to the 4B-and-under Q8 floor the user made by name.
       MEASURED 2026-10-23 (tools/speed-bench, b11756): 44.8 tok/s plain against
       35.7 at Q8, 65.1 with DSpark, the same top token as Q8 92.9% of the time
       (mean KL 0.015). bartowski's own Q6_K is an imatrix build, not this one. */
    {
      name: 'Nanbeige_Nanbeige4.2-3B-Q6_K.gguf',
      bytes: 3_424_947_360,
      quant: 'Q6_K',
      // Its engine is the b11756 variant (below); the pinned b10603 makes the same bytes.
      madeFrom: {
        quant: 'Q8_0',
        made: {
          by: 'upstream-b11756',
          sha256: '3de9b992ccb8e2010f9a10b6b46ebe822d9d1ae091cf2a9e8d692b2cb6c6a51e',
        },
      },
    },
    {
      // bartowski keeps the org prefix in the file name; the bare name 404s.
      name: 'Nanbeige_Nanbeige4.2-3B-Q8_0.gguf',
      previousNames: ['Nanbeige4.2-3B-Q8_0.gguf'],
      bytes: 4_434_787_488,
      quant: 'Q8_0',
      sha256: '837ba713ef3a3b5c9aee82e5dcba07600ea7db36ae392419f982b3bfaec04ef2',
    },
  ],
  variants: [
    {
      method: 'dspark',
      draftRepo: 'Anbeeld/Nanbeige4.2-3B-DSpark-GGUF',
      draftModel: {
        name: 'Nanbeige4.2-3B-DSpark-Q8_0.gguf',
        bytes: 905_017_600,
        quant: 'Q8_0',
        sha256: '65a11de7f6d63dd0b8cf00d0386997b0dfae5a93be6e5e82c58ea7434ea2aedd',
      },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 8,
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  /* Its DSpark head is the default once it is on disk — and it needs the newer
     llama.cpp: on the pin (b10603) the first request aborts ("layer input
     tensor is null", Nanbeige's graph there does not hand DSpark the layers it
     reads). MEASURED 2026-10-23, M5 Pro, Q8_0, three prompts
     (tools/speed-bench): 35.7 tok/s plain on either build, 57.1 with DSpark
     on b11756 (27% of drafted tokens taken). */
  spec: 'dspark',
  engineVariant: 'upstream-b11756',
  publisher: { handle: 'bartowski', reliable: true },
  tier: 'fast',
  quantRange: 'IQ2_M–Q8_0',
};

/**
 * Spark-X2.6 4B (SparkLLM / XHToken, 2026-10-19). Its own architecture
 * (`spark2_5`): 36 layers, three of every four attending only to the last 512
 * tokens, so the KV held per token of context is a quarter of a dense 4B's.
 * Self-reported agent scores well above Qwen3.5-4B (BFCL-V4 71.8, MCP-Atlas
 * 62.4, SWE Verified 62.8); first measured here on the Wordle play and clone
 * tasks. The pinned engine predates `spark2_5` (upstream b10828), so it runs on
 * the upstream-b11756 variant. Tool calls are GLM-style XML
 * (`<tool_call>name<arg_key>…</arg_key><arg_value>…</arg_value></tool_call>`);
 * the GGUF carries its own template. Apache-2.0.
 */
const SPARK_X26_4B: CatalogModel = {
  id: 'spark-x2.6-4b',
  displayName: 'Spark-X2.6 4B',
  hfRepo: 'XHToken/Spark-X2.6-4B-GGUF',
  architecture: 'spark2_5',
  files: [
    /* 6-BIT BY DEFAULT (the user, 2026-11-29: "yes 6 bit default"). The publisher
       ships Q4_K_M, Q8_0 and BF16, so it is made here from the Q8. MEASURED
       2026-10-23 (tools/speed-bench, b11756): 64.5 tok/s against 53.2 at Q8, the
       same top token as Q8 94.5% of the time (mean KL 0.008); Q4_K_M was 83.8%. */
    {
      name: 'Spark-X2.6-4B-Q6_K.gguf',
      bytes: 3_379_172_864,
      quant: 'Q6_K',
      madeFrom: {
        quant: 'Q8_0',
        made: {
          by: 'upstream-b11756',
          sha256: '1b534c609c16f5c18f72c5078bf6839b9d56a70d4aada92d96eefd812cdffb94',
        },
      },
    },
    {
      name: 'Spark-X2.6-4B-Q8_0.gguf',
      bytes: 4_375_021_824,
      quant: 'Q8_0',
      sha256: '145c2aa606820663f26ad530b8fc141ed885e2e9ca29f9be7c3bfe8931d58b81',
    },
  ],
  license: 'Apache-2.0',
  // Smaller than Qwen3.5-4B on disk (4.38 vs 4.61 GB at Q8, no projector) and
  // its KV is cheaper (27 of 36 layers keep only the last 512 tokens): the
  // same 6GB floor.
  minRamGB: 6,
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'XHToken', reliable: false },
  tier: 'fast',
  quantRange: 'Q4_K_M–Q8_0',
};

/**
 * LFM3-1.7B (Liquid AI, 2026-10-27): a tri-hybrid (13 gated short convolutions, 5
 * sliding-window and 6 global attention layers), post-trained for agent harnesses
 * (its card names Pi) with a 256K window and deferred tools. Runs on llama.cpp
 * b11960+. The card asks for temperature 0.1, top_k 50, repetition penalty 1.1 for
 * tool use. LFM Open License v1.0.
 *
 * MEASURED here (2026-10-31, M5 24 GB, tools/speed-bench/long-context.mjs, 131K
 * window): Q4_K_M 170 / 132 / 87 tok/s at 1K / 30K / 100K of prompt, prefill
 * 1,650–3,450 t/s, under 2 GB; Q8_0 120 / 100 / 70.
 */
const LFM3_1_7B: CatalogModel = {
  id: 'lfm3-1.7b',
  displayName: 'LFM3 1.7B',
  hfRepo: 'LiquidAI/LFM3-1.7B-GGUF',
  baseRepo: 'LiquidAI/LFM3-1.7B',
  architecture: 'lfm3',
  engineVariant: 'upstream-b11960',
  files: [
    // Under 4B, Q8: the user, 2026-11-01. There is little in a model this size to lose.
    {
      name: 'LFM3-1.7B-Q8_0.gguf',
      bytes: 1_846_238_496,
      quant: 'Q8_0',
      sha256: '8f6b24182258205e9e01e21f1f24a1f208c1e8115578825d202ce39976af20b6',
    },
    {
      name: 'LFM3-1.7B-Q4_K_M.gguf',
      bytes: 1_099_627_808,
      quant: 'Q4_K_M',
      sha256: '3793e1e6e2266919d6e015287221b41100175a98eddaba92e111aed3b05c93c4',
    },
  ],
  license: 'LFM Open License v1.0',
  minRamGB: 4,
  contextWindow: 65_536,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'LiquidAI', reliable: true },
  tier: 'fast',
  quantRange: 'Q4_K_M',
};

/** LFM3-Omni-2B: LFM3-1.7B with vision and audio towers (mmproj), 128K window. */
const LFM3_OMNI_2B: CatalogModel = {
  id: 'lfm3-omni-2b',
  displayName: 'LFM3 Omni 2B',
  hfRepo: 'LiquidAI/LFM3-Omni-2B-GGUF',
  baseRepo: 'LiquidAI/LFM3-Omni-2B',
  architecture: 'lfm3',
  engineVariant: 'upstream-b11960',
  files: [
    {
      name: 'LFM3-Omni-2B-Q8_0.gguf',
      bytes: 1_846_240_768,
      quant: 'Q8_0',
      sha256: '59118f661eaacb93d204723d76355b53347f0940b508c11412f6290fd49158d4',
    },
    {
      name: 'LFM3-Omni-2B-Q4_K_M.gguf',
      bytes: 1_099_630_080,
      quant: 'Q4_K_M',
      sha256: '9f8d30e9d4fd7a9349d586e077988229b3ca0a0e4ad730897563d1eccc9893e2',
    },
  ],
  mmproj: {
    name: 'mmproj-LFM3-Omni-2B-Q8_0.gguf',
    bytes: 506_842_528,
    quant: 'Q8_0',
    sha256: '8a25f9d1931244429de404fccacfb7fb933970a36aa5688d2f5069f29c6b27b1',
  },
  license: 'LFM Open License v1.0',
  minRamGB: 4,
  contextWindow: 65_536,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'LiquidAI', reliable: true },
  tier: 'fast',
  quantRange: 'Q4_K_M',
};

/**
 * Spark-X2.6 1.7B (XHToken): the current fast default's edge sibling. Thinking
 * levels none/low/high. Its "Q4_K_M" is 1.77 GB against 1.82 for Q8_0. On b11756, as
 * the 4B, where it runs in the app. MEASURED 2026-10-31: a bare `--jinja` server with
 * tools answers HTTP 400 "Unable to generate parser for this template" on b11960 and
 * on b11756 alike, so that error is not the engine's version.
 */
const SPARK_X26_1_7B: CatalogModel = {
  id: 'spark-x2.6-1.7b',
  displayName: 'Spark-X2.6 1.7B',
  hfRepo: 'XHToken/Spark-X2.6-1.7B-GGUF',
  architecture: 'spark2_5',
  engineVariant: 'upstream-b11756',
  files: [
    // Under 4B, Q8: the user, 2026-11-01. There is little in a model this size to lose.
    {
      name: 'Spark-X2.6-1.7B-Q8_0.gguf',
      bytes: 1_820_113_440,
      quant: 'Q8_0',
      sha256: '8d96279c95ae2be111576f3f599880598be0922efee15069b4d7e4dd96ef6ed4',
    },
    {
      name: 'Spark-X2.6-1.7B-Q4_K_M.gguf',
      bytes: 1_768_720_512,
      quant: 'Q4_K_M',
      sha256: '7abd9859c10924be3c583945456fa9b25d0569484876105a7b7376f7938fffb7',
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 4,
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'XHToken', reliable: false },
  tier: 'fast',
  quantRange: 'Q4_K_M–Q8_0',
};

/**
 * NVIDIA Nemotron-Labs Dory 1.0 4B (2026-10-16): a looped model — the GGUF says
 * 16 input, 40 looped and 16 output layers, the looped block run
 * `dory.num_loops` = 4 times, a KV cache per loop; sliding-window attention
 * (1024) mixed with global; 256K trained context. Card: SWE-bench Verified 59.5
 * at 2 loops (Qwen3.5-4B 54.7). Runs on NVIDIA's own llama.cpp (the `dory`
 * variant, built here from source). Only a Q5_K_M is published. NVIDIA Open
 * Model License.
 *
 * MEASURED here (2026-10-24, M5 24 GB, speed-matrix): 25 tok/s at 4 loops (12
 * paced at half duty), 42 at 2, 62 at 1 — `--override-kv dory.num_loops=int:N`.
 * Against 4 loops, 2 loops cost KL 0.022 (91% same top token), 1 loop 0.109
 * (81%). n-gram drafting adds nothing.
 */
const DORY10_4B: CatalogModel = {
  id: 'dory1.0-4b',
  displayName: 'Nemotron Dory 1.0 4B',
  hfRepo: 'nvidia/NVIDIA-Nemotron-Labs-Dory1.0-4B-GGUF',
  architecture: 'dory',
  engineVariant: 'dory',
  files: [
    {
      name: 'NVIDIA-Nemotron-Labs-Dory1.0-4B-Q5_K_M.gguf',
      bytes: 3_673_288_864,
      quant: 'Q5_K_M',
      sha256: '96080be49ffd67b916018b7bdef8c484762576fb52780e10ab98ac4978a660e0',
    },
  ],
  license: 'NVIDIA Open Model License',
  minRamGB: 6,
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'nvidia', reliable: true },
  tier: 'fast',
  quantRange: 'Q5_K_M',
};

/**
 * KRAFTON Raon-1 nano (2026-11): a dense 3.1B (1.5B effective; a 1.5B per-layer embedding
 * table) — 18 Raon Delta Attention layers with a fixed state and 6 gated-MLA layers that keep
 * a KV cache (~7 KiB a token), NoPE, Raon-mHC, a 55M MTP layer; 262K context; thinking on by
 * default; tool calls in Qwen-style XML. Korean and English. Runs on KRAFTON's llama.cpp (the
 * `raon` variant, built here from source). Q8_0 under the quant floor for small models.
 * Apache-2.0. The card's sampling: 0.1 / presence 1.5 for chat, 1.0 / 0 for agentic work.
 */
const RAON_1_NANO: CatalogModel = {
  id: 'raon-1-nano',
  displayName: 'Raon-1 nano',
  hfRepo: 'KRAFTON/Raon-1-nano-gguf',
  baseRepo: 'KRAFTON/Raon-1-nano',
  architecture: 'raon1nano',
  engineVariant: 'raon',
  files: [
    {
      name: 'raon-1-nano-Q8_0.gguf',
      bytes: 3_391_016_320,
      quant: 'Q8_0',
      sha256: '5b4d73eaace1a96f872af4b7e7650bdc8a13389f7ac3da9eeebe06e146d22421',
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 6,
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'KRAFTON', reliable: true },
  tier: 'fast',
  quantRange: 'Q8_0',
};

/**
 * NVIDIA Nemotron-3.5 Bolt E4B (2026-10-23): Gemma-4-E4B post-trained by NVIDIA
 * for multi-turn tool use and instruction following — `gemma4`, 42 layers, 7.5B
 * stored and ~4B active per token (per-layer embeddings), sliding window 512 on
 * five layers of six, 18 layers sharing KV, 64K context, a thinking budget.
 * NVIDIA ships one GGUF, Q4_K_M, and a DFlash drafter for it; the card asks for
 * llama.cpp b11459+, so it runs on the upstream-b11756 variant. The BF16
 * release sees images, but the GGUF repo carries no projector, so here it is
 * text only. NVIDIA Open Model License.
 */
const BOLT_E4B: CatalogModel = {
  id: 'nemotron-3.5-bolt-e4b',
  displayName: 'Nemotron-3.5 Bolt E4B',
  hfRepo: 'nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-4GB',
  baseRepo: 'nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-BF16',
  architecture: 'gemma4',
  engineVariant: 'upstream-b11756',
  files: [
    {
      name: 'Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf',
      bytes: 6_180_446_208,
      quant: 'Q4_K_M',
      sha256: 'c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612',
    },
  ],
  variants: [
    {
      method: 'dflash',
      draftRepo: 'nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-4GB-DFlash',
      draftModel: {
        name: 'Nemotron-3.5-Bolt-E4B-DFlash-BF16.gguf',
        bytes: 736_812_096,
        quant: 'BF16',
        sha256: '8103aa42fd31fb661c3fbe8701d04d698ea2c5d09351dc3e8c9da639958de989',
      },
    },
  ],
  license: 'NVIDIA Open Model License',
  minRamGB: 10,
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'nvidia', reliable: true },
  tier: 'fast',
  quantRange: 'Q4_K_M',
};

// ---------------------------------------------------------------------------
// OmniSVG — a tool's model, not a chat model (`purpose: 'svg'`).
// ---------------------------------------------------------------------------

/**
 * OmniSVG 1.1 4B — text/image → SVG. Qwen2.5-VL-3B with its vocabulary grown to
 * 197,000 entries: everything it generates is an SVG token (command,
 * coordinate on a 200×200 grid, arc parameter, 12-bit colour), decoded by
 * `@bobble/gen-service`'s `decodeOmniSvg`, which is checked byte-for-byte
 * against the authors' own decoder.
 *
 * Converted here from the authors' PyTorch checkpoint (state dict → HF layout →
 * llama.cpp `convert_hf_to_gguf.py` at the app's pinned release → Q8_0), with
 * the GGUF's eos set to their end-of-SVG token (196999) rather than the chat
 * template's <|im_end|>, so the server stops where the model does. The 45k
 * SVG ids ride along as `[PADn]` tokens — llama.cpp pads a vocab gap that way —
 * and the server hands back ids with `return_tokens`. MEASURED on this M5 Pro:
 * 5s load, 58-66 tok/s, a heart in 23 tokens. bf16 was needed for the
 * PyTorch reference (fp16 on Metal returned a black square); Q8 matches it.
 *
 * Text-only conversions of the 8B exist on the Hub; this 4B build with its
 * vision tower (mmproj) for image-to-SVG is ours. Apache-2.0 upstream.
 */
export const OMNISVG_1_1_4B: CatalogModel = {
  id: 'omnisvg-1.1-4b',
  displayName: 'OmniSVG 1.1 4B',
  hfRepo: 'Lavanuke/OmniSVG1.1_4B-GGUF',
  baseRepo: 'OmniSVG/OmniSVG1.1_4B',
  files: [
    {
      name: 'OmniSVG1.1_4B-Q8_0.gguf',
      bytes: 3_813_241_984,
      quant: 'Q8_0',
      sha256: 'bf9ff5a186c86d0654f28c8da101cf167b4d3776bf8277e2ad433d9a9f192fd6',
    },
  ],
  mmproj: {
    name: 'mmproj-OmniSVG1.1_4B-F16.gguf',
    bytes: 1_338_428_000,
    quant: 'F16',
    sha256: 'fcb8d6a6b850d389c4906538214adf617735827c65096f56005e7f0856fdff25',
  },
  license: 'Apache-2.0',
  minRamGB: 8,
  contextWindow: 4_096,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  // The GGUF lives on the user's account (our conversion); the upstream is
  // `baseRepo`. A personal account is not on the reliable-publisher list, and
  // that is the truthful value: this quant is ours, not OmniSVG's.
  publisher: { handle: 'Lavanuke', reliable: false },
  tier: 'fast',
  purpose: 'svg',
  quantRange: 'Q8_0',
};

/**
 * Orqo Hype v1 (cristianoaredes, 2026-07) — a tool's model, not a chat model
 * (`purpose: 'motion'`). A Qwen2.5-Coder-7B-Instruct LoRA trained only to write
 * HyperFrames compositions: design.json → storyboard.json → one scene's HTML and
 * GSAP timeline per call, from Portuguese stage prompts (its dataset,
 * cristianoaredes/hyperframes-composer-data). The motion composer runs it one
 * server per job (electron/gen/motion-compose.ts, gen-tools motion/compose.ts).
 * MEASURED 2026-10-25 on this Mac: 52–58 tok/s; the bare brief gives no
 * composition, its staged prompts do. Apache-2.0 (the base model's own terms).
 */
export const ORQO_HYPE_V1: CatalogModel = {
  id: 'orqo-hype-v1',
  displayName: 'Orqo Hype v1',
  hfRepo: 'cristianoaredes/orqo-hype-v1',
  baseRepo: 'Qwen/Qwen2.5-Coder-7B-Instruct',
  files: [
    {
      name: 'gguf/sft-v9b-mix-Q4_K_M.gguf',
      bytes: 4_683_073_472,
      quant: 'Q4_K_M',
      sha256: 'f28ee9e91cfbf81aeaff3386f4a02d4ff3295e851f09bec6346d3d0e3e8504fa',
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 12,
  contextWindow: 16_384,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'cristianoaredes', reliable: false },
  tier: 'fast',
  purpose: 'motion',
  quantRange: 'Q4_K_M',
};

/**
 * SenseNova-6.8-Code2Video (SenseNova), unsloth's lowest quant, IQ2_XXS: a model for
 * writing video code, here to be compared with Orqo. Not a default. MEASURED
 * 2026-10-31: 20 / 15 tok/s at 1K / 30K of prompt, prefill about 270 t/s.
 */
export const SENSENOVA_CODE2VIDEO: CatalogModel = {
  id: 'sensenova-code2video',
  displayName: 'SenseNova Code2Video',
  hfRepo: 'sensenova/SenseNova-6.8-Code2Video-GGUF',
  architecture: 'qwen35',
  engineVariant: 'upstream-b11960',
  files: [
    {
      name: 'sensenova_SenseNova-6.8-Code2Video-IQ2_XXS.gguf',
      quant: 'IQ2_XXS',
      bytes: 8_642_284_768,
      sha256: 'd61536c8fb25ab3926a226c19168746834ebe4eec956a680e83e7e6d6a68a4c2',
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 16,
  contextWindow: 65_536,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'sensenova', reliable: false },
  tier: 'fast',
  quantRange: 'IQ2_XXS',
};

/**
 * d1-2B (Liquid AI): a decision model, one forward pass and no tokens generated,
 * never a model to talk to (`purpose: 'decision'`). It answers the reviewer's
 * question about a command (harness permissions/d1-gate.ts) on its own server, so
 * the chat's saved prefix is left alone. MEASURED 2026-10-31: 92 ms median; a
 * held-out 11 of 12 dangerous commands caught, 0 of 12 harmless flagged.
 */
export const D1_2B: CatalogModel = {
  id: 'd1-2b',
  displayName: 'd1-2B',
  hfRepo: 'LiquidAI/d1-2B-GGUF',
  baseRepo: 'LiquidAI/d1-2B',
  architecture: 'lfm3-d1',
  engineVariant: 'upstream-b11960',
  files: [
    {
      name: 'd1-2B-Q8_0.gguf',
      quant: 'Q8_0',
      bytes: 1_846_240_576,
      sha256: '073313d92b53b0ac8193db6e906cb3c78a98183d244b15b7b8f5426115c6738c',
    },
  ],
  license: 'LFM Open License v1.0',
  minRamGB: 8,
  contextWindow: 4096,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'LiquidAI', reliable: true },
  tier: 'fast',
  purpose: 'decision',
  quantRange: 'Q8_0',
};

/**
 * MedGemma 1.5 4B (Google, on Gemma 3): the health route's model, never a model to
 * talk to (`purpose: 'health'`). A health question is looked up first and this
 * answers from the sources (electron/gen/health-answer.ts, gen-tools health/).
 * MEASURED 2026-10-31, at Q4_K_M: 77 to 79 tok/s. Alone it repeats a system note
 * back and gave 600 mg as a single ibuprofen dose, which is why it never answers
 * from memory without saying so. HAI-DEF terms: the app says it is not medical advice.
 */
export const MEDGEMMA_1_5_4B: CatalogModel = {
  id: 'medgemma-1.5-4b',
  displayName: 'MedGemma 1.5 4B',
  hfRepo: 'unsloth/medgemma-1.5-4b-it-GGUF',
  baseRepo: 'google/medgemma-1.5-4b-it',
  architecture: 'gemma3',
  files: [
    // Not below Q6 at this size (the user, 2026-10-31); Q4 keeps less of what it knows.
    {
      name: 'medgemma-1.5-4b-it-Q6_K.gguf',
      quant: 'Q6_K',
      bytes: 3_190_741_056,
      sha256: '0dd2ca26bf238712c3d6808951e7b4c26b32f1f7c3cb37389a90c4e16f5f7dc5',
    },
    {
      name: 'medgemma-1.5-4b-it-Q8_0.gguf',
      quant: 'Q8_0',
      bytes: 4_130_403_136,
      sha256: '10c7b9a0d8027c0c151e2050156376f5ed9d4b437494eae81d9cdb81e9b50219',
    },
  ],
  license: 'HAI-DEF',
  minRamGB: 8,
  contextWindow: 16_384,
  input: ['text'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'unsloth', reliable: true },
  tier: 'fast',
  purpose: 'health',
  quantRange: 'Q6_K-Q8_0',
};

/**
 * Ternary Bonsai 2 27B (Prism ML) — Qwen3.8 27B in ternary weights, 7.2 GB.
 *
 * MEASURED 2026-10-16/17 on a 24 GB M5 Pro, against the Qwen3.8 27B UD-Q3_K_XL
 * this app runs today (13.1 GB):
 *   - tg128 25 tok/s against Q3's 16; with the DFlash2 drafter, 36 on code;
 *   - a strict 30-call tool test: 26 right, 4 explored first, 0 wrong, 0
 *     malformed (Q3: 25 / 4 / 1 / 0);
 *   - a six-task multi-turn agent run: 6/6 at 10–17 s a task (Q3: 6/6, 19–27 s).
 * The 6 GB it saves is the point on a 24 GB Mac: room for a real window and a
 * drafter beside the weights, where Q3 plus a drafter swaps.
 *
 * ITS OWN ENGINE. PQ2_0 / PTQ1_0 are Prism ML's private tensor types, and every
 * file in the repo, F16 included, carries the `prism.hadamard.*` rotation only
 * their build applies (their KNOWN_ISSUES.md: stock llama.cpp loads the F16 and
 * generates garbage). `engineVariant` names that build; the launch also finds
 * it from the file's metadata.
 *
 * Same family as Qwen3.8, so the same template and thinking effort: Prism's own
 * page recommends `reasoning_effort: "medium"` for exactly the runaway-thinking
 * reports Qwen3.8 had here, and says `high` is a 500 (the template takes low,
 * medium and xhigh). The F16 (53.8 GB) is left out: no Mac this app targets holds it.
 */
export const TERNARY_BONSAI_2_27B: CatalogModel = {
  id: 'ternary-bonsai-2-27b',
  displayName: 'Ternary Bonsai 2 27B',
  hfRepo: 'prism-ml/Ternary-Bonsai-2-27B-gguf',
  baseRepo: 'froggeric/Qwen-Fixed-Chat-Templates',
  chatTemplateKwargs: { reasoning_effort: 'medium' },
  nativeEffort: QWEN38_EFFORT,
  engineVariant: 'prism-ternary',
  files: [
    {
      name: 'Ternary-Bonsai-2-27B-PQ2_0.gguf',
      bytes: 7_206_168_928,
      quant: 'PQ2_0',
      sha256: '3907dc1658db1f78a9826bf8d5bcb8dc65db0d466388937af57f2294fae62ec1',
    },
    {
      name: 'Ternary-Bonsai-2-27B-PTQ1_0.gguf',
      bytes: 5_946_648_928,
      quant: 'PTQ1_0',
      sha256: '53107f530aa52eb00912263ab1ee29bd199261c87cd7b4ad4ca1318c1fe33ee3',
    },
  ],
  mmproj: {
    name: 'Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf',
    bytes: 629_246_976,
    quant: 'Q8_0',
    sha256: '6807ede61d570bb86ba34b756a0fa109edc33668604de867c6ea6d8f1d631903',
  },
  /* The Qwen3.8 drafters fit: Bonsai is that model's weights, rotated and
     ternarised, so the 27B's DFlash2 head drafts for it (69% accepted on code,
     39% on prose). Calibrate decides whether it pays per machine. */
  variants: [
    {
      method: 'dflash',
      draftRepo: 'z-lab/Qwen3.8-27B-DFlash2-GGUF',
      draftModel: { name: 'Qwen3.8-27B-DFlash2-Q8_0.gguf', bytes: 2_056_414_816, quant: 'Q8_0' },
    },
    {
      method: 'dspark',
      draftRepo: 'Anbeeld/Qwen3.8-27B-DSpark-GGUF',
      draftModel: { name: 'Qwen3.8-27B-DSpark-Q8_0.gguf', bytes: 1_984_580_288, quant: 'Q8_0' },
    },
  ],
  license: 'Apache-2.0',
  // 7.2 GB of weights, the projector, and a window the context cap sizes.
  minRamGB: 12,
  contextWindow: 65_536,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: { handle: 'prism-ml', reliable: true },
  tier: 'intelligent',
  quantRange: 'PQ2_0 · PTQ1_0 (Prism ML ternary)',
};

/**
 * DiffusionGemma 26B-A4B (Google; mlx-community's 4-bit MLX build) — a
 * DIFFUSION language model: it writes a 256-token canvas at a time and refines
 * it in parallel instead of decoding one token after another.
 *
 * MEASURED 2026-10-16/17 on a 24 GB M5 Pro, mlx-vlm 0.7.8:
 *   - 44 / 74 / 101 tok/s on code / prose / maths, 16–32 tokens per denoising
 *     step (the paper's range); through mlx-vlm's server, a 237-token reply in
 *     3.6 s and a tool call in 0.28 s;
 *   - strict 30-call tool test: 22–23 right, 1 malformed, ~1.3 s a call;
 *   - a six-task multi-turn agent run: 6/6 at 5–9 s a task (Bonsai 10–17,
 *     the Q3 27B 19–27);
 *   - peak 17.7 GB: a 24 GB Mac runs it alone, not beside another model.
 * Google's own card puts it 5–20 points under its autoregressive twin (Gemma 4
 * 26B-A4B) on benchmarks; the trade is speed.
 *
 * Its engine is mlx-vlm's server (`mlxServer`); mlx-lm cannot run it. It reads
 * images too (checked with signs and screenshots), but MLX launches here have
 * no vision path yet, so `input` says text.
 */
export const DIFFUSIONGEMMA_26B_A4B: CatalogModel = {
  id: 'diffusiongemma-26b-a4b',
  displayName: 'DiffusionGemma 26B-A4B',
  hfRepo: 'mlx-community/diffusiongemma-26B-A4B-it-4bit',
  files: [{ name: 'diffusiongemma-26B-A4B-it-4bit', bytes: 16_575_472_949, quant: 'MLX-4bit' }],
  engine: 'mlx',
  mlxServer: 'mlx-vlm',
  license: 'Apache-2.0',
  minRamGB: 24,
  // Sliding-window attention (1024) on most layers keeps the cache small; the
  // context cap still sizes the window to the machine.
  contextWindow: 32_768,
  input: ['text'],
  verified: true,
  publisher: MLX_COMMUNITY,
  tier: 'balanced',
  quantRange: 'MLX 4-bit (8-bit where it matters)',
};

/**
 * SenseNova-Loop-9B (SenseNova, 2026-11-17, Apache-2.0): Qwen3.5 with layers
 * 4–27 run twice on shared weights (56 passes a token) and two-stream mHC.
 * NetProjects' MLX 6-bit port, whose `sensenova_loop.py` was read line by line
 * (pure MLX maths; `os` only reads SN_NO_COMPILE) and is loaded by mlx-lm 0.32
 * with `--trust-remote-code`. mlx-lm 0.32's server returns its tool calls as
 * proper `tool_calls` (checked).
 *
 * MEASURED 2026-11-17 on an M5 24 GB (tools/model-scout): 15.5 tok/s, prefill
 * 500–630 tok/s (a 35K prompt in 65 s), 7.3 GB resident, 11.8 GB at a 40K
 * prompt; three streams 34.6 tok/s together. The best one-shot page measured
 * locally (no thinking); with thinking, making tasks can deliberate through the
 * whole budget. The model reads images, but MLX launches have no vision path
 * yet, so `input` says text. One loop (26 tok/s) is a different model (56% the
 * same next token), so the loop count stays the file's.
 */
export const SENSENOVA_LOOP_9B: CatalogModel = {
  id: 'sensenova-loop-9b',
  displayName: 'SenseNova-Loop 9B',
  hfRepo: 'netprojects/SenseNova-Loop-9B-MLX-6bit',
  files: [
    { name: 'netprojects/SenseNova-Loop-9B-MLX-6bit', bytes: 7_309_079_868, quant: 'MLX-6bit' },
  ],
  engine: 'mlx',
  mlxServer: 'mlx-lm',
  mlxLmPin: '0.32.2',
  transformersPin: '5.23.0',
  trustRemoteCode: true,
  license: 'Apache-2.0',
  minRamGB: 24,
  contextWindow: 65_536,
  input: ['text'],
  verified: true,
  publisher: { handle: 'netprojects', reliable: false },
  tier: 'balanced',
  quantRange: 'MLX 6-bit (routers fp32)',
};

/**
 * Inkling 2 Mini (Thinking Machines, 2026-11): a 26.4B mixture of experts with
 * 3.4B active (128 experts, 8 used), looped layers (blocks 6–18 run three
 * times), a 1,024-token sliding window on most layers, and vision. THE
 * INTELLIGENT DEFAULT wherever it fits (the user, 2026-11-29: "inkling as
 * default 'intelligent' for now actually not bonsai").
 *
 * Unsloth's GGUFs (re-uploaded 2026-11-23, imatrix) on Unsloth's llama.cpp
 * (`engineVariant: 'unsloth'`), which carries Inkling's Metal attention
 * kernels and its DSpark drafter. The header read 2026-11-29:
 * `general.architecture = inkling2_loop`, 24 blocks, `loop.count` 3, a
 * 1,048,576-token trained window, its own reasoning chat template, sampling
 * temp 1.0 / top_p 1.0. MEASURED on a 24 GB 3090 Ti (2026-11-21, ggml-org's
 * IQ4_NL): 64 tok/s decode, 1,215 / 923 prefill at 4K / 16K, 64K out of memory,
 * so 32K here. NOT ON 24 GB: MEASURED 2026-11-30 on the 24 GB M5 (headed, the
 * IQ4_XS, the smallest file listed), the load took the Mac from 71% free to 6%
 * at 53k pages/s of swap and the freeze guard killed it, twice; the guardian's
 * line is 25%. So 32 GB is its floor: Q4_K_XL from 32 GB, Q8_K_XL from 48 GB in
 * the tier table. The DSpark drafter is offered as a variant, not the default,
 * until it is measured on a Mac.
 */
const INKLING2_MINI: CatalogModel = {
  id: 'inkling-2-mini',
  displayName: 'Inkling 2 Mini',
  hfRepo: 'unsloth/Inkling-2-Mini-GGUF',
  architecture: 'inkling2_loop',
  engineVariant: 'unsloth',
  files: [
    {
      name: 'Inkling-2-Mini-UD-IQ4_XS.gguf',
      bytes: 15_733_756_512,
      quant: 'UD-IQ4_XS',
      sha256: '374970bf6f151fc50da49419751c3e77b82e373a3b9445ded617bd386cd12163',
    },
    {
      name: 'Inkling-2-Mini-UD-Q4_K_M.gguf',
      bytes: 16_610_544_608,
      quant: 'UD-Q4_K_M',
      sha256: '78fcedcf93c5d1bfe83e225513b71392bb52259be0eaa5f8899c856a2e5834ae',
    },
    {
      name: 'Inkling-2-Mini-UD-Q4_K_XL.gguf',
      bytes: 17_629_760_736,
      quant: 'UD-Q4_K_XL',
      sha256: 'e64276656f072e9b2197a61723667cbdb71da66a716ffd966e572c21088f3cd3',
    },
    {
      name: 'Inkling-2-Mini-UD-Q8_K_XL.gguf',
      bytes: 22_867_452_896,
      quant: 'UD-Q8_K_XL',
      sha256: '2da51788d43a17e1f033bec420fa83ba9cb87ac1f0130dc9135a4d2ed2678b68',
    },
  ],
  mmproj: {
    name: 'mmproj-F16.gguf',
    bytes: 639_348_160,
    quant: 'F16',
    sha256: '3bff75ffeb2d6e0371ba7bd42e30d26a7d98aea681fa44b03b5a20891cfa2c5f',
  },
  variants: [
    {
      method: 'dspark',
      draftRepo: 'unsloth/Inkling-2-Mini-GGUF',
      draftModel: {
        name: 'dspark-Inkling-2-Mini-Q8_0.gguf',
        bytes: 503_889_952,
        quant: 'Q8_0',
        sha256: '3da00cf7c31bbe5662b3c0d373ecf782d74d32ef43990acc158ce60c2add72e0',
      },
    },
  ],
  license: 'Apache-2.0',
  minRamGB: 32,
  contextWindow: 32_768,
  input: ['text', 'image'],
  verified: true,
  engine: 'llamacpp',
  publisher: UNSLOTH,
  tier: 'intelligent',
  quantRange: 'UD-IQ1_S–UD-Q8_K_XL',
};

export const CATALOG: readonly CatalogModel[] = [
  OMNISVG_1_1_4B,
  ORQO_HYPE_V1,
  MEDGEMMA_1_5_4B,
  D1_2B,
  SENSENOVA_CODE2VIDEO,
  GEMMA4_E2B,
  GEMMA4_E4B,
  GEMMA4_12B,
  GEMMA4_26B_A4B,
  GEMMA4_31B,
  QWEN35_0_8B_MTP,
  QWEN35_2B_MTP,
  MINICPM5_2B,
  NANBEIGE42_3B,
  SPARK_X26_4B,
  SPARK_X26_1_7B,
  LFM3_1_7B,
  LFM3_OMNI_2B,
  DORY10_4B,
  RAON_1_NANO,
  BOLT_E4B,
  QWEN35_4B_MTP,
  QWEN35_9B_MTP,
  SENSENOVA_LOOP_9B,
  LING3_TINY,
  K2_HORIZON_0_9B,
  QWEN35_122B_A10B_MTP,
  QWEN36_27B_MTP,
  QWEN36_35B_A3B_MTP,
  QWEN36_27B_EAGLE3,
  QWEN38_27B_MTP,
  TERNARY_BONSAI_2_27B,
  INKLING2_MINI,
  NEMOTRON3_NANO_30B_A3B,
  MLX_QWEN35_4B,
  MLX_QWEN35_9B,
  MLX_QWEN36_27B,
  DIFFUSIONGEMMA_26B_A4B,
];

/** All MLX (Apple-Silicon) catalog entries — the opt-in `engine:'mlx'` set. */
export const MLX_MODELS: readonly CatalogModel[] = CATALOG.filter(
  (m) => (m.engine ?? 'llamacpp') === 'mlx',
);

const BY_ID = new Map(CATALOG.map((m) => [m.id, m]));

export function getCatalogModel(id: string): CatalogModel | undefined {
  return BY_ID.get(id);
}

/** Find a specific quant within a model, by exact quant label. */
export function getCatalogFile(model: CatalogModel, quant: string): CatalogFile | undefined {
  return model.files.find((f) => f.quant === quant);
}

/**
 * The file a launch of `file` actually loads: itself, or — for a quant made on
 * this machine ({@link CatalogFile.madeFrom}) that is not made yet — the
 * source it will be made from, when that is on disk. So a Mac that has only the
 * Q8 keeps running it rather than failing, and says so by its quant.
 */
export function runnableFile(
  model: CatalogModel,
  file: CatalogFile,
  onDisk: (f: CatalogFile) => boolean,
): CatalogFile {
  if (file.madeFrom === undefined || onDisk(file)) return file;
  const source = getCatalogFile(model, file.madeFrom.quant);
  return source !== undefined && onDisk(source) ? source : file;
}

/** The inference engine for a model (defaults to 'llamacpp' when unset). */
export function modelEngine(model: CatalogModel): Engine {
  return model.engine ?? 'llamacpp';
}

/**
 * WHERE HUGGING FACE IS, for this process.
 *
 * `HF_ENDPOINT` is the variable `huggingface_hub` itself honours, so a machine
 * already pointed at a mirror — an enterprise cache, an air-gapped proxy — is
 * pointed there once and everything follows, including the Python side of this
 * app, which has read it all along. It is also the seam a download stress test
 * needs: driving concurrency, mid-flight cancellation and resume-from-partial
 * against the real host would mean moving tens of gigabytes to observe seconds
 * of behaviour.
 *
 * Read per call rather than captured, so a probe can set it before launching
 * the app and a long-lived process is not pinned to whatever was in the
 * environment at import time. Trailing slashes are trimmed, because a mirror
 * URL pasted from a browser has one and `//resolve/` 404s on some proxies.
 */
export function hfEndpoint(): string {
  const raw = typeof process === 'undefined' ? undefined : process.env?.HF_ENDPOINT;
  const base = raw === undefined || raw.trim() === '' ? 'https://huggingface.co' : raw.trim();
  return base.replace(/\/+$/, '');
}

/** HF `resolve/main` download URL for a catalog file. */
export function hfResolveUrl(repo: string, fileName: string): string {
  return `${hfEndpoint()}/${repo}/resolve/main/${fileName}`;
}
