/**
 * BLENDER, AS THREE COMMANDS — through the add-on Blender itself ships.
 *
 * The connector this replaces was a third-party MCP server fetched from PyPI
 * (`uvx blender-mcp`) that sends its own message types to port 9876. The add-on
 * that is actually installed here — Blender Lab's MCP add-on, from Blender's
 * own extensions platform — listens on that port and accepts exactly one:
 * `{"type": "execute", "code": …}`, answering anything else "Unknown request
 * type". Every call failed, and the server brought telemetry and cloud asset
 * downloads with it. The user: "fix that to be a small cli tool".
 *
 * So: no server, no download. `blender run` sends Python (bpy) to the add-on and
 * prints what comes back — the `result` dict the code fills, its stdout, or its
 * traceback; `blender scene` is a fixed run that reads the scene; `blender
 * render` renders a still to a PNG the model can then look at. The wire is the
 * add-on's own: JSON in, JSON out, each terminated by one NUL byte.
 */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import net from 'node:net';
import { userInfo } from 'node:os';
import path from 'node:path';
import { bridgeStatus } from './blender-bridge.js';

export const BLENDER_PORT = 9876;

/** What the add-on answers. */
export interface BlenderReply {
  readonly status?: 'ok' | 'error';
  readonly result?: Record<string, unknown>;
  readonly message?: string;
  readonly stdout?: string;
  readonly stderr?: string;
}

export interface BlenderEnv {
  readonly host?: string;
  readonly port?: number;
  /** Is a Blender process running (for the message when nothing listens)? */
  readonly blenderRunning?: () => Promise<boolean>;
  /** Is Blender Lab's MCP add-on on disk at all? */
  readonly addonInstalled?: () => boolean;
  /** Is Bobble's own bridge in Blender's startup folder (blender-bridge.ts)? */
  readonly bridgeInstalled?: () => boolean;
}

/**
 * The person's real home — Blender keeps its add-ons there whatever HOME says
 * (an app given a different HOME still runs the person's Blender). MEASURED: a
 * probe's throwaway HOME made the add-on read as "not installed" while it was
 * installed and Blender was simply closed.
 */
function realHome(): string {
  return userInfo().homedir;
}

/** Where Blender is installed on this Mac, if it is. */
export function findBlenderApp(home = realHome(), exists = existsSync): string | undefined {
  for (const app of ['/Applications/Blender.app', path.join(home, 'Applications', 'Blender.app')]) {
    if (exists(app)) return app;
  }
  return undefined;
}

/** Blender Lab's add-on, in any Blender version's extensions or add-ons folder. */
export function blenderAddonInstalled(home = realHome()): boolean {
  const root = path.join(home, 'Library', 'Application Support', 'Blender');
  let versions: string[] = [];
  try {
    versions = readdirSync(root);
  } catch {
    return false;
  }
  return versions.some((v) => {
    const base = path.join(root, v);
    if (existsSync(path.join(base, 'scripts', 'addons', 'mcp_to_blender_server.py'))) return true;
    try {
      return readdirSync(path.join(base, 'extensions')).some((repo) =>
        existsSync(path.join(base, 'extensions', repo, 'mcp', 'mcp_to_blender_server.py')),
      );
    } catch {
      return false;
    }
  });
}

function processRunning(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('/usr/bin/pgrep', ['-x', 'Blender'], (error) => resolve(error === null));
  });
}

function bobbleBridgeInstalled(): boolean {
  return bridgeStatus().versions.some((v) => v.bridge !== 'none');
}

/** Where the person connects Blender: one click, nothing inside Blender. */
const CONNECT_HERE = 'in Bobble, Extensions › Blender › Connect Blender';

/** The sentence for "nothing answered on the port". */
export async function notListeningMessage(env: BlenderEnv = {}): Promise<string> {
  const lab = (env.addonInstalled ?? blenderAddonInstalled)();
  const ours = (env.bridgeInstalled ?? bobbleBridgeInstalled)();
  if (!lab && !ours) {
    return (
      "Blender isn't connected to Bobble yet. Connecting is one click for the person: " +
      `${CONNECT_HERE}. Nothing has to be set up inside Blender. Ask them to do that, then ` +
      'open Blender, and run this again.'
    );
  }
  if (!(await (env.blenderRunning ?? processRunning)())) {
    return (
      "Blender isn't open. Open it with `open -a Blender`, give it a few seconds " +
      'to start listening, then run this again.'
    );
  }
  if (ours) {
    /* Blender loads the bridge as it starts, so one already open when the
       person pressed Connect has not got it. Their scene may be unsaved: the
       person reopens it, never a command. */
    return (
      'Blender was already open when it was connected to Bobble, so it has not loaded ' +
      'the connection yet. Ask the person to save their work and reopen Blender, then ' +
      'run this again. Do not quit Blender for them.'
    );
  }
  /*
   * The add-on starts its server only while Blender may go online (its own
   * startup gate) — MEASURED 2026-10-09: with "Allow Online Access" off, nothing
   * ever listened and its Start button refuses too. So that is named first.
   */
  return (
    `Blender is open but its MCP add-on is not listening on port ${env.port ?? BLENDER_PORT}. ` +
    `The simplest fix is Bobble's own connection: ${CONNECT_HERE}, then reopen Blender. Or: ` +
    'The add-on only starts while Blender may go online: in Blender, Edit › Preferences › ' +
    'System › Network, turn on "Allow Online Access" (nothing is sent anywhere by this ' +
    'command — it talks to Blender on this Mac). Then, under Add-ons, make sure "MCP" ' +
    '(Blender Lab) is on and press Start in its preferences.'
  );
}

export class BlenderUnreachableError extends Error {}

/** Send one piece of Python to the open Blender; resolve with its reply. */
export function blenderExecute(
  code: string,
  opts: { timeoutMs?: number; signal?: AbortSignal } & BlenderEnv = {},
): Promise<BlenderReply> {
  const port = opts.port ?? BLENDER_PORT;
  const host = opts.host ?? '127.0.0.1';
  const timeoutMs = opts.timeoutMs ?? 60_000;
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let buf = Buffer.alloc(0);
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      socket.destroy();
      fn();
    };
    const timer = setTimeout(
      () =>
        done(() =>
          reject(
            new Error(
              `Blender did not answer within ${Math.round(timeoutMs / 1000)} s — it may still be ` +
                'working (a long render or script); its window shows whether it is busy.',
            ),
          ),
        ),
      timeoutMs,
    );
    const onAbort = () => done(() => reject(new Error('stopped')));
    opts.signal?.addEventListener('abort', onAbort);
    socket.on('connect', () => {
      socket.write(`${JSON.stringify({ type: 'execute', code, strict_json: false })}\0`);
    });
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const end = buf.indexOf(0);
      if (end < 0) return;
      const text = buf.subarray(0, end).toString('utf8');
      done(() => {
        try {
          resolve(JSON.parse(text) as BlenderReply);
        } catch {
          reject(new Error(`Blender sent something that is not JSON: ${text.slice(0, 200)}`));
        }
      });
    });
    let failed = false;
    socket.on('error', (error: NodeJS.ErrnoException) => {
      /* 'close' follows 'error' at once; the sentence below needs a moment
         (is Blender running?), and 'close' must not answer for it. */
      failed = true;
      if (error.code === 'ECONNREFUSED') {
        void notListeningMessage(opts).then((m) =>
          done(() => reject(new BlenderUnreachableError(m))),
        );
        return;
      }
      done(() => reject(error));
    });
    socket.on('close', () => {
      if (failed) return;
      done(() => reject(new Error('Blender closed the connection without an answer.')));
    });
  });
}

/** A reply as text the model reads: result, printed output, or the traceback. */
/**
 * A BLENDER ERROR LEADS WITH WHAT WENT WRONG.
 *
 * The traceback opens with the add-on's own frames (`mcp_to_blender_server.py`,
 * `exec(code, namespace)`) and ends with the line that matters. MEASURED
 * 2026-10-14 (FLIP Fluids run 16, the 27B): `blender install /tmp/flipfluids.py`
 * ended "FileNotFoundError: No such file: /tmp/flipfluids.py", and the model
 * read the reply as "the blender install helper has an importlib.resources
 * bug" — then never installed the zip it HAD downloaded. The exception line
 * comes first now, then the traceback with the add-on's frames taken out.
 */
export function blenderErrorText(message: string): string {
  const lines = message.trim().split('\n');
  const exception = [...lines].reverse().find((l) => /^\s*\w[\w.]*(Error|Exception)\b/.test(l));
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/mcp_to_blender_server\.py/.test(line)) {
      // The frame line, its source line and any caret marks under it.
      while (
        i + 1 < lines.length &&
        /^\s{4,}\S/.test(lines[i + 1] ?? '') &&
        !/^\s*File "/.test(lines[i + 1] ?? '')
      )
        i += 1;
      continue;
    }
    kept.push(line);
  }
  const body = kept.join('\n').trim();
  return exception !== undefined
    ? `Blender raised ${exception.trim()}\n\n${body}`
    : `Blender raised an error:\n${body}`;
}

export function formatReply(reply: BlenderReply): { text: string; isError: boolean } {
  const parts: string[] = [];
  const isError = reply.status === 'error';
  if (isError) parts.push(blenderErrorText(reply.message ?? ''));
  else if (reply.result !== undefined && Object.keys(reply.result).length > 0) {
    parts.push(`result: ${JSON.stringify(reply.result, null, 2)}`);
  } else parts.push('Done (the code put nothing in `result`).');
  if (reply.stdout !== undefined && reply.stdout.trim() !== '') {
    parts.push(`printed:\n${reply.stdout.trimEnd()}`);
  }
  if (reply.stderr !== undefined && reply.stderr.trim() !== '') {
    parts.push(`stderr:\n${reply.stderr.trimEnd()}`);
  }
  return { text: parts.join('\n\n'), isError };
}

/** `blender scene`: what is in the open file, as plain data. */
export const SCENE_CODE = `
import bpy
s = bpy.context.scene
def r(v):
    return [round(x, 3) for x in v]
objs = []
for o in s.objects[:200]:
    e = {"name": o.name, "type": o.type, "location": r(o.location), "dimensions": r(o.dimensions)}
    m = getattr(o, "active_material", None)
    if m is not None:
        e["material"] = m.name
    if o.parent is not None:
        e["parent"] = o.parent.name
    objs.append(e)
result["file"] = bpy.data.filepath or "(unsaved)"
result["scene"] = s.name
result["frames"] = {"start": s.frame_start, "end": s.frame_end, "current": s.frame_current}
result["render_engine"] = s.render.engine
result["resolution"] = [s.render.resolution_x, s.render.resolution_y]
result["camera"] = s.camera.name if s.camera else None
result["object_count"] = len(s.objects)
result["objects"] = objs
`;

export type RenderLook = 'quick' | 'eevee' | 'cycles';

/** `blender render`: a still from the scene camera, settings put back after. */
export function renderCode(out: string, look: RenderLook, percent: number): string {
  const params = JSON.stringify({ out, look, percent });
  return `
import bpy, json, os
p = json.loads(${JSON.stringify(params)})
s = bpy.context.scene
if s.camera is None:
    result["error"] = "The scene has no camera to render from. Add one (bpy.ops.object.camera_add) and aim it at the subject, then render again."
else:
    engines = [e.identifier for e in s.render.bl_rna.properties["engine"].enum_items]
    want = {"quick": "BLENDER_WORKBENCH", "cycles": "CYCLES"}.get(p["look"])
    if want is None:
        want = next((e for e in engines if "EEVEE" in e), engines[0])
    r = s.render
    old = (r.engine, r.filepath, r.resolution_percentage, r.image_settings.file_format)
    try:
        os.makedirs(os.path.dirname(p["out"]), exist_ok=True)
        r.engine = want
        r.filepath = p["out"]
        r.resolution_percentage = p["percent"]
        r.image_settings.file_format = "PNG"
        bpy.ops.render.render(write_still=True)
        result["saved"] = p["out"]
        result["engine"] = want
        result["size"] = [r.resolution_x * p["percent"] // 100, r.resolution_y * p["percent"] // 100]
    finally:
        r.engine, r.filepath, r.resolution_percentage, r.image_settings.file_format = old
`;
}

/** How long each look may take before the client stops waiting. */
export const RENDER_TIMEOUT_MS: Record<RenderLook, number> = {
  quick: 120_000,
  eevee: 300_000,
  cycles: 900_000,
};

/**
 * `blender install`: an add-on or extension from a .zip (or a single .py),
 * installed the way THIS Blender wants it, enabled, and the preferences saved.
 *
 * MEASURED 2026-10-14 (FLIP Fluids runs 11 and 13, the 27B on Blender 5.2):
 * the model reached for `bpy.ops.extensions.install`, `bpy.extensions` and a
 * legacy `addon_install` + `addon_enable(module="flip_fluids_addon")` — none of
 * which exist or work for a 4.2+ extension — and never got the add-on
 * enabled in either run. Blender 4.2+ installs an extension (a zip carrying
 * `blender_manifest.toml`) with `extensions.package_install_files` into the
 * user repository, where it is enabled as `bl_ext.user_default.<id>`; an older
 * add-on (`bl_info`) still goes through `preferences.addon_install`. This
 * picks the right one and says which add-ons are enabled afterwards.
 */
export function installCode(file: string): string {
  return `
import bpy, os, zipfile
path = ${JSON.stringify(file)}
result["file"] = path
if not os.path.isfile(path):
    raise FileNotFoundError("No such file: " + path)
prefs = bpy.context.preferences
before = set(prefs.addons.keys())
names = []
if zipfile.is_zipfile(path):
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
if any(n.endswith("blender_manifest.toml") for n in names):
    r = bpy.ops.extensions.package_install_files(
        filepath=path, repo="user_default", enable_on_install=True, overwrite=True
    )
    result["installed_as"] = "extension (it has a blender_manifest.toml), into the user repository"
else:
    r = bpy.ops.preferences.addon_install(filepath=path, overwrite=True)
    if names:
        tops = sorted({n.split("/")[0] for n in names if n.strip("/")})
        modules = [t[:-3] if t.endswith(".py") else t for t in tops]
    else:
        modules = [os.path.splitext(os.path.basename(path))[0]]
    for m in modules:
        try:
            bpy.ops.preferences.addon_enable(module=m)
        except Exception as e:
            result.setdefault("enable_errors", []).append(m + ": " + str(e)[:200])
    result["installed_as"] = "legacy add-on (bl_info)"
result["operator"] = str(r)
after = set(prefs.addons.keys())
result["enabled_now"] = sorted(after - before)
result["enabled_add_ons"] = sorted(k for k in after if k not in ("bl_pkg",))
try:
    bpy.ops.wm.save_userpref()
    result["preferences_saved"] = True
except Exception as e:
    result["preferences_saved"] = str(e)[:200]
`;
}

/**
 * `blender api <word>`: what the RUNNING Blender knows by that word — its
 * operators (with their arguments and enum values) and the properties on
 * objects and scenes (with their fields). Any add-on, as installed.
 *
 * MEASURED 2026-10-14 (FLIP Fluids runs 13–18, the 27B): with the add-on
 * enabled, the model went looking for its API in source files under a random
 * temp path it then mistyped (an extra 0 in a 60-character folder name), or
 * guessed operators that do not exist (`bpy.ops.fluid.add_domain`). The add-on
 * had registered all of it in this Blender: `Object.flip_fluid.object_type`,
 * `bpy.ops.flip_fluid_operators.*`. Asking Blender is one command.
 */
export function apiCode(term: string): string {
  return `
import bpy
term = ${JSON.stringify(term.toLowerCase())}
def enum_values(p):
    try:
        return "|".join(i.identifier for i in p.enum_items)[:160]
    except Exception:
        return ""
def describe(p):
    s = p.identifier + ":" + p.type
    if p.type == "ENUM":
        s += "[" + enum_values(p) + "]"
    return s
ops = []
for mod_name in dir(bpy.ops):
    if mod_name.startswith("_") or len(ops) >= 40:
        continue
    mod = getattr(bpy.ops, mod_name)
    for op_name in dir(mod):
        full = mod_name + "." + op_name
        if op_name.startswith("_") or term not in full.lower() or len(ops) >= 40:
            continue
        try:
            rna = getattr(mod, op_name).get_rna_type()
            args = [describe(p) for p in rna.properties if p.identifier != "rna_type"][:14]
            ops.append({"call": "bpy.ops." + full + "()", "about": (rna.description or "")[:110], "args": args})
        except Exception as e:
            ops.append({"call": "bpy.ops." + full + "()", "error": str(e)[:80]})
props = []
for owner in (bpy.types.Object, bpy.types.Scene, bpy.types.World, bpy.types.Material, bpy.types.Mesh):
    for p in owner.bl_rna.properties:
        if term in p.identifier.lower():
            e = {"property": owner.__name__ + "." + p.identifier, "type": p.type}
            ft = getattr(p, "fixed_type", None)
            if p.type == "POINTER" and ft is not None:
                e["fields"] = [describe(q) for q in ft.properties if q.identifier != "rna_type"][:30]
            props.append(e)
result["operators"] = ops
result["properties"] = props
if not ops and not props:
    result["note"] = "Nothing in this Blender is named like " + repr(term) + ". Is the add-on enabled? (blender run with bpy.context.preferences.addons.keys())"
`;
}

/**
 * A HINT AT THE MOMENT OF THE MISTAKE. The command list shows `install` and
 * `api` once, at the start; a model that then writes its own installer or
 * guesses an operator is past that by the time it fails. MEASURED 2026-10-14
 * (FLIP Fluids run 20, the 27B): it read the list, wrote ff_install.py against
 * `PreferencesExtensions` (not iterable) three times. A sentence in the failing
 * result is what moves a small model (pi-desktop's moment-of-action finding).
 */
export function runHint(code: string, replyText: string, isError: boolean): string {
  if (!isError) return '';
  const hints: string[] = [];
  if (
    /addon_install|addon_enable|package_install|extensions\.(install|repos)|PreferencesExtensions|bpy\.extensions/.test(
      code + replyText,
    )
  ) {
    hints.push(
      'To install and enable an add-on from a .zip, `blender install <file.zip>` does it in one step.',
    );
  }
  if (
    /could not be found|has no attribute|is not iterable|unrecognized|No module named/.test(
      replyText,
    )
  ) {
    hints.push('`blender api <word>` lists the operators and properties this Blender really has.');
  }
  return hints.length > 0 ? `\n\n[${hints.join(' ')}]` : '';
}

/**
 * CODE RUNS AS IF FROM THE 3D VIEWPORT. The add-on executes code from a timer,
 * where `bpy.context` has no area — so every operator that polls for a
 * viewport fails. MEASURED 2026-10-14 (FLIP Fluids run 21, the 27B): it found
 * `flip_fluid_operators.add_quick_liquid()` with `blender api`, ran it, and got
 * "flip_fluid_add.poll() failed, context is incorrect" — the domain made, the
 * liquid not. The model's code now runs inside `temp_override` for the open
 * window's VIEW_3D area (its own text, compiled as "<string>", so a
 * traceback's line numbers are the model's), and as before when there is none.
 */
export function inViewContext(code: string): string {
  return `
import bpy as _bobble_bpy
_bobble_code = ${JSON.stringify(code)}
_bobble_ctx = None
for _w in _bobble_bpy.context.window_manager.windows:
    for _a in _w.screen.areas:
        if _a.type == "VIEW_3D":
            _r = next((r for r in _a.regions if r.type == "WINDOW"), None)
            _bobble_ctx = dict(window=_w, screen=_w.screen, area=_a, region=_r)
            break
    if _bobble_ctx is not None:
        break
if _bobble_ctx is not None:
    with _bobble_bpy.context.temp_override(**_bobble_ctx):
        exec(compile(_bobble_code, "<string>", "exec"), globals())
else:
    exec(compile(_bobble_code, "<string>", "exec"), globals())
`;
}
