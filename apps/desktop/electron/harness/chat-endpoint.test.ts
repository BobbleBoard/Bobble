import { describe, expect, it } from 'vitest';
import { chatEndpointFrom } from './chat-endpoint';

const MODELS = JSON.stringify({
  providers: {
    llamacpp: {
      baseUrl: 'http://10.0.0.2:8095/v1',
      apiKey: 'k',
      models: [{ id: 'flash', contextWindow: 65536, maxTokens: 61440 }],
    },
    afm: { baseUrl: 'afm://local', models: [{ id: 'apple' }] },
    mlx: { baseUrl: 'http://127.0.0.1:5000/v1', models: [{ id: 'q27' }] },
  },
});

describe('chatEndpointFrom', () => {
  it("the selected model's server, without /v1", () => {
    expect(chatEndpointFrom(MODELS, { provider: 'mlx', modelId: 'q27' })).toMatchObject({
      baseUrl: 'http://127.0.0.1:5000',
      model: 'q27',
      apiKey: 'local',
    });
  });

  it('else the served model, key and window kept', () => {
    expect(chatEndpointFrom(MODELS, null)).toEqual({
      baseUrl: 'http://10.0.0.2:8095',
      model: 'flash',
      apiKey: 'k',
      contextWindow: 65536,
      maxTokens: 61440,
    });
  });

  it('never an address Claude Code cannot reach, and never throws', () => {
    expect(chatEndpointFrom(MODELS, { provider: 'afm', modelId: 'apple' })?.model).toBe('flash');
    expect(chatEndpointFrom('{not json', null)).toBeNull();
  });
});
