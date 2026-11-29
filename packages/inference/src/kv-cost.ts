/**
 * WHAT A TOKEN OF CONTEXT REALLY COSTS, read from the model file.
 *
 * The window sizing used one heuristic for every model — KV ≈ 20% of the weights
 * per 32k tokens — which is roughly right for a dense model and far off for the
 * models that matter most here:
 *
 *  - SLIDING WINDOW (Spark-X2.6, Gemma): most layers keep only the last few
 *    hundred tokens. MEASURED, Spark-X2.6 4B at a 204,800-token window
 *    (llama.cpp b11756's own allocation log): 9 of 36 layers keep the whole
 *    history, 7,200 MiB = exactly 36 KiB per token; the other 27 keep 1,024
 *    cells = 108 MiB, whatever the window. The heuristic would have said ~4x.
 *  - HYBRID (Qwen3.5/3.8 `qwen35`): only every `full_attention_interval`-th
 *    layer holds a growing cache; the rest carry a fixed recurrent state.
 *  - LOOPED (NVIDIA's Dory, `dory`): the file's 72 layers are input, looped and
 *    output blocks, and the looped block runs `num_loops` times, each pass with
 *    its own cache (`recurrent_kv_cache_mode: per_loop`). A `layer_pattern`
 *    string says per layer: `*` full, `S` sliding, `-` no attention. Read as 72
 *    full layers it came to 288 KiB a token; it is 24 full layers at 4 loops,
 *    96 KiB, plus 72 window layers fixed at ~452 MiB (NVIDIA's dory.cpp).
 *
 * The user, on hearing a 64k window costs Spark 2.4 GB: "budgeting 12gb for
 * model we can have a ~200k context window? that's incredibly usable". It is —
 * if the app knows it. Pure; the header is read by gguf-header.ts.
 */

export interface KvCost {
  /** Bytes per token of context, across every layer that keeps the whole history. */
  readonly bytesPerToken: number;
  /** Bytes that do not grow with the window (sliding-window layers). */
  readonly fixedBytes: number;
  readonly fullLayers: number;
  readonly windowLayers: number;
  /** Bytes per token the sliding-window layers would cost at full size (`--swa-full`). */
  readonly windowBytesPerToken?: number;
  /** Layers with no attention cache at all: a recurrent or convolution state. */
  readonly recurrentLayers?: number;
  /** The window the model was trained for (`<arch>.context_length`), when the file says. */
  readonly trainedContext?: number;
}

/** The header keys {@link kvCostFromMeta} reads for an architecture. */
export function kvCostKeys(arch: string): string[] {
  return [
    `${arch}.block_count`,
    `${arch}.embedding_length`,
    `${arch}.attention.head_count`,
    `${arch}.attention.head_count_kv`,
    `${arch}.attention.key_length`,
    `${arch}.attention.value_length`,
    `${arch}.attention.sliding_window`,
    `${arch}.attention.sliding_window_pattern`,
    `${arch}.full_attention_interval`,
    `${arch}.context_length`,
    ...loopKeys(arch),
  ];
}

/** The header STRINGS {@link kvCostFromMeta} reads (a looped model's layout). */
export function kvCostStringKeys(arch: string): string[] {
  return [`${arch}.layer_pattern`, `${arch}.recurrent_kv_cache_mode`];
}

/** The numeric keys of a looped model, read alongside {@link kvCostKeys}. */
function loopKeys(arch: string): string[] {
  return [
    `${arch}.input_layer_count`,
    `${arch}.recurrent_layer_count`,
    `${arch}.output_layer_count`,
    `${arch}.num_loops`,
  ];
}

/** llama.cpp sizes a sliding-window cache at the window plus one micro-batch. */
const UBATCH = 512;

const at = (v: number | number[] | undefined, i: number): number | undefined =>
  Array.isArray(v) ? v[i] : v;

/**
 * The KV cost from a GGUF's numeric metadata, at `bytesPerValue` per K/V element
 * (2 = f16, the default cache type). Null when the header does not say enough
 * (no layer count or KV heads) — the caller keeps its heuristic then.
 */
export function kvCostFromMeta(
  meta: Readonly<Record<string, number | number[]>>,
  arch: string,
  bytesPerValue = 2,
  strings: Readonly<Record<string, string>> = {},
): KvCost | null {
  const looped = loopedKvCost(meta, arch, bytesPerValue, strings);
  if (looped !== undefined) return looped;
  const layers = at(meta[`${arch}.block_count`], 0);
  const kvHeads = meta[`${arch}.attention.head_count_kv`];
  if (layers === undefined || layers <= 0 || kvHeads === undefined) return null;
  const heads = meta[`${arch}.attention.head_count`];
  const embd = at(meta[`${arch}.embedding_length`], 0);
  const window = at(meta[`${arch}.attention.sliding_window`], 0) ?? 0;
  const pattern = meta[`${arch}.attention.sliding_window_pattern`];
  const interval = at(meta[`${arch}.full_attention_interval`], 0);

  let bytesPerToken = 0;
  let fixedBytes = 0;
  let fullLayers = 0;
  let windowLayers = 0;
  let windowBytesPerToken = 0;
  let recurrentLayers = 0;
  for (let i = 0; i < layers; i++) {
    const h = at(kvHeads, i) ?? 0;
    // A recurrent / linear-attention / convolution layer: no growing cache.
    if (h <= 0) {
      recurrentLayers++;
      continue;
    }
    // Hybrid: only every interval-th layer attends over the whole history.
    if (interval !== undefined && interval > 1 && (i + 1) % interval !== 0) {
      recurrentLayers++;
      continue;
    }
    const headCount = at(heads, i);
    const defaultDim = embd !== undefined && headCount ? embd / headCount : 0;
    const k = at(meta[`${arch}.attention.key_length`], i) ?? defaultDim;
    const v = at(meta[`${arch}.attention.value_length`], i) ?? k;
    if (k <= 0) return null;
    const perToken = h * (k + v) * bytesPerValue;
    // Pattern: a bool per layer (true = sliding), or a period p (p-1 sliding, then one full).
    const sliding =
      window > 0 &&
      (Array.isArray(pattern)
        ? pattern[i] === 1
        : typeof pattern === 'number' && pattern > 1
          ? i % pattern < pattern - 1
          : false);
    if (sliding) {
      fixedBytes += perToken * (window + UBATCH);
      windowBytesPerToken += perToken;
      windowLayers++;
    } else {
      bytesPerToken += perToken;
      fullLayers++;
    }
  }
  if (fullLayers === 0 && windowLayers === 0) return null;
  const trained = at(meta[`${arch}.context_length`], 0);
  return {
    bytesPerToken,
    fixedBytes,
    fullLayers,
    windowLayers,
    ...(windowLayers > 0 ? { windowBytesPerToken } : {}),
    ...(recurrentLayers > 0 ? { recurrentLayers } : {}),
    ...(trained !== undefined && trained > 0 ? { trainedContext: trained } : {}),
  };
}

/**
 * A SLIDING WINDOW AND A RECURRENT STATE IN ONE MODEL (LFM3 and the models
 * built on it: 13 convolution layers, 5 window layers of 256, 6 full).
 *
 * llama-server (b11960) keeps a slot's cache for the next request only when
 * its oldest position is within a window of where the request parts from it.
 * A recurrent state holds just its newest position, so for such a model the
 * live cache NEVER qualifies, and only a checkpoint a whole window back does.
 * MEASURED 2026-11-29, LFM3-Omni 2B: a prime that ended exactly where the turn
 * went on still had the turn re-read everything ("forcing full prompt
 * re-processing due to lack of cache data"), and a picture prime left 289 of
 * 536 tokens to read. With `--swa-full` the window layers keep every position,
 * the rule passes, and the same turn read 19 tokens in 22 ms.
 *
 * Not for a looped model: its window state is already hundreds of MiB (Dory).
 */
export function needsFullWindow(kv: KvCost): boolean {
  return kv.windowLayers > 0 && (kv.recurrentLayers ?? 0) > 0;
}

/** The cost with the window layers kept at full size (`--swa-full`). Pure. */
export function withFullWindow(kv: KvCost): KvCost {
  const extra = kv.windowBytesPerToken ?? 0;
  if (kv.windowLayers === 0 || extra === 0) return kv;
  return {
    ...kv,
    bytesPerToken: kv.bytesPerToken + extra,
    fixedBytes: 0,
    fullLayers: kv.fullLayers + kv.windowLayers,
    windowLayers: 0,
  };
}

/**
 * A looped model's cost (Dory): the virtual layers llama.cpp builds — input,
 * then the looped block once per loop, then output — each keeping its own
 * cache per its `layer_pattern` character; with `last_loop` the passes of a
 * looped layer share one cache. Undefined when the file is not laid out so.
 */
function loopedKvCost(
  meta: Readonly<Record<string, number | number[]>>,
  arch: string,
  bytesPerValue: number,
  strings: Readonly<Record<string, string>>,
): KvCost | null | undefined {
  const pattern = strings[`${arch}.layer_pattern`];
  const [input, recurrent, output, loops] = loopKeys(arch).map((k) => at(meta[k], 0));
  if (
    pattern === undefined ||
    input === undefined ||
    recurrent === undefined ||
    output === undefined ||
    loops === undefined ||
    pattern.length !== input + recurrent + output ||
    loops < 1
  ) {
    return undefined;
  }
  const kvHeads = at(meta[`${arch}.attention.head_count_kv`], 0);
  const k = at(meta[`${arch}.attention.key_length`], 0);
  const v = at(meta[`${arch}.attention.value_length`], 0) ?? k;
  const window = at(meta[`${arch}.attention.sliding_window`], 0) ?? 0;
  if (kvHeads === undefined || kvHeads <= 0 || k === undefined || k <= 0 || v === undefined) {
    return null;
  }
  const passes = strings[`${arch}.recurrent_kv_cache_mode`] === 'last_loop' ? 1 : loops;
  const perToken = kvHeads * (k + v) * bytesPerValue;
  let bytesPerToken = 0;
  let fixedBytes = 0;
  let fullLayers = 0;
  let windowLayers = 0;
  for (let p = 0; p < pattern.length; p++) {
    const kind = pattern[p];
    if (kind === '-') continue;
    const times = p >= input && p < input + recurrent ? passes : 1;
    if (kind === 'S' && window > 0) {
      fixedBytes += perToken * (window + UBATCH) * times;
      windowLayers += times;
    } else {
      bytesPerToken += perToken * times;
      fullLayers += times;
    }
  }
  if (fullLayers === 0 && windowLayers === 0) return null;
  const trained = at(meta[`${arch}.context_length`], 0);
  return {
    bytesPerToken,
    fixedBytes,
    fullLayers,
    windowLayers,
    ...(trained !== undefined && trained > 0 ? { trainedContext: trained } : {}),
  };
}
