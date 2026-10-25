/**
 * The `godot` capability — Godot's own binary, run headless against a project
 * folder (packages/mac-connectors/src/godot.ts). The user (2026-10-22): "a godot
 * command that runs headless, nothing inside the editor".
 *
 * Registered only on a Mac with Godot installed, so in Bash-CLI mode the line
 * exists only where Godot does (tool-cli.ts buildCli); in schemas mode its
 * name is one more word in the `capability` menu.
 */
import { GODOT_TOOLS } from '@bobble/mac-connectors/tool-names';
import type { Capability } from './types.js';

export const godot: Capability = {
  name: 'godot',
  /* "When they name it", as `blender` says it: a game that is not asked for IN
     Godot is the ordinary web-page game, which runs anywhere and is seen in the
     browser — a bare "Godot games" line would pull every game request here. */
  summary:
    'Godot, when they name it: make a project, build scenes with GDScript, run the game ' +
    'headless, check it for errors and render a picture of it.',
  /* START FROM godot_new: its main scene already runs main.gd, so a small game
     is written in one script, nodes made in code. MEASURED, corp run 2 of
     2026-10-25: told to "build with godot_script … ResourceSaver", a 4B spent
     seventy calls trying to attach a script to a scene that way. */
  guidance:
    'Work on the project folder, not the editor. Start a new game with godot_new: its main ' +
    'scene already runs main.gd, so write the game there, making nodes in code with ' +
    'add_child. To change an existing scene, read it first, edit it with godot_script ' +
    '(save with ResourceSaver). Then godot_check and godot_run; after a visible change, ' +
    'godot_shot and look at the picture before saying it is done. Ask godot_api for a ' +
    'method rather than guessing it.',
  tools: [...GODOT_TOOLS],
};
