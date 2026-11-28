import { getModel, type ModalityModel } from '@bobble/gen-service';
import { describe, expect, it } from 'vitest';
import { genWorkerHubShelves, hubReposOf } from './gen-hub-repos';

const model = (id: string): ModalityModel => {
  const m = getModel(id);
  if (m === undefined) throw new Error(`no catalog entry ${id}`);
  return m;
};

describe('hubReposOf', () => {
  it('names the repo the worker loads, then the provenance repo', () => {
    // The three that landed in ~/.cache/huggingface on 2026-11-25/26.
    expect(hubReposOf(model('flux2-klein-4b'))).toEqual([
      'RunPod/FLUX.2-klein-4B-mflux-4bit',
      'black-forest-labs/FLUX.2-klein-4B',
    ]);
    expect(hubReposOf(model('qwen3-tts-1.7b'))).toEqual(['Qwen/Qwen3-TTS-12Hz-1.7B-Base']);
    expect(hubReposOf(model('qwen3-tts-voices'))).toEqual([
      'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit',
      'Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice',
    ]);
  });

  it('the repo the worker loads, then the catalog repo mflux may resolve a bare name through', () => {
    expect(hubReposOf(model('qwen-image-2.1-turbo'))).toEqual([
      'OsaurusAI/Qwen-Image-2.1-Turbo-mflux-4bit',
      'Qwen/Qwen-Image-2.1-Turbo',
    ]);
  });

  it('a model made on this Mac fetches nothing; ComfyUI and HyperFrames are not uv-worker jobs', () => {
    expect(hubReposOf(model('qwen-image-2.1'))).toEqual([]);
    expect(hubReposOf(model('hyperframes'))).toEqual([]);
  });
});

describe('genWorkerHubShelves', () => {
  it('puts every voice repo on Audio/Speech, including the ones whose names say nothing', () => {
    const shelves = genWorkerHubShelves();
    expect(shelves.get('mlx-community/qwen3-tts-12hz-1.7b-customvoice-8bit')?.shelf).toBe('Audio/Speech');
    expect(shelves.get('mlx-community/moss-tts-8b-8bit')?.shelf).toBe('Audio/Speech');
    expect(shelves.get('qwen/qwen3-tts-12hz-1.7b-base')?.shelf).toBe('Audio/Speech');
  });

  it('puts image repos on Image/Generation, keeping the catalog spelling', () => {
    const flux = genWorkerHubShelves().get('runpod/flux.2-klein-4b-mflux-4bit');
    expect(flux).toEqual({ repo: 'RunPod/FLUX.2-klein-4B-mflux-4bit', shelf: 'Image/Generation' });
  });
});
