import { describe, expect, it } from 'vitest';
import { kvCostFromMeta, needsFullWindow, withFullWindow } from './kv-cost.js';

describe('kvCostFromMeta', () => {
  it('a looped model counts each pass of its looped block (Dory 1.0 4B)', () => {
    // The file's own header: 16 input, 40 looped, 16 output layers; 4 loops.
    const meta = {
      'dory.block_count': 72,
      'dory.embedding_length': 2560,
      'dory.attention.head_count': 16,
      'dory.attention.head_count_kv': 4,
      'dory.attention.key_length': 256,
      'dory.attention.value_length': 256,
      'dory.attention.sliding_window': 1024,
      'dory.context_length': 262_144,
      'dory.input_layer_count': 16,
      'dory.recurrent_layer_count': 40,
      'dory.output_layer_count': 16,
      'dory.num_loops': 4,
    };
    const strings = {
      'dory.layer_pattern': 'S-S-S-*-'.repeat(9),
      'dory.recurrent_kv_cache_mode': 'per_loop',
    };
    const cost = kvCostFromMeta(meta, 'dory', 2, strings);
    // 2 + 5×4 + 2 full layers; 6 + 15×4 + 6 window layers.
    expect(cost?.fullLayers).toBe(24);
    expect(cost?.windowLayers).toBe(72);
    expect(cost?.bytesPerToken).toBe(96 * 1024);
    expect(cost?.fixedBytes).toBe(72 * 4 * 512 * 2 * (1024 + 512));
    expect(cost?.trainedContext).toBe(262_144);
    // last_loop: the passes share one cache.
    const shared = kvCostFromMeta(meta, 'dory', 2, {
      ...strings,
      'dory.recurrent_kv_cache_mode': 'last_loop',
    });
    expect(shared?.fullLayers).toBe(9);
    // Without the layout strings, the old reading (every block full) stands.
    expect(kvCostFromMeta(meta, 'dory')?.fullLayers).toBe(72);
  });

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

  it('a window and a recurrent state in one model wants the full window (LFM3)', () => {
    // LFM3-Omni 2B's own header: 13 convolution layers, 5 window layers, 6 full.
    const swa = [4, 8, 12, 16, 20];
    const meta = {
      'lfm3.block_count': 24,
      'lfm3.embedding_length': 2048,
      'lfm3.attention.head_count': 16,
      'lfm3.attention.head_count_kv': Array.from({ length: 24 }, (_, i) =>
        i % 2 === 0 && i > 0 ? 4 : 0,
      ),
      'lfm3.attention.key_length': 128,
      'lfm3.attention.value_length': 128,
      'lfm3.attention.sliding_window': 256,
      'lfm3.attention.sliding_window_pattern': Array.from({ length: 24 }, (_, i) =>
        swa.includes(i) ? 1 : 0,
      ),
      'lfm3.context_length': 128_000,
    };
    const cost = kvCostFromMeta(meta, 'lfm3');
    expect(cost).not.toBeNull();
    if (cost === null) return;
    expect(cost.fullLayers).toBe(6);
    expect(cost.windowLayers).toBe(5);
    expect(cost.recurrentLayers).toBe(13);
    // MEASURED (llama.cpp b11960 at 8,192 cells): 96 MiB full, 7.5 MiB window, 80 MiB window at full size.
    expect(cost.bytesPerToken * 8192).toBe(96 * 1024 * 1024);
    expect(cost.fixedBytes).toBe(7.5 * 1024 * 1024);
    expect(needsFullWindow(cost)).toBe(true);
    const full = withFullWindow(cost);
    expect((full.bytesPerToken - cost.bytesPerToken) * 8192).toBe(80 * 1024 * 1024);
    expect(full.fixedBytes).toBe(0);
    expect(full.fullLayers).toBe(11);
  });

  it('a window without a recurrent state, or a recurrent state without a window, does not', () => {
    const spark = kvCostFromMeta(
      {
        'spark2_5.block_count': 4,
        'spark2_5.attention.head_count_kv': 4,
        'spark2_5.attention.key_length': 256,
        'spark2_5.attention.sliding_window': 512,
        'spark2_5.attention.sliding_window_pattern': [1, 1, 1, 0],
      },
      'spark2_5',
    );
    const qwen = kvCostFromMeta(
      {
        'qwen35.block_count': 8,
        'qwen35.attention.head_count_kv': 4,
        'qwen35.attention.key_length': 256,
        'qwen35.full_attention_interval': 4,
      },
      'qwen35',
    );
    expect(spark !== null && needsFullWindow(spark)).toBe(false);
    expect(qwen !== null && needsFullWindow(qwen)).toBe(false);
  });
});
