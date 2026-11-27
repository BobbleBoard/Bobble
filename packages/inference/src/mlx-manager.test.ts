import { describe, expect, it, vi } from 'vitest';
import {
  assembleMlxServerArgs,
  createMlxSupervisor,
  ensureMlx,
  isMlxSupported,
  MLX_LM_PIN,
  MLX_VLM_PIN,
  MLX_VLM_PREFIX_CACHE_ENV,
  mlxServerUvEnv,
  TRANSFORMERS_PIN,
  watchMlxLiveness,
} from './mlx-manager.js';
import type { LlamaChildProcess } from './supervisor.js';

describe('assembleMlxServerArgs', () => {
  it('builds the `uv run … mlx_lm.server` argv with model/host/port', () => {
    const args = assembleMlxServerArgs({
      repo: 'mlx-community/Qwen3.5-4B-MLX-4bit',
      host: '127.0.0.1',
      port: 9999,
    });
    expect(args).toContain('run');
    expect(args).toContain('mlx_lm.server');
    // uv resolves + caches the pinned mlx-lm on first run. Both pins are needed:
    // a naked mlx-lm pulls a too-new transformers that import-breaks the server.
    expect(args).toContain(`mlx-lm==${MLX_LM_PIN}`);
    expect(args.some((a) => a.startsWith('transformers=='))).toBe(true);
    // --model <repo> --host <h> --port <p> in order.
    expect(args.slice(args.indexOf('--model'), args.indexOf('--model') + 2)).toEqual([
      '--model',
      'mlx-community/Qwen3.5-4B-MLX-4bit',
    ]);
    expect(args.slice(args.indexOf('--port'), args.indexOf('--port') + 2)).toEqual([
      '--port',
      '9999',
    ]);
    // No draft-model unless requested (no MTP/EAGLE on MLX).
    expect(args).not.toContain('--draft-model');
  });

  it('adds classic draft-model speculative decoding when a draft repo is given', () => {
    const args = assembleMlxServerArgs({
      repo: 'mlx-community/Qwen3.6-27B-OptiQ-4bit',
      host: '127.0.0.1',
      port: 8000,
      draftRepo: 'mlx-community/Qwen3.5-2B-MLX-4bit',
      numDraftTokens: 4,
    });
    expect(args.slice(args.indexOf('--draft-model'), args.indexOf('--draft-model') + 2)).toEqual([
      '--draft-model',
      'mlx-community/Qwen3.5-2B-MLX-4bit',
    ]);
    expect(args).toContain('--num-draft-tokens');
    expect(args[args.indexOf('--num-draft-tokens') + 1]).toBe('4');
  });

  it("runs a model's own code only when asked, on its own pins (SenseNova-Loop)", () => {
    const base = {
      repo: '/lib/LLM/MLX/netprojects__sensenova-loop-9b-mlx-6bit',
      host: '127.0.0.1',
      port: 8000,
    };
    expect(assembleMlxServerArgs(base)).not.toContain('--trust-remote-code');
    const args = assembleMlxServerArgs({
      ...base,
      trustRemoteCode: true,
      mlxLmPin: '0.32.2',
      transformersPin: '5.23.0',
    });
    expect(args).toContain('--trust-remote-code');
    expect(args).toContain('mlx-lm==0.32.2');
    expect(args).toContain('transformers==5.23.0');
    // mlx-vlm's server never gets the flag.
    expect(
      assembleMlxServerArgs({ ...base, server: 'mlx-vlm', trustRemoteCode: true }),
    ).not.toContain('--trust-remote-code');
  });
});

describe('isMlxSupported', () => {
  it('is true only on darwin + arm64', () => {
    expect(isMlxSupported('darwin', 'arm64')).toBe(true);
    expect(isMlxSupported('darwin', 'x64')).toBe(false);
    expect(isMlxSupported('linux', 'arm64')).toBe(false);
    expect(isMlxSupported('win32', 'arm64')).toBe(false);
  });
});

describe('ensureMlx', () => {
  it('resolves uv from PATH', async () => {
    // Point the probe at a fake PATH dir that (by name) contains no uv → error…
    await expect(ensureMlx({ pathEnv: '/nonexistent-path-xyz' })).rejects.toThrow(/uv is required/);
  });
});

describe('the offline launch', () => {
  it('is the same argv with --offline straight after `run`', () => {
    const cfg = { repo: 'mlx-community/Qwen3.5-4B-MLX-4bit', host: '127.0.0.1', port: 9999 };
    const online = assembleMlxServerArgs(cfg);
    expect(online).not.toContain('--offline');
    expect(assembleMlxServerArgs({ ...cfg, offline: true })).toEqual([
      'run',
      '--offline',
      ...online.slice(1),
    ]);
  });

  it('launches in exactly the env the probe asks about (both pins, same Python)', () => {
    const env = mlxServerUvEnv();
    expect(env).toEqual([
      '--no-project',
      '--python',
      '3.12',
      '--with',
      `mlx-lm==${MLX_LM_PIN}`,
      '--with',
      `transformers==${TRANSFORMERS_PIN}`,
    ]);
    const args = assembleMlxServerArgs({ repo: 'r', host: 'h', port: 1 });
    expect(args.slice(1, args.indexOf('mlx_lm.server'))).toEqual(env);
    expect(mlxServerUvEnv({ mlxLmPin: '9.9.9' })).toContain('mlx-lm==9.9.9');
  });
});

/**
 * A child that can actually EXIT. This used to be `on: () => {}` /
 * `kill: () => {}` — a stub that could never fire 'exit', so dispose() only
 * ever returned because it gave up waiting. That was invisible until dispose
 * started waiting for the real exit (the model-switch fix), at which point the
 * createMlxSupervisor test timed out against a supervisor that was behaving
 * correctly. A fake process that cannot die is not a useful fake. `exitCode`
 * set = exits by itself at once (the offline probe); unset = runs until killed.
 */
function fakeChild(exitCode?: number): LlamaChildProcess {
  const listeners = new Map<string, (...a: unknown[]) => void>();
  return {
    pid: 4242,
    stdout: { on: () => {} },
    stderr: { on: () => {} },
    on: (event: string, cb: (...a: unknown[]) => void) => {
      listeners.set(event, cb);
      if (event === 'exit' && exitCode !== undefined) queueMicrotask(() => cb(exitCode, null));
    },
    kill: () => {
      queueMicrotask(() => listeners.get('exit')?.(0, 'SIGTERM'));
    },
  } as unknown as LlamaChildProcess;
}

/** A spawn whose probe (`uv run --offline … python -c ''`) exits `probeExit`. */
function fakeUv(probeExit: number): {
  spawnFn: (cmd: string, args: string[]) => LlamaChildProcess;
  probes: string[][];
  launches: { cmd: string; args: string[] }[];
} {
  const probes: string[][] = [];
  const launches: { cmd: string; args: string[] }[] = [];
  const spawnFn = (cmd: string, args: string[]): LlamaChildProcess => {
    if (args.at(-1) === '' && args.at(-2) === '-c') {
      probes.push(args);
      return fakeChild(probeExit);
    }
    launches.push({ cmd, args });
    return fakeChild();
  };
  return { spawnFn, probes, launches };
}

const healthy = (fetched: string[] = []): typeof fetch =>
  (async (url: string) => {
    fetched.push(String(url));
    return { ok: true } as Response;
  }) as unknown as typeof fetch;

describe('createMlxSupervisor', () => {
  it('reuses the supervisor with MLX argv (uv command) + a /v1/models health probe', async () => {
    const fetched: string[] = [];
    const uv = fakeUv(1);
    const sup = createMlxSupervisor({
      uvPath: '/usr/local/bin/uv',
      repo: 'mlx-community/Qwen3.5-4B-MLX-4bit',
      port: 8123,
      spawnFn: uv.spawnFn,
      fetchImpl: healthy(fetched),
    });

    await sup.start();
    // Health URL uses /v1/models (mlx_lm.server has no /health); the fixed port
    // is assigned at start().
    expect(sup.healthUrl).toBe('http://127.0.0.1:8123/v1/models');
    // The command spawned is `uv`, with the mlx_lm.server argv.
    expect(uv.launches).toHaveLength(1);
    expect(uv.launches[0]?.cmd).toBe('/usr/local/bin/uv');
    expect(uv.launches[0]?.args).toContain('mlx_lm.server');
    expect(uv.launches[0]?.args).toContain('mlx-community/Qwen3.5-4B-MLX-4bit');
    expect(fetched.some((u) => u.endsWith('/v1/models'))).toBe(true);
    await sup.dispose();
  });

  it('launches --offline when the probe finds the env on disk', async () => {
    const uv = fakeUv(0);
    const sup = createMlxSupervisor({
      uvPath: '/usr/local/bin/uv',
      repo: 'mlx-community/Qwen3.5-4B-MLX-4bit',
      port: 8124,
      spawnFn: uv.spawnFn,
      fetchImpl: healthy(),
    });
    await sup.start();
    // The probe asked about the server's own env, through the same uv.
    expect(uv.probes).toEqual([['run', '--offline', ...mlxServerUvEnv(), 'python', '-c', '']]);
    const launched = uv.launches[0]?.args ?? [];
    expect(launched.slice(0, 2)).toEqual(['run', '--offline']);
    expect(launched).toEqual(
      assembleMlxServerArgs({
        repo: 'mlx-community/Qwen3.5-4B-MLX-4bit',
        host: '127.0.0.1',
        port: 8124,
        offline: true,
      }),
    );
    // The panel's "current command" is what actually ran.
    expect(sup.argv()).toEqual(launched);
    await sup.dispose();
  });

  it('launches online, exactly as before, when the probe fails (nothing cached yet)', async () => {
    const uv = fakeUv(2);
    const sup = createMlxSupervisor({
      uvPath: '/usr/local/bin/uv',
      repo: 'mlx-community/Qwen3.5-4B-MLX-4bit',
      port: 8125,
      spawnFn: uv.spawnFn,
      fetchImpl: healthy(),
    });
    await sup.start();
    expect(uv.probes).toHaveLength(1);
    expect(uv.launches[0]?.args).toEqual(
      assembleMlxServerArgs({
        repo: 'mlx-community/Qwen3.5-4B-MLX-4bit',
        host: '127.0.0.1',
        port: 8125,
      }),
    );
    expect(uv.launches[0]?.args).not.toContain('--offline');
    await sup.dispose();
  });

  it('once the server is up, hands over its env and the uv spawn it launched with', async () => {
    const uv = fakeUv(0);
    const used: { env: readonly string[]; start: (a: string[]) => unknown }[] = [];
    const sup = createMlxSupervisor({
      uvPath: '/usr/local/bin/uv',
      repo: 'mlx-community/Qwen3.5-4B-MLX-4bit',
      port: 8126,
      spawnFn: uv.spawnFn,
      fetchImpl: healthy(),
      onEnvUsed: (start, env) => used.push({ start, env }),
    });
    await sup.start();
    expect(used).toHaveLength(1);
    expect(used[0]?.env).toEqual(mlxServerUvEnv());
    used[0]?.start(['run', '--offline', 'x', 'python', '-c', '']);
    expect(uv.probes.at(-1)).toEqual(['run', '--offline', 'x', 'python', '-c', '']);
    await sup.dispose();
  });
});

describe('the mlx-vlm server (DiffusionGemma)', () => {
  it('launches mlx_vlm.server from the pinned mlx-vlm, with no mlx-lm or transformers pins', () => {
    const args = assembleMlxServerArgs({
      repo: '/lib/LLM/MLX/diffusiongemma',
      host: '127.0.0.1',
      port: 8123,
      server: 'mlx-vlm',
    });
    expect(args).toContain(`mlx-vlm==${MLX_VLM_PIN}`);
    expect(args.join(' ')).not.toMatch(/mlx-lm==|transformers==/);
    const at = args.indexOf('mlx_vlm.server');
    expect(args.slice(at)).toEqual([
      'mlx_vlm.server',
      '--model',
      '/lib/LLM/MLX/diffusiongemma',
      '--host',
      '127.0.0.1',
      '--port',
      '8123',
    ]);
  });

  it('leaves the default server mlx-lm', () => {
    const args = assembleMlxServerArgs({ repo: 'mlx-community/x', host: 'h', port: 1 });
    expect(args).toContain('mlx_lm.server');
    expect(args.join(' ')).not.toContain('mlx-vlm');
  });
});

describe('mlx-vlm keeps the conversation’s prefix', () => {
  it('starts mlx_vlm.server with its prefix cache on, in memory, with a reserve a 16 GB model leaves room for', () => {
    const seen: Array<Record<string, string | undefined>> = [];
    const sup = createMlxSupervisor({
      uvPath: '/bin/uv',
      repo: '/lib/dg',
      server: 'mlx-vlm',
      spawnFn: (_cmd, _args, o) => {
        seen.push(o.env);
        throw new Error('no spawn in a unit test');
      },
    });
    void sup.start().catch(() => undefined);
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        void sup.dispose();
        const env = seen.at(-1) ?? {};
        expect(env.APC_ENABLED).toBe(MLX_VLM_PREFIX_CACHE_ENV.APC_ENABLED);
        expect(env.APC_DISK_ENABLED).toBe('0');
        expect(Number(env.APC_MEMORY_RESERVE_GB)).toBeLessThan(0.5);
        resolve();
      }, 50);
    });
  });
});

describe('watchMlxLiveness', () => {
  const fakeSupervisor = () => {
    const calls = { recycled: 0 };
    const listeners: ((e: { type: string }) => void)[] = [];
    return {
      calls,
      listeners,
      sup: {
        running: true,
        parked: false,
        healthUrl: 'http://127.0.0.1:9999/v1/models',
        recycle: () => {
          calls.recycled++;
          return true;
        },
        on: (l: (e: { type: string }) => void) => {
          listeners.push(l);
          return () => {};
        },
      },
    };
  };
  const answers = (codes: number[]) => {
    const asked: string[] = [];
    const f = (async (url: string) => {
      asked.push(url);
      return new Response('{}', { status: codes.shift() ?? 200 });
    }) as unknown as typeof fetch;
    return { f, asked };
  };

  it('recycles the server after two 503s from /health in a row (a dead generation thread)', async () => {
    vi.useFakeTimers();
    const { sup, calls } = fakeSupervisor();
    const { f, asked } = answers([200, 503, 503]);
    const stop = watchMlxLiveness(sup as never, f, 1000);
    for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(1000);
    expect(asked[0]).toBe('http://127.0.0.1:9999/health');
    expect(calls.recycled).toBe(1);
    stop();
    vi.useRealTimers();
  });

  it('leaves a server with no /health (404) and a single 503 alone', async () => {
    vi.useFakeTimers();
    const { sup, calls } = fakeSupervisor();
    const { f } = answers([404, 404, 503, 200, 404]);
    const stop = watchMlxLiveness(sup as never, f, 1000);
    for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(1000);
    expect(calls.recycled).toBe(0);
    stop();
    vi.useRealTimers();
  });
});
