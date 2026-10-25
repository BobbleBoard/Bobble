/**
 * A GODOT FILE IS LOADED BY GODOT THE MOMENT IT IS WRITTEN.
 *
 * MEASURED, corp runs 1–4 of 2026-10-25 (Spark-X2.6 4B): every run broke on a
 * scene typed by hand — `[root]`, `CircleShape2D` as a node, a script given to
 * `ext_resource =`, `[node name="Player", parent=… type="KinematicBody2D"]` —
 * and the engineer learned so from a check it ran later, or from the manager's
 * final check a round after. Run 4's engineer spent 166 shell calls and 22
 * parse errors on one scene. No guidance line moved it.
 *
 * So the write itself answers: a `.tscn` or `.gd` written inside a Godot
 * project is loaded by Godot, headless, there and then, and what it says comes
 * back in the write's own result, with the file's own line — plus a script the
 * scene declares that no node runs, which Godot accepts silently.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  ensureImported,
  errorsIn,
  findGodot,
  runSceneTreeScript,
  unattachedScripts,
} from '@bobble/mac-connectors/godot';

/** The folder holding project.godot at or above `file`, or null. */
export function godotProjectOf(file: string): string | null {
  let dir = path.dirname(file);
  for (let i = 0; i < 8; i++) {
    if (existsSync(path.join(dir, 'project.godot'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

/** The script that loads one resource and says so. */
export function loadScript(resPath: string): string {
  return [
    'extends SceneTree',
    '',
    'func _initialize():',
    `\tvar r = ResourceLoader.load(${JSON.stringify(resPath)})`,
    '\tif r == null:',
    '\t\tprint("LOAD FAILED")',
    '\telif r is PackedScene and r.instantiate() == null:',
    '\t\tprint("LOAD FAILED: the scene does not instantiate")',
    '\tquit()',
    '',
  ].join('\n');
}

/** What Godot says about a file just written, or null when there is nothing to say. */
export async function godotWriteCheck(
  file: string,
  opts: { signal?: AbortSignal } = {},
): Promise<string | null> {
  if (!/\.(tscn|gd)$/i.test(file)) return null;
  const root = godotProjectOf(file);
  if (root === null) return null;
  const godot = findGodot();
  if (godot === undefined) return null;
  const rel = path.relative(root, file).split(path.sep).join('/');
  await ensureImported(godot.bin, root, opts.signal);
  const run = await runSceneTreeScript(godot.bin, root, loadScript(`res://${rel}`), {
    timeoutMs: 30_000,
    ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
  });
  const errors = run.errors.length > 0 ? run.errors : errorsIn(run.output);
  const failed = /LOAD FAILED/.test(run.output);
  const unrun = /\.tscn$/i.test(file)
    ? unattachedScripts(root).filter((p) => p.startsWith(rel))
    : [];
  if (!failed && errors.length === 0 && unrun.length === 0) return null;
  const lines: string[] = [];
  if (failed || errors.length > 0) {
    lines.push(`Godot cannot load ${rel} as written:`);
    lines.push(...errors.slice(0, 6));
    lines.push(
      'Fix the line it names before anything else — nothing that uses this file will run.',
    );
  }
  lines.push(...unrun);
  return lines.join('\n');
}
