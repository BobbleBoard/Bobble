import { describe, expect, it } from 'vitest';
import { idolMeshPlan, meshedOk } from './idol-mesh';

const opts = {
  cacheRoot: '/c',
  workersDir: '/w',
  ply: '/o/mug-splat_00001_.ply',
  outDir: '/jobs/c3d_1',
};

describe("Idol's mesh, made from its splat", () => {
  it('runs the mesher in the meshtools environment, writing into the job folder', () => {
    const plan = idolMeshPlan(opts, () => true);
    expect(plan).toEqual({
      python: '/c/src/meshtools/.venv/bin/python',
      args: [
        '/w/splatmesh_worker.py',
        '--ply',
        '/o/mug-splat_00001_.ply',
        '--out',
        '/jobs/c3d_1/idol-mesh.glb',
      ],
      out: '/jobs/c3d_1/idol-mesh.glb',
    });
  });

  it('has no plan — so the job keeps ComfyUI’s mesh — when anything it needs is missing', () => {
    for (const missing of [
      '/c/src/meshtools/.venv/bin/python',
      '/w/splatmesh_worker.py',
      opts.ply,
    ]) {
      expect(idolMeshPlan(opts, (p) => p !== missing)).toBeNull();
    }
  });

  it("reads the worker's verdict off its last line", () => {
    expect(meshedOk('{"ok": true, "faces": 583528, "watertight": true, "seconds": 2.9}\n')).toBe(
      true,
    );
    expect(meshedOk('kept 200,000 Gaussians\n{"ok": false, "error": "too few Gaussians"}')).toBe(
      false,
    );
    expect(meshedOk('Traceback (most recent call last):')).toBe(false);
    expect(meshedOk('')).toBe(false);
  });
});
