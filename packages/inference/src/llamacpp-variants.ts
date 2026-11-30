/**
 * ENGINE VARIANTS — how a model architecture the shipped engine does not know
 * gets one that does.
 *
 * The pinned release (llamacpp-manifest.ts) is the engine for everything, and
 * that is the right default: one binary, one sha, one thing to trust. But a
 * genuinely new architecture lands in a model repo BEFORE it lands in a
 * llama.cpp release, and the gap is weeks. Until now the only lever was to bump
 * the pin — which works when upstream already has the code (b9934 → b10603 for
 * `bailingmoe3`) and cannot work at all when the code lives in the model
 * author's own fork with an open PR against upstream. In that case the app's
 * answer today is an unknown-architecture error the user cannot act on.
 *
 * So: a variant is an ADDITIONAL engine build, declared here, that provides
 * named architectures. Nothing else changes. A model whose GGUF says
 * `general.architecture = <arch>` is launched with the variant's `llama-server`;
 * every other model keeps the pinned one, byte for byte.
 *
 * ## Why this retires itself
 *
 * A fork is a temporary state of the world, and a pipeline that needs a human to
 * notice when it is over will keep a stale fork alive for months. So the
 * question "does the shipped engine handle this yet?" is asked of the BINARY
 * rather than of a comment: {@link architecturesIn} reads the arch identifiers
 * out of libllama, the same way the b10603 bump was verified. Bump the pin, and
 * any variant whose architectures the new pin covers stops being used — no code
 * change, no release note, no one remembering.
 *
 * ## Adding one
 *
 *   1. Read the GGUF header for its `general.architecture` (that string is the
 *      routing key; it is NOT the model's marketing name).
 *   2. Find the build that supports it — a fork branch, a PR, a tag.
 *   3. Pin the exact COMMIT, never the branch: a branch is a moving target and
 *      this is a binary users execute.
 *   4. Add an entry below with the reason and the upstream PR, so the next
 *      person can see what it is waiting on.
 *   5. Add the model to the catalog with the same `architecture` string.
 *   6. Put the model on the Recommended tab, with the engine named on its
 *      Download (`engine` on the variant in recommended-catalog.ts). A model
 *      that needs its own engine is one we chose deliberately, so it belongs
 *      where people choose, and the extra download is said before it happens.
 *
 * ## When the architecture is not the key
 *
 * A build can be needed for what a file CARRIES rather than what it is. Ternary
 * Bonsai says `qwen35`, which the pinned engine knows, and still cannot run on
 * it: its tensors are Prism ML's own types and its header holds the
 * `prism.hadamard.*` rotation only their build applies. So a variant may also
 * claim GGUF metadata prefixes ({@link LlamaCppVariant.metadataPrefixes}), read
 * from the file at launch, and a catalog entry may name its variant outright
 * (`engineVariant`). Those two never retire on their own: a type id of Prism's
 * private range is not something upstream will start reading by accident.
 *
 * ## Prebuilt first
 *
 * When the fork publishes a release binary for this platform, the variant pins
 * it by sha256 ({@link LlamaCppVariant.prebuilt}) and the install is a 12 MB
 * download instead of a four-minute compile that needs Xcode's tools. The source
 * build stays as the fallback for platforms the release does not cover.
 *
 * That is the whole pipeline. The install is llamacpp-source-build.ts.
 */

/** Where a variant's source comes from. Pinned to a commit, never a branch. */
export interface VariantSource {
  /** GitHub owner/repo, e.g. "MBZUAI-IFM/llama.cpp". */
  readonly repo: string;
  /** The human-facing ref this commit came from ("model/K2Horizon"). Display only. */
  readonly ref: string;
  /** Full 40-char commit sha. THIS is what gets built. */
  readonly commit: string;
}

/** A published release binary for one platform, pinned by its digest. */
export interface VariantPrebuilt {
  /** Asset file name, e.g. "llama-prism-b10777-e3de715-bin-macos-arm64.tar.gz". */
  readonly name: string;
  /** Full download URL of the asset. */
  readonly url: string;
  /** sha256 of the archive, hex. The install refuses anything else. */
  readonly sha256: string;
  readonly sizeBytes: number;
}

/** The platforms a prebuilt can be declared for — `${process.platform}-${process.arch}`. */
export type VariantPlatform = 'darwin-arm64';

export interface LlamaCppVariant {
  /** Stable id; also the cache directory name. */
  readonly id: string;
  /** Shown wherever the app has to explain why a second engine exists. */
  readonly displayName: string;
  /**
   * GGUF `general.architecture` values this build adds. Routing is by
   * architecture and not by model id on purpose: one fork usually brings a whole
   * family, and the next model in it should work without a code change.
   */
  readonly architectures: readonly string[];
  /**
   * GGUF metadata key PREFIXES that mean "this build, whatever the architecture
   * says" — `prism.` for Prism ML's ternary files. Read from the model file at
   * launch; see the file docstring.
   */
  readonly metadataPrefixes?: readonly string[];
  readonly source: VariantSource;
  /** Release binaries by platform. When present for this machine, no compile. */
  readonly prebuilt?: Partial<Record<VariantPlatform, VariantPrebuilt>>;
  /** Who makes it, for the line on the Download: "Prism ML's llama.cpp". */
  readonly shortName?: string;
  /** One sentence for the user: what this is and why it is not the normal engine. */
  readonly why: string;
  /** The upstream PR that will make this unnecessary, when there is one. */
  readonly upstreamPr?: string;
}

/**
 * K2 Horizon (IFM). The GGUFs are published; upstream llama.cpp cannot read
 * them. MEASURED against the pinned b10603 libllama: it exports `bailingmoe3`,
 * `qwen35` and `deepseek2`, and has no `k2-horizon` at all — so every K2 GGUF
 * fails to load on the shipped engine, whatever the user does.
 *
 * The model card names the fork as the current answer, and the PR to upstream is
 * described there as in progress:
 * https://huggingface.co/IFM/K2-Horizon-0.9B-GGUF
 */
export const K2_HORIZON_VARIANT: LlamaCppVariant = {
  id: 'k2-horizon',
  displayName: 'llama.cpp (K2 Horizon)',
  shortName: 'IFM’s llama.cpp',
  architectures: ['k2-horizon'],
  source: {
    repo: 'MBZUAI-IFM/llama.cpp',
    ref: 'model/K2Horizon',
    // "model: K2 Horizon chat template and accomodate safetensors naming",
    // 2026-09-01 — the branch head when this was pinned. Five commits on top of
    // upstream 4e97ac86: gguf conversion, hparams/tensor loading, the compute
    // graph, tokenizer registration, and the chat template.
    commit: '35999d101cf2233fc54f09c3c8d599da7303ce02',
  },
  why: 'K2 Horizon needs a llama.cpp build from IFM’s own fork — upstream support is still in review.',
  upstreamPr: 'https://github.com/ggml-org/llama.cpp/pulls?q=k2+horizon',
};

/**
 * Prism ML's llama.cpp, for Ternary Bonsai.
 *
 * MEASURED 2026-10-16/17 on a 24 GB M5 Pro: Ternary Bonsai 2 27B (PQ2_0, 7.2 GB)
 * on this build runs pp512 307 / tg128 23.9 tok/s, and 36 tok/s on code with the
 * Qwen3.8 DFlash2 drafter (`--spec-type draft-dflash`). The pinned engine cannot
 * load the file at all: PQ2_0 and PTQ1_0 are tensor types 142/143, Prism's
 * private range, and upstream has said it will not take them. Their own known-
 * issues page also says the F16 file loads on stock llama.cpp and produces
 * garbage, because the `prism.hadamard.*` rotation is applied only here — which
 * is why routing is by that metadata, not by tensor type.
 *
 * The release (`prism-b10777-e3de715`) is the build they point users at; its
 * digest was checked against the downloaded archive.
 */
export const PRISM_TERNARY_VARIANT: LlamaCppVariant = {
  id: 'prism-ternary',
  displayName: 'llama.cpp (Prism ML)',
  shortName: 'Prism ML’s llama.cpp',
  architectures: [],
  metadataPrefixes: ['prism.'],
  source: {
    repo: 'PrismML-Eng/llama.cpp',
    ref: 'prism-b10777-e3de715',
    commit: 'e3de715222b2667c54a267441159a5729f11155e',
  },
  prebuilt: {
    'darwin-arm64': {
      name: 'llama-prism-b10777-e3de715-bin-macos-arm64.tar.gz',
      url: 'https://github.com/PrismML-Eng/llama.cpp/releases/download/prism-b10777-e3de715/llama-prism-b10777-e3de715-bin-macos-arm64.tar.gz',
      sha256: 'bd22ade1ece9dbcd7140a171044a50d5de37c1eb6d020ab83f61c86dfc0323a8',
      sizeBytes: 11_567_567,
    },
  },
  why: 'Ternary Bonsai’s weights are a format only Prism ML’s build of llama.cpp reads, so it runs on that build.',
};

/**
 * Upstream llama.cpp, newer than the pin, for Spark-X2.6 (`spark2_5`).
 *
 * Support landed upstream in b10828 ("[Model] Support for Spark2_5ForCausalLM",
 * 2026-09-06); the pin is b10603, so the shipped engine cannot load the GGUF.
 * This is the plain upstream release, not a fork, so it retires itself the day
 * the pin passes b10828. Pinned to b11756, the release current when Spark-X2.6
 * was first measured here (2026-10-20); its digest was checked against the
 * downloaded archive.
 */
export const UPSTREAM_B11756_VARIANT: LlamaCppVariant = {
  id: 'upstream-b11756',
  displayName: 'llama.cpp (b11756)',
  shortName: 'a newer llama.cpp',
  architectures: ['spark2_5'],
  source: {
    repo: 'ggml-org/llama.cpp',
    ref: 'b11756',
    commit: 'd80619397c2ba5cf1366c29f7d43699ca3a159b9',
  },
  prebuilt: {
    'darwin-arm64': {
      name: 'llama-b11756-bin-macos-arm64.tar.gz',
      url: 'https://github.com/ggml-org/llama.cpp/releases/download/b11756/llama-b11756-bin-macos-arm64.tar.gz',
      sha256: 'f86b5eb838b985a17587e794dee9c6b34193aca6dceec018031a4ba7951fb7e6',
      sizeBytes: 16_103_382,
    },
  },
  why: 'Spark-X2.6 needs a newer llama.cpp than the one Bobble ships; this is the same project, a later release.',
};

/**
 * The upstream release with LFM3 and its d1 decision models (`lfm3`, `lfm3-d1`,
 * `lfm3-d1-omni`, b11960 / v0.8.0, 2026-10-28), newer than the pin and than b11756.
 * The digest was checked against the downloaded archive.
 */
export const UPSTREAM_B11960_VARIANT: LlamaCppVariant = {
  id: 'upstream-b11960',
  displayName: 'llama.cpp (b11960)',
  shortName: 'a newer llama.cpp',
  architectures: ['lfm3', 'lfm3-d1', 'lfm3-d1-omni'],
  source: {
    repo: 'ggml-org/llama.cpp',
    ref: 'b11960',
    commit: '8642541b255bfb5dc39cd351a178be09013a55d6',
  },
  prebuilt: {
    'darwin-arm64': {
      name: 'llama-b11960-bin-macos-arm64.tar.gz',
      url: 'https://github.com/ggml-org/llama.cpp/releases/download/b11960/llama-b11960-bin-macos-arm64.tar.gz',
      sha256: '58e5a5e1d7c2bf66cedd9c29e0323f3e570660a70a1e2156d32eed08f4cc1e3c',
      sizeBytes: 16_465_074,
    },
  },
  why: 'LFM3 needs a newer llama.cpp than the one Bobble ships; this is the same project, a later release.',
};

/**
 * NVIDIA's llama.cpp, for Nemotron-Labs Dory 1.0 4B (a looped nGPT: a shared
 * block of layers run 1–4 times, `dory.num_loops`). Upstream has no `dory`
 * architecture; NVIDIA's model card points at ggml-org/llama.cpp#30306, still
 * an open draft on 2026-10-23. MEASURED 2026-10-16 at the PR's 98a74c9: tools
 * 7/10 with no malformed call, but 16.6 / 10.6 / 6.2 tok/s at 1 / 2 / 4 loops —
 * the commits since ("fix incorrect CPU placement of Dory's BF16 scale
 * tensors", "physical-block placement, KV-device mapping") are the likely
 * cause and fix. Pinned to the PR head of 2026-10-21 — and MEASURED again
 * there (2026-10-24, speed-matrix): 62 / 42 / 25 tok/s at 1 / 2 / 4 loops, the
 * placement fixes worth about 4×.
 */
export const DORY_VARIANT: LlamaCppVariant = {
  id: 'dory',
  displayName: 'llama.cpp (Dory)',
  shortName: 'NVIDIA’s llama.cpp',
  architectures: ['dory'],
  source: {
    repo: 'brianchmielNV/llama.cpp',
    ref: 'dory-support',
    commit: '3834b4ae1ee6f63b8bf314a07dfb9c45407975b9',
  },
  why: 'Dory needs NVIDIA’s llama.cpp build — upstream support is still an open pull request.',
  upstreamPr: 'https://github.com/ggml-org/llama.cpp/pull/30306',
};

/**
 * KRAFTON's llama.cpp, for Raon-1 nano (`raon1nano`: Raon Delta Attention, gated MLA, Raon-mHC,
 * per-layer embeddings). The model card builds this branch from source; upstream has no
 * `raon1nano` architecture yet. The publisher's own fork, linked from its official card.
 * Pinned to the branch head of 2026-11-13.
 */
export const RAON_VARIANT: LlamaCppVariant = {
  id: 'raon',
  displayName: 'llama.cpp (Raon)',
  shortName: 'KRAFTON’s llama.cpp',
  architectures: ['raon1nano'],
  source: {
    repo: 'krafton-ai/llama.cpp',
    ref: 'raon-1-nano-preview',
    commit: '4d72ff0d45d5795aa4bd9655a77501269b52e1bc',
  },
  why: 'Raon-1 nano needs KRAFTON’s llama.cpp build — upstream does not read its architecture yet.',
};

/**
 * UNSLOTH'S llama.cpp, for Inkling (Thinking Machines: `inkling` 1, and Inkling 2
 * Mini's `inkling2` / looped `inkling2_loop`) — the user, 2026-11-29: "as an
 * engine add unsloth fork off llama, they have a custom one". Upstream reads
 * Inkling 2 since b12xxx (ggml-org#32694, 2026-11-20); Unsloth's prebuilds are
 * upstream plus the parts that matter on a Mac: banded flash attention for the
 * relative-bias attention with Metal decode kernels and quantized K/V caches
 * (unslothai#431), the DSpark drafter in both layouts (#405), looped-layer
 * placement with host weight views (#396), the older looped layout loading
 * (#395) and `--moe-cache-mib auto` (#251). The catalog's Inkling entry names
 * this build outright (`engineVariant`), so a pin that learns `inkling2` does
 * not take Inkling off these kernels.
 *
 * Pinned to the automated prebuild b12827-mix-034de92 (2026-11-29, upstream
 * b12827 + the merges its release note lists). CHECKED here 2026-11-29: the
 * archive matched GitHub's published sha256, `llama-server --version` says
 * "1.1.0-dev (build 12827, commit 27ded53d0) … Compiled by the Unsloth team",
 * and its libllama holds `inkling`, `inkling2` and `inkling2_loop` (and the
 * pin's later arches `spark2_5`, `lfm3`). The commit below is the release
 * tag's, for the source fallback.
 */
export const UNSLOTH_VARIANT: LlamaCppVariant = {
  id: 'unsloth',
  displayName: 'llama.cpp (Unsloth)',
  shortName: 'Unsloth’s llama.cpp',
  architectures: ['inkling', 'inkling2', 'inkling2_loop'],
  source: {
    repo: 'unslothai/llama.cpp',
    ref: 'b12827-mix-034de92',
    commit: 'b5981a2d011ba8a19c3c8109c7124bf84cd6214e',
  },
  prebuilt: {
    'darwin-arm64': {
      name: 'llama-b12827-mix-034de92-bin-macos-arm64.tar.gz',
      url: 'https://github.com/unslothai/llama.cpp/releases/download/b12827-mix-034de92/llama-b12827-mix-034de92-bin-macos-arm64.tar.gz',
      sha256: '197c5216dcb69bcd4e14fb9172495fec4432e438b180a0b687ee91f82c3c9156',
      sizeBytes: 13_521_121,
    },
  },
  why: 'Inkling runs on Unsloth’s build of llama.cpp: the same project with Inkling’s own attention kernels for Apple GPUs and its speed-up drafter.',
};

/** Every declared variant. */
export const LLAMACPP_VARIANTS: readonly LlamaCppVariant[] = [
  K2_HORIZON_VARIANT,
  PRISM_TERNARY_VARIANT,
  UPSTREAM_B11756_VARIANT,
  UPSTREAM_B11960_VARIANT,
  DORY_VARIANT,
  RAON_VARIANT,
  UNSLOTH_VARIANT,
];

/** A declared variant by id. */
export function variantById(id: string): LlamaCppVariant | undefined {
  return LLAMACPP_VARIANTS.find((v) => v.id === id);
}

/** The variant whose metadata prefixes a GGUF's keys carry, if any. */
export function variantForMetadata(keys: readonly string[]): LlamaCppVariant | undefined {
  return LLAMACPP_VARIANTS.find((v) =>
    (v.metadataPrefixes ?? []).some((p) => keys.some((k) => k.startsWith(p))),
  );
}

/** This machine's prebuilt for a variant, when the variant publishes one. */
export function prebuiltFor(
  variant: LlamaCppVariant,
  platform: string = `${process.platform}-${process.arch}`,
): VariantPrebuilt | undefined {
  return variant.prebuilt?.[platform as VariantPlatform];
}

/** The variant that provides `architecture`, if one is declared. */
export function variantForArchitecture(architecture: string): LlamaCppVariant | undefined {
  const want = architecture.trim().toLowerCase();
  if (want === '') return undefined;
  return LLAMACPP_VARIANTS.find((v) => v.architectures.some((a) => a.toLowerCase() === want));
}

export type EngineChoice =
  /** The pinned release — the answer for everything the shipped engine knows. */
  | { readonly kind: 'pinned'; readonly reason: 'supported' | 'no-variant' }
  /** A declared variant, because the pinned engine does not know this arch. */
  | { readonly kind: 'variant'; readonly variant: LlamaCppVariant };

/**
 * Which engine should run a model of this architecture.
 *
 * `pinnedArchitectures` is what the SHIPPED binary actually exports (see
 * {@link architecturesIn}) — pass it and a variant retires itself the moment a
 * pin bump covers its architecture. Omit it and the declared variant is used
 * whenever one matches, which is the safe answer when the binary cannot be read
 * (not installed yet, another platform, `strings` unavailable).
 */
export function resolveEngine(
  architecture: string | undefined,
  pinnedArchitectures?: ReadonlySet<string>,
  file: {
    /** The catalog entry's `engineVariant`: chosen by hand, so it wins. */
    readonly variantId?: string;
    /** The GGUF's metadata keys, when the file was read. */
    readonly metadataKeys?: readonly string[];
  } = {},
): EngineChoice {
  if (file.variantId !== undefined) {
    const named = variantById(file.variantId);
    if (named !== undefined) return { kind: 'variant', variant: named };
  }
  if (file.metadataKeys !== undefined) {
    const carried = variantForMetadata(file.metadataKeys);
    if (carried !== undefined) return { kind: 'variant', variant: carried };
  }
  if (architecture === undefined || architecture.trim() === '') {
    return { kind: 'pinned', reason: 'no-variant' };
  }
  const arch = architecture.trim().toLowerCase();
  if (pinnedArchitectures?.has(arch) === true) return { kind: 'pinned', reason: 'supported' };
  const variant = variantForArchitecture(arch);
  return variant === undefined
    ? { kind: 'pinned', reason: 'no-variant' }
    : { kind: 'variant', variant };
}

/**
 * The architecture identifiers a llama.cpp build knows, read out of the binary.
 *
 * llama.cpp holds them in a table of plain ASCII names (`LLM_ARCH_QWEN35` ↔
 * "qwen35"), so they are literally present in libllama — which makes "does this
 * engine handle this model?" a question about the artefact rather than about our
 * notes. Deliberately conservative: it only reports names it was ASKED about, so
 * an unrelated string in the binary can never be mistaken for an architecture.
 *
 * Returns undefined when the file cannot be read, which callers must treat as
 * "unknown", not as "no".
 */
export function architecturesIn(
  bytes: Uint8Array,
  candidates: readonly string[],
): ReadonlySet<string> {
  const text = Buffer.from(bytes).toString('latin1');
  const found = new Set<string>();
  for (const name of candidates) {
    // NUL-delimited on both sides: llama.cpp's table holds C strings, so "qwen3"
    // must not match inside "qwen35" and give a wrong answer with confidence.
    if (text.includes(`\0${name}\0`)) found.add(name.toLowerCase());
  }
  return found;
}

/** Every architecture any declared variant claims — the candidate set to scan for. */
export function variantArchitectures(): readonly string[] {
  return LLAMACPP_VARIANTS.flatMap((v) => v.architectures);
}
