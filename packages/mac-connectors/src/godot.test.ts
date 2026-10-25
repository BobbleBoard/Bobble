import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  apiScript,
  CHECK_SCRIPT,
  cleanOutput,
  ensureImported,
  errorsIn,
  FRAME_STATS_FN,
  findGodot,
  frameNote,
  pointAtSource,
  projectFile,
  resolveProject,
  runGodot,
  runSceneTreeScript,
  sceneScript,
  sceneTreeScript,
  unattachedScripts,
} from './godot.js';
import { registerGodotTools } from './godot-tools.js';

const dirs: string[] = [];
const temp = (prefix: string) => {
  const d = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('the godot command is there only where Godot is', () => {
  const registrar = () => {
    const names: string[] = [];
    return { names, pi: { registerTool: (t: { name: string }) => names.push(t.name) } as never };
  };
  it('registers nothing without Godot, every command with it', () => {
    const none = registrar();
    registerGodotTools(none.pi, { platform: 'darwin', godot: null });
    expect(none.names).toEqual([]);
    const some = registrar();
    registerGodotTools(some.pi, { platform: 'darwin', godot: { bin: '/x/Godot' } });
    expect(some.names).toEqual([
      'godot_new',
      'godot_scene',
      'godot_script',
      'godot_run',
      'godot_check',
      'godot_shot',
      'godot_api',
    ]);
  });
});

describe('what a shot says about its frame, for a model that cannot see it', () => {
  it('a frame that is nearly all one colour says the game draws almost nothing', () => {
    expect(frameNote('SAVED x.png 1280x720\nFRAME 4d4d4d 98 3')).toContain(
      "98% one flat colour (#4d4d4d, Godot's default background)",
    );
    expect(frameNote('FRAME 1e2a3b 41 212')).toBe(
      'The most common colour is #1e2a3b, 41% of the picture; 212 colours in all.',
    );
    expect(frameNote('SAVED x.png')).toBeNull();
  });
});

describe('a script no node runs', () => {
  it("names run 3's scene: declared, then given to `ext_resource =` instead of `script =`", () => {
    const dir = temp('godot-unrun-');
    mkdirSync(path.join(dir, 'scenes'));
    writeFileSync(
      path.join(dir, 'scenes', 'main.tscn'),
      '[gd_scene format=3]\n\n[ext_resource type="Script" path="res://scripts/demo_script.gd" id=0]\n\n' +
        '[node name="Main" type="Node2D"]\next_resource = ExtResource("0")\n',
    );
    const found = unattachedScripts(dir);
    expect(found.join('\n')).toContain('declares res://scripts/demo_script.gd but no node runs it');
    expect(found.join('\n')).toContain('`ext_resource = ExtResource("0")` is not a node property');
  });
  it('is quiet about a scene whose script is attached', () => {
    const dir = temp('godot-run-');
    writeFileSync(
      path.join(dir, 'main.tscn'),
      '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://main.gd" id="1_main"]\n\n' +
        '[node name="Main" type="Node2D"]\nscript = ExtResource("1_main")\n',
    );
    expect(unattachedScripts(dir)).toEqual([]);
  });
});

describe('godot, the pure parts', () => {
  it('finds the project the call means, or says how to make one', () => {
    const cwd = temp('godot-cwd-');
    expect(resolveProject(cwd)).toMatchObject({ error: expect.stringMatching(/godot new/) });
    mkdirSync(path.join(cwd, 'game'));
    writeFileSync(path.join(cwd, 'game', 'project.godot'), projectFile('Game'));
    expect(resolveProject(cwd)).toEqual({ dir: path.join(cwd, 'game') });
    expect(resolveProject(cwd, 'game/project.godot')).toEqual({ dir: path.join(cwd, 'game') });
    expect(resolveProject(cwd, 'nope')).toMatchObject({
      error: expect.stringMatching(/not a Godot project/),
    });
  });

  it('wraps a plain body so it runs, awaits and always quits, in its own indentation', () => {
    const tabbed = sceneTreeScript('var n := 2\nif n > 1:\n\tprint(n)');
    expect(tabbed).toContain('func _bobble_body():\n\tvar n := 2\n\tif n > 1:\n\t\tprint(n)');
    expect(tabbed).toContain('\tawait _bobble_body()\n\tquit()');
    const spaced = sceneTreeScript('if true:\n    print(1)');
    expect(spaced).toContain('    if true:\n        print(1)');
    expect(spaced).not.toMatch(/\t/);
    const own = 'extends SceneTree\nfunc _initialize():\n\tquit()';
    expect(sceneTreeScript(own)).toBe(own);
  });

  it('drops the banner and exit noise, keeps the errors', () => {
    const raw = [
      'Godot Engine v4.7.1.stable.official.a13da4feb - https://godotengine.org',
      '',
      'hello',
      'WARNING: 3 ObjectDB instances were leaked at exit (run with `--verbose` for details).',
      '   at: cleanup (core/object/object.cpp:2536)',
      'SCRIPT ERROR: Parse Error: Function "x()" not found in base self.',
      '          at: GDScript::reload (res://bad.gd:4)',
    ].join('\n');
    const out = cleanOutput(raw);
    expect(out).not.toMatch(/Godot Engine|leaked/);
    expect(out).toContain('hello');
    expect(errorsIn(out)).toEqual([
      'SCRIPT ERROR: Parse Error: Function "x()" not found in base self.',
    ]);
  });
});

/*
 * THE REAL GODOT, HEADLESS: a project made the way `godot new` makes it, then
 * every command's script against it. HOME is a throwaway folder, so Godot's own
 * settings and the project's user data stay out of the person's.
 */
const godot = findGodot();
describe.skipIf(godot === undefined)('godot, run for real', () => {
  const bin = godot?.bin as string;
  const home = temp('godot-home-');
  const env = { HOME: home };
  const proj = temp('godot-proj-');
  writeFileSync(path.join(proj, 'project.godot'), projectFile('Probe', 'res://main.tscn'));
  writeFileSync(
    path.join(proj, 'main.gd'),
    'extends Node2D\n\nfunc _ready():\n\tprint("READY ", name)\n',
  );
  writeFileSync(
    path.join(proj, 'main.tscn'),
    '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://main.gd" id="1"]\n\n' +
      '[node name="Main" type="Node2D"]\nscript = ExtResource("1")\n\n' +
      '[node name="Player" type="Sprite2D" parent="."]\nposition = Vector2(10, 20)\n',
  );
  const run = (script: string) =>
    runSceneTreeScript(bin, proj, script, { timeoutMs: 60_000 }).then((r) => r);

  it("the shot's frame count runs in Godot (headless, on a made image)", async () => {
    const r = await run(
      `extends SceneTree\n\nfunc _initialize():\n\tvar img := Image.create_empty(320, 180, false, Image.FORMAT_RGBA8)\n\timg.fill(Color(0.3, 0.3, 0.3))\n\tfor x in 40:\n\t\tfor y in 10:\n\t\t\timg.set_pixel(x, y, Color.WHITE)\n\tprint(frameStats(img))\n\tquit()\n\n${FRAME_STATS_FN}`,
    );
    expect(r.errors).toEqual([]);
    // Color(0.3) is #4c4c4c as an image's pixel, #4d4d4d as the viewport clears it.
    expect(frameNote(r.output)).toMatch(
      /one flat colour \(#4[cd]4[cd]4[cd], Godot's default background\)/,
    );
  }, 60_000);

  it('godot_new makes a project whose main scene already runs main.gd', async () => {
    process.env.HOME = home;
    const tools = new Map<string, { execute: (...a: unknown[]) => Promise<unknown> }>();
    registerGodotTools(
      { registerTool: (t: { name: string }) => tools.set(t.name, t as never) } as never,
      { platform: 'darwin', godot: { bin } },
    );
    const cwd = temp('godot-new-');
    const out = (await tools
      .get('godot_new')
      ?.execute('c1', { folder: 'game' }, undefined, undefined, {
        cwd,
      })) as { content: { text: string }[]; isError?: boolean };
    expect(out.isError).not.toBe(true);
    expect(out.content[0]?.text).toContain('main.gd, the script it runs');
    const r = await runGodot(
      bin,
      ['--headless', '--path', path.join(cwd, 'game'), '--quit-after', '5'],
      {
        env,
      },
    );
    expect(r.output).toContain('main.gd ready');
    expect(r.errors).toEqual([]);
  }, 120_000);

  it('imports a fresh project, then runs the game for a few frames', async () => {
    process.env.HOME = home;
    const imp = await ensureImported(bin, proj);
    expect(imp?.errors ?? []).toEqual([]);
    const r = await runGodot(bin, ['--headless', '--path', proj, '--quit-after', '10'], { env });
    expect(r.output).toContain('READY Main');
    expect(r.errors).toEqual([]);
  }, 120_000);

  it('runs a plain body in the project, await included', async () => {
    const r = await run(
      sceneTreeScript(
        'var s = load("res://main.tscn").instantiate()\nawait process_frame\nprint("ROOT ", s.name, " ", s.get_child_count())\ns.free()',
      ),
    );
    expect(r.output).toContain('ROOT Main 1');
    expect(r.errors).toEqual([]);
  }, 60_000);

  it('prints a scene as a tree', async () => {
    const r = await run(sceneScript(''));
    expect(r.output).toContain('SCENE res://main.tscn');
    expect(r.output).toMatch(/^Main \(Node2D\) script=res:\/\/main\.gd/m);
    expect(r.output).toMatch(/^ {2}Player \(Sprite2D\) position=\(10(\.0)?, 20(\.0)?\)/m);
  }, 60_000);

  it('answers from the class database', async () => {
    const r = await run(apiScript('Sprite2D', 'flip'));
    expect(r.output).toMatch(/^Sprite2D extends Node2D/m);
    expect(r.output).toMatch(/^method set_flip_h\(flip_h: bool\)$/m);
    expect(r.output).toMatch(/^method is_flipped_h\(\) -> bool$/m);
    expect(r.output).toMatch(/^property flip_h: bool/m);
    expect((await run(apiScript('NoSuchThing'))).output).toContain('NO CLASS NoSuchThing');
  }, 60_000);

  it('check finds a broken script and names it', async () => {
    writeFileSync(path.join(proj, 'bad.gd'), 'extends Node\nfunc _ready():\n\tvar x: int = "no"\n');
    const r = await run(CHECK_SCRIPT);
    expect(r.output).toMatch(/CHECKED 2 scripts, 1 scenes, 0 resources/);
    expect(r.output).toContain('FAILED res://bad.gd');
    expect(r.errors.some((e) => /Cannot assign a value of type String/.test(e))).toBe(true);
    rmSync(path.join(proj, 'bad.gd'));
  }, 60_000);
});

describe('pointAtSource', () => {
  const err = (n: number) =>
    `SCRIPT ERROR: Parse Error: Expected closing "]" after array elements.\n          at: GDScript::reload (/var/folders/x/T/bobble-godot-apYZE3/bobble_script.gd:${n})`;
  it("names the model's own file and quotes its line, for a file that is its own script", () => {
    const code = [
      'extends SceneTree',
      '',
      'func _initialize():',
      '\tvar a = [1, 2',
      '\tquit()',
    ].join('\n');
    const out = pointAtSource(err(4), { script: code, code, label: 'game/scripts/attach.gd' });
    expect(out).toContain('game/scripts/attach.gd:4');
    expect(out).not.toContain('bobble_script.gd');
    expect(out).toContain('Line 4 of game/scripts/attach.gd:\n  var a = [1, 2');
  });
  it('maps a wrapped body back through the wrapper', () => {
    const code = 'var a = [1, 2\nprint(a)';
    const script = sceneTreeScript(code);
    // The body's first line is the wrapper's eighth.
    const out = pointAtSource(err(8), { script, code, label: 'your code' });
    expect(out).toContain('your code:1');
    expect(out).toContain('Line 1 of your code:\n  var a = [1, 2');
  });
  it('leaves output with no temporary path alone', () => {
    expect(pointAtSource('hello', { script: 'x', code: 'x', label: 'your code' })).toBe('hello');
  });
});
