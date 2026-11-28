import { describe, expect, it, vi } from 'vitest';
import {
  GenAbortError,
  type GenChildProcess,
  GenServiceClient,
  type GenSpawnFn,
} from './client.ts';
import type { LockedEnvDeps, LockedEnvSpec } from './locked-env.ts';
import type { GenEvent, GenJob } from './protocol.ts';
import { resolveWorkerScript } from './worker-command.ts';

/** A controllable fake worker child that records what it was spawned with. */
class FakeChild implements GenChildProcess {
  pid = 4242;
  stdinData = '';
  stdinEnded = false;
  #stdoutCbs: ((chunk: string) => void)[] = [];
  #exitCbs: ((code: number | null, signal: string | null) => void)[] = [];
  #errorCbs: ((err: Error) => void)[] = [];
  killed: NodeJS.Signals | undefined;

  stdin = {
    write: (data: string, cb?: (err?: Error | null) => void) => {
      this.stdinData += data;
      cb?.(null);
    },
    end: () => {
      this.stdinEnded = true;
    },
    on: (_e: 'error', _cb: (err: Error) => void) => {},
  };
  stdout = {
    on: (_e: 'data', cb: (chunk: string) => void) => {
      this.#stdoutCbs.push(cb);
    },
  };
  stderr = {
    on: (_e: 'data', _cb: (chunk: string) => void) => {
      this.#stderrCb = _cb;
    },
  };
  #stderrCb: ((chunk: string) => void) | undefined;

  on(event: 'error' | 'exit', cb: never): void {
    if (event === 'exit')
      this.#exitCbs.push(cb as unknown as (c: number | null, s: string | null) => void);
    else this.#errorCbs.push(cb as unknown as (e: Error) => void);
  }
  kill(signal?: NodeJS.Signals): void {
    this.killed = signal;
  }

  // ---- test drivers ----
  emitStdout(text: string): void {
    for (const cb of this.#stdoutCbs) cb(text);
  }
  emitStderr(text: string): void {
    this.#stderrCb?.(text);
  }
  emitExit(code: number | null, signal: string | null = null): void {
    for (const cb of this.#exitCbs) cb(code, signal);
  }
  emitError(err: Error): void {
    for (const cb of this.#errorCbs) cb(err);
  }
}

const IMAGE_JOB: GenJob = {
  id: 'job-1',
  modality: 'image',
  backend: 'mflux',
  outputDir: '/out',
  image: {
    prompt: 'a crane',
    modelId: 'z-image-turbo',
    mfluxCommand: 'mflux-generate-z-image-turbo',
    seeds: [42],
    steps: 4,
    width: 256,
    height: 256,
    quantize: 4,
  },
};

/** A fake env layer: records each spec it was asked for, answers with a folder per env. */
function fakeEnvs(opts: { built?: boolean; fail?: string; slow?: Promise<void> } = {}) {
  const asked: LockedEnvSpec[] = [];
  const deps: LockedEnvDeps[] = [];
  const ensureEnv = vi.fn(async (spec: LockedEnvSpec, d: LockedEnvDeps) => {
    asked.push(spec);
    deps.push(d);
    // Only a build prints; an env that is ready says nothing.
    if (opts.built === true) d.onLine?.('Installed 41 packages in 180ms');
    if (opts.slow !== undefined) await opts.slow;
    if (opts.fail !== undefined) throw new Error(opts.fail);
    return {
      dir: `/envs/${spec.id}`,
      python: `/envs/${spec.id}/bin/python`,
      built: opts.built ?? false,
    };
  });
  return { ensureEnv, asked, deps };
}

function clientWith(
  child: FakeChild,
  opts: { envs?: ReturnType<typeof fakeEnvs>; workerEnv?: () => Record<string, string> } = {},
): { client: GenServiceClient; spawnFn: GenSpawnFn; envs: ReturnType<typeof fakeEnvs> } {
  const envs = opts.envs ?? fakeEnvs();
  const spawnFn: GenSpawnFn = vi.fn(() => child);
  const client = new GenServiceClient({
    uvPath: '/usr/bin/uv',
    spawnFn,
    envsRoot: '/envs',
    ensureEnv: envs.ensureEnv,
    ...(opts.workerEnv !== undefined ? { workerEnv: opts.workerEnv } : {}),
  });
  return { client, spawnFn, envs };
}

/** Every spawn, as [command, args, env]. */
const spawns = (spawnFn: GenSpawnFn): [string, string[], NodeJS.ProcessEnv][] =>
  (spawnFn as ReturnType<typeof vi.fn>).mock.calls.map((c) => [
    c[0] as string,
    c[1] as string[],
    c[2].env,
  ]);

/** `run()` is async (it resolves uv before spawning), so let the spawn + handler
 * wiring settle before driving the fake child — one macrotask drains the
 * microtasks the awaits queue. */
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('GenServiceClient.run', () => {
  it('launches worker.py as the env’s own interpreter — no uv at launch', async () => {
    const child = new FakeChild();
    const { client, spawnFn } = clientWith(child);
    const p = client.run(IMAGE_JOB);
    await flush();
    const [command, args, env] = spawns(spawnFn)[0] ?? ['', [], {}];
    expect(command).toBe('/envs/image/bin/python');
    expect(args).toEqual([resolveWorkerScript()]);
    expect(env.VIRTUAL_ENV).toBe('/envs/image');
    expect(env.PATH?.split(':')[0]).toBe('/envs/image/bin');
    child.emitStdout('{"event":"done","jobId":"job-1","outputs":[]}\n');
    child.emitExit(0);
    await expect(p).resolves.toEqual([]);
  });

  it('streams events and resolves with outputs on done', async () => {
    const child = new FakeChild();
    const { client, spawnFn } = clientWith(child);
    const events: GenEvent[] = [];

    const p = client.run(IMAGE_JOB, { onEvent: (e) => events.push(e) });
    await flush();

    // The job envelope was written to stdin and stdin closed.
    expect(child.stdinData).toContain('"id":"job-1"');
    expect(child.stdinEnded).toBe(true);
    // Spawned the env's python on worker.py.
    expect(spawnFn).toHaveBeenCalledWith(
      '/envs/image/bin/python',
      [resolveWorkerScript()],
      expect.objectContaining({ env: expect.objectContaining({ VIRTUAL_ENV: '/envs/image' }) }),
    );

    // Drive a realistic stream, split across chunk boundaries.
    child.emitStdout('{"event":"start","jobId":"job-1","total":4,"candidates":1}\n');
    child.emitStdout('{"event":"progress","jobId":"job-1","candidate":0,"step":1,"tot');
    child.emitStdout('al":4,"previewPath":"/out/steps/s.png"}\n');
    child.emitStdout(
      '{"event":"candidate","jobId":"job-1","index":0,"output":{"outputPath":"/out/o.png","modality":"image","model":"z-image-turbo","seed":42}}\n',
    );
    child.emitStdout(
      '{"event":"done","jobId":"job-1","outputs":[{"outputPath":"/out/o.png","modality":"image","model":"z-image-turbo","seed":42,"width":256,"height":256}]}\n',
    );
    child.emitExit(0);

    const outputs = await p;
    expect(outputs).toHaveLength(1);
    expect(outputs[0]?.outputPath).toBe('/out/o.png');
    expect(outputs[0]?.model).toBe('z-image-turbo');
    expect(events.map((e) => e.event)).toEqual(['start', 'progress', 'candidate', 'done']);
  });

  it('parses a trailing done line delivered without a newline before exit', async () => {
    const child = new FakeChild();
    const { client } = clientWith(child);
    const p = client.run(IMAGE_JOB);
    await flush();
    child.emitStdout('{"event":"done","jobId":"job-1","outputs":[]}'); // no newline
    child.emitExit(0);
    await expect(p).resolves.toEqual([]);
  });

  it('rejects with the worker error message on an error event', async () => {
    const child = new FakeChild();
    const { client } = clientWith(child);
    const p = client.run(IMAGE_JOB);
    await flush();
    child.emitStdout(
      '{"event":"error","jobId":"job-1","message":"CUDA not found","recoverable":false}\n',
    );
    child.emitExit(1);
    await expect(p).rejects.toThrow('CUDA not found');
  });

  it('rejects with stderr detail when the worker exits without a terminal event', async () => {
    const child = new FakeChild();
    const { client } = clientWith(child);
    const p = client.run(IMAGE_JOB);
    await flush();
    child.emitStderr('Traceback: boom');
    child.emitExit(1);
    await expect(p).rejects.toThrow(/without a done\/error event.*boom/s);
  });

  it('aborts: SIGKILLs the worker and rejects with GenAbortError', async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const { client } = clientWith(child);
    const p = client.run(IMAGE_JOB, { signal: controller.signal });
    await flush();
    controller.abort();
    await expect(p).rejects.toBeInstanceOf(GenAbortError);
    expect(child.killed).toBe('SIGKILL');
  });

  it('rejects immediately if the signal is already aborted', async () => {
    const child = new FakeChild();
    const { client, spawnFn } = clientWith(child);
    const controller = new AbortController();
    controller.abort();
    await expect(client.run(IMAGE_JOB, { signal: controller.signal })).rejects.toBeInstanceOf(
      GenAbortError,
    );
    expect(spawnFn).not.toHaveBeenCalled();
  });
});

describe('the job’s env', () => {
  const done = (child: FakeChild): void => {
    child.emitStdout('{"event":"done","jobId":"job-1","outputs":[]}\n');
    child.emitExit(0);
  };

  it('is the backend’s, from its lock beside worker.py, under the envs root', async () => {
    const child = new FakeChild();
    const { client, envs } = clientWith(child);
    const p = client.run({ ...IMAGE_JOB, backend: 'mlx-audio' });
    await flush();
    expect(envs.asked[0]).toMatchObject({ id: 'audio', python: '3.12' });
    expect(envs.asked[0]?.lockFile.endsWith('/python/locks/audio.lock.txt')).toBe(true);
    expect(envs.deps[0]?.root).toBe('/envs');
    done(child);
    await p;
  });

  it('is the model’s own when the job names one (Kokoro, Qwen-Image 2.1)', async () => {
    const child = new FakeChild();
    const { client, envs, spawnFn } = clientWith(child);
    const p = client.run({ ...IMAGE_JOB, backend: 'mlx-audio' }, { env: 'audio-isolator' });
    await flush();
    expect(envs.asked[0]?.id).toBe('audio-isolator');
    expect(spawns(spawnFn)[0]?.[0]).toBe('/envs/audio-isolator/bin/python');
    done(child);
    await p;
  });

  it('a backend with no locked env is refused before anything starts', async () => {
    const child = new FakeChild();
    const { client, spawnFn, envs } = clientWith(child);
    await expect(client.run({ ...IMAGE_JOB, backend: 'comfyui' })).rejects.toThrow(
      /no locked environment/,
    );
    expect(envs.ensureEnv).not.toHaveBeenCalled();
    expect(spawnFn).not.toHaveBeenCalled();
  });

  it('says what the install is doing, as log events', async () => {
    const child = new FakeChild();
    const { client } = clientWith(child, { envs: fakeEnvs({ built: true }) });
    const events: GenEvent[] = [];
    const p = client.run(IMAGE_JOB, { onEvent: (e) => events.push(e) });
    await flush();
    expect(events[0]).toMatchObject({
      event: 'log',
      text: expect.stringContaining('Installed 41 packages'),
    });
    done(child);
    await p;
  });

  it('an env that cannot be installed fails the job with the reason, and nothing is spawned', async () => {
    const child = new FakeChild();
    const { client, spawnFn } = clientWith(child, {
      envs: fakeEnvs({
        fail: 'the image environment could not be installed from its lock: no network',
      }),
    });
    await expect(client.run(IMAGE_JOB)).rejects.toThrow(/could not be installed from its lock/);
    expect(spawnFn).not.toHaveBeenCalled();
  });

  it('an abort while the env is being made never launches the worker', async () => {
    let release: () => void = () => {};
    const slow = new Promise<void>((r) => {
      release = r;
    });
    const child = new FakeChild();
    const { client, spawnFn } = clientWith(child, { envs: fakeEnvs({ slow }) });
    const controller = new AbortController();
    const p = client.run(IMAGE_JOB, { signal: controller.signal });
    await flush();
    controller.abort();
    release();
    await expect(p).rejects.toBeInstanceOf(GenAbortError);
    expect(spawnFn).not.toHaveBeenCalled();
  });

  it('gives the worker the app env (HF_HOME), read at each job', async () => {
    /*
     * MEASURED 2026-11-27: with no HF_HOME the image and voice workers wrote
     * their repo-id downloads (FLUX.2 klein 4-bit, Qwen3-TTS, Kokoro — ~9 GB in
     * two days) into the user's ~/.cache/huggingface.
     */
    let home = '/support/gen3d/hf';
    const first = new FakeChild();
    const { client, spawnFn } = clientWith(first, { workerEnv: () => ({ HF_HOME: home }) });
    const p = client.run(IMAGE_JOB);
    await flush();
    expect(spawns(spawnFn)[0]?.[2].HF_HOME).toBe('/support/gen3d/hf');
    done(first);
    await p;
    home = '/elsewhere/hf';
    const second = new FakeChild();
    (spawnFn as ReturnType<typeof vi.fn>).mockImplementation(() => second);
    const q = client.run(IMAGE_JOB);
    await flush();
    expect(spawns(spawnFn).at(-1)?.[2].HF_HOME).toBe('/elsewhere/hf');
    done(second);
    await q;
  });
});

describe('the worker says what it is doing', () => {
  /*
   * The user: the image studio "won't work at all". MEASURED on their Mac with the
   * weights already cached: 94 seconds between pressing Generate and step 1,
   * with the room showing "Starting…" throughout. Everything the worker said in
   * that window went into a buffer that was only read if the job FAILED.
   */
  it('emits a log event for each stderr chunk, not just on failure', async () => {
    const child = new FakeChild();
    const { client } = clientWith(child);
    const events: GenEvent[] = [];
    const p = client.run(IMAGE_JOB, { onEvent: (e) => events.push(e) });
    await flush();

    child.emitStderr('Fetching 12 files:  30%|###\n');
    child.emitStderr('Loading model…\n');
    child.emitStdout(`${JSON.stringify({ event: 'done', jobId: 'job-1', outputs: [] })}\n`);
    child.emitExit(0);
    await p;

    const logs = events.filter((e) => e.event === 'log');
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({ jobId: 'job-1', text: expect.stringContaining('Fetching') });
    expect(logs[1]).toMatchObject({ text: expect.stringContaining('Loading model') });
  });
});
