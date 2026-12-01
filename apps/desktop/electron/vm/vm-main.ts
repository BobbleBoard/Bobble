/**
 * THE SANDBOX COMPUTER IN THE APP — paths, the control line, pi's env, the guard.
 *
 * vm-runtime.ts runs the VM; this file plugs it in:
 *
 *   WHERE     ~/Bobble/Sandbox (its disk is the one big file; Manage Storage sees
 *             the folder). The signed `bobble-vm` helper from @bobble/vm, unpacked
 *             from the asar in a packaged app (a mach-o cannot exec from inside it).
 *   CONTROL   a unix socket (~/.bobble/vm.sock). `bobble-vm exec` — pi's shell
 *             when the VM is in use — asks it to `ensure` the VM is up with its
 *             command's folders shared, gets the agent's address and token, and
 *             holds the line open while the command runs (the idle clock).
 *   PI'S ENV  when the VM is set up, switched on, and the folder is not in Full
 *             Access: BOBBLE_VM_SHELL + BOBBLE_VM_CONTROL (packages/harness
 *             vm-shell.ts). Read at spawn; the renderer restarts pi on a change.
 *   GUARD     the VM's own process registers with the memory guard: paused like
 *             any heavy run when memory runs short, stopped if it must.
 */
import { chmodSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createLogger, registerIpcHandlers } from '@bobble/shared';
import { app, type IpcMain } from 'electron';
import { resolveBundledPackageAsset } from '../app-paths';
import { bobbleHome } from '../bobble-paths';
import { guardRun } from '../gen/guardian-main';
import { registerOrphanSignature, registerQuitReaper } from '../lifecycle';
import { registerPiEnvContributor } from '../pi/pi-env';
import {
  activeProjectAlsoFolders,
  activeProjectFullAccess,
  activeProjectPath,
  knownFolders,
  onFoldersChanged,
} from '../project/project-main';
import { sandboxBaseDir } from '../sandbox';
import { readChatWorkspaces } from '../workspace/project-dir';
import type { VmDesktopStatus, VmEventMap, VmInvokeMap } from './vm-contract';
import { allowVmRoot, createVmRuntime, type VmRuntime } from './vm-runtime';

const log = createLogger('desktop:vm');

export function vmDir(): string {
  return path.join(bobbleHome(), 'Sandbox');
}

export function vmHelperPath(): string {
  const resolved = resolveBundledPackageAsset('vm', 'swift/.build/release/bobble-vm');
  if (!app.isPackaged) return resolved;
  return resolved.replace(
    `${path.sep}app.asar${path.sep}`,
    `${path.sep}app.asar.unpacked${path.sep}`,
  );
}

export function vmControlPath(): string {
  return path.join(os.homedir(), '.bobble', 'vm.sock');
}

function ensureDir(d: string): string {
  mkdirSync(d, { recursive: true });
  return d;
}

let runtime: VmRuntime | null = null;
let server: net.Server | null = null;

/** Serve the control line: one `ensure` per connection, held open for the command. */
function startControl(rt: VmRuntime): void {
  const sock = vmControlPath();
  rmSync(sock, { force: true });
  server = net.createServer((conn) => {
    let buf = '';
    let counted = false;
    conn.on('data', (d) => {
      buf += d.toString('utf8');
      const nl = buf.indexOf('\n');
      if (nl === -1 || counted) return;
      const line = buf.slice(0, nl);
      let roots: string[] = [];
      try {
        const o = JSON.parse(line) as { op?: string; roots?: unknown };
        if (o.op !== 'ensure') {
          conn.end(`${JSON.stringify({ ok: false, message: 'unknown request' })}\n`);
          return;
        }
        roots = Array.isArray(o.roots)
          ? o.roots.filter((r): r is string => typeof r === 'string')
          : [];
      } catch {
        conn.end(`${JSON.stringify({ ok: false, message: 'bad request' })}\n`);
        return;
      }
      counted = true;
      rt.beginCall();
      rt.ensure(roots)
        .then((a) => {
          conn.write(`${JSON.stringify({ ok: true, socket: a.socket, token: a.token })}\n`);
        })
        .catch((e) => {
          conn.end(
            `${JSON.stringify({ ok: false, message: `The sandbox computer could not start: ${e instanceof Error ? e.message : String(e)}` })}\n`,
          );
        });
    });
    const done = () => {
      if (counted) {
        counted = false;
        rt.endCall();
      }
    };
    conn.on('close', done);
    conn.on('error', done);
  });
  server.on('error', (e) => log.warn('vm control line failed', { error: String(e) }));
  server.listen(sock, () => {
    try {
      // Only this user's processes may ask.
      chmodSync(sock, 0o600);
    } catch {
      /* the folder is the user's anyway */
    }
  });
}

type Emit = <K extends keyof VmEventMap>(channel: K, payload: VmEventMap[K]) => void;

export function registerVmIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
  emit: Emit,
): VmRuntime {
  const helper = vmHelperPath();
  const rt = createVmRuntime({
    dir: vmDir(),
    helper,
    agentSource: () => readFileSync(resolveBundledPackageAsset('vm', 'guest/agent.py'), 'utf8'),
    shares: () =>
      [activeProjectPath(), ...activeProjectAlsoFolders()].filter((p): p is string => p !== null),
    /* A folder the person gave, a chat's own sandbox folder, or a chat's own
       folder under ~/Bobble (chat-workspaces.json) — where most chats work. */
    allowRoot: (r) => allowVmRoot(r, [...knownFolders(), ...Object.values(readChatWorkspaces())]),
    sandboxBase: ensureDir(sandboxBaseDir()),
    onStatus: (s) => emit('vm:changed', s),
    guard: (e) =>
      guardRun({
        id: 'vm:sandbox',
        label: 'the sandbox computer',
        kind: 'service',
        light: true,
        pid: e.pid,
        cancel: (reason) => e.cancel(reason),
      }),
    log: (msg, data) => log.info(msg, data),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  runtime = rt;
  startControl(rt);

  registerPiEnvContributor(() =>
    rt.inUse() && !activeProjectFullAccess()
      ? { BOBBLE_VM_SHELL: helper, BOBBLE_VM_CONTROL: vmControlPath() }
      : {},
  );
  onFoldersChanged(() => {
    void rt.refreshShares();
  });
  // It shuts down with the app; one left by a crash stops itself when its stdin
  // closes, and the sweep catches it if not.
  registerQuitReaper({ id: 'sandbox-vm', reap: () => disposeVm() });
  registerOrphanSignature({
    id: 'sandbox-vm',
    roots: () => [path.dirname(helper)],
    matches: (command) => command.includes(' run --dir '),
  });

  registerIpcHandlers<VmInvokeMap>(
    ipcMain,
    {
      'vm:status': () => rt.status(),
      'vm:setup-info': () => rt.setupInfo(),
      'vm:install': (req) => rt.install(req.image, req.sizes),
      'vm:cancel-install': () => {
        rt.cancelInstall();
        return { ok: true };
      },
      'vm:start': async () => {
        try {
          await rt.ensure();
          return { ok: true };
        } catch (e) {
          return { ok: false, message: e instanceof Error ? e.message : String(e) };
        }
      },
      'vm:stop': async () => {
        await rt.stop();
        return { ok: true };
      },
      'vm:set-enabled': (req) => rt.setEnabled(req.enabled === true),
      'vm:set-sizes': (req) => rt.setSizes(req),
      'vm:remove': () => rt.remove(),
      'vm:desktop': async (req) =>
        (await rt.agentOp<VmDesktopStatus>(
          req?.install === true ? 'desktop-install' : 'desktop-status',
        )) ?? {
          ok: false,
          message: 'The sandbox computer is asleep.',
        },
      'vm:desktop-shot': async () =>
        (await rt.agentOp<{
          ok: boolean;
          png?: string;
          width?: number;
          height?: number;
          message?: string;
        }>('screenshot', {}, 8000)) ?? { ok: false, message: 'The sandbox computer is asleep.' },
    },
    { allowSender },
  );
  return rt;
}

/** At quit: the VM shuts down with the app. */
export async function disposeVm(): Promise<void> {
  server?.close();
  server = null;
  rmSync(vmControlPath(), { force: true });
  await runtime?.dispose();
}
