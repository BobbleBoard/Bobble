import { describe, expect, it } from 'vitest';
import {
  CONTEXT_CEILING,
  CONTEXT_FLOOR,
  chatLaunchEstimateGB,
  chooseContextCap,
  estimateLaunchRamGB,
  maxFittingContext,
} from './context-cap.js';

const GiB = 1024 ** 3;

describe('estimateLaunchRamGB', () => {
  it('scales the KV term with the slot count (weights stay resident once)', () => {
    const one = estimateLaunchRamGB(4 * GiB, 32_768, 1);
    const four = estimateLaunchRamGB(4 * GiB, 32_768, 4);
    // Single slot at 32k: 4 (weights) + 4·(32768/32768)·0.2 (=0.8 KV) + 1 = 5.8.
    expect(one).toBeCloseTo(5.8, 5);
    // 4 slots add 3 more KV caches of 0.8 each = +2.4; weights+overhead unchanged.
    expect(four - one).toBeCloseTo(2.4, 5);
  });
});

describe('chooseContextCap', () => {
  it('lands at the ~64k ceiling for a small model on a roomy machine', () => {
    expect(
      chooseContextCap({ modelBytes: 4 * GiB, modelMaxContext: 131_072, totalRamGB: 32 }),
    ).toBe(CONTEXT_CEILING);
  });

  it('never exceeds the model`s own max context', () => {
    expect(
      chooseContextCap({ modelBytes: 4 * GiB, modelMaxContext: 32_768, totalRamGB: 128 }),
    ).toBe(32_768);
  });

  it('steps DOWN for a big model on a tight machine (KV-aware)', () => {
    const cap = chooseContextCap({
      modelBytes: 17 * GiB,
      modelMaxContext: 131_072,
      totalRamGB: 24,
    });
    expect(cap).toBeLessThan(CONTEXT_CEILING);
    expect(cap).toBeGreaterThanOrEqual(CONTEXT_FLOOR);
  });

  it('gives each subagent slot a SMALLER window than a single slot (KV × slots)', () => {
    const single = chooseContextCap({
      modelBytes: 4 * GiB,
      modelMaxContext: 131_072,
      totalRamGB: 16,
      slots: 1,
    });
    const fan = chooseContextCap({
      modelBytes: 4 * GiB,
      modelMaxContext: 131_072,
      totalRamGB: 16,
      slots: 8,
    });
    expect(fan).toBeLessThan(single);
    expect(fan).toBeGreaterThanOrEqual(CONTEXT_FLOOR);
  });

  it('falls back to the floor when even the smallest step does not fit', () => {
    expect(
      chooseContextCap({ modelBytes: 30 * GiB, modelMaxContext: 131_072, totalRamGB: 8 }),
    ).toBe(CONTEXT_FLOOR);
  });

  it('treats unknown RAM (0) as unbounded → the ceiling', () => {
    expect(chooseContextCap({ modelBytes: 4 * GiB, modelMaxContext: 131_072, totalRamGB: 0 })).toBe(
      CONTEXT_CEILING,
    );
  });
});

describe('chooseContextCap — with the KV cost the model file states', () => {
  const spark = { bytesPerToken: 36_864, fixedBytes: 113_246_208 };
  const sparkBytes = 4_375_021_824;

  it('goes past 64k automatically, to 128k, when the cost is known and fits', () => {
    expect(
      chooseContextCap({
        modelBytes: sparkBytes,
        modelMaxContext: 1_048_576,
        totalRamGB: 24,
        kv: spark,
      }),
    ).toBe(131_072);
  });

  it('the slider can take it as far as it fits (~200k on a 24 GB Mac at 0.8)', () => {
    const max = maxFittingContext({
      modelBytes: sparkBytes,
      modelMaxContext: 1_048_576,
      totalRamGB: 24,
      kv: spark,
    });
    expect(max).toBe(262_144);
    expect(
      chooseContextCap({
        modelBytes: sparkBytes,
        modelMaxContext: 1_048_576,
        totalRamGB: 24,
        kv: spark,
        override: 196_608,
      }),
    ).toBe(196_608);
  });

  it('an override never exceeds what fits', () => {
    expect(
      chooseContextCap({
        modelBytes: sparkBytes,
        modelMaxContext: 1_048_576,
        totalRamGB: 24,
        kv: spark,
        override: 1_048_576,
      }),
    ).toBe(262_144);
  });

  it('a dense model the heuristic under-counted gets a smaller, true window', () => {
    // Nanbeige 4.2 3B: 90,112 B/token (22 layers x 8 KV heads x 256 x 2).
    const nanbeige = { bytesPerToken: 90_112, fixedBytes: 0 };
    const cap = chooseContextCap({
      modelBytes: 4_434_787_488,
      modelMaxContext: 32_768,
      totalRamGB: 24,
      kv: nanbeige,
    });
    expect(cap).toBe(32_768);
    // On a 12 GB machine the heuristic would hand it 64k (~13 GB with the true
    // KV); the real cost stops at 32k, which fits.
    const tight = { modelBytes: 4_434_787_488, modelMaxContext: 262_144, totalRamGB: 12 };
    expect(chooseContextCap(tight)).toBe(65_536);
    expect(chooseContextCap({ ...tight, kv: nanbeige })).toBe(32_768);
  });

  it('grows past 32k only into memory that is free now', () => {
    const base = { modelBytes: sparkBytes, modelMaxContext: 1_048_576, totalRamGB: 24, kv: spark };
    // 16 GB free: 128k (4.6 GB of KV + 0.9 GB compute) fits with room to spare.
    expect(chooseContextCap({ ...base, availableGB: 16 })).toBe(131_072);
    // 6 GB free: 3 held back for the user's apps leaves 3; 64k (2.4 + 0.6) fits, 96k does not.
    expect(chooseContextCap({ ...base, availableGB: 6 })).toBe(65_536);
    // A Mac already full never drops below the window every launch used to get.
    expect(chooseContextCap({ ...base, availableGB: 1 })).toBe(32_768);
  });

  it("free memory never limits the user's own window, only what fits", () => {
    const base = { modelBytes: sparkBytes, modelMaxContext: 1_048_576, totalRamGB: 24, kv: spark };
    expect(chooseContextCap({ ...base, availableGB: 1, override: 131_072 })).toBe(131_072);
  });

  it('without a known cost, nothing changes', () => {
    expect(
      chooseContextCap({ modelBytes: sparkBytes, modelMaxContext: 1_048_576, totalRamGB: 24 }),
    ).toBe(65_536);
  });
});

describe('chatLaunchEstimateGB', () => {
  it('sizes a loading chat model at the automatic 32k window', () => {
    // The 27B's UD-Q3_K_XL file (13.1 GB, 12.2 GiB): 15.7 GiB at a 32k window.
    expect(chatLaunchEstimateGB(13_146_393_504, 262_144)).toBe(15.7);
    // A model whose own window is smaller is sized at its own.
    expect(chatLaunchEstimateGB(4 * GiB, 8_192)).toBe(
      Math.round(estimateLaunchRamGB(4 * GiB, 8_192) * 10) / 10,
    );
  });

  it('says nothing when the file size is unknown', () => {
    expect(chatLaunchEstimateGB(0, 65_536)).toBeUndefined();
  });
});
