import { describe, expect, it } from 'vitest';
import { kvCostFromMeta } from './kv-cost.js';

describe('kvCostFromMeta', () => {
  it("matches llama.cpp's own allocation for Spark-X2.6 4B (sliding window)", () => {
    const pattern = Array.from({ length: 36 }, (_, i) => (i % 4 === 3 ? 0 : 1));
    const cost = kvCostFromMeta(
      {
        'spark2_5.block_count': 36,
        'spark2_5.embedding_length': 2560,
        'spark2_5.attention.head_count': 16,
        'spark2_5.attention.head_count_kv': 4,
        'spark2_5.attention.key_length': 256,
        'spark2_5.attention.value_length': 256,
        'spark2_5.attention.sliding_window': 512,
        'spark2_5.attention.sliding_window_pattern': pattern,
      },
      'spark2_5',
    );
    // MEASURED: 7,200 MiB for 204,800 cells over 9 layers; 108 MiB for the 27 window layers.
    expect(cost?.fullLayers).toBe(9);
    expect(cost?.bytesPerToken).toBe(36_864);
    expect((cost?.bytesPerToken ?? 0) * 204_800).toBe(7_200 * 1024 * 1024);
    expect(cost?.fixedBytes).toBe(108 * 1024 * 1024);
  });

  it('counts only the full-attention layers of a hybrid model', () => {
    const cost = kvCostFromMeta(
      {
        'qwen35.block_count': 64,
        'qwen35.attention.head_count': 24,
        'qwen35.attention.head_count_kv': 4,
        'qwen35.attention.key_length': 256,
        'qwen35.attention.value_length': 256,
        'qwen35.full_attention_interval': 4,
        'qwen35.context_length': 262_144,
      },
      'qwen35',
    );
    expect(cost?.fullLayers).toBe(16);
    expect(cost?.trainedContext).toBe(262_144);
    expect(cost?.bytesPerToken).toBe(16 * 4 * 512 * 2);
  });

  it('a dense model: every layer, head size from the embedding', () => {
    const cost = kvCostFromMeta(
      {
        'llama.block_count': 32,
        'llama.embedding_length': 4096,
        'llama.attention.head_count': 32,
        'llama.attention.head_count_kv': 8,
      },
      'llama',
    );
    expect(cost?.bytesPerToken).toBe(32 * 8 * 256 * 2);
    expect(cost?.fixedBytes).toBe(0);
  });

  it('says nothing when the header does not say enough', () => {
    expect(kvCostFromMeta({ 'x.block_count': 10 }, 'x')).toBeNull();
    expect(kvCostFromMeta({}, 'x')).toBeNull();
  });
});
