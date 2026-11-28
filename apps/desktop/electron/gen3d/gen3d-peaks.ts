/**
 * THE 3D CHAIN'S MEASURED PEAKS, GB — the whole job's process tree at its
 * highest, admitted on as they are (the user, 2026-11-28: no headroom, no
 * flat reserve; the guardian's live pause and shed still protect the Mac).
 * MEASURED on a 24 GB M5 Pro after the memory work of 2026-11-28
 * (deliverables/hi3d-mac-2026-11-27): TRELLIS at 512 peaks at 8.4 GB and its
 * in-worker bake below that; with Hi3D the texture pass can paint from the
 * picture at 14.4 GB; the 1024 cascade peaks at 15.2 GB in geometry, above
 * its Hi3D (6.5) and texture (11.4) passes. 1536 was not measured: null, and
 * it keeps the estimate below.
 */
export function generatePeakGB(resolution: string | undefined, refine: boolean): number | null {
  if (resolution === 'medium') return 15.2;
  if (resolution === 'high') return null;
  return refine ? 14.4 : 8.4;
}
