import { getCatalogModel } from '@bobble/inference';

/**
 * An MLX server pages its whole model into the GPU's working set and grows with the
 * prompt, so a big one leaves no room for a second model beside it. MEASURED
 * 2026-11-17, 24 GB M5: SenseNova-Loop 9B (7.3 GB of weights, ~10 GB at a 9K prompt)
 * on mlx_lm.server with the decision model up beside it: 6% of memory free, and the
 * server died mid-reply ("terminated") while writing a landing page. Over a quarter of
 * the Mac's memory in weights counts as holding the GPU. Pure.
 */
export function mlxModelFillsGpu(modelId: string | undefined, totalBytes: number): boolean {
  if (modelId === undefined) return false;
  const model = getCatalogModel(modelId);
  if (model === undefined || model.engine !== 'mlx') return false;
  const bytes = model.files[0]?.bytes ?? 0;
  return bytes > totalBytes * 0.25;
}
