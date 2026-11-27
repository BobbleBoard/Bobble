import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { genWorkerHfEnv, userHfHome, workersHfHome } from './worker-hf';

const HOME = '/Users/someone';
const OURS = '/support/gen3d/hf';

describe('the gen workers’ Hugging Face cache', () => {
  it('is the workers’ hub the 3D engine and dictation use, under the support root', () => {
    expect(workersHfHome('/support')).toBe(path.join('/support', 'gen3d', 'hf'));
  });

  it('sets HF_HOME to it, never leaving the user’s ~/.cache/huggingface as the default', () => {
    const env = genWorkerHfEnv({ env: {}, home: HOME, hfHome: OURS, exists: () => false });
    expect(env).toEqual({ HF_HOME: OURS });
  });
});

describe('the token', () => {
  it('uses Bobble’s own token when its cache has one', () => {
    const env = genWorkerHfEnv({
      env: {},
      home: HOME,
      hfHome: OURS,
      exists: (p) => p === `${OURS}/token`,
    });
    expect(env.HF_TOKEN_PATH).toBeUndefined();
  });

  it('otherwise points at the token the user saved with `hf auth login`', () => {
    const theirs = `${HOME}/.cache/huggingface/token`;
    const env = genWorkerHfEnv({ env: {}, home: HOME, hfHome: OURS, exists: (p) => p === theirs });
    expect(env).toEqual({ HF_HOME: OURS, HF_TOKEN_PATH: theirs });
  });

  it('follows the user’s own HF_HOME, or XDG_CACHE_HOME, to find it', () => {
    expect(userHfHome({ HF_HOME: '/hf' }, HOME)).toBe('/hf');
    expect(userHfHome({ XDG_CACHE_HOME: '/xdg' }, HOME)).toBe('/xdg/huggingface');
    expect(userHfHome({}, HOME)).toBe(`${HOME}/.cache/huggingface`);
    const env = genWorkerHfEnv({
      env: { HF_HOME: '/hf' },
      home: HOME,
      hfHome: OURS,
      exists: (p) => p === '/hf/token',
    });
    expect(env.HF_TOKEN_PATH).toBe('/hf/token');
    expect(env.HF_HOME).toBe(OURS);
  });

  it('leaves an inherited HF_TOKEN_PATH alone (it wins, as before)', () => {
    const env = genWorkerHfEnv({
      env: { HF_TOKEN_PATH: '/mine/token' },
      home: HOME,
      hfHome: OURS,
      exists: () => true,
    });
    expect(env).toEqual({ HF_HOME: OURS });
  });

  it('with no token anywhere, sets none', () => {
    expect(genWorkerHfEnv({ env: {}, home: HOME, hfHome: OURS, exists: () => false })).toEqual({
      HF_HOME: OURS,
    });
  });
});
