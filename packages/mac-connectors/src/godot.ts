/**
 * GODOT, AS A COMMAND (the user, 2026-10-22: "a godot command that runs
 * headless, nothing inside the editor").
 *
 * Every call is one run of Godot's own binary against a project folder: no
 * plugin in the editor, no server, the editor need not be open. MEASURED on
 * Godot 4.7.1 (2026-10-22): `--headless --import` sets a project up in ~1.7 s;
 * a script that extends SceneTree runs in the project's context
 * (`--headless --script`); `--quit-after N` runs the game for N frames and
 * prints what it printed; parse errors come back as `SCRIPT ERROR: Parse
 * Error: … at: GDScript::reload (res://x.gd:3)` — always with exit code 0, so
 * success is read from the output, never the code.
 *
 * One thing headless cannot do is draw: its renderer is a dummy, and a
 * viewport capture comes back null. `godot shot` therefore runs a real Godot
 * in the background (`open -g`), its window far off-screen, captures the
 * frame and quits.
 *
 * Node-only, pure where it can be (the GDScript each command runs is built
 * here and unit-tested); the pi tools are in index.ts.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

export interface GodotInstall {
  /** The binary every headless run uses. */
  readonly bin: string;
  /** The .app, when there is one — `godot shot` opens it in the background. */
  readonly app?: string;
}

/** Godot on this Mac: the .app in /Applications or ~/Applications, else `godot` on a usual path. */
export function findGodot(home = homedir(), exists = existsSync): GodotInstall | undefined {
  for (const app of ['/Applications/Godot.app', path.join(home, 'Applications', 'Godot.app')]) {
    const bin = path.join(app, 'Contents', 'MacOS', 'Godot');
    if (exists(bin)) return { bin, app };
  }
  for (const bin of ['/opt/homebrew/bin/godot', '/usr/local/bin/godot']) {
    if (exists(bin)) return { bin };
  }
  return undefined;
}

/**
 * The project folder a call means: the one given (a folder, or its
 * project.godot), else the working folder when it is a project, else the one
 * project directly inside it. The sentence when there is none says how to make
 * one.
 */
export function resolveProject(cwd: string, given?: string): { dir: string } | { error: string } {
  const has = (d: string) => existsSync(path.join(d, 'project.godot'));
  if (given !== undefined && given.trim() !== '') {
    let p = path.resolve(cwd, given.replace(/^~(?=$|\/)/, homedir()));
    if (path.basename(p) === 'project.godot') p = path.dirname(p);
    if (has(p)) return { dir: p };
    return {
      error: `${p} is not a Godot project (it has no project.godot). \`godot new ${given}\` makes one.`,
    };
  }
  if (has(cwd)) return { dir: cwd };
  let inside: string[] = [];
  try {
    inside = readdirSync(cwd).filter((n) => has(path.join(cwd, n)));
  } catch {
    /* unreadable: no project */
  }
  if (inside.length === 1) return { dir: path.join(cwd, inside[0] as string) };
  if (inside.length > 1) {
    return { error: `Several Godot projects here (${inside.join(', ')}): pass one as project.` };
  }
  return {
    error:
      'No Godot project in the working folder (no project.godot). `godot new <folder>` makes ' +
      'one; or pass project=<folder>.',
  };
}

/** A new project's project.godot — Godot 4's own format. */
export function projectFile(name: string, mainScene?: string): string {
  const lines = [
    '; Engine configuration file.',
    "; Made by Bobble's `godot new`; Godot rewrites it as you change settings.",
    '',
    'config_version=5',
    '',
    '[application]',
    '',
    `config/name=${JSON.stringify(name)}`,
  ];
  if (mainScene !== undefined) lines.push(`run/main_scene=${JSON.stringify(mainScene)}`);
  lines.push('config/features=PackedStringArray("4.7")', '');
  return `${lines.join('\n')}\n`;
}

/* Lines Godot prints on every run that say nothing about the project. */
const NOISE = [
  /^Godot Engine v\d/,
  /ObjectDB instances (were )?leaked at exit/,
  /resources? still in use at exit/,
  /^\s+at: (cleanup|clear|_free_rids) \(/,
  /RID allocations of type .* were leaked at exit/,
  /^\[\s*\d+% \]|^\[ DONE \]/,
];

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** What a run printed, without colour codes, the banner or the exit noise. */
export function cleanOutput(raw: string): string {
  const out: string[] = [];
  const lines = raw.replace(ANSI, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (NOISE.some((re) => re.test(line))) {
      // An exit-noise ERROR/WARNING carries an "at:" line after it; drop that too.
      if (/^\s+at: /.test(lines[i + 1] ?? '')) i += 1;
      continue;
    }
    out.push(line);
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The errors in a run's output: script errors and engine errors, not warnings. */
export function errorsIn(text: string): string[] {
  return text
    .split('\n')
    .filter((l) => /^(SCRIPT ERROR|ERROR|USER ERROR):/.test(l))
    .filter((l) => !NOISE.some((re) => re.test(l)));
}

export interface GodotRun {
  readonly code: number | null;
  /** stdout and stderr together, cleaned. */
  readonly output: string;
  readonly errors: readonly string[];
  readonly timedOut: boolean;
}

/** One run of the binary. */
export function runGodot(
  bin: string,
  args: readonly string[],
  opts: { timeoutMs?: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv } = {},
): Promise<GodotRun> {
  return new Promise((resolve) => {
    execFile(
      bin,
      [...args],
      {
        timeout: opts.timeoutMs ?? 60_000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, ...opts.env },
        ...(opts.signal ? { signal: opts.signal } : {}),
      },
      (error, stdout, stderr) => {
        const timedOut = (error as { killed?: boolean } | null)?.killed === true;
        const output = cleanOutput(`${stdout}\n${stderr}`);
        resolve({
          code: error === null ? 0 : ((error as { code?: number }).code ?? null),
          output,
          errors: errorsIn(output),
          timedOut,
        });
      },
    );
  });
}

/** Import the project's assets when it has never been opened (no .godot folder). */
export async function ensureImported(
  bin: string,
  dir: string,
  signal?: AbortSignal,
): Promise<GodotRun | null> {
  if (existsSync(path.join(dir, '.godot'))) return null;
  return runGodot(bin, ['--headless', '--path', dir, '--import'], {
    timeoutMs: 180_000,
    ...(signal ? { signal } : {}),
  });
}

/**
 * Code run as a SceneTree script: as given when it already `extends SceneTree`
 * (a file), else wrapped so a plain body works — `await` included, and the
 * tree quits even when the body returns early. The body keeps the code's own
 * indentation unit, since GDScript refuses tabs and spaces mixed.
 */
export function sceneTreeScript(code: string): string {
  if (/^\s*extends\s+SceneTree\b/m.test(code)) return code;
  const unit = /^\t/m.test(code) ? '\t' : /^ {2,}/m.test(code) ? '    ' : '\t';
  const body = code
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => (l.trim() === '' ? '' : `${unit}${l}`))
    .join('\n');
  return [
    'extends SceneTree',
    '',
    'func _initialize():',
    `${unit}await _bobble_body()`,
    `${unit}quit()`,
    '',
    'func _bobble_body():',
    body.trim() === '' ? `${unit}pass` : body,
    '',
  ].join('\n');
}

/** Lines {@link sceneTreeScript} puts above a wrapped body. */
const WRAP_LINES = 7;

/**
 * GODOT'S ERRORS, POINTED AT THE CODE THE MODEL WROTE.
 *
 * MEASURED, corp run 2 of 2026-10-25: an engineer's `godot_script` failed with
 * "Parse Error … at: GDScript::reload (/var/…/bobble-godot-apYZE3/
 * bobble_script.gd:17)". That file is ours — a temporary copy, deleted the
 * moment the run ends — so the engineer spent its next two calls trying to
 * `cat` it and listing the temp folder, and never looked at its own line 17.
 *
 * So the temporary path becomes the engineer's own name for the code (its file,
 * or "your code"), the line number is mapped back through the wrapper, and the
 * offending line is quoted underneath. Pure.
 */
export function pointAtSource(
  text: string,
  run: { script: string; code: string; label: string },
): string {
  const wrapped = run.script !== run.code;
  const lines = run.code.replace(/\r\n/g, '\n').split('\n');
  let first: number | null = null;
  const out = text.replace(/\S*bobble-godot-[^/\s]+\/bobble_script\.gd(?::(\d+))?/g, (_m, n) => {
    if (n === undefined) return run.label;
    const line = Number(n) - (wrapped ? WRAP_LINES : 0);
    if (line < 1) return run.label;
    if (first === null) first = line;
    return `${run.label}:${line}`;
  });
  if (first === null) return out;
  const at = lines[(first as number) - 1];
  return at === undefined ? out : `${out}\n\nLine ${first} of ${run.label}:\n  ${at.trim()}`;
}

/** Run a SceneTree script against a project, headless, from a temporary file. */
export async function runSceneTreeScript(
  bin: string,
  dir: string,
  script: string,
  opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<GodotRun> {
  const work = mkdtempSync(path.join(tmpdir(), 'bobble-godot-'));
  try {
    const file = path.join(work, 'bobble_script.gd');
    writeFileSync(file, script);
    return await runGodot(bin, ['--headless', '--path', dir, '--script', file], opts);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Every script and scene in the project, loaded once: parse and load errors come out. */
export const CHECK_SCRIPT = `extends SceneTree

var _checked := {"scripts": 0, "scenes": 0, "resources": 0}
var _failed: Array[String] = []

func _initialize():
	_walk("res://")
	print("CHECKED %d scripts, %d scenes, %d resources" % [_checked.scripts, _checked.scenes, _checked.resources])
	for f in _failed:
		print("FAILED ", f)
	quit()

func _walk(dir: String):
	var d := DirAccess.open(dir)
	if d == null:
		return
	for sub in d.get_directories():
		if sub.begins_with("."):
			continue
		_walk(dir.path_join(sub))
	for f in d.get_files():
		var p := dir.path_join(f)
		var kind := ""
		if f.ends_with(".gd"):
			kind = "scripts"
		elif f.ends_with(".tscn") or f.ends_with(".scn"):
			kind = "scenes"
		elif f.ends_with(".tres") or f.ends_with(".res"):
			kind = "resources"
		else:
			continue
		_checked[kind] += 1
		var r = ResourceLoader.load(p, "", ResourceLoader.CACHE_MODE_IGNORE)
		if r == null or (r is GDScript and not r.can_instantiate()):
			_failed.append(p)
`;

/** A scene's node tree: each node's type, script and where it sits. */
export function sceneScript(scene: string): string {
  return `extends SceneTree

func _initialize():
	var path := ${JSON.stringify(scene)}
	if path == "":
		path = ProjectSettings.get_setting("application/run/main_scene", "")
	if path == "":
		print("NO SCENE: the project has no main scene; pass scene=res://….tscn")
		quit()
		return
	var packed = ResourceLoader.load(path)
	if packed == null or not (packed is PackedScene):
		print("NO SCENE: could not load ", path)
		quit()
		return
	var root_node: Node = packed.instantiate()
	print("SCENE ", path)
	_show(root_node, 0)
	root_node.free()
	quit()

func _show(n: Node, depth: int):
	var line := "  ".repeat(depth) + n.name + " (" + n.get_class() + ")"
	var s = n.get_script()
	if s != null and s.resource_path != "":
		line += " script=" + s.resource_path
	if n is Node2D:
		line += " position=" + str(n.position)
	elif n is Node3D:
		line += " position=" + str(n.position)
	elif n is Control:
		line += " position=" + str(n.position) + " size=" + str(n.size)
	print(line)
	for c in n.get_children():
		_show(c, depth + 1)
`;
}

/** What Godot's class database says about a class (or the members matching \`member\`). */
export function apiScript(cls: string, member = ''): string {
  return `extends SceneTree

func _initialize():
	var cls := ${JSON.stringify(cls)}
	var want := ${JSON.stringify(member.toLowerCase())}
	if not ClassDB.class_exists(cls):
		print("NO CLASS ", cls)
		quit()
		return
	print(cls, " extends ", ClassDB.get_parent_class(cls))
	for m in ClassDB.class_get_method_list(cls, true):
		if want != "" and not want in m.name.to_lower():
			continue
		var args := []
		for a in m.args:
			args.append(a.name + ": " + type_string(a.type))
		var ret := ""
		if m.has("return") and m["return"].type != TYPE_NIL:
			ret = " -> " + type_string(m["return"].type)
		print("method ", m.name, "(", ", ".join(args), ")", ret)
	for p in ClassDB.class_get_property_list(cls, true):
		if p.usage & PROPERTY_USAGE_EDITOR == 0:
			continue
		if want != "" and not want in p.name.to_lower():
			continue
		print("property ", p.name, ": ", type_string(p.type))
	for s in ClassDB.class_get_signal_list(cls, true):
		if want != "" and not want in s.name.to_lower():
			continue
		print("signal ", s.name)
	quit()
`;
}

/** The capture \`godot shot\` runs: the scene, a few frames, the viewport saved as PNG. */
export function shotScript(scene: string, frames: number): string {
  return `extends SceneTree

func _initialize():
	var out := OS.get_environment("BOBBLE_GODOT_SHOT")
	# The whole frame the game draws, scaled to the picture: without this a
	# picture smaller than the game showed only its top-left corner.
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_CANVAS_ITEMS
	root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
	root.content_scale_size = Vector2i(
		ProjectSettings.get_setting("display/window/size/viewport_width", 1152),
		ProjectSettings.get_setting("display/window/size/viewport_height", 648))
	var path := ${JSON.stringify(scene)}
	if path == "":
		path = ProjectSettings.get_setting("application/run/main_scene", "")
	if path != "":
		var packed = ResourceLoader.load(path)
		if packed is PackedScene:
			root.add_child(packed.instantiate())
		else:
			print("NO SCENE: could not load ", path)
	for i in ${Math.max(2, Math.round(frames))}:
		await process_frame
	var img := root.get_texture().get_image()
	if img == null:
		print("NO PICTURE: the viewport gave no image")
	else:
		img.save_png(out)
		print("SAVED ", out, " ", img.get_width(), "x", img.get_height())
		print(frameStats(img))
	quit()

${FRAME_STATS_FN}`;
}

/**
 * HOW MUCH OF THE FRAME IS ONE FLAT COLOUR — counted by Godot itself, on a
 * grid, right after the shot is saved. MEASURED, corp run 3 of 2026-10-25: the
 * engineer and the visual specialist both took a shot, and both were told
 * "Current model does not support images" — Spark-X2.6 sees nothing — so a
 * frame that was a grey screen with one line of text was never seen as one.
 * A share is something a text-only model can read. `FRAME <hex> <percent> <colours>`.
 */
export const FRAME_STATS_FN = `func frameStats(img: Image) -> String:
	var counts := {}
	var step := maxi(1, img.get_width() / 160)
	var n := 0
	for y in range(0, img.get_height(), step):
		for x in range(0, img.get_width(), step):
			var key := img.get_pixel(x, y).to_html(false)
			counts[key] = counts.get(key, 0) + 1
			n += 1
	var top := ""
	var most := 0
	for k in counts:
		if counts[k] > most:
			most = counts[k]
			top = k
	return "FRAME %s %d %d" % [top, int(round(100.0 * most / maxi(n, 1))), counts.size()]
`;

/** The line a shot's result carries about what the frame holds, or null. */
export function frameNote(output: string): string | null {
  const m = /FRAME ([0-9a-f]{6}) (\d+) (\d+)/i.exec(output);
  if (m === null) return null;
  const hex = (m[1] as string).toLowerCase();
  const pct = Number(m[2]);
  const colours = Number(m[3]);
  const what =
    hex === '4d4d4d' || hex === '4c4c4c' ? `#${hex}, Godot's default background` : `#${hex}`;
  if (pct >= 90) {
    return (
      `The picture is ${pct}% one flat colour (${what}): the game draws almost nothing ` +
      'on screen. If it should show a scene, its nodes are not visible or not in the main scene.'
    );
  }
  return `The most common colour is ${what}, ${pct}% of the picture; ${colours} colours in all.`;
}

/**
 * Render a picture: a real Godot in the background (\`open -g\`, never brought
 * forward), its window off-screen, then gone. Output is read from files, as
 * \`open\` does not pass a program's own.
 */
export async function godotShot(
  install: GodotInstall,
  dir: string,
  opts: { scene?: string; frames?: number; width?: number; height?: number; out: string },
): Promise<GodotRun & { saved?: string }> {
  const work = mkdtempSync(path.join(tmpdir(), 'bobble-godot-shot-'));
  // An old picture at the same path must not read as this run's.
  rmSync(opts.out, { force: true });
  /*
   * GODOT TAKES FOCUS WHEN ITS WINDOW OPENS, even launched with `open -g`.
   * MEASURED 2026-10-22, frontmost sampled every 100 ms: 0.8 s in front; with
   * the window's no-focus setting (an override.cfg the project reads, here only
   * for this run and only where the project has none of its own) 0.3 s, and
   * focus comes back by itself when it quits. A background-only wrapper app was
   * worse (1.7 s, and focus did not come back), so this is as quiet as Godot's
   * macOS app gets; the tool's description says so.
   */
  const override = path.join(dir, 'override.cfg');
  const ownOverride = !existsSync(override);
  if (ownOverride) writeFileSync(override, '[display]\n\nwindow/size/no_focus=true\n');
  try {
    const script = path.join(work, 'shot.gd');
    writeFileSync(script, shotScript(opts.scene ?? '', opts.frames ?? 10));
    const godotArgs = [
      '--path',
      dir,
      '--script',
      script,
      '--position',
      '-20000,-20000',
      '--resolution',
      `${opts.width ?? 1280}x${opts.height ?? 720}`,
    ];
    const outLog = path.join(work, 'out.txt');
    const errLog = path.join(work, 'err.txt');
    const env = { BOBBLE_GODOT_SHOT: opts.out };
    const r =
      install.app !== undefined
        ? await new Promise<{ code: number | null; timedOut: boolean }>((resolve) => {
            execFile(
              '/usr/bin/open',
              [
                '-g',
                '-n',
                '-W',
                '-a',
                install.app as string,
                '--env',
                `BOBBLE_GODOT_SHOT=${opts.out}`,
                '--stdout',
                outLog,
                '--stderr',
                errLog,
                '--args',
                ...godotArgs,
              ],
              { timeout: 90_000 },
              (error) =>
                resolve({
                  code: error === null ? 0 : ((error as { code?: number }).code ?? null),
                  timedOut: (error as { killed?: boolean } | null)?.killed === true,
                }),
            );
          })
        : await runGodot(install.bin, godotArgs, { timeoutMs: 90_000, env });
    const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
    const output = 'output' in r ? r.output : cleanOutput(`${read(outLog)}\n${read(errLog)}`);
    const saved = existsSync(opts.out) ? opts.out : undefined;
    return {
      code: r.code,
      output,
      errors: errorsIn(output),
      timedOut: r.timedOut,
      ...(saved !== undefined ? { saved } : {}),
    };
  } finally {
    if (ownOverride) rmSync(override, { force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * A SCRIPT NO NODE RUNS — what Godot loads without a word. MEASURED, corp run 3
 * of 2026-10-25: main.tscn declared `res://scripts/demo_script.gd` and gave the
 * root `ext_resource = ExtResource("0")` instead of `script = …`. Godot loaded
 * the scene clean, the check passed, the shot was a grey screen with a label,
 * and the "game" never ran a line. Read off the scene files, so the check says
 * what Godot does not. Pure but for the reads.
 */
export function unattachedScripts(dir: string): string[] {
  const problems: string[] = [];
  const walk = (d: string): string[] => {
    let out: string[] = [];
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) out = out.concat(walk(p));
      else if (e.name.endsWith('.tscn')) out.push(p);
    }
    return out;
  };
  let scenes: string[] = [];
  try {
    scenes = walk(dir);
  } catch {
    return problems;
  }
  for (const file of scenes) {
    const text = readFileSync(file, 'utf8');
    const rel = path.relative(dir, file);
    for (const m of text.matchAll(/\[ext_resource\b[^\]]*\]/g)) {
      const tag = m[0];
      if (!/type="Script"/.test(tag)) continue;
      const id = /\bid="?([^"\s\]]+)"?/.exec(tag)?.[1];
      const res = /\bpath="([^"]+)"/.exec(tag)?.[1] ?? 'a script';
      if (id === undefined) continue;
      const esc = id.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
      const used = new RegExp(`^\\s*script\\s*=\\s*ExtResource\\(\\s*"?${esc}"?\\s*\\)`, 'm');
      if (!used.test(text)) {
        problems.push(
          `${rel} declares ${res} but no node runs it, so none of its code runs. A node takes ` +
            `it with the line \`script = ExtResource("${id}")\` under its [node] header.`,
        );
      }
    }
    for (const m of text.matchAll(/^\s*ext_resource\s*=.*$/gm)) {
      problems.push(
        `${rel}: \`${m[0].trim()}\` is not a node property — did you mean \`script = …\`?`,
      );
    }
  }
  return problems;
}
