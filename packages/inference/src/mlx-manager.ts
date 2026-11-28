/**
 * MLX server manager (round-12 foundation) — the Apple-Silicon alternative to
 * the llama.cpp path. Mirrors {@link ./llamacpp-manager} (ensure a runtime) +
 * reuses {@link LlamaServerSupervisor} (lifecycle) for the `mlx_lm.server`
 * OpenAI-compatible server, launched via the same `uv` bootstrap the rest of the
 * app uses for isolated Python.
 *
 * Two things differ from llama.cpp and are encoded here (see round12-mlx.md §5):
 *   - **Launch:** `uv run --with mlx-lm mlx_lm.server --model <mlx-community repo>`.
 *     The model artifact is an `mlx-community/*` safetensors repo (NOT a GGUF),
 *     which `mlx_lm.server` auto-downloads into the HF cache on first launch.
 *   - **Health:** `mlx_lm.server` exposes NO `/health`; readiness is a 200 on
 *     `GET /v1/models`. It also emits no `timings` block, so TPS is computed
 *     CLIENT-side by @bobble/provider-mlx (this manager only owns lifecycle).
 *
 * `assembleMlxServerArgs` is pure + exported so the argv is inspectable/testable
 * without spawning anything (mirrors `assembleServerArgs`). MTP/EAGLE/mmproj do
 * not apply on MLX, so there is no exclusivity branch here.
 *
 * Electron-free; PATH resolution + spawn are the only I/O and are injectable.
 */
import { stat } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { LlamaServerSupervisor } from './supervisor.js';
import { type UvProbeChild, uvEnvCached, uvRunArgs } from './uv-run.js';

/**
 * Pinned `mlx-lm` version passed to uv `--with`. Bump deliberately; the ephemeral
 * `uv run --with mlx-lm==<pin>` form resolves + caches it (and its Metal wheels)
 * on first use, mirroring web-tools' `uvPythonRuntime` `--with` seam.
 *
 * Verified on this M5 Pro (2026-07): `uv run --with mlx-lm==0.29.1 --with
 * transformers==4.56.2 … import mlx_lm.server` → OK. (A NAKED `--with mlx-lm`
 * pulls the latest `transformers`, which import-fails mlx-lm's tokenizer
 * registration — hence both pins below.)
 *
 * BUMPED 2026-09-13: 0.29.1 predates the `qwen3_5` (0.30.7) and `gemma4`
 * (0.31.2) model modules — MEASURED from the wheels — so every `engine: 'mlx'`
 * catalog entry (the Qwen3.5 MLX-4bit twins, the Qwen3.6 OptiQ) failed to load
 * on this path while the other MLX engines, which all require mlx-lm ≥ 0.31.3,
 * ran them fine. 0.31.3 is what the engine venv already holds. Verified here:
 * `uv run --with mlx-lm==0.31.3 --with transformers==5.12.1 python -c "import
 * mlx_lm.server; from mlx_lm.models import qwen3_5, gemma4"` → OK.
 */
export const MLX_LM_PIN = '0.31.3';

/**
 * Pinned `transformers` version. `mlx_lm.server` import-breaks on too-new
 * `transformers` (an `AutoTokenizer.register` API skew), so pin it alongside
 * mlx-lm — the concrete fix a naked `--with mlx-lm` smoke uncovered. 5.12.1 is
 * the version the engine venv resolved beside mlx-lm 0.31.3 (import verified
 * above).
 */
export const TRANSFORMERS_PIN = '5.12.1';

/**
 * WHICH MLX SERVER a model runs on. `mlx-lm` is the default for every MLX
 * model; `mlx-vlm` is the one a model needs when mlx-lm cannot run it at all.
 *
 * DiffusionGemma is that case. It does not decode token by token: it denoises a
 * 256-token canvas at a time, and only mlx-vlm carries that sampler. Its own
 * server (`mlx_vlm.server`) streams the canvases and parses Gemma 4's tool
 * calls, so the engine is that server, pinned. MEASURED 2026-10-17 on a 24 GB
 * M5 Pro with mlx-community's 4-bit build: a 237-token reply in 3.6 s (70.6
 * tok/s), a tool call in 0.28 s (164 tok/s), prefill 560–890 tok/s.
 */
export type MlxServerKind = 'mlx-lm' | 'mlx-vlm';

/**
 * Pinned mlx-vlm for {@link MlxServerKind} `mlx-vlm`: 0.7.8 is the first
 * release with `diffusion_gemma` and the block-streaming diffusion server.
 */
export const MLX_VLM_PIN = '0.7.8';

/**
 * mlx-vlm's prefix cache, set for a model that fills most of the machine.
 *
 * Off by default upstream, which made every turn re-read the whole prompt —
 * MEASURED in the app on DiffusionGemma: 3.6–3.9k-token prompts, 0 cached, a
 * first token 4.7–12 s after Enter on every turn. On, it still stored nothing
 * on a 24 GB Mac: its automatic free-memory reserve (10% of the working set)
 * is more than a 16 GB model leaves, so each checkpoint was skipped. A 0.25 GB
 * reserve lets the conversation's checkpoint (264–472 MiB at ~3k tokens) be
 * kept, and turn 2's prefill went 1.47 s → 0.13 s (3,112 of 3,129 tokens
 * reused). Disk persistence stays off — it wrote 1.3 GB for two requests.
 *
 * ONE CHECKPOINT, NOT TWO. A 1.5 GB budget held two, and in the app beside the
 * 17.7 GB peak that took a 24 GB Mac to 5% free with swap nearly full on the
 * first turn (the OOM watchdog stopped the run). 0.6 GB keeps the latest turn's
 * prefix, which is the one the next turn extends.
 */
export const MLX_VLM_PREFIX_CACHE_ENV: Readonly<Record<string, string>> = {
  APC_ENABLED: '1',
  APC_DISK_ENABLED: '0',
  APC_MEMORY_MAX_GB: '0.6',
  APC_MEMORY_RESERVE_GB: '0.25',
  APC_EXACT_CACHE_ENTRIES: '1',
};

/** MLX is Apple-Silicon-only by construction (Metal). Gate the whole path on it. */
export function isMlxSupported(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): boolean {
  return platform === 'darwin' && arch === 'arm64';
}

export interface MlxServerArgsConfig {
  /** The MLX model — an `mlx-community/*` HF repo id or a local snapshot dir. */
  readonly repo: string;
  readonly host: string;
  readonly port: number;
  /** Same-family draft repo for speculative decoding (`--draft-model`); optional. */
  readonly draftRepo?: string;
  /** Draft tokens per step when a draft repo is set (mlx-lm default 3). */
  readonly numDraftTokens?: number;
  /** `mlx-lm` version pin for uv `--with` (default {@link MLX_LM_PIN}). */
  readonly mlxLmPin?: string;
  /** `transformers` version pin for uv `--with` (default {@link TRANSFORMERS_PIN}). */
  readonly transformersPin?: string;
  /** The server to run (default `mlx-lm`); see {@link MlxServerKind}. */
  readonly server?: MlxServerKind;
  /** Load the repo's own model code (`--trust-remote-code`); mlx-lm only. */
  readonly trustRemoteCode?: boolean;
  /** Python version uv provisions for the run (default 3.12). */
  readonly python?: string;
  /**
   * Launch with `uv run --offline`: a probe found the environment already in
   * uv's cache (see uv-run.ts), so the start needs no network.
   */
  readonly offline?: boolean;
}

/**
 * The `uv run` options that make `mlx_lm.server`'s environment — the Python and
 * both pins, everything between `run` and the command. The launch and its
 * offline probe both take it from here. Pure.
 */
export function mlxServerUvEnv(
  cfg: Pick<MlxServerArgsConfig, 'mlxLmPin' | 'transformersPin' | 'python' | 'server'> = {},
): string[] {
  // mlx-vlm brings the transformers it was released against; pinning ours
  // beside it would be a second opinion on the same dependency.
  if (cfg.server === 'mlx-vlm') {
    return ['--no-project', '--python', cfg.python ?? '3.12', '--with', `mlx-vlm==${MLX_VLM_PIN}`];
  }
  return [
    '--no-project',
    '--python',
    cfg.python ?? '3.12',
    '--with',
    `mlx-lm==${cfg.mlxLmPin ?? MLX_LM_PIN}`,
    '--with',
    `transformers==${cfg.transformersPin ?? TRANSFORMERS_PIN}`,
  ];
}

/**
 * Build the argv passed to the `uv` binary to launch `mlx_lm.server`. Pure.
 *
 * `uv run [--offline] --no-project --python <v> --with mlx-lm==<pin> --with
 * transformers==<pin> mlx_lm.server --model <repo> --host <h> --port <p>
 * [--draft-model <r> --num-draft-tokens <n>]`. Both pins are load-bearing (see
 * {@link MLX_LM_PIN} / {@link TRANSFORMERS_PIN}).
 */
export function assembleMlxServerArgs(cfg: MlxServerArgsConfig): string[] {
  if (cfg.server === 'mlx-vlm') {
    const command = [
      'mlx_vlm.server',
      '--model',
      cfg.repo,
      '--host',
      cfg.host,
      '--port',
      String(cfg.port),
    ];
    return uvRunArgs(mlxServerUvEnv(cfg), command, { offline: cfg.offline });
  }
  const command = [
    'mlx_lm.server',
    '--model',
    cfg.repo,
    '--host',
    cfg.host,
    '--port',
    String(cfg.port),
  ];
  if (cfg.trustRemoteCode === true) command.push('--trust-remote-code');
  if (cfg.draftRepo !== undefined && cfg.draftRepo.length > 0) {
    command.push(
      '--draft-model',
      cfg.draftRepo,
      '--num-draft-tokens',
      String(cfg.numDraftTokens ?? 3),
    );
  }
  return uvRunArgs(mlxServerUvEnv(cfg), command, { offline: cfg.offline });
}

/** How `mlx_lm.server` is reached (its command + provenance). */
export interface MlxRuntime {
  /** Absolute path (PATH probe) to the `uv` binary that launches the server. */
  readonly uvPath: string;
  readonly source: 'path';
}

/** Resolve an executable by scanning PATH (so we get an absolute path). */
async function resolveOnPath(
  name: string,
  pathEnv: string | undefined,
): Promise<string | undefined> {
  for (const dir of (pathEnv ?? '').split(delimiter)) {
    if (dir.length === 0) continue;
    const candidate = join(dir, name);
    try {
      const s = await stat(candidate);
      if (s.isFile()) return candidate;
    } catch {
      // not here; keep scanning
    }
  }
  return undefined;
}

export interface EnsureMlxOptions {
  /** PATH string to scan when probing uv (tests). Default `process.env.PATH`. */
  readonly pathEnv?: string;
}

/**
 * Ensure the MLX runtime is available; return how to invoke it.
 *
 * FOUNDATION: this resolves an existing `uv` on PATH (uv is how the whole app
 * provisions isolated Python — see web-tools). The auto-DOWNLOAD of uv (via
 * web-tools' `ensureUv`, so a machine without uv self-bootstraps) is DEFERRED to
 * keep this package free of web-tools' web-scraping deps; until then MLX asks the
 * user to install uv. `mlx-lm` itself needs no install step — the first
 * `uv run --with mlx-lm==<pin>` resolves + caches it.
 */
export async function ensureMlx(opts: EnsureMlxOptions = {}): Promise<MlxRuntime> {
  const uvPath = await resolveOnPath('uv', opts.pathEnv ?? process.env.PATH);
  if (uvPath === undefined) {
    throw new Error(
      'uv is required to run MLX models on Apple Silicon. Install uv ' +
        '(https://docs.astral.sh/uv/) and retry.',
    );
  }
  return { uvPath, source: 'path' };
}

export interface CreateMlxSupervisorOptions {
  /** The `uv` binary path (from {@link ensureMlx}). */
  readonly uvPath: string;
  /** The MLX model repo/dir passed to `mlx_lm.server --model`. */
  readonly repo: string;
  readonly host?: string;
  readonly port?: number;
  readonly draftRepo?: string;
  readonly mlxLmPin?: string;
  readonly transformersPin?: string;
  /** Load the repo's own model code; see {@link MlxServerArgsConfig.trustRemoteCode}. */
  readonly trustRemoteCode?: boolean;
  /** The server to run (default `mlx-lm`); see {@link MlxServerKind}. */
  readonly server?: MlxServerKind;
  /** How often `/health` is asked once the server is up (0 = never); see {@link watchMlxLiveness}. */
  readonly livenessEveryMs?: number;
  /**
   * Health timeout. Longer than llama.cpp's default: first launch resolves uv +
   * `mlx-lm` (and Metal wheels) AND loads multi-GB weights into unified memory
   * before the socket answers.
   */
  readonly healthTimeoutMs?: number;
  /**
   * Once the server is up: the env it runs in and a uv spawn like its own,
   * for the app to retire the env it superseded (uv-envs.ts keepOneUvEnv).
   */
  readonly onEnvUsed?: (start: (args: string[]) => UvProbeChild, env: readonly string[]) => void;
}

/**
 * Build a supervisor for `mlx_lm.server`, reusing {@link LlamaServerSupervisor}'s
 * crash-restart/backoff/dispose skeleton via its `buildArgsFn` + `healthPath`
 * seams: the command is `uv`, the args launch `mlx_lm.server`, and readiness is
 * probed on `/v1/models` (no `/health`).
 *
 * OFFLINE FIRST, via `beforeSpawn`: before every spawn — the first, each
 * restart, a resume — a silent `uv run --offline` probe asks whether the pinned
 * environment is all on disk, and when it is the server launches `--offline`.
 * Without it uv re-resolves both pins against PyPI once its index cache is ten
 * minutes old, and a Mac with no network could not load an MLX model it had
 * run an hour before. Not cached → online, exactly as before (uv-run.ts).
 */
export function createMlxSupervisor(
  opts: CreateMlxSupervisorOptions & {
    readonly spawnFn?: ConstructorParameters<typeof LlamaServerSupervisor>[0]['spawnFn'];
    readonly fetchImpl?: typeof fetch;
    readonly now?: () => number;
  },
): LlamaServerSupervisor {
  const host = opts.host ?? '127.0.0.1';
  const uvEnv = mlxServerUvEnv({
    mlxLmPin: opts.mlxLmPin,
    ...(opts.transformersPin !== undefined ? { transformersPin: opts.transformersPin } : {}),
    ...(opts.server !== undefined ? { server: opts.server } : {}),
  });
  let offline = false;
  let lastRun: ((args: string[]) => UvProbeChild) | undefined;
  const supervisor = new LlamaServerSupervisor({
    serverPath: opts.uvPath,
    modelPath: opts.repo, // unused by buildArgsFn; kept for logging/parity
    // uv runs the server as its child: signal the group, or a kill orphans it.
    processGroup: true,
    ...(opts.server === 'mlx-vlm' ? { env: { ...process.env, ...MLX_VLM_PREFIX_CACHE_ENV } } : {}),
    launchMode: 'fast-text', // placeholder — buildArgsFn overrides the argv
    host,
    port: opts.port,
    healthPath: '/v1/models',
    healthTimeoutMs: opts.healthTimeoutMs ?? 180_000,
    beforeSpawn: async (run) => {
      lastRun = run;
      offline = await uvEnvCached(run, uvEnv);
    },
    buildArgsFn: (port) =>
      assembleMlxServerArgs({
        repo: opts.repo,
        host,
        port,
        draftRepo: opts.draftRepo,
        mlxLmPin: opts.mlxLmPin,
        ...(opts.transformersPin !== undefined ? { transformersPin: opts.transformersPin } : {}),
        ...(opts.trustRemoteCode === true ? { trustRemoteCode: true } : {}),
        ...(opts.server !== undefined ? { server: opts.server } : {}),
        offline,
      }),
    spawnFn: opts.spawnFn,
    fetchImpl: opts.fetchImpl,
    now: opts.now,
  });
  if (opts.server !== 'mlx-vlm' && opts.livenessEveryMs !== 0) {
    watchMlxLiveness(supervisor, opts.fetchImpl ?? fetch, opts.livenessEveryMs ?? 15_000);
  }
  const onEnvUsed = opts.onEnvUsed;
  if (onEnvUsed !== undefined) {
    supervisor.on((event) => {
      if (event.type === 'ready' && lastRun !== undefined) onEnvUsed(lastRun, uvEnv);
    });
  }
  return supervisor;
}

/**
 * A DEAD GENERATION THREAD IS A DEAD SERVER. mlx_lm.server 0.32+ keeps its process and
 * its `/v1/models` alive after its generation thread dies, and answers every request
 * "generation thread died". MEASURED 2026-11-17 in the app: SenseNova-Loop 9B after a
 * 25-minute turn was stopped at its cap; the next chat failed in 22 s, and nothing would
 * have restarted it, since the supervisor restarts on process exit. Its `/health` says
 * 503 then: two in a row recycle the child, and the supervisor's own restart brings a
 * fresh one. A server with no `/health` (older mlx-lm, 404) is never touched.
 * Returns a stop function; the timer never keeps the process alive.
 */
export function watchMlxLiveness(
  supervisor: Pick<LlamaServerSupervisor, 'running' | 'parked' | 'healthUrl' | 'recycle' | 'on'>,
  fetchImpl: typeof fetch = fetch,
  everyMs = 15_000,
): () => void {
  let bad = 0;
  let busy = false;
  const timer = setInterval(() => {
    if (busy || !supervisor.running || supervisor.parked) {
      bad = 0;
      return;
    }
    busy = true;
    const url = supervisor.healthUrl.replace(/\/v1\/models$/, '/health');
    fetchImpl(url, { signal: AbortSignal.timeout(5_000) })
      .then((res) => {
        bad = res.status === 503 ? bad + 1 : 0;
        if (bad >= 2) {
          bad = 0;
          supervisor.recycle();
        }
      })
      .catch(() => {
        // Busy, starting or gone: no answer is not a dead thread.
      })
      .finally(() => {
        busy = false;
      });
  }, everyMs);
  timer.unref?.();
  const off = supervisor.on((event) => {
    if (event.type === 'exit') stop();
  });
  function stop(): void {
    clearInterval(timer);
    off();
  }
  return stop;
}
