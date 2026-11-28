/**
 * GenServiceClient — the Node half of the generation worker. It makes the job's
 * module env ready ({@link ./locked-env}), launches worker.py in it
 * ({@link ./worker-command}), streams the job JSON to its stdin, parses
 * the worker's NDJSON {@link GenEvent}s, and resolves with the produced outputs.
 *
 * The process runtime is injected structurally (`spawnFn`) so it unit-tests in
 * plain Node against a fake worker — mirroring afm/stream.ts and
 * inference/supervisor.ts. The command it builds IS remote-capable: swap the
 * default local-uv `spawnFn` for one that runs the same argv over SSH and the
 * exact same NDJSON stream flows back, no protocol change.
 */
import { spawn as nodeSpawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { cacheRoot } from '@bobble/inference/paths';
import {
  ensureLockedEnv,
  type LockedEnv,
  type LockedEnvDeps,
  type LockedEnvSpec,
} from './locked-env.js';
import { type GenEvent, type GenJob, type GenOutput, NdjsonParser } from './protocol.js';
import {
  buildWorkerCommand,
  defaultWorkerEnv,
  resolveWorkerScript,
  type WorkerEnvId,
  workerEnvSpec,
  workerProcessEnv,
} from './worker-command.js';

/** Minimal stdin surface (write the job, then close). */
export interface GenWritable {
  write(data: string, cb?: (err?: Error | null) => void): void;
  end(): void;
  on(event: 'error', cb: (err: Error) => void): void;
}

/** Minimal readable surface (stdout / stderr). */
export interface GenReadable {
  on(event: 'data', cb: (chunk: Buffer | string) => void): void;
}

/** Structural child so tests inject a fake without spawning uv. */
export interface GenChildProcess {
  readonly pid?: number;
  stdin: GenWritable | null;
  stdout: GenReadable | null;
  stderr: GenReadable | null;
  on(event: 'error', cb: (err: Error) => void): void;
  on(event: 'exit', cb: (code: number | null, signal: string | null) => void): void;
  kill(signal?: NodeJS.Signals): void;
}

export type GenSpawnFn = (
  command: string,
  args: readonly string[],
  options: { env: NodeJS.ProcessEnv },
) => GenChildProcess;

/** Real spawn with piped stdio, adapted to {@link GenChildProcess}. */
export const defaultGenSpawn: GenSpawnFn = (command, args, options) =>
  nodeSpawn(command, args as string[], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: options.env,
  }) as unknown as GenChildProcess;

export class GenAbortError extends Error {
  constructor() {
    super('generation aborted');
    this.name = 'GenAbortError';
  }
}

/** Read fresh at each call (TypeScript keeps a property's narrowing across an await). */
const isAborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

/** Resolve an executable by scanning PATH (absolute path). Mirrors mlx-manager. */
async function resolveOnPath(
  name: string,
  pathEnv: string | undefined,
): Promise<string | undefined> {
  for (const dir of (pathEnv ?? '').split(delimiter)) {
    if (dir.length === 0) continue;
    const candidate = join(dir, name);
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {
      // keep scanning
    }
  }
  return undefined;
}

export interface GenServiceClientOptions {
  /** The `uv` binary path, for building an env. When unset it is resolved on PATH at first build. */
  readonly uvPath?: string;
  /** Explicit worker.py path (packaged app). Default = bundled `python/worker.py`. */
  readonly workerScript?: string;
  /** Where the module envs live (default `<support>/gen/envs`). */
  readonly envsRoot?: string;
  /** Injectable spawn (tests / a remote transport). Default: a local spawn. */
  readonly spawnFn?: GenSpawnFn;
  /** Injectable uv resolver (tests). Default: PATH probe. */
  readonly resolveUv?: () => Promise<string>;
  /**
   * Make the job's env ready (tests inject a fake). Default: {@link ensureLockedEnv},
   * which builds it from its hashed lock the first time and whenever the lock changes.
   */
  readonly ensureEnv?: (spec: LockedEnvSpec, deps: LockedEnvDeps) => Promise<LockedEnv>;
  /**
   * The worker just spawned for a job — its pid is what the app's memory guard
   * stops in place (SIGSTOP) when the machine is tight, and ends if that does
   * not help. Called once per `run`, before the first event.
   */
  readonly onChild?: (jobId: string, child: GenChildProcess) => void;
  /**
   * Environment variables for the worker on top of this process's, read at
   * each job. The app gives the workers its own Hugging Face cache here
   * (`HF_HOME`): with none, huggingface_hub writes every repo-id download into
   * the user's `~/.cache/huggingface`, out of Bobble's sight.
   */
  readonly workerEnv?: () => Readonly<Record<string, string>>;
}

export interface RunJobOptions {
  /** Called for EVERY worker event (start/download/progress/candidate/done/error/log). */
  readonly onEvent?: (event: GenEvent) => void;
  /** Aborts the job and SIGKILLs the worker. */
  readonly signal?: AbortSignal;
  /**
   * The env this job runs in (catalog `workerEnv`, via {@link workerEnvFor}).
   * Default: its backend's ({@link defaultWorkerEnv}).
   */
  readonly env?: WorkerEnvId;
}

/** `<support>/gen/envs`: one folder per module env. */
export function defaultEnvsRoot(): string {
  return join(cacheRoot(), 'gen', 'envs');
}

/**
 * Runs generation jobs by spawning the worker in its module's env. One client
 * can run many jobs (each `run()` spawns its own worker); serialization and
 * concurrency are the JobQueue's concern, not the client's.
 */
export class GenServiceClient {
  readonly #opts: GenServiceClientOptions;
  #uvPath: string | undefined;

  constructor(opts: GenServiceClientOptions = {}) {
    this.#opts = opts;
    this.#uvPath = opts.uvPath;
  }

  async #resolveUvPath(): Promise<string> {
    if (this.#uvPath !== undefined) return this.#uvPath;
    if (this.#opts.resolveUv !== undefined) {
      this.#uvPath = await this.#opts.resolveUv();
      return this.#uvPath;
    }
    const found = await resolveOnPath('uv', process.env.PATH);
    if (found === undefined) {
      throw new Error(
        'uv is required to install generation models. Install uv (https://docs.astral.sh/uv/) and retry.',
      );
    }
    this.#uvPath = found;
    return found;
  }

  /**
   * Run one job to completion. Resolves with the produced outputs on the worker's
   * terminal `done`; rejects on `error`, an unexpected exit, or abort.
   */
  async run(job: GenJob, options: RunJobOptions = {}): Promise<GenOutput[]> {
    if (isAborted(options.signal)) throw new GenAbortError();
    const workerScript = resolveWorkerScript(this.#opts.workerScript);
    /*
     * THE JOB'S OWN ENV. The backend decides it unless the model names its own
     * (Qwen-Image 2.1's port, the voice isolator's PyTorch). MEASURED long ago, from the Audio
     * Studio: a TTS job launched in the image env failed with "No module named
     * 'mlx_audio'" — the env has always been the job's, never a default.
     */
    const envId = options.env ?? defaultWorkerEnv(job.backend);
    const spec = workerEnvSpec(workerScript, envId);
    const onLine = (text: string): void =>
      options.onEvent?.({ event: 'log', jobId: job.id, text: `${text}\n` });
    const env = await (this.#opts.ensureEnv ?? ensureLockedEnv)(spec, {
      uvPath: () => this.#resolveUvPath(),
      root: this.#opts.envsRoot ?? defaultEnvsRoot(),
      onLine,
    });
    // The build took a while; an abort inside it must still stop the job.
    if (isAborted(options.signal)) throw new GenAbortError();
    const spawnFn = this.#opts.spawnFn ?? defaultGenSpawn;
    const processEnv = workerProcessEnv(env.dir, {
      ...process.env,
      ...(this.#opts.workerEnv?.() ?? {}),
    });
    const launch = buildWorkerCommand({ envDir: env.dir, workerScript });

    const outputs = await new Promise<GenOutput[]>((resolve, reject) => {
      let child: GenChildProcess;
      try {
        child = spawnFn(launch.command, launch.args, { env: processEnv });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      this.#opts.onChild?.(job.id, child);

      const parser = new NdjsonParser();
      let settled = false;
      let outputs: GenOutput[] | null = null;
      let errored: { message: string; recoverable?: boolean } | null = null;
      let stderrTail = '';

      const onAbort = (): void => {
        try {
          child.kill('SIGKILL');
        } catch {
          // already gone
        }
        settle(() => reject(new GenAbortError()));
      };

      const cleanup = (): void => {
        options.signal?.removeEventListener('abort', onAbort);
      };
      const settle = (fn: () => void): void => {
        if (settled) return;
        settled = true;
        cleanup();
        fn();
      };

      const handleEvent = (event: GenEvent): void => {
        options.onEvent?.(event);
        if (event.event === 'done') {
          outputs = [...event.outputs];
        } else if (event.event === 'error') {
          errored = { message: event.message, recoverable: event.recoverable };
        }
      };

      if (options.signal !== undefined) {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }

      child.stdout?.on('data', (chunk) => {
        for (const event of parser.push(String(chunk))) handleEvent(event);
      });
      child.stderr?.on('data', (chunk) => {
        const text = String(chunk);
        stderrTail = (stderrTail + text).slice(-2000);
        /*
         * SAY WHAT IT IS DOING. The protocol has always had a `log` event and
         * nothing ever produced one: stderr was collected here purely so a
         * FAILURE could quote it. Everything the worker says while it works —
         * uv provisioning a Python environment, HuggingFace fetching weights,
         * mflux loading a model — went into a buffer nobody read until it was
         * too late.
         *
         * MEASURED on the user's Mac with the weights already cached: 94 seconds
         * between pressing Generate and the first diffusion step, with the room
         * showing "Starting…" for all of it. The user reported the studio as "won't
         * work at all", and from the outside that is exactly what it looked
         * like. Advisory only — never parsed, only shown.
         */
        handleEvent({ event: 'log', jobId: job.id, text });
      });
      child.on('error', (err) => settle(() => reject(err)));
      child.on('exit', (code) => {
        for (const event of parser.flush()) handleEvent(event);
        if (errored !== null) {
          const e = errored as { message: string; recoverable?: boolean };
          settle(() => reject(new Error(e.message)));
          return;
        }
        if (outputs !== null) {
          const out = outputs as GenOutput[];
          settle(() => resolve(out));
          return;
        }
        const detail = stderrTail.trim().length > 0 ? `: ${stderrTail.trim().slice(-500)}` : '';
        settle(() =>
          reject(
            new Error(
              `gen worker exited (code ${code ?? 'null'}) without a done/error event${detail}`,
            ),
          ),
        );
      });

      // Send the job envelope, then close stdin.
      try {
        child.stdin?.on('error', (err) => settle(() => reject(err)));
        child.stdin?.write(`${JSON.stringify(job)}\n`, (err) => {
          if (err != null) settle(() => reject(err));
        });
        child.stdin?.end();
      } catch (err) {
        settle(() => reject(err instanceof Error ? err : new Error(String(err))));
      }
    });
    return outputs;
  }
}
