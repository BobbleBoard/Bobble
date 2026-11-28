import { describe, expect, it } from 'vitest';
import type { LlmStatus } from '../ipc-contract';
import { CHAT_LOAD_SETTLE_MS, pendingChatLoad } from './chat-load-pending';

const base: LlmStatus = {
  phase: 'idle',
  serverRunning: false,
  baseUrl: null,
  model: null,
  metrics: null,
  downloadedModelIds: [],
};
const model = (id: string) =>
  ({
    id,
    displayName: id,
    quant: 'MLX-6bit',
    contextWindow: 16_384,
  }) as unknown as NonNullable<LlmStatus['model']>;
const ready = (id: string): LlmStatus => ({
  ...base,
  phase: 'ready',
  serverRunning: true,
  model: model(id),
});
const T = 1_000_000;

describe('pendingChatLoad', () => {
  it('is nothing when no model is coming up', () => {
    expect(pendingChatLoad(base, 0, undefined, T)).toBeNull();
    expect(pendingChatLoad(ready('sensenova-loop-9b'), 0, undefined, T)).toBeNull();
  });

  it('is a load while the supervisor says starting', () => {
    const starting: LlmStatus = {
      ...base,
      phase: 'starting',
      loading: { modelId: 'sensenova-loop-9b', displayName: 'SenseNova', since: 1 },
    };
    expect(pendingChatLoad(starting, 0, undefined, T)).toEqual({ modelId: 'sensenova-loop-9b' });
  });

  it('is a load while main waits on a start or a resume it asked for', () => {
    expect(pendingChatLoad(base, 1, undefined, T)).toEqual({});
    const parked: LlmStatus = { ...ready('qwen3.8-27b-mtp'), parked: 'Paused to make room' };
    expect(pendingChatLoad(parked, 1, undefined, T)).toEqual({ modelId: 'qwen3.8-27b-mtp' });
    expect(pendingChatLoad(parked, 0, undefined, T)).toBeNull();
  });

  it('keeps counting for the settle window after the model reports ready', () => {
    // MLX reports ready two seconds in and pages its weights in on the warm-up.
    const st = ready('sensenova-loop-9b');
    expect(pendingChatLoad(st, 0, T - 2_000, T)).toEqual({
      modelId: 'sensenova-loop-9b',
      settling: true,
    });
    expect(pendingChatLoad(st, 0, T - CHAT_LOAD_SETTLE_MS, T)).toBeNull();
  });

  it('does not count a download, or a model another computer serves', () => {
    expect(pendingChatLoad({ ...base, phase: 'downloading' }, 1, undefined, T)).toBeNull();
    const remoteStarting: LlmStatus = {
      ...base,
      phase: 'starting',
      loading: { modelId: 'remote:box-inkling', displayName: 'Inkling', since: 1 },
    };
    expect(pendingChatLoad(remoteStarting, 0, undefined, T)).toBeNull();
    expect(pendingChatLoad(ready('remote:box-inkling'), 1, T - 1_000, T)).toBeNull();
  });
});
