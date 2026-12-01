#!/usr/bin/env python3
"""
bobble-agent: runs commands in the sandbox VM for Bobble.

Listens on vsock port 7777 — the Mac's helper relays a unix socket into it — and
not on the network: a VPN or Tailscale exit node on the Mac can route the VM's
subnet away, and vsock does not care (TCP 7777 only when the kernel has no
vsock). Every connection starts with one JSON header line carrying the token
cloud-init wrote to /etc/bobble/token, then:

  {"op":"exec","cwd":…,"cmd":…,"roots":[…]}
                                   run `bash -c cmd` as the `bobble` user in its own
                                   process group and its own mount namespace, where
                                   only `roots` (the chat's folders) are there — each
                                   at the path it has on the Mac — streaming frames
  {"op":"mounts","map":{…}}       the slots in use (bobble0… → a folder on the Mac):
                                   each slot's virtio-fs device mounted once at
                                   /mnt/bobble/<slot>
  {"op":"status"}                 cloud-init's state, uptime, memory, and `agent`: the
                                   sha256 of this file, so the Mac can see it is current
  {"op":"update","source":b64}    replace this file and restart in place (the Mac sends
                                   its own copy when the hashes differ: an app update
                                   reaches a VM set up before it)
  {"op":"desktop-status"}         whether the desktop is installed, installing, running
  {"op":"desktop-install"}        install it (a virtual screen, Xfce, Firefox) in the
                                   background, then start it; desktop-status follows it
  {"op":"screenshot"}             the desktop as a PNG (base64) with its size
  {"op":"input","action":…}       click / double / right / move / drag / type / key /
                                   scroll on the desktop (xdotool)

The slots are mounted under /mnt/bobble and hidden from every command (a tmpfs
over it in the command's namespace), so a command sees its own chat's folders and
not another chat's. A command that uses sudo is root in the guest and could mount
the share again: the folders shared at that moment are all ones the person gave.

Frames after an exec header: [type u8][length u32 big-endian][payload].
  from the Mac   0x01 stdin  0x02 stdin closed  0x03 signal (decimal)
                 0x04 a Bobble command's reply line ([id u32][line])  0x05 its end ([id])
  to the Mac     0x11 stdout 0x12 stderr        0x13 exit ("N" or "sig:N")
                 0x14 a Bobble command's request ([id u32][json line])  0x15 it went away ([id])

BOBBLE'S OWN COMMANDS. With the tool interface on bash (the default), every Bobble
tool is a command — `browser`, `media`, `office`, `sandbox` … — a shim on the
Mac's PATH that talks to the harness. Those shims are not here, so an exec header
may carry `cli`: [{"name":…, "words":[…]?}]. The command then finds a shim of the
same name first on its PATH (a per-command folder under /var/lib/bobble-cli); the shim
runs bobble-cli, which sends its argv and cwd up this command's own connection
(0x14) and prints the replies (0x04) as the Mac's dispatcher would. The Mac side
adds the token and calls the harness, so the token never enters the guest.
`words` is the gate of a group whose name is also a Unix command (`file`): only
those words are Bobble's; anything else runs the guest's own command.

The connection IS the command's life: if it drops before the command ends (the
call was stopped, the Mac side was killed), the whole process group is ended —
TERM, then KILL two seconds later. A command that ends normally leaves anything
it started in the background running, as a shell on the Mac would.
"""
import asyncio
import shlex
import hmac
import json
import os
import pwd
import signal
import struct
import base64
import hashlib
import secrets
import shutil
import socket
import subprocess
import sys

PORT = 7777
AGENT_PATH = os.path.abspath(__file__)
# On the disk: /run is mounted noexec (a shim there is "Permission denied"), and
# /run/bobble is root's alone. Cleared at every start.
CLI_ROOT = "/var/lib/bobble-cli"
CLI_CLIENT = "/usr/local/lib/bobble/bobble-cli"
USER = "bobble"
SHARE_ROOT = "/mnt/bobble"
STATE = "/run/bobble/mounts.json"

with open("/etc/bobble/token") as f:
    TOKEN = f.read().strip()

PW = pwd.getpwnam(USER)

# THE DESKTOP — a screen the model can look at and use, inside the VM.
DISPLAY = ":1"
SCREEN = (1280, 800)
DESKTOP_PACKAGES = [
    "xvfb", "xfwm4", "xfce4-panel", "xfdesktop4", "xfce4-session", "xfce4-terminal",
    "thunar", "firefox-esr", "xdotool", "scrot", "x11-utils", "dbus-x11",
    "fonts-dejavu-core", "adwaita-icon-theme",
]
DESKTOP_SCRIPT = "/usr/local/lib/bobble/desktop.sh"
DESKTOP_UNIT = "/etc/systemd/system/bobble-desktop.service"
desktop_job = {"state": "idle", "message": ""}


def share_map():
    try:
        with open(STATE) as f:
            m = json.load(f)
        return m if isinstance(m, dict) else {}
    except (OSError, ValueError):
        return {}


def binds_for(roots):
    """(source in the share, path on the Mac) for each root the share holds."""
    smap = share_map()
    out = []
    for r in roots:
        if not isinstance(r, str) or not r.startswith("/"):
            continue
        r = r.rstrip("/") or "/"
        for name, path in smap.items():
            if r == path or r.startswith(path + "/"):
                src = os.path.join(SHARE_ROOT, name, os.path.relpath(r, path)) if r != path else os.path.join(SHARE_ROOT, name)
                if os.path.isdir(src):
                    out.append((src, r))
                break
    return sorted(set(out), key=lambda b: len(b[1]))


def namespaced(roots):
    """The command line that makes the command's namespace, then becomes it."""
    q = shlex.quote
    lines = ["set -e"]
    for src, dst in binds_for(roots):
        lines += [f"mkdir -p {q(dst)}", f"mount --bind {q(src)} {q(dst)}"]
    lines += [
        f"mount -t tmpfs -o size=64k,mode=755 bobble-hidden {q(SHARE_ROOT)}",
        # The agent keeps itself out of the OOM killer's way; a command is ordinary.
        "echo 0 > /proc/self/oom_score_adj 2>/dev/null || true",
        # A folder that is not here must not pass for one that is: say so.
        'cd "$BOBBLE_CWD" 2>/dev/null || { echo "(sandbox computer: $BOBBLE_CWD is not shared with it; this ran in $HOME instead)" >&2; cd "$HOME"; }',
        f"exec setpriv --reuid={PW.pw_uid} --regid={PW.pw_gid} --init-groups -- "
        '/usr/bin/env -u BOBBLE_CMD -u BOBBLE_CWD /bin/bash -c "$BOBBLE_CMD"',
    ]
    return ["unshare", "--mount", "--propagation", "private", "--", "/bin/sh", "-c", "\n".join(lines)]


def base_env():
    return {
        "HOME": PW.pw_dir,
        "USER": USER,
        "LOGNAME": USER,
        "SHELL": "/bin/bash",
        "PATH": f"{PW.pw_dir}/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "TERM": "dumb",
        "NO_COLOR": "1",
        "DEBIAN_FRONTEND": "noninteractive",
        "PIP_DISABLE_PIP_VERSION_CHECK": "1",
        # A window a command opens shows on the sandbox desktop, when there is one.
        "DISPLAY": DISPLAY,
    }


async def send(writer, kind, payload=b""):
    writer.write(struct.pack(">BI", kind, len(payload)) + payload)
    await writer.drain()


CLI_CLIENT_SOURCE = r'''#!/usr/bin/python3 -I
"""bobble-cli NAME ARGS… — one of Bobble's commands, run on the Mac side.

Written by bobble-agent. The shim of the same name runs this; it sends its argv
and folder up the command's own line (BOBBLE_CLI_SOCK) and prints what comes back
the way the Mac's own dispatcher does: notes as they come, then the answer."""
import json
import os
import socket
import sys


def main():
    name, args = sys.argv[1], sys.argv[2:]
    path = os.environ.get("BOBBLE_CLI_SOCK")
    if not path:
        sys.stderr.write(f"{name}: Bobble's commands are not available in this shell\n")
        return 2
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        s.connect(path)
    except OSError as e:
        sys.stderr.write(f"{name}: tool bridge: {e}\n")
        return 4
    try:
        cwd = os.getcwd()
    except OSError:
        cwd = ""
    s.sendall((json.dumps({"argv": [name, *args], "cwd": cwd}) + "\n").encode())
    for raw in s.makefile("rb"):
        try:
            res = json.loads(raw)
        except ValueError:
            res = {"text": "bridge: bad response", "isError": True}
        if not isinstance(res, dict):
            continue
        if isinstance(res.get("note"), str) and "text" not in res and "isError" not in res:
            sys.stdout.write(res["note"] + "\n")
            sys.stdout.flush()
            continue
        if res.get("text"):
            sys.stdout.write(str(res["text"]) + "\n")
        sys.stdout.flush()
        return 1 if res.get("isError") else 0
    sys.stderr.write(f"{name}: the Mac closed the line before it answered\n")
    return 4


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
'''


def install_cli_client():
    os.makedirs(os.path.dirname(CLI_CLIENT), exist_ok=True)
    tmp = CLI_CLIENT + ".new"
    with open(tmp, "w") as f:
        f.write(CLI_CLIENT_SOURCE)
    os.chmod(tmp, 0o755)
    os.replace(tmp, CLI_CLIENT)
    shutil.rmtree(CLI_ROOT, ignore_errors=True)


def cli_shim(name, words, real):
    """A shim for one of Bobble's commands. A group whose name is also a Unix
    command (`file`) keeps the Unix command for every word that is not the group's."""
    q = shlex.quote
    lines = ["#!/bin/sh", f"# {name} — a Bobble tool, reachable as a command (it runs on the Mac side)."]
    if words is not None and real is not None:
        lines += [
            'case "$1" in',
            "  " + "|".join(q(w) for w in words) + ") ;;",
            f'  *) exec {q(real)} "$@" ;;',
            "esac",
        ]
    lines.append(f'exec /usr/bin/python3 -I {q(CLI_CLIENT)} {q(name)} "$@"')
    return "\n".join(lines) + "\n"


def cli_specs(raw):
    """[(name, words or None)] from an exec header's `cli`, names checked."""
    out = []
    for spec in raw if isinstance(raw, list) else []:
        if not isinstance(spec, dict):
            continue
        name = spec.get("name")
        if not isinstance(name, str) or not name or len(name) > 64:
            continue
        if not all(c.isalnum() or c in "_.-" for c in name) or not name[0].isalnum():
            continue
        words = spec.get("words")
        words = [str(w) for w in words] if isinstance(words, list) and words else None
        out.append((name, words))
    return out


class CliRelay:
    """One command's Bobble commands: shims on its PATH, and the socket they call,
    relayed up the command's own connection (0x14 out, 0x04/0x05 back)."""

    def __init__(self, specs, framed):
        self.framed = framed
        os.makedirs(CLI_ROOT, mode=0o711, exist_ok=True)
        os.chmod(CLI_ROOT, 0o711)
        self.dir = os.path.join(CLI_ROOT, secrets.token_hex(8))
        os.mkdir(self.dir, 0o711)
        os.chmod(self.dir, 0o711)
        plain = base_env()["PATH"]
        for name, words in specs:
            real = shutil.which(name, path=plain) if words is not None else None
            p = os.path.join(self.dir, name)
            with open(p, "w") as f:
                f.write(cli_shim(name, words, real))
            os.chmod(p, 0o755)
        self.sock = os.path.join(self.dir, "sock")
        self.server = None
        self.next = 1
        self.open = {}

    async def start(self):
        self.server = await asyncio.start_unix_server(self.client, path=self.sock)
        os.chown(self.sock, PW.pw_uid, PW.pw_gid)
        os.chmod(self.sock, 0o600)

    async def client(self, r, w):
        i = self.next
        self.next += 1
        done = asyncio.Event()
        self.open[i] = (w, done)
        try:
            line = await r.readline()
            if not line:
                return
            await self.framed(0x14, struct.pack(">I", i) + line.rstrip(b"\n"))
            gone = asyncio.ensure_future(r.read())
            ended = asyncio.ensure_future(done.wait())
            finished, _ = await asyncio.wait({gone, ended}, return_when=asyncio.FIRST_COMPLETED)
            if ended not in finished:
                # The shim went away first (stopped, killed): the Mac ends the call.
                await self.framed(0x15, struct.pack(">I", i))
            for t in (gone, ended):
                t.cancel()
        except (ConnectionResetError, BrokenPipeError):
            pass
        finally:
            self.open.pop(i, None)
            try:
                w.close()
            except Exception:
                pass

    async def reply(self, payload):
        if len(payload) < 4:
            return
        ent = self.open.get(struct.unpack(">I", payload[:4])[0])
        if ent is None:
            return
        try:
            ent[0].write(payload[4:])
            await ent[0].drain()
        except (ConnectionResetError, BrokenPipeError):
            pass

    def end(self, payload):
        if len(payload) < 4:
            return
        ent = self.open.get(struct.unpack(">I", payload[:4])[0])
        if ent is not None:
            ent[1].set()

    async def close(self):
        for _, done in list(self.open.values()):
            done.set()
        if self.server is not None:
            self.server.close()
        shutil.rmtree(self.dir, ignore_errors=True)


async def run_exec(hdr, reader, writer):
    cwd = hdr.get("cwd") or PW.pw_dir
    roots = hdr.get("roots") or [cwd]
    env = {**base_env(), "BOBBLE_CMD": hdr.get("cmd", ""), "BOBBLE_CWD": cwd}
    lock = asyncio.Lock()

    async def framed(kind, payload):
        async with lock:
            await send(writer, kind, payload)

    relay = None
    specs = cli_specs(hdr.get("cli"))
    if specs:
        try:
            relay = CliRelay(specs, framed)
            await relay.start()
            env["PATH"] = f"{relay.dir}:{env['PATH']}"
            env["BOBBLE_CLI_SOCK"] = relay.sock
        except Exception as e:
            say(f"Bobble's commands are not available to this command: {e}")
            if relay is not None:
                await relay.close()
            relay = None
    try:
        await exec_in(env, roots, reader, writer, lock, relay)
    finally:
        if relay is not None:
            await relay.close()


async def exec_in(env, roots, reader, writer, lock, relay):
    proc = await asyncio.create_subprocess_exec(
        *namespaced(roots),
        cwd="/",
        env=env,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        preexec_fn=os.setsid,
    )

    async def pump(stream, kind):
        while True:
            chunk = await stream.read(65536)
            if not chunk:
                return
            async with lock:
                await send(writer, kind, chunk)

    def end_group(sig):
        try:
            os.killpg(proc.pid, sig)
        except ProcessLookupError:
            pass

    async def from_mac():
        """stdin and signals from the Mac; returns when the connection drops."""
        while True:
            head = await reader.readexactly(5)
            kind, length = struct.unpack(">BI", head)
            payload = await reader.readexactly(length) if length else b""
            if kind == 0x01 and proc.stdin is not None:
                try:
                    proc.stdin.write(payload)
                    await proc.stdin.drain()
                except (BrokenPipeError, ConnectionResetError):
                    pass
            elif kind == 0x02 and proc.stdin is not None:
                try:
                    proc.stdin.close()
                except Exception:
                    pass
            elif kind == 0x03:
                try:
                    end_group(int(payload.decode() or signal.SIGTERM))
                except ValueError:
                    end_group(signal.SIGTERM)
            elif kind == 0x04 and relay is not None:
                await relay.reply(payload)
            elif kind == 0x05 and relay is not None:
                relay.end(payload)

    outs = [asyncio.create_task(pump(proc.stdout, 0x11)), asyncio.create_task(pump(proc.stderr, 0x12))]
    listener = asyncio.create_task(from_mac())
    waiter = asyncio.create_task(proc.wait())
    done, _ = await asyncio.wait({waiter, listener}, return_when=asyncio.FIRST_COMPLETED)
    if waiter not in done:
        # The Mac went away mid-command: end everything it started.
        end_group(signal.SIGTERM)
        try:
            await asyncio.wait_for(asyncio.shield(waiter), 2)
        except asyncio.TimeoutError:
            end_group(signal.SIGKILL)
        for t in outs:
            t.cancel()
        return
    # Ended by itself: give the output a moment to drain (a background child may
    # hold the pipes open; it is not waited for), then the exit code.
    await asyncio.wait(outs, timeout=0.2)
    for t in outs:
        t.cancel()
    code = proc.returncode
    text = f"sig:{-code}" if code is not None and code < 0 else str(code)
    async with lock:
        await send(writer, 0x13, text.encode())
    listener.cancel()


def mounted(path):
    with open("/proc/self/mounts") as f:
        return any(line.split()[1] == path for line in f)


def say(text):
    """A line on the VM's console, which the Mac keeps (console.log): the one
    place a failure here can be read from outside."""
    try:
        with open("/dev/hvc0", "w") as f:
            f.write(f"bobble-agent: {text}\n")
    except OSError:
        pass


def mount_slot(tag):
    """Mount one slot's folder at /mnt/bobble/<tag>, once. A slot is a device of its
    own and keeps its folder while the VM runs, so nothing is ever remounted —
    remounting a device whose folder changed left open files stale."""
    path = os.path.join(SHARE_ROOT, tag)
    if mounted(path):
        return True
    os.makedirs(path, exist_ok=True)
    try:
        r = subprocess.run(["mount", "-t", "virtiofs", tag, path], capture_output=True, text=True, timeout=15)
    except subprocess.TimeoutExpired:
        say(f"mounting {tag} timed out")
        return False
    if r.returncode != 0:
        say(f"mounting {tag} failed: {r.stderr.strip()}")
    return r.returncode == 0


def set_mounts(mapping):
    """The slots in use (tag → the folder's path on the Mac): each mounted once."""
    os.makedirs("/run/bobble", exist_ok=True)
    clean = {k: v for k, v in mapping.items() if isinstance(k, str) and k.startswith("bobble") and isinstance(v, str) and v.startswith("/")}
    with open(STATE, "w") as f:
        json.dump(clean, f)
    done, failed = [], []
    for tag, path in clean.items():
        (done if mount_slot(tag) else failed).append(path)
    return {"ok": not failed, "mounted": done, "failed": failed}


_cloud_init = {"state": None}


def cloud_init_state():
    """cloud-init's word for the first boot. `done` never changes, so it is asked
    once: the CLI is a Python start-up of its own, slow under memory pressure."""
    if _cloud_init["state"] == "done":
        return "done"
    try:
        r = subprocess.run(["cloud-init", "status"], capture_output=True, text=True, timeout=20)
    except (subprocess.TimeoutExpired, OSError):
        return _cloud_init["state"] or "unknown"
    line = (r.stdout or "").strip().splitlines()
    state = line[0].split(":", 1)[1].strip() if line and ":" in line[0] else "unknown"
    _cloud_init["state"] = state
    return state


def status():
    state = cloud_init_state()
    with open("/proc/uptime") as f:
        uptime = float(f.read().split()[0])
    mem = {}
    with open("/proc/meminfo") as f:
        for l in f:
            k, v = l.split(":", 1)
            if k in ("MemTotal", "MemAvailable"):
                mem[k] = int(v.split()[0]) // 1024
    return {"ok": True, "cloudInit": state, "uptime": uptime, "memTotalMiB": mem.get("MemTotal"), "memAvailableMiB": mem.get("MemAvailable"), "agent": own_hash()}


def own_hash():
    try:
        with open(AGENT_PATH, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    except OSError:
        return ""


def update_self(source_b64):
    """Write the Mac's copy of this file in place of this one; the caller restarts."""
    data = base64.b64decode(source_b64)
    compile(data, AGENT_PATH, "exec")  # never replace a working agent with a broken one
    tmp = AGENT_PATH + ".new"
    with open(tmp, "wb") as f:
        f.write(data)
    os.chmod(tmp, 0o755)
    os.replace(tmp, AGENT_PATH)


def restart_self():
    say("updated; restarting")
    os.execv(sys.executable, [sys.executable, AGENT_PATH])


def desktop_installed():
    return shutil.which("Xvfb") is not None and shutil.which("xfce4-session") is not None and os.path.exists(DESKTOP_UNIT)


def desktop_running():
    r = subprocess.run(["systemctl", "is-active", "bobble-desktop"], capture_output=True, text=True)
    return r.stdout.strip() == "active"


def desktop_status():
    return {
        "ok": True,
        "installed": desktop_installed(),
        "running": desktop_running(),
        "job": desktop_job["state"],
        "message": desktop_job["message"],
        "width": SCREEN[0],
        "height": SCREEN[1],
    }


def write_desktop_files():
    os.makedirs(os.path.dirname(DESKTOP_SCRIPT), exist_ok=True)
    with open(DESKTOP_SCRIPT, "w") as f:
        f.write(
            "#!/bin/sh\n"
            f"Xvfb {DISPLAY} -screen 0 {SCREEN[0]}x{SCREEN[1]}x24 -nolisten tcp &\n"
            "for i in $(seq 1 50); do [ -e /tmp/.X11-unix/X1 ] && break; sleep 0.1; done\n"
            f"export DISPLAY={DISPLAY}\n"
            "exec dbus-launch --exit-with-session xfce4-session\n"
        )
    os.chmod(DESKTOP_SCRIPT, 0o755)
    with open(DESKTOP_UNIT, "w") as f:
        f.write(
            "[Unit]\nDescription=Bobble sandbox desktop\nAfter=bobble-agent.service\n"
            f"[Service]\nUser={USER}\nEnvironment=HOME={PW.pw_dir}\n"
            f"ExecStart={DESKTOP_SCRIPT}\nRestart=on-failure\nRestartSec=2\n"
            "[Install]\nWantedBy=multi-user.target\n"
        )


async def install_desktop():
    desktop_job.update(state="installing", message="Installing the desktop…")
    env = {**os.environ, "DEBIAN_FRONTEND": "noninteractive"}
    proc = await asyncio.create_subprocess_exec(
        "sh", "-c",
        "dpkg --configure -a; apt-get -o Acquire::Retries=5 update && apt-get -o Acquire::Retries=5 -y -f install && apt-get -o Acquire::Retries=5 install -y --no-install-recommends " + " ".join(DESKTOP_PACKAGES),
        env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
    )
    out, _ = await proc.communicate()
    if proc.returncode != 0:
        desktop_job.update(state="error", message=out.decode(errors="replace")[-400:])
        return
    write_desktop_files()
    subprocess.run(["systemctl", "daemon-reload"], check=False)
    subprocess.run(["systemctl", "enable", "--now", "bobble-desktop"], check=False)
    desktop_job.update(state="done", message="")


def desktop_not_shown():
    """Why there is no picture yet, in the words the canvas shows."""
    if desktop_job["state"] == "installing":
        return "Setting up the sandbox desktop: a few minutes, the first time."
    if desktop_job["state"] == "error":
        return f"The sandbox desktop could not be set up: {desktop_job['message'] or 'no reason given'}"
    if desktop_installed():
        return "Starting the sandbox desktop…"
    return "The sandbox desktop is not set up yet; the model's first look at it sets it up."


def screenshot():
    if not desktop_running():
        return {"ok": False, "message": desktop_not_shown()}
    path = "/run/bobble/shot.png"
    os.makedirs("/run/bobble", exist_ok=True)
    r = subprocess.run(["scrot", "-o", "-z", path], env={"DISPLAY": DISPLAY, "HOME": PW.pw_dir}, capture_output=True, text=True)
    if r.returncode != 0:
        return {"ok": False, "message": r.stderr.strip() or "The screenshot failed."}
    with open(path, "rb") as f:
        data = f.read()
    return {"ok": True, "png": base64.b64encode(data).decode(), "width": SCREEN[0], "height": SCREEN[1], **windows()}


def windows():
    """The windows on the desktop, in words: a model without vision can still see
    what is open and where (a Firefox window's title carries its page's title)."""
    env = {"DISPLAY": DISPLAY, "HOME": PW.pw_dir}

    def x(*args):
        try:
            return subprocess.run(["xdotool", *args], env=env, capture_output=True, text=True, timeout=3).stdout.strip()
        except (subprocess.TimeoutExpired, OSError):
            return ""

    out = []
    for wid in x("search", "--onlyvisible", "--name", ".").split()[:30]:
        name = x("getwindowname", wid)
        geo = dict(l.split("=", 1) for l in x("getwindowgeometry", "--shell", wid).split() if "=" in l)
        try:
            w, h, left, top = (int(geo.get(k, "0")) for k in ("WIDTH", "HEIGHT", "X", "Y"))
        except ValueError:
            continue
        if not name or w < 40 or h < 40:
            continue
        out.append({"title": name[:120], "x": left, "y": top, "w": w, "h": h})
    return {"windows": out, "focused": x("getwindowfocus", "getwindowname")[:120]}


def do_input(hdr):
    if not desktop_running():
        return {"ok": False, "message": "The sandbox desktop is not running."}
    a = hdr.get("action")
    x, y = int(hdr.get("x", 0)), int(hdr.get("y", 0))
    xd = ["xdotool"]
    if a in ("click", "double", "right"):
        button = "3" if a == "right" else "1"
        cmd = xd + ["mousemove", str(x), str(y), "click"] + (["--repeat", "2"] if a == "double" else []) + [button]
    elif a == "move":
        cmd = xd + ["mousemove", str(x), str(y)]
    elif a == "drag":
        x2, y2 = int(hdr.get("x2", x)), int(hdr.get("y2", y))
        cmd = xd + ["mousemove", str(x), str(y), "mousedown", "1", "mousemove", str(x2), str(y2), "mouseup", "1"]
    elif a == "type":
        cmd = xd + ["type", "--delay", "8", "--", str(hdr.get("text", ""))]
    elif a == "key":
        cmd = xd + ["key", "--", str(hdr.get("key", ""))]
    elif a == "scroll":
        n = int(hdr.get("amount", 3))
        button = "5" if n > 0 else "4"
        cmd = xd + ["mousemove", str(x), str(y), "click", "--repeat", str(max(1, abs(n))), button]
    else:
        return {"ok": False, "message": f"unknown action {a!r}"}
    r = subprocess.run(cmd, env={"DISPLAY": DISPLAY, "HOME": PW.pw_dir}, capture_output=True, text=True)
    return {"ok": r.returncode == 0, "message": r.stderr.strip()}


async def reply(writer, obj):
    writer.write((json.dumps(obj) + "\n").encode())
    await writer.drain()


async def handle(reader, writer):
    try:
        line = await asyncio.wait_for(reader.readline(), 10)
        hdr = json.loads(line)
        if not hmac.compare_digest(str(hdr.get("token", "")), TOKEN):
            return
        op = hdr.get("op", "exec")
        if op == "exec":
            await run_exec(hdr, reader, writer)
        elif op == "mounts":
            out = await asyncio.get_running_loop().run_in_executor(None, set_mounts, hdr.get("map", {}))
            writer.write((json.dumps(out) + "\n").encode())
            await writer.drain()
        elif op == "status":
            await reply(writer, await asyncio.get_running_loop().run_in_executor(None, status))
        elif op == "update":
            try:
                update_self(str(hdr.get("source", "")))
            except Exception as e:
                await reply(writer, {"ok": False, "message": str(e)[:300]})
                return
            await reply(writer, {"ok": True})
            asyncio.get_running_loop().call_later(0.3, restart_self)
        elif op == "desktop-status":
            await reply(writer, desktop_status())
        elif op == "desktop-install":
            if desktop_job["state"] != "installing" and not desktop_installed():
                asyncio.get_running_loop().create_task(install_desktop())
            elif desktop_installed() and not desktop_running():
                subprocess.run(["systemctl", "start", "bobble-desktop"], check=False)
            await reply(writer, desktop_status())
        elif op == "screenshot":
            loop = asyncio.get_running_loop()
            await reply(writer, await loop.run_in_executor(None, screenshot))
        elif op == "input":
            loop = asyncio.get_running_loop()
            await reply(writer, await loop.run_in_executor(None, do_input, hdr))
    except (asyncio.IncompleteReadError, ConnectionResetError, asyncio.TimeoutError, json.JSONDecodeError):
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


def vsock_listener():
    s = socket.socket(socket.AF_VSOCK, socket.SOCK_STREAM)
    s.bind((socket.VMADDR_CID_ANY, PORT))
    s.listen(64)
    s.setblocking(False)
    return s


async def main():
    try:
        install_cli_client()
    except OSError as e:
        say(f"bobble-cli not written: {e}")
    # The one process every command and the Mac's view depend on: under memory
    # pressure (a desktop, two Firefoxes in 4 GB) the guest's OOM killer takes
    # something else. Commands reset theirs to 0 (namespaced()).
    try:
        with open("/proc/self/oom_score_adj", "w") as f:
            f.write("-900")
    except OSError:
        pass
    # Listen first: the Mac waits for this, and nothing below may hold it.
    try:
        server = await asyncio.start_server(handle, sock=vsock_listener())
        say(f"listening on vsock {PORT}")
    except (OSError, AttributeError) as e:
        server = await asyncio.start_server(handle, "0.0.0.0", PORT)
        say(f"no vsock ({e}); listening on tcp {PORT}")
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
