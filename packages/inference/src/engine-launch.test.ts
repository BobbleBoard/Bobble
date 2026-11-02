import { describe, expect, it } from 'vitest';
import { assembleEngineLaunch, enginePatchEnv, memoryTight } from './engine-launch.js';

const base = {
  command: '/venv/bin/tool',
  modelDir: '/store/text/mlx-community__qwen3.5-4b-mlx-8bit',
  servedModelId: 'qwen3.5-4b-mtp',
  host: '127.0.0.1',
  port: 5001,
  draftDir: '/store/text/z-lab__qwen3.5-4b-dflash',
  modelRoot: '/store/text',
};

describe('assembleEngineLaunch — one argv per (engine, spec), local paths only', () => {
  it('rapid-mlx: plain turns auto speculation OFF, mtp/dflash ask for it by config', () => {
    const plain = assembleEngineLaunch({ engine: 'rapid-mlx', spec: 'none' }, base);
    expect(plain.args).toEqual([
      'serve',
      base.modelDir,
      '--host',
      '127.0.0.1',
      '--port',
      '5001',
      '--served-model-name',
      'qwen3.5-4b-mtp',
      '--no-spec-decode',
    ]);
    expect(plain.healthPath).toBe('/v1/models');
    const mtp = assembleEngineLaunch({ engine: 'rapid-mlx', spec: 'mtp' }, base);
    expect(mtp.args.slice(-2)).toEqual([
      '--speculative-config',
      `{"method":"mtp","num_speculative_tokens":3,"model":"${base.draftDir}"}`,
    ]);
    // A twin that kept its own heads needs no sidecar.
    const embedded = assembleEngineLaunch(
      { engine: 'rapid-mlx', spec: 'mtp' },
      { ...base, draftDir: undefined },
    );
    expect(embedded.args.at(-1)).toBe('{"method":"mtp","num_speculative_tokens":3}');
    const dflash = assembleEngineLaunch({ engine: 'rapid-mlx', spec: 'dflash' }, base);
    expect(dflash.args.at(-1)).toBe(`{"method":"dflash","model":"${base.draftDir}"}`);
  });

  it('dflash-mlx needs its drafter and says so when it is missing', () => {
    const ok = assembleEngineLaunch({ engine: 'dflash-mlx', spec: 'dflash' }, base);
    expect(ok.args).toEqual([
      'serve',
      '--model',
      base.modelDir,
      '--draft-model',
      base.draftDir,
      '--host',
      '127.0.0.1',
      '--port',
      '5001',
    ]);
    expect(ok.servedModelId).toBe(base.modelDir);
    expect(() =>
      assembleEngineLaunch(
        { engine: 'dflash-mlx', spec: 'dflash' },
        { ...base, draftDir: undefined },
      ),
    ).toThrow(/drafter/);
  });

  it('dflash-mlx shrinks its drafter and prefill when the model fills the machine', () => {
    const GB = 1024 ** 3;
    // The 27B 4-bit (15.1 GB) on a 24 GB Mac: measured out of GPU memory without these.
    const big = { ...base, modelBytes: 15.1 * GB, totalRamBytes: 24 * GB };
    expect(memoryTight(big)).toBe(true);
    const tight = assembleEngineLaunch({ engine: 'dflash-mlx', spec: 'dflash' }, big);
    expect(tight.args).toEqual([
      'serve',
      '--model',
      base.modelDir,
      '--draft-model',
      base.draftDir,
      '--draft-quant',
      'w4:gs64',
      '--prefill-step-size',
      '256',
      '--cache-limit',
      '1GB',
      '--prefix-cache-max-bytes',
      '768MB',
      '--host',
      '127.0.0.1',
      '--port',
      '5001',
    ]);
    // The 4B on the same Mac, or the 27B on a 64 GB one, keeps the defaults.
    expect(memoryTight({ modelBytes: 4.6 * GB, totalRamBytes: 24 * GB })).toBe(false);
    expect(memoryTight({ modelBytes: 15.1 * GB, totalRamBytes: 64 * GB })).toBe(false);
    expect(memoryTight({})).toBe(false);
    const roomy = assembleEngineLaunch(
      { engine: 'dflash-mlx', spec: 'dflash' },
      { ...base, modelBytes: 15.1 * GB, totalRamBytes: 64 * GB },
    );
    expect(roomy.args).not.toContain('--draft-quant');
  });

  it('mlx-dspark maps specs onto its modes and only attaches a drafter to the drafted ones', () => {
    const lookup = assembleEngineLaunch({ engine: 'mlx-dspark', spec: 'ngram' }, base);
    expect(lookup.args).toContain('lookup');
    expect(lookup.args).not.toContain('--drafter');
    const dspark = assembleEngineLaunch({ engine: 'mlx-dspark', spec: 'dspark' }, base);
    expect(dspark.args.slice(0, 7)).toEqual([
      'serve',
      '--model',
      base.modelDir,
      '--mode',
      'dspark',
      '--drafter',
      base.draftDir,
    ]);
    expect(assembleEngineLaunch({ engine: 'mlx-dspark', spec: 'none' }, base).args).toContain(
      'baseline',
    );
  });

  it('omlx serves a directory of models and names ours after its folder', () => {
    const l = assembleEngineLaunch({ engine: 'omlx', spec: 'none' }, base);
    expect(l.args).toEqual([
      'serve',
      '--model-dir',
      '/store/text',
      '--host',
      '127.0.0.1',
      '--port',
      '5001',
    ]);
    expect(l.servedModelId).toBe('qwen3.5-4b-mtp');
    expect(() =>
      assembleEngineLaunch({ engine: 'omlx', spec: 'none' }, { ...base, modelRoot: undefined }),
    ).toThrow(/root/);
  });

  it('mlx-lm and vllm take the local directory, never a hub id', () => {
    expect(assembleEngineLaunch({ engine: 'mlx-lm', spec: 'none' }, base).args).toEqual([
      '--model',
      base.modelDir,
      '--host',
      '127.0.0.1',
      '--port',
      '5001',
    ]);
    expect(assembleEngineLaunch({ engine: 'vllm', spec: 'none' }, base).args).toEqual([
      'serve',
      base.modelDir,
      '--host',
      '127.0.0.1',
      '--port',
      '5001',
      '--served-model-name',
      'qwen3.5-4b-mtp',
    ]);
  });
});

describe('rapid-mlx vision lane (the user 2026-09-23: vision on by default)', () => {
  it('asks for the vision lane and carries no speculative flags — that lane does not honour them', () => {
    const l = assembleEngineLaunch(
      { engine: 'rapid-mlx', spec: 'none' },
      {
        command: '/v/bin/rapid-mlx',
        modelDir: '/m/qwen',
        servedModelId: 'q@rapid-mlx',
        host: '127.0.0.1',
        port: 9000,
        draftDir: '/m/mtp',
        vision: true,
      },
    );
    expect(l.args).toContain('--mllm');
    expect(l.args).not.toContain('--speculative-config');
    expect(l.args).not.toContain('--no-spec-decode');
  });
});

describe('enginePatchEnv — the thinking-end patch rides in on PYTHONPATH for rapid-mlx only', () => {
  it('puts the rapid-mlx patch first on PYTHONPATH, with the message', () => {
    expect(enginePatchEnv('rapid-mlx', '/res/engine-patches/', 'msg', '/x')).toEqual({
      PYTHONPATH: '/res/engine-patches/rapid-mlx:/x',
      BOBBLE_THINK_END_MESSAGE: 'msg',
    });
  });

  it('adds nothing for other engines or without the folder', () => {
    expect(enginePatchEnv('mlx-lm', '/res/engine-patches', 'msg')).toEqual({});
    expect(enginePatchEnv('rapid-mlx', undefined, 'msg')).toEqual({});
  });
});

describe('Kapitsa', () => {
  it('runs a catalog name, on this Mac only, with the window it is told', () => {
    const launch = assembleEngineLaunch({ engine: 'kapitsa', spec: 'auto' } as never, {
      command: '/e/kapitsa',
      modelDir: '4b:6bit',
      servedModelId: 'qwen3.5-4b-mtp@kapitsa',
      host: '127.0.0.1',
      port: 9,
      contextWindow: 32768,
    });
    expect(launch.args).toEqual([
      'serve',
      '--model',
      '4b:6bit',
      '--model-id',
      'qwen3.5-4b-mtp@kapitsa',
      '--slots',
      '1',
      '--context',
      '32768',
      '--host',
      '127.0.0.1',
      '--port',
      '9',
    ]);
    expect(launch.healthPath).toBe('/v1/models');
  });
});
