/**
 * BLENDER IN ONE CLICK, main's side (packages/mac-connectors blender-bridge.ts
 * holds the bridge and the files; this answers the Connectors page).
 *
 * The listening check sends the bridge's own `ping`: our bridge answers with
 * its name; Blender Lab's add-on (same wire) answers "Unknown request type",
 * which still means something is there to talk to. Short timeouts throughout:
 * a busy Blender (a long render) must not hold the page.
 */
import { execFile } from 'node:child_process';
import net from 'node:net';
import {
  bridgeStatus,
  connectBlender,
  disconnectBlender,
  refreshBlenderBridge,
} from '@bobble/mac-connectors/blender-bridge';
import { createLogger, type IpcHandlers, registerIpcHandlers } from '@bobble/shared';
import type { IpcMain } from 'electron';
import type {
  BlenderBridgeState,
  BlenderConnectResult,
  BlenderInvokeMap,
  BlenderListener,
} from './blender-contract';

const log = createLogger('desktop:blender');
const PORT = 9876;

function running(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('/usr/bin/pgrep', ['-x', 'Blender'], (error) => resolve(error === null));
  });
}

/** Who answers on Blender's port: our bridge, another (Lab's add-on), or no one. */
export function whoListens(port = PORT, timeoutMs = 1500): Promise<BlenderListener> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let buf = '';
    let settled = false;
    const done = (v: BlenderListener): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(v);
    };
    // Connected but silent past the timeout: something holds the port (a busy Blender).
    let connected = false;
    const timer = setTimeout(() => done(connected ? 'lab' : 'none'), timeoutMs);
    socket.on('connect', () => {
      connected = true;
      socket.write(`${JSON.stringify({ type: 'ping' })}\0`);
    });
    socket.on('data', (c) => {
      buf += String(c);
      const end = buf.indexOf('\0');
      if (end < 0) return;
      try {
        const reply = JSON.parse(buf.slice(0, end)) as { result?: { bridge?: string } };
        done(reply.result?.bridge === 'bobble' ? 'bobble' : 'lab');
      } catch {
        done('lab');
      }
    });
    socket.on('error', () => done('none'));
    socket.on('close', () => done(connected ? 'lab' : 'none'));
  });
}

async function state(): Promise<BlenderBridgeState> {
  const s = bridgeStatus();
  const [isRunning, listening] = await Promise.all([running(), whoListens()]);
  return {
    connected: s.connected,
    labInstalled: s.labInstalled,
    hasOpened: s.versions.length > 0,
    running: isRunning,
    listening,
  };
}

async function withState(r: { ok: boolean; message: string }): Promise<BlenderConnectResult> {
  return { ok: r.ok, message: r.message, state: await state() };
}

const handlers: IpcHandlers<BlenderInvokeMap> = {
  'blender:status': () => state(),
  'blender:connect': async () => {
    const r = connectBlender();
    log.info('connect', { ok: r.ok, message: r.message });
    return await withState(r);
  },
  'blender:disconnect': async () => {
    const r = disconnectBlender();
    log.info('disconnect', { ok: r.ok });
    return await withState(r);
  },
};

export function registerBlenderIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
): void {
  registerIpcHandlers<BlenderInvokeMap>(ipcMain, handlers, { allowSender });
  // A Blender upgraded since Connect gets the bridge too (only after a Connect).
  setImmediate(() => {
    try {
      if (refreshBlenderBridge()) log.info('bridge refreshed for a new or updated Blender');
    } catch {
      /* best effort */
    }
  });
}
