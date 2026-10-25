/**
 * HYPERFRAMES, SEALED — no network but this machine, its own home, every
 * opt-out on. The user (2026-10-25): "ensure absolute zero telemetry at all
 * occurring, everything is headless and it's adapted to CLI".
 *
 * Three layers, each enough on its own for telemetry:
 *  1. Its own switches: HYPERFRAMES_NO_TELEMETRY and DO_NOT_TRACK (it has
 *     PostHog telemetry), no update check, no auto-install, no skills fetch,
 *     no browser opened.
 *  2. Node refuses before it tries: a preload (OFFLINE_PRELOAD) makes every
 *     lookup and connection to anything but localhost fail at once, in the CLI
 *     and in every Node child it spawns (its telemetry sender is one).
 *     MEASURED without it, inside the seal: no telemetry attempt at all, and
 *     one lookup of fonts.googleapis.com (font localisation) — refused.
 *  3. The kernel: every process runs under macOS's sandbox with outbound
 *     network denied except localhost and with DNS denied (SEAL_PROFILE). Chrome
 *     and FFmpeg included. HyperFrames serves the composition to Chrome on
 *     localhost, which is all it needs.
 *
 * Its HOME is the module's own folder, so its config, caches and history stay
 * there and never meet a ~/.hyperframes of the person's. Pure but for
 * {@link runSealed}.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MotionInstall } from './manifest.js';

/** The macOS sandbox profile: outbound network to localhost only, no DNS. */
export const SEAL_PROFILE = [
  '(version 1)',
  '(allow default)',
  '(deny network-outbound)',
  '(allow network-outbound (remote ip "localhost:*"))',
  '(allow network-outbound (remote unix-socket))',
  '(deny network-outbound (remote unix-socket (path-literal "/private/var/run/mDNSResponder")))',
  '',
].join('\n');

/** Loaded into every Node process HyperFrames runs: off-machine is refused up front. */
export const OFFLINE_PRELOAD = `// Bobble's motion renderer runs offline: nothing leaves this machine.
'use strict';
const net = require('net');
const dns = require('dns');
const LOCAL = /^(localhost|127(?:\\.\\d+){3}|::1|\\[::1\\]|0\\.0\\.0\\.0)$/i;
const refuse = (host) => {
  const e = new Error('offline: ' + host + ' is not reachable from the motion renderer');
  e.code = 'ENOTFOUND';
  return e;
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = typeof args[0] === 'object' && args[0] !== null ? args[0] : { port: args[0], host: args[1] };
  const host = String(o.host || 'localhost');
  if (!o.path && !LOCAL.test(host)) {
    const err = refuse(host);
    process.nextTick(() => this.destroy(err));
    return this;
  }
  return connect.apply(this, args);
};
const lookup = dns.lookup;
dns.lookup = function (host, options, callback) {
  const cb = typeof options === 'function' ? options : callback;
  if (!LOCAL.test(String(host))) {
    process.nextTick(() => cb(refuse(host)));
    return {};
  }
  return lookup.apply(this, arguments);
};
if (dns.promises) {
  const plookup = dns.promises.lookup;
  dns.promises.lookup = function (host, ...rest) {
    if (!LOCAL.test(String(host))) return Promise.reject(refuse(host));
    return plookup.call(this, host, ...rest);
  };
}
`;

/** Where the preload lives (written once into the module's home). */
export function preloadPath(install: MotionInstall): string {
  return path.join(install.home, 'bobble-offline.cjs');
}

/** The environment HyperFrames runs with — nothing of the person's passes through. */
export function sealedEnv(install: MotionInstall): Record<string, string> {
  return {
    HOME: install.home,
    XDG_STATE_HOME: path.join(install.home, '.state'),
    TMPDIR: path.join(install.home, 'tmp'),
    PATH: '/usr/bin:/bin',
    LANG: 'en_US.UTF-8',
    HYPERFRAMES_NO_TELEMETRY: '1',
    DO_NOT_TRACK: '1',
    HYPERFRAMES_NO_UPDATE_CHECK: '1',
    HYPERFRAMES_NO_AUTO_INSTALL: '1',
    HYPERFRAMES_NO_OPTIONAL_INSTALL: '1',
    HYPERFRAMES_SKIP_SKILLS: '1',
    HF_NO_BROWSER: '1',
    BROWSER: 'none',
    HYPERFRAMES_BROWSER_PATH: install.chrome,
    HYPERFRAMES_FFMPEG_PATH: install.ffmpeg,
    HYPERFRAMES_FFPROBE_PATH: install.ffprobe,
    HYPERFRAMES_FONT_CACHE_DIR: path.join(install.home, '.cache', 'hyperframes', 'fonts'),
    NODE_OPTIONS: `--require ${preloadPath(install)}`,
  };
}

/** How the node runtime is started: Electron's own Node, or a node binary. */
export interface NodeRuntime {
  readonly bin: string;
  /** Electron's binary acting as Node (ELECTRON_RUN_AS_NODE). */
  readonly electron: boolean;
}

/** The runtime this process can lend: its own (Electron as Node, or node). */
export function currentRuntime(): NodeRuntime {
  return { bin: process.execPath, electron: process.versions.electron !== undefined };
}

/** The sealed command line: sandbox-exec → env → node → the CLI → args. */
export function sealedCommand(
  install: MotionInstall,
  args: readonly string[],
  runtime: NodeRuntime,
): { cmd: string; argv: string[]; env: Record<string, string> } {
  const env = { ...sealedEnv(install), ...(runtime.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) };
  return {
    cmd: '/usr/bin/sandbox-exec',
    argv: ['-p', SEAL_PROFILE, runtime.bin, install.cli, ...args],
    env,
  };
}

export interface SealedRun {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

/** Run the CLI sealed, in `cwd`, and collect what it printed. */
export function runSealed(
  install: MotionInstall,
  args: readonly string[],
  opts: { cwd: string; timeoutMs?: number; signal?: AbortSignal; runtime?: NodeRuntime },
): Promise<SealedRun> {
  const pre = preloadPath(install);
  if (!existsSync(pre)) writeFileSync(pre, OFFLINE_PRELOAD);
  const tmp = path.join(install.home, 'tmp');
  if (!existsSync(tmp)) mkdirSync(tmp, { recursive: true });
  const { cmd, argv, env } = sealedCommand(install, args, opts.runtime ?? currentRuntime());
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { cwd: opts.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    const timer =
      opts.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
          }, opts.timeoutMs);
    const onAbort = (): void => {
      child.kill('SIGTERM');
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.on('close', (code) => {
      if (timer !== undefined) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      resolve({ code, stdout, stderr, timedOut });
    });
    child.on('error', (e) => {
      if (timer !== undefined) clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}\n${e.message}`, timedOut });
    });
  });
}
