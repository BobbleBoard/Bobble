import { describe, expect, it } from 'vitest';
import { mlxModelFillsGpu } from './gpu-hold';

const GB = 1024 ** 3;

describe('mlxModelFillsGpu', () => {
  it('counts SenseNova-Loop 9B on a 24 GB Mac as holding the GPU', () => {
    expect(mlxModelFillsGpu('sensenova-loop-9b', 24 * GB)).toBe(true);
  });
  it('leaves room on a 64 GB Mac', () => {
    expect(mlxModelFillsGpu('sensenova-loop-9b', 64 * GB)).toBe(false);
  });
  it('never applies to a llama.cpp model or nothing loaded', () => {
    expect(mlxModelFillsGpu('spark-x2.6-4b', 24 * GB)).toBe(false);
    expect(mlxModelFillsGpu(undefined, 24 * GB)).toBe(false);
  });
});
