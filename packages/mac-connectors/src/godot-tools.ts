/**
 * GODOT'S COMMANDS — `godot new | scene | script | run | check | shot | api`
 * (godot.ts holds the runs and the GDScript each one sends). Registered only on
 * a Mac with Godot installed, so a Mac without it has no `godot` line in its
 * prompt and no command that cannot work.
 *
 * Every command works on a project FOLDER, never on an open editor: the
 * project defaults to the chat's folder (or the one project inside it), and
 * `res://` paths inside code mean that project.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { shareTool } from '@bobble/tool-bus';
import type { AgentToolResult, ExtensionAPI } from '@mariozechner/pi-coding-agent';
import { Type } from '@sinclair/typebox';
import {
  apiScript,
  CHECK_SCRIPT,
  ensureImported,
  findGodot,
  frameNote,
  type GodotInstall,
  type GodotRun,
  godotShot,
  pointAtSource,
  projectFile,
  resolveProject,
  runGodot,
  runSceneTreeScript,
  sceneScript,
  sceneTreeScript,
  unattachedScripts,
} from './godot.js';
import {
  GODOT_API_TOOL,
  GODOT_CHECK_TOOL,
  GODOT_NEW_TOOL,
  GODOT_RUN_TOOL,
  GODOT_SCENE_TOOL,
  GODOT_SCRIPT_TOOL,
  GODOT_SHOT_TOOL,
} from './tool-names.js';

type Result = AgentToolResult<{ isError: boolean; saved?: string }>;
const result = (text: string, isError: boolean, saved?: string): Result => ({
  content: [{ type: 'text', text }],
  details: { isError, ...(saved !== undefined ? { saved } : {}) },
});

const projectParam = Type.Optional(
  Type.String({
    description: 'The project folder (default: the working folder, or the one project inside it).',
  }),
);

/** A run as the model reads it: what it printed, then its errors, said plainly. */
export function describeRun(r: GodotRun, what: string): { text: string; isError: boolean } {
  if (r.timedOut) {
    return {
      text: `${what} did not finish in time and was stopped.${r.output ? `\n\n${r.output}` : ''}`,
      isError: true,
    };
  }
  const printed = r.output === '' ? '(it printed nothing)' : r.output;
  if (r.errors.length > 0) {
    return {
      text: `${printed}\n\n${r.errors.length} error${r.errors.length === 1 ? '' : 's'} — fix ${
        r.errors.length === 1 ? 'it' : 'them'
      } and run again:\n${r.errors.join('\n')}`,
      isError: true,
    };
  }
  return { text: printed, isError: false };
}

function where(cwd: string, given?: string): { dir: string } | { error: string } {
  return resolveProject(cwd, given);
}

/** A throwaway project for a run that needs none (`godot api`). */
function scratchProject(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'bobble-godot-api-'));
  writeFileSync(path.join(dir, 'project.godot'), projectFile('api'));
  return dir;
}

/*
 * THE MAIN SCENE ARRIVES WITH ITS SCRIPT ATTACHED.
 *
 * MEASURED, corp run 2 of 2026-10-25 (Spark-X2.6 4B as the engineer): over
 * seventy calls spent on one step — attaching a script to the main scene. It
 * wrote helper SceneTree scripts to do it through ResourceSaver, hit parse
 * errors in them, rewrote main.tscn by hand, and started again. Every small
 * game needs exactly this one link, so the project is made with it: main.tscn
 * runs main.gd, and the game is written in main.gd.
 */
const MAIN_SCRIPT = (base: 'Node2D' | 'Node3D') =>
  [
    `extends ${base}`,
    '',
    '# The game. Godot calls _ready once when the scene starts, then _process every frame.',
    '# Make nodes here in code (add_child) or in main.tscn.',
    '',
    'func _ready() -> void:',
    '\tprint("main.gd ready")',
    '',
    'func _process(_delta: float) -> void:',
    '\tpass',
    '',
  ].join('\n');
const SCRIPT_HEAD = [
  '[gd_scene load_steps=2 format=3]',
  '',
  '[ext_resource type="Script" path="res://main.gd" id="1_main"]',
  '',
];
const SCENE_2D = (root: string) =>
  [
    ...SCRIPT_HEAD,
    `[node name="${root}" type="Node2D"]`,
    'script = ExtResource("1_main")',
    '',
  ].join('\n');
const SCENE_3D = (root: string) =>
  [
    ...SCRIPT_HEAD,
    `[node name="${root}" type="Node3D"]`,
    'script = ExtResource("1_main")',
    '',
    '[node name="Camera3D" type="Camera3D" parent="."]',
    'transform = Transform3D(1, 0, 0, 0, 0.94, 0.34, 0, -0.34, 0.94, 0, 2, 5)',
    '',
    '[node name="Sun" type="DirectionalLight3D" parent="."]',
    'transform = Transform3D(1, 0, 0, 0, 0.5, 0.87, 0, -0.87, 0.5, 0, 5, 0)',
    '',
  ].join('\n');

export function registerGodotTools(
  pi: ExtensionAPI,
  options: { platform?: NodeJS.Platform; godot?: GodotInstall | null } = {},
): void {
  const platform = options.platform ?? process.platform;
  const install = options.godot === undefined ? findGodot() : options.godot;
  if (platform !== 'darwin' || install === null || install === undefined) return;
  const { bin } = install;
  const cwdOf = (ctx: { cwd?: string } | undefined) => ctx?.cwd ?? process.cwd();

  shareTool(pi, {
    name: GODOT_NEW_TOOL,
    label: 'Godot New',
    description:
      'Make a new Godot 4 project in a folder: project.godot and a main scene (2d: a Node2D; ' +
      '3d: a Node3D with a camera and a light) that runs main.gd, imported and ready to run. ' +
      'Write the game in main.gd.',
    promptSnippet: 'Make a new Godot project',
    parameters: Type.Object({
      folder: Type.String({
        description: 'The folder to make it in (relative to the working folder).',
      }),
      name: Type.Optional(
        Type.String({ description: 'The game name (default: the folder name).' }),
      ),
      kind: Type.Optional(
        Type.Union([Type.Literal('2d'), Type.Literal('3d')], {
          description: '2d (default) or 3d.',
        }),
      ),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const dir = path.resolve(cwdOf(ctx), params.folder.replace(/^~(?=$|\/)/, homedir()));
      if (existsSync(path.join(dir, 'project.godot'))) {
        return result(`${dir} is already a Godot project.`, true);
      }
      mkdirSync(dir, { recursive: true });
      const name = params.name ?? path.basename(dir);
      writeFileSync(path.join(dir, 'project.godot'), projectFile(name, 'res://main.tscn'));
      writeFileSync(
        path.join(dir, 'main.tscn'),
        params.kind === '3d' ? SCENE_3D('Main') : SCENE_2D('Main'),
      );
      writeFileSync(
        path.join(dir, 'main.gd'),
        MAIN_SCRIPT(params.kind === '3d' ? 'Node3D' : 'Node2D'),
      );
      const imp = await ensureImported(bin, dir, signal);
      const r = imp === null ? null : describeRun(imp, 'The first import');
      return result(
        `Made ${name} in ${dir}: project.godot, main.tscn (the main scene, a ${
          params.kind === '3d' ? 'Node3D with a camera and a light' : 'Node2D'
        }) and main.gd, the script it runs — already attached. Write the game in main.gd.${
          r?.isError ? `\n\n${r.text}` : ''
        }`,
        r?.isError === true,
      );
    },
  });

  shareTool(pi, {
    name: GODOT_SCENE_TOOL,
    label: 'Godot Scene',
    description:
      "A scene's node tree: every node's name, type, script and position. Default: the " +
      "project's main scene. Read it before changing a scene.",
    promptSnippet: "Read a Godot scene's node tree",
    parameters: Type.Object({
      project: projectParam,
      scene: Type.Optional(Type.String({ description: 'res://….tscn (default: the main scene).' })),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const p = where(cwdOf(ctx), params.project);
      if ('error' in p) return result(p.error, true);
      await ensureImported(bin, p.dir, signal);
      const r = describeRun(
        await runSceneTreeScript(bin, p.dir, sceneScript(params.scene ?? ''), {
          timeoutMs: 60_000,
          ...(signal ? { signal } : {}),
        }),
        'Reading the scene',
      );
      // A tree with no script on it reads as fine; say when a declared one runs nowhere.
      const unrun = unattachedScripts(p.dir);
      return result(
        unrun.length === 0 ? r.text : `${r.text}\n\n${unrun.join('\n')}`,
        r.isError || /^NO SCENE/m.test(r.text),
      );
    },
  });

  shareTool(pi, {
    name: GODOT_SCRIPT_TOOL,
    label: 'Godot Script',
    description:
      'Run GDScript inside the project, headless: build or change scenes and resources with ' +
      'code. A plain body runs as is (`await process_frame` works); a file that `extends ' +
      'SceneTree` runs as its own. Save a changed scene with ' +
      '`ResourceSaver.save(packed, "res://x.tscn")` after `packed.pack(root)`. print() output ' +
      'and errors come back.',
    promptSnippet: 'Run GDScript in a Godot project',
    parameters: Type.Object({
      project: projectParam,
      code: Type.Optional(Type.String({ description: 'GDScript to run.' })),
      file: Type.Optional(
        Type.String({ description: 'A .gd file to run instead (relative to the working folder).' }),
      ),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const cwd = cwdOf(ctx);
      const p = where(cwd, params.project);
      if ('error' in p) return result(p.error, true);
      let code = params.code ?? '';
      if (params.file !== undefined && params.file.trim() !== '') {
        const file = path.resolve(cwd, params.file.replace(/^~(?=$|\/)/, homedir()));
        try {
          code = await readFile(file, 'utf8');
        } catch {
          return result(`No such file: ${file}`, true);
        }
      }
      if (code.trim() === '')
        return result('Nothing to run: pass code, or a .gd file as file.', true);
      await ensureImported(bin, p.dir, signal);
      const script = sceneTreeScript(code);
      const r = describeRun(
        await runSceneTreeScript(bin, p.dir, script, {
          timeoutMs: 120_000,
          ...(signal ? { signal } : {}),
        }),
        'The script',
      );
      const label =
        params.file !== undefined && params.file.trim() !== '' ? params.file.trim() : 'your code';
      return result(pointAtSource(r.text, { script, code, label }), r.isError);
    },
  });

  shareTool(pi, {
    name: GODOT_RUN_TOOL,
    label: 'Godot Run',
    description:
      'Run the game headless for a number of frames (default 300, about 5 s) and return what ' +
      'it printed and any errors. No window. Use it to check the game starts and its scripts run.',
    promptSnippet: 'Run a Godot game headless for a few seconds',
    parameters: Type.Object({
      project: projectParam,
      scene: Type.Optional(
        Type.String({ description: 'res://….tscn to run (default: the main scene).' }),
      ),
      frames: Type.Optional(
        Type.Number({ description: 'Frames to run (default 300).', minimum: 1, maximum: 36_000 }),
      ),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const p = where(cwdOf(ctx), params.project);
      if ('error' in p) return result(p.error, true);
      await runGodot(bin, ['--headless', '--path', p.dir, '--import'], {
        timeoutMs: 180_000,
        ...(signal ? { signal } : {}),
      });
      const frames = Math.round(params.frames ?? 300);
      const r = describeRun(
        await runGodot(
          bin,
          [
            '--headless',
            '--path',
            p.dir,
            ...(params.scene ? [params.scene] : []),
            '--quit-after',
            String(frames),
          ],
          { timeoutMs: 60_000 + frames * 50, ...(signal ? { signal } : {}) },
        ),
        'The game',
      );
      return result(r.text, r.isError);
    },
  });

  shareTool(pi, {
    name: GODOT_CHECK_TOOL,
    label: 'Godot Check',
    description:
      'Import the project and load every script, scene and resource in it: parse and load ' +
      'errors come back with file and line. Run it after changing scripts.',
    promptSnippet: 'Check a Godot project for script and scene errors',
    parameters: Type.Object({ project: projectParam }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const p = where(cwdOf(ctx), params.project);
      if ('error' in p) return result(p.error, true);
      await runGodot(bin, ['--headless', '--path', p.dir, '--import'], {
        timeoutMs: 180_000,
        ...(signal ? { signal } : {}),
      });
      const run = await runSceneTreeScript(bin, p.dir, CHECK_SCRIPT, {
        timeoutMs: 120_000,
        ...(signal ? { signal } : {}),
      });
      const failed = /^FAILED /m.test(run.output);
      const r = describeRun(run, 'The check');
      // What Godot loads without complaint but is still wrong (godot.ts).
      const unrun = unattachedScripts(p.dir);
      return result(
        unrun.length === 0 ? r.text : `${r.text}\n\n${unrun.join('\n')}`,
        r.isError || failed || unrun.length > 0,
      );
    },
  });

  shareTool(pi, {
    name: GODOT_SHOT_TOOL,
    label: 'Godot Shot',
    description:
      'Render a picture of a scene (default: the main scene) after a few frames, to a PNG, then ' +
      'look at it. Godot opens off-screen for a few seconds and takes focus for a moment, ' +
      'so take one picture when a change is done, not one per step.',
    promptSnippet: 'Render a Godot scene to a picture',
    parameters: Type.Object({
      project: projectParam,
      out: Type.String({ description: 'Where to save the .png (relative to the working folder).' }),
      scene: Type.Optional(Type.String({ description: 'res://….tscn (default: the main scene).' })),
      frames: Type.Optional(
        Type.Number({
          description: 'Frames before the picture (default 10).',
          minimum: 2,
          maximum: 600,
        }),
      ),
      width: Type.Optional(
        Type.Number({ description: 'Width in pixels (default 1280).', minimum: 64, maximum: 3840 }),
      ),
      height: Type.Optional(
        Type.Number({ description: 'Height in pixels (default 720).', minimum: 64, maximum: 2160 }),
      ),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const cwd = cwdOf(ctx);
      const p = where(cwd, params.project);
      if ('error' in p) return result(p.error, true);
      let out = path.resolve(cwd, params.out.replace(/^~(?=$|\/)/, homedir()));
      if (!/\.png$/i.test(out)) out = `${out}.png`;
      mkdirSync(path.dirname(out), { recursive: true });
      await runGodot(bin, ['--headless', '--path', p.dir, '--import'], {
        timeoutMs: 180_000,
        ...(signal ? { signal } : {}),
      });
      const shot = await godotShot(install, p.dir, {
        out,
        ...(params.scene !== undefined ? { scene: params.scene } : {}),
        ...(params.frames !== undefined ? { frames: params.frames } : {}),
        ...(params.width !== undefined ? { width: Math.round(params.width) } : {}),
        ...(params.height !== undefined ? { height: Math.round(params.height) } : {}),
      });
      if (shot.saved === undefined) {
        const r = describeRun(shot, 'The picture');
        return result(`No picture was saved.\n\n${r.text}`, true);
      }
      const r = describeRun(shot, 'The picture');
      const frame = frameNote(shot.output);
      return result(
        `Saved ${shot.saved}.${frame !== null ? ` ${frame}` : ''} Look at it before saying it is done.${
          r.isError ? `\n\n${r.text}` : ''
        }`,
        false,
        shot.saved,
      );
    },
  });

  shareTool(pi, {
    name: GODOT_API_TOOL,
    label: 'Godot API',
    description:
      "What Godot's own class database says about a class: its methods (with argument and " +
      'return types), editor properties and signals. member narrows it to names containing a ' +
      'word. Ask it rather than guessing a method name.',
    promptSnippet: "Look up a Godot class's methods and properties",
    parameters: Type.Object({
      class: Type.String({ description: 'A Godot class, e.g. CharacterBody2D.' }),
      member: Type.Optional(Type.String({ description: 'Only members whose name contains this.' })),
    }),
    async execute(_id, params, signal): Promise<Result> {
      const dir = scratchProject();
      try {
        const r = describeRun(
          await runSceneTreeScript(bin, dir, apiScript(params.class, params.member ?? ''), {
            timeoutMs: 60_000,
            ...(signal ? { signal } : {}),
          }),
          'The lookup',
        );
        return result(r.text, r.isError || /^NO CLASS/m.test(r.text));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  });
}
