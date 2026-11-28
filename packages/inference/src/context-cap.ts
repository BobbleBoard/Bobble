/**
 * Hardware-adaptive context-window cap (the user, roadmap latency/endless-run work).
 *
 * The launch context used to be a flat `min(model.contextWindow, 16384)` — the
 * same 16k on a 128GB Mac Studio and an 8GB Air. The user: "increase context window
 * probably to about 64k when able, making sure to take into account kv size when
 * doing memory calculations for subagents and such."
 *
 * So this picks the LARGEST per-slot context (≤ 64k, ≤ the model's own max) whose
 * whole footprint — weights (shared) + `slots` × KV(context) + OS/runtime
 * overhead — fits inside a safe fraction of system RAM. On a roomy machine a
 * small model lands at the 64k ceiling; on a tight one, or when spinning up K
 * parallel subagent slots (each holding its own KV), it steps down a ladder until
 * it fits, never below a floor. A bigger `-c` does NOT slow TTFT (that scales with
 * the actual prompt, not the window) — it just lets a conversation run much longer
 * before pi has to compact, which is the "run effectively endlessly" half.
 *
 * Pure + electron-free so it unit-tests without spawning a server. Reuses the
 * same KV heuristic as {@link estimateRamGB} (calibrated against the catalog's
 * hand-set minRamGB) but makes the KV term SLOT-aware.
 */

/** The user's target ceiling — ~64k when the machine can afford it. */
export const CONTEXT_CEILING = 65_536;
/** Never launch below this — even a tight machine keeps a usable window. */
export const CONTEXT_FLOOR = 8_192;
/** Fraction of system RAM the whole launch (weights + all slots' KV + overhead)
 * may occupy. 0.8 leaves ~20% for the OS, other apps, and compute buffers —
 * mirrors the perf-args memory-pressure fraction. */
export const DEFAULT_MEMORY_FRACTION = 0.8;

/** Descending ladder of candidate per-slot context sizes (powers/·1.5 of 8k up to
 * the 64k ceiling). The largest that fits wins. */
export const CONTEXT_STEPS: readonly number[] = [
  65_536, 49_152, 32_768, 24_576, 16_384, 12_288, 8_192,
];

/**
 * RAM (GiB) for a launch holding `slots` KV caches of `contextWindow` tokens
 * each, sharing one copy of the weights. Extends {@link estimateRamGB}'s heuristic
 * (weights + weights·(ctx/32768)·0.2 + 1GB overhead) by multiplying ONLY the KV
 * term by the slot count — the weights are resident once regardless of slots.
 */
export function estimateLaunchRamGB(sizeBytes: number, contextWindow: number, slots = 1): number {
  const weightsGB = sizeBytes / 1024 ** 3;
  const ctx = contextWindow > 0 ? contextWindow : CONTEXT_FLOOR;
  const k = Number.isFinite(slots) ? Math.max(1, Math.floor(slots)) : 1;
  const kvGB = weightsGB * (ctx / 32_768) * 0.2 * k; // KV + compute buffers, per slot
  const overheadGB = 1; // OS + runtime headroom
  return weightsGB + kvGB + overheadGB;
}

/**
 * WHAT A CHAT LAUNCH WILL HOLD ONCE UP, GB — said while it is still loading,
 * so a heavy job admitted in those seconds counts memory the reading cannot
 * show yet (gen/guardian-main.ts). The window is taken at the automatic
 * launch's unconditional size (32k, or less when the model's own is), which is
 * what nearly every launch gets. Undefined when the file's size is unknown
 * (an MLX folder catalogued at 0 bytes): the caller waits for the load to land
 * and reads the machine instead. Units are GiB, as the guardian's are. The
 * 27B's 13.1 GB file (12.2 GiB) gives 15.7 here; Kapitsa was MEASURED at
 * 16.7 once up (2026-11-02), so this reads about one low for it — on a 24 GB
 * Mac beside the 3D chain's 8.4 the answer is the same either way.
 */
export function chatLaunchEstimateGB(
  sizeBytes: number,
  modelMaxContext: number,
): number | undefined {
  if (!(sizeBytes > 0)) return undefined;
  const ctx = Math.min(
    modelMaxContext > 0 ? modelMaxContext : AUTO_UNCONDITIONAL,
    AUTO_UNCONDITIONAL,
  );
  return Math.round(estimateLaunchRamGB(sizeBytes, ctx) * 10) / 10;
}

/**
 * PAST 64k, WHEN THE MODEL FILE SAYS WHAT A TOKEN COSTS (kv-cost.ts).
 *
 * The ladder above stops at the user's original 64k target because the
 * heuristic cannot be trusted further out. With the real per-token cost read
 * from the GGUF it can: Spark-X2.6 4B holds 128k in ~4.5 GiB of KV. The longer
 * rungs are offered to the user's override (the Context card's slider) up to
 * whatever fits; the automatic choice stops at {@link AUTO_CEILING_KNOWN}, since
 * a window nobody asked for should not take the memory a generation needs.
 */
export const CONTEXT_LADDER: readonly number[] = [
  1_048_576,
  786_432,
  524_288,
  393_216,
  262_144,
  196_608,
  131_072,
  98_304,
  ...CONTEXT_STEPS,
];
/** The automatic window's ceiling when the KV cost is known (128k). */
export const AUTO_CEILING_KNOWN = 131_072;
/**
 * Past this the automatic window grows only into memory that is free now
 * ({@link ContextCapInput.availableGB}). Up to it nothing changed: 32k is the
 * window every launch had before the KV cost was known.
 */
export const AUTO_UNCONDITIONAL = 32_768;
/** Held back from the free memory for the user's own apps (and the ones they open next). */
export const AVAILABLE_HEADROOM_GB = 3;

/** Real KV cost (kv-cost.ts) for the launch estimate. */
export interface KnownKvCost {
  readonly bytesPerToken: number;
  readonly fixedBytes: number;
}

/**
 * Launch RAM with the KV cost known: weights + the window's KV per slot + the
 * fixed sliding-window cells + compute buffers + headroom. Compute MEASURED
 * (Spark, ubatch 512): 1.07 GiB GPU + 0.22 GiB CPU at a 204,800 window; it
 * grows with the window, so it is modelled as 0.3 GiB + 1 GiB per 200k.
 */
export function estimateLaunchRamGBKnown(
  sizeBytes: number,
  contextWindow: number,
  kv: KnownKvCost,
  slots = 1,
): number {
  const GiB = 1024 ** 3;
  const k = Number.isFinite(slots) ? Math.max(1, Math.floor(slots)) : 1;
  const ctx = contextWindow > 0 ? contextWindow : CONTEXT_FLOOR;
  const kvGB = ((kv.bytesPerToken * ctx + kv.fixedBytes) * k) / GiB;
  const computeGB = 0.3 + ctx / 204_800;
  return sizeBytes / GiB + kvGB + computeGB + 1;
}

export interface ContextCapInput {
  /** GGUF weight bytes of the model being launched (CatalogFile.bytes). */
  readonly modelBytes: number;
  /** The model's own maximum context (model.contextWindow) — a hard ceiling. */
  readonly modelMaxContext: number;
  /** Total system/unified RAM in GB (HardwareInfo.totalRamGB). */
  readonly totalRamGB: number;
  /** Parallel slots that will EACH hold a KV cache (corp fan-out K; default 1). */
  readonly slots?: number;
  /** RAM fraction the whole launch may use (default {@link DEFAULT_MEMORY_FRACTION}). */
  readonly memoryFraction?: number;
  /** Upper bound to consider (default {@link CONTEXT_CEILING} = ~64k). */
  readonly ceiling?: number;
  /** The model's real KV cost, when its file says (kv-cost.ts). */
  readonly kv?: KnownKvCost;
  /** The user's chosen window (Context card); honoured up to what fits. */
  readonly override?: number;
  /**
   * Memory the OS could hand this launch right now, in GB (unified memory: the
   * kernel's own free share of the machine, sampled after the previous server
   * stopped). The automatic window grows past {@link AUTO_UNCONDITIONAL} only
   * when its KV and compute fit in this, less {@link AVAILABLE_HEADROOM_GB}: a
   * 128k window taken from a Mac whose memory is already in use by the user's
   * apps would push them into swap. An override ignores it (the user asked).
   */
  readonly availableGB?: number;
}

/** What the window itself adds (KV + compute), beyond the weights. */
function windowGB(kv: KnownKvCost, ctx: number, slots: number): number {
  return ((kv.bytesPerToken * ctx + kv.fixedBytes) * slots) / 1024 ** 3 + 0.3 + ctx / 204_800;
}

/** The launch estimate this input implies at `ctx`. */
function launchGB(input: ContextCapInput, ctx: number): number {
  return input.kv !== undefined
    ? estimateLaunchRamGBKnown(input.modelBytes, ctx, input.kv, input.slots ?? 1)
    : estimateLaunchRamGB(input.modelBytes, ctx, input.slots ?? 1);
}

/**
 * The largest window that fits this machine at all — the slider's far end. Only
 * meaningful with a known KV cost; without one it is the 64k ceiling's answer.
 */
export function maxFittingContext(input: ContextCapInput): number {
  const modelMax = input.modelMaxContext > 0 ? input.modelMaxContext : CONTEXT_CEILING;
  if (input.kv === undefined) return chooseContextCap({ ...input, override: undefined });
  const budgetGB =
    input.totalRamGB > 0
      ? input.totalRamGB * (input.memoryFraction ?? DEFAULT_MEMORY_FRACTION)
      : Number.POSITIVE_INFINITY;
  for (const step of CONTEXT_LADDER) {
    if (step > modelMax) continue;
    if (launchGB(input, step) <= budgetGB) return step;
  }
  return Math.min(CONTEXT_FLOOR, modelMax);
}

/**
 * The largest per-slot context to launch with: the biggest ladder step that is
 * ≤ ceiling, ≤ the model's max, and whose `slots`-aware footprint fits in
 * `memoryFraction` of RAM. Falls back to `min(FLOOR, modelMax)` when even the
 * floor doesn't fit the estimate (best effort — the recommender already picks a
 * model that fits, so the floor almost always does).
 */
export function chooseContextCap(input: ContextCapInput): number {
  const {
    modelBytes,
    modelMaxContext,
    totalRamGB,
    slots = 1,
    memoryFraction = DEFAULT_MEMORY_FRACTION,
    ceiling = CONTEXT_CEILING,
  } = input;
  const budgetGB = totalRamGB > 0 ? totalRamGB * memoryFraction : Number.POSITIVE_INFINITY;
  const modelMax = modelMaxContext > 0 ? modelMaxContext : Number.POSITIVE_INFINITY;
  // The user's own window, as far as it fits (never past what fits: a server
  // that cannot hold its KV spills or dies at warm-up).
  if (input.override !== undefined && input.override > 0) {
    const fit = maxFittingContext(input);
    return Math.max(CONTEXT_FLOOR, Math.min(input.override, fit, modelMax));
  }
  const known = input.kv !== undefined;
  const top = known ? Math.max(ceiling, AUTO_CEILING_KNOWN) : ceiling;
  const hardMax = Math.min(top, modelMax);
  const room =
    input.availableGB !== undefined
      ? input.availableGB - AVAILABLE_HEADROOM_GB
      : Number.POSITIVE_INFINITY;
  for (const step of known ? CONTEXT_LADDER : CONTEXT_STEPS) {
    if (step > hardMax) continue;
    if (launchGB({ ...input, modelBytes, slots }, step) > budgetGB) continue;
    if (
      input.kv !== undefined &&
      step > AUTO_UNCONDITIONAL &&
      windowGB(input.kv, step, Math.max(1, Math.floor(slots))) > room
    ) {
      continue;
    }
    return step;
  }
  // Nothing on the ladder fit — give the smallest usable window the model allows.
  return Math.min(CONTEXT_FLOOR, hardMax);
}
