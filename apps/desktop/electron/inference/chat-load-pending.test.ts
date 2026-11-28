import { describe, expect, it } from 'vitest';
import type { LlmStatus } from '../ipc-contract';
import { pendingChatLoad } from './chat-load-pending';

const base: LlmStatus = {
  phase: 'idle',
  serverRunning: false,
  baseUrl: null,
  model: null,
  metrics: null,
  downloadedModelIds: [],
};
const model = {
  id: 'qwen3.8-27b-mtp',
  displayName: 'Qwen 3.8 27B',
  quant: 'UD-Q3_K_XL',
  contextWindow: 16_384,
} as unknown as NonNullable<LlmStatus['model']>;
const none = new Map<string, number>();

describe('pendingChatLoad', () => {
  it('is nothing when no model is coming up', () => {
    expect(pendingChatLoad(base, 0, none)).toBeNull();
    expect(
      pendingChatLoad({ ...base, phase: 'ready', serverRunning: true, model }, 0, none),
    ).toBeNull();
  });

  it('carries the launch estimate while the supervisor says starting', () => {
    const starting: LlmStatus = {
      ...base,
      phase: 'starting',
      loading: { modelId: model.id, displayName: 'Qwen 3.8 27B', since: 1, estimatedGB: 16.8 },
    };
    expect(pendingChatLoad(starting, 0, none)).toEqual({ gb: 16.8, modelId: model.id });
  });

  it('falls back to what the model took last time, else says the size is unknown', () => {
    const starting: LlmStatus = {
      ...base,
      phase: 'starting',
      loading: { modelId: 'mlx-27b', displayName: 'MLX 27B', since: 1 },
    };
    expect(pendingChatLoad(starting, 0, new Map([['mlx-27b', 15]]))).toEqual({
      gb: 15,
      modelId: 'mlx-27b',
    });
    expect(pendingChatLoad(starting, 0, none)).toEqual({ modelId: 'mlx-27b' });
  });

  it('counts a start main asked for before the supervisor reports it, size unknown', () => {
    expect(pendingChatLoad(base, 1, none)).toEqual({});
  });

  it('counts a resume as the parked model coming back at its own size', () => {
    const parked: LlmStatus = {
      ...base,
      phase: 'ready',
      serverRunning: true,
      model,
      parked: 'Paused to make room',
    };
    expect(pendingChatLoad(parked, 1, new Map([[model.id, 16.8]]))).toEqual({
      gb: 16.8,
      modelId: model.id,
    });
    // Parked and nobody asking: nothing is coming.
    expect(pendingChatLoad(parked, 0, new Map([[model.id, 16.8]]))).toBeNull();
  });

  it('does not count a download as memory', () => {
    expect(pendingChatLoad({ ...base, phase: 'downloading' }, 1, none)).toBeNull();
  });
});
