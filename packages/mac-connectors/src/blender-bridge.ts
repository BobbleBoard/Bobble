/**
 * BLENDER IN ONE CLICK (the user, 2026-10-22: "one click stuffs maybe,
 * connectors and all"; roadmap step 3: "zero instructions for the user, one
 * click, and the target app is connected").
 *
 * The `blender` command (blender.ts) reached Blender only through Blender Lab's
 * MCP add-on, and getting that running was four steps inside Blender: find it
 * under Get Extensions, install it, turn on "Allow Online Access" (its server
 * will not start otherwise, MEASURED 2026-10-09), and press Start.
 *
 * This is Bobble's own bridge instead: one small Python file dropped into each
 * Blender version's `scripts/startup` folder, which Blender imports on every
 * start — nothing to enable, no preferences written, nothing in the person's
 * scene touched. It speaks the same wire as Lab's add-on (one JSON request,
 * `{"type": "execute", "code": …}`, one JSON reply, each ended by a NUL byte),
 * so `blender run | scene | render` work through either, and when Lab's add-on
 * already holds the port the bridge simply stays out of its way. It listens on
 * 127.0.0.1 only: nothing leaves the Mac, which is why it needs no online
 * access. Disconnect deletes the file.
 *
 * Node-only on purpose: main imports this, and main must never import a module
 * that pulls in pi.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import path from 'node:path';

/** The file the bridge lives in, in each version's `scripts/startup`. */
export const BRIDGE_FILE = 'bobble_blender_bridge.py';
/** Bumped whenever the script changes, so Connect rewrites an older copy. */
export const BRIDGE_VERSION = 1;

/**
 * The bridge itself. Written from scratch for Bobble (Lab's add-on is GPL and
 * none of it is copied); only the wire format is shared, so the two are
 * interchangeable to the `blender` command.
 *
 * No threads: a timer on Blender's main thread accepts and reads non-blocking
 * sockets and runs each request there, which is the only place bpy may be
 * touched. `pump()` is that timer's body, callable by hand where no timers run
 * (`blender -b`, the tests).
 */
export const BRIDGE_PY = `# Bobble's bridge into Blender (bridge version ${BRIDGE_VERSION}).
#
# Put here by Bobble's Connectors page (Blender > Connect); Disconnect removes
# it. Blender imports everything in scripts/startup when it starts, so there is
# nothing to enable. It listens on 127.0.0.1 only, for Bobble's \`blender\`
# command: one JSON request {"type": "execute", "code": "..."} ended by a NUL
# byte, one JSON reply ended the same way. The code runs on Blender's main
# thread and fills a \`result\` dict, which is sent back with what it printed.
# If another bridge already listens on the port (Blender Lab's MCP add-on
# speaks the same wire), this one stays quiet.

import contextlib
import io
import json
import os
import socket
import traceback

import bpy

BRIDGE_VERSION = ${BRIDGE_VERSION}
PORT = int(os.environ.get("BOBBLE_BLENDER_PORT", "9876"))

_server = None
_clients = {}


def _start():
    global _server
    if _server is not None:
        return True
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("127.0.0.1", PORT))
    except OSError:
        sock.close()
        return False
    sock.listen(4)
    sock.setblocking(False)
    _server = sock
    return True


def _stop():
    global _server
    for conn in list(_clients):
        _close(conn)
    if _server is not None:
        _server.close()
        _server = None


def _close(conn):
    _clients.pop(conn, None)
    try:
        conn.close()
    except OSError:
        pass


def _execute(code):
    namespace = {"result": {}, "__name__": "__bobble__"}
    out = io.StringIO()
    err = io.StringIO()
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            exec(compile(code, "<bobble>", "exec"), namespace)
    except Exception:
        reply = {"status": "error", "message": traceback.format_exc()}
    else:
        result = namespace.get("result")
        if isinstance(result, dict):
            # Blender objects and other values JSON cannot hold come back as their repr.
            reply = {"status": "ok", "result": json.loads(json.dumps(result, default=repr))}
        else:
            reply = {
                "status": "error",
                "message": "Set \`result\` to a dict, e.g. result = {\\"names\\": names}; got "
                + type(result).__name__ + ".",
            }
    if out.getvalue():
        reply["stdout"] = out.getvalue()
    if err.getvalue():
        reply["stderr"] = err.getvalue()
    return reply


def _answer(raw):
    try:
        request = json.loads(raw.decode("utf-8"))
    except Exception:
        return {"status": "error", "message": "The request was not JSON."}
    kind = request.get("type") if isinstance(request, dict) else None
    if kind == "ping":
        return {
            "status": "ok",
            "result": {
                "bridge": "bobble",
                "version": BRIDGE_VERSION,
                "blender": bpy.app.version_string,
                "file": bpy.data.filepath,
            },
        }
    if kind == "execute" and isinstance(request.get("code"), str):
        return _execute(request["code"])
    return {"status": "error", "message": "Unknown request type"}


def pump():
    """Accept, read and answer whatever is waiting. Returns seconds until the next call."""
    if _server is None:
        return 2.0
    while True:
        try:
            conn, _addr = _server.accept()
        except (BlockingIOError, InterruptedError):
            break
        except OSError:
            break
        conn.setblocking(False)
        _clients[conn] = bytearray()
    for conn, buf in list(_clients.items()):
        try:
            chunk = conn.recv(1 << 16)
        except (BlockingIOError, InterruptedError):
            continue
        except OSError:
            _close(conn)
            continue
        if not chunk:
            _close(conn)
            continue
        buf += chunk
        end = buf.find(b"\\0")
        if end < 0:
            continue
        reply = _answer(bytes(buf[:end]))
        try:
            conn.setblocking(True)
            conn.settimeout(10)
            conn.sendall((json.dumps(reply) + "\\0").encode("utf-8"))
        except OSError:
            pass
        _close(conn)
    return 0.05


def _tick():
    if _server is None and not _start():
        return 5.0  # the port is taken (Lab's add-on, or another Blender): look again later
    return pump()


def register():
    _start()
    if not bpy.app.timers.is_registered(_tick):
        bpy.app.timers.register(_tick, first_interval=0.2, persistent=True)


def unregister():
    if bpy.app.timers.is_registered(_tick):
        bpy.app.timers.unregister(_tick)
    _stop()
`;

/**
 * Where Blender keeps each version's settings and scripts on a Mac. The
 * person's real home, whatever HOME says (Blender reads it there). Probes point
 * BOBBLE_BLENDER_CONFIG_ROOT at a throwaway folder so a test click never
 * writes into the person's own Blender.
 */
export function blenderConfigRoot(home?: string): string {
  if (home === undefined && process.env.BOBBLE_BLENDER_CONFIG_ROOT) {
    return process.env.BOBBLE_BLENDER_CONFIG_ROOT;
  }
  return path.join(home ?? userInfo().homedir, 'Library', 'Application Support', 'Blender');
}

export interface BridgeVersionState {
  /** "5.2" */
  readonly version: string;
  /** Our bridge in this version: absent, an older copy, or current. */
  readonly bridge: 'none' | 'old' | 'current';
  /** Blender Lab's MCP add-on is there too (it speaks the same wire). */
  readonly lab: boolean;
}

export interface BridgeStatus {
  /** Every Blender version that has opened on this Mac (a settings folder). */
  readonly versions: readonly BridgeVersionState[];
  /** Our bridge is current in every version: Connect has nothing left to do. */
  readonly connected: boolean;
  /** Some version already reaches Bobble through Lab's add-on. */
  readonly labInstalled: boolean;
}

/** "5.2", "4.3" — Blender's per-version folders, newest first. */
function versionDirs(root: string): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  return names
    .filter((n) => /^\d+\.\d+$/.test(n))
    .sort((a, b) => {
      const [am, an] = a.split('.').map(Number);
      const [bm, bn] = b.split('.').map(Number);
      return (bm ?? 0) - (am ?? 0) || (bn ?? 0) - (an ?? 0);
    });
}

function labIn(base: string): boolean {
  if (existsSync(path.join(base, 'scripts', 'addons', 'mcp_to_blender_server.py'))) return true;
  try {
    return readdirSync(path.join(base, 'extensions')).some((repo) =>
      existsSync(path.join(base, 'extensions', repo, 'mcp', 'mcp_to_blender_server.py')),
    );
  } catch {
    return false;
  }
}

function bridgeIn(base: string): BridgeVersionState['bridge'] {
  const file = path.join(base, 'scripts', 'startup', BRIDGE_FILE);
  if (!existsSync(file)) return 'none';
  try {
    return readFileSync(file, 'utf8') === BRIDGE_PY ? 'current' : 'old';
  } catch {
    return 'old';
  }
}

export function bridgeStatus(home?: string): BridgeStatus {
  const root = blenderConfigRoot(home);
  const versions = versionDirs(root).map((version) => {
    const base = path.join(root, version);
    return { version, bridge: bridgeIn(base), lab: labIn(base) };
  });
  return {
    versions,
    connected: versions.length > 0 && versions.every((v) => v.bridge === 'current'),
    labInstalled: versions.some((v) => v.lab),
  };
}

export interface ConnectResult {
  readonly ok: boolean;
  /** What happened, as the Connectors page says it. */
  readonly message: string;
  readonly status: BridgeStatus;
}

/**
 * Put the bridge into every Blender version on this Mac (rewriting an older
 * copy). A Blender that has never been opened has no settings folder yet, and
 * a folder made for it would change what Blender does on its first start, so
 * that case asks the person to open Blender once first.
 */
export function connectBlender(home?: string): ConnectResult {
  const root = blenderConfigRoot(home);
  const versions = versionDirs(root);
  if (versions.length === 0) {
    return {
      ok: false,
      message: 'Open Blender once so it sets itself up, then press Connect again.',
      status: bridgeStatus(home),
    };
  }
  try {
    for (const v of versions) {
      const dir = path.join(root, v, 'scripts', 'startup');
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, BRIDGE_FILE), BRIDGE_PY);
    }
  } catch (e) {
    return {
      ok: false,
      message: `Could not write into Blender's scripts folder: ${e instanceof Error ? e.message : String(e)}`,
      status: bridgeStatus(home),
    };
  }
  return { ok: true, message: 'Connected.', status: bridgeStatus(home) };
}

/** Take the bridge out of every version. Lab's add-on, if any, is left alone. */
export function disconnectBlender(home?: string): ConnectResult {
  const root = blenderConfigRoot(home);
  for (const v of versionDirs(root)) {
    rmSync(path.join(root, v, 'scripts', 'startup', BRIDGE_FILE), { force: true });
  }
  return { ok: true, message: 'Disconnected.', status: bridgeStatus(home) };
}

/**
 * A Blender version that appeared after Connect (an upgrade) gets the bridge
 * too, and an older copy is brought up to date — but only where the person
 * connected before. Run at app start; a no-op otherwise.
 */
export function refreshBlenderBridge(home?: string): boolean {
  const status = bridgeStatus(home);
  if (!status.versions.some((v) => v.bridge !== 'none')) return false;
  if (status.connected) return false;
  return connectBlender(home).ok;
}
