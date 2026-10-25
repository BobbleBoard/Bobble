/**
 * A GODOT PROJECT IS STARTED WITH `godot_new`, NOT TYPED.
 *
 * MEASURED, corp runs 1–3 of 2026-10-25 (Spark-X2.6 4B): every run's engineer
 * wrote project.godot and the main scene by hand, and every run broke on the
 * hand-written scene — a `[root]` tag, `CircleShape2D` as a node, a script
 * given to `ext_resource =` instead of `script =` and so never run. `godot_new`
 * writes a project that loads, with the main scene already running `main.gd`,
 * and its description says so; the engineers never reached for it. So the
 * first hand-written project.godot is answered, at the write, with the command
 * that does it. Editing a project that exists is left alone.
 */
import path from 'node:path';

/** The refusal for a new project.godot typed by hand, or null to let it through. */
export function newGodotProjectRefusal(input: {
  path: string;
  /** Whether that file is already there. */
  exists: boolean;
  /** Whether `godot_new` is registered in this session. */
  godotNew: boolean;
  /** How the model calls it: `godot new` in bash-CLI mode, the tool name otherwise. */
  command: string;
}): string | null {
  if (!input.godotNew || input.exists) return null;
  if (path.basename(input.path) !== 'project.godot') return null;
  const folder = path.dirname(input.path) === '.' ? '.' : path.dirname(input.path);
  return (
    `Not written: start a Godot project with \`${input.command}\` (folder: ${folder}). It ` +
    'writes project.godot and a main scene that already runs main.gd, imported and ready — ' +
    'hand-written project and scene files are where Godot projects break. Then write the ' +
    'game in main.gd.'
  );
}
