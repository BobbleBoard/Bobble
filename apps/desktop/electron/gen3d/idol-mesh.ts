/**
 * IDOL'S MESH, MADE FROM ITS SPLAT.
 *
 * The user (2026-11-17), looking at Idol's retopologised mug: "doesn't look to be
 * usable at all unless something is still wrong". ComfyUI's SplatToMesh makes a
 * noisy, holey shell of 3–5M triangles and quad retopology keeps the noise. Our own
 * mesher (packages/gen3d-engine/python/workers/_splatmesh.py, run by
 * splatmesh_worker.py in the meshtools environment) gives one closed, coloured,
 * upright piece in seconds, which QuadriFlow turns into clean quads (MEASURED on the
 * training box: a mug, a pear and a fox, 2,700–3,800 quads in 10–21 s).
 *
 * The Idol graph saves the splat beside ComfyUI's mesh; this turns the splat into
 * the job's model. When the meshtools environment is not on this Mac, or the mesher
 * fails, the job keeps ComfyUI's mesh — never nothing.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';

export interface IdolMeshPlan {
  readonly python: string;
  readonly args: readonly string[];
  readonly out: string;
}

/** How to mesh this splat, or null when the mesher cannot run here. */
export function idolMeshPlan(
  opts: { cacheRoot: string; workersDir: string; ply: string; outDir: string },
  exists: (p: string) => boolean = existsSync,
): IdolMeshPlan | null {
  const python = path.join(opts.cacheRoot, 'src', 'meshtools', '.venv', 'bin', 'python');
  const worker = path.join(opts.workersDir, 'splatmesh_worker.py');
  if (!exists(python) || !exists(worker) || !exists(opts.ply)) return null;
  const out = path.join(opts.outDir, 'idol-mesh.glb');
  return { python, args: [worker, '--ply', opts.ply, '--out', out], out };
}

/** The worker's last JSON line says whether it made the mesh. */
export function meshedOk(stdout: string): boolean {
  const last = stdout.trim().split('\n').at(-1) ?? '';
  try {
    return (JSON.parse(last) as { ok?: unknown }).ok === true;
  } catch {
    return false;
  }
}

/** Run the plan; the mesh's path, or null (the caller keeps ComfyUI's mesh). */
export function runIdolMesher(
  plan: IdolMeshPlan,
  env: NodeJS.ProcessEnv,
  timeoutMs = 180_000,
): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(plan.python, [...plan.args], { env, timeout: timeoutMs }, (err, stdout) => {
      resolve(err === null && meshedOk(String(stdout)) && existsSync(plan.out) ? plan.out : null);
    });
  });
}
