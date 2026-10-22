import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { blenderExecute } from './blender.js';
import {
  BRIDGE_FILE,
  BRIDGE_PY,
  blenderConfigRoot,
  bridgeStatus,
  connectBlender,
  disconnectBlender,
  refreshBlenderBridge,
} from './blender-bridge.js';

const homes: string[] = [];
function home(versions: string[], lab: string[] = []): string {
  const h = mkdtempSync(path.join(tmpdir(), 'bridge-home-'));
  homes.push(h);
  for (const v of versions)
    mkdirSync(path.join(blenderConfigRoot(h), v, 'config'), { recursive: true });
  for (const v of lab) {
    const dir = path.join(blenderConfigRoot(h), v, 'extensions', 'lab_blender_org', 'mcp');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'mcp_to_blender_server.py'), '');
  }
  return h;
}
const bridgeAt = (h: string, v: string) =>
  path.join(blenderConfigRoot(h), v, 'scripts', 'startup', BRIDGE_FILE);
afterEach(() => {
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
});

describe('connecting Blender in one click', () => {
  it('puts the bridge into every version that has opened, and says so', () => {
    const h = home(['4.3', '5.2'], ['5.2']);
    expect(bridgeStatus(h)).toMatchObject({ connected: false, labInstalled: true });
    const r = connectBlender(h);
    expect(r.ok).toBe(true);
    expect(readFileSync(bridgeAt(h, '5.2'), 'utf8')).toBe(BRIDGE_PY);
    expect(existsSync(bridgeAt(h, '4.3'))).toBe(true);
    expect(r.status.connected).toBe(true);
    expect(r.status.versions.map((v) => v.version)).toEqual(['5.2', '4.3']);
  });

  it('asks for Blender to be opened once when it never has been', () => {
    const r = connectBlender(home([]));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Open Blender once/);
  });

  it('disconnect removes only its own file', () => {
    const h = home(['5.2'], ['5.2']);
    connectBlender(h);
    disconnectBlender(h);
    expect(existsSync(bridgeAt(h, '5.2'))).toBe(false);
    expect(bridgeStatus(h)).toMatchObject({ connected: false, labInstalled: true });
  });

  it('an upgrade gets the bridge at start-up, but only after a Connect', () => {
    const h = home(['5.2']);
    expect(refreshBlenderBridge(h)).toBe(false); // never connected: left alone
    connectBlender(h);
    mkdirSync(path.join(blenderConfigRoot(h), '5.3', 'config'), { recursive: true });
    expect(bridgeStatus(h).connected).toBe(false);
    expect(refreshBlenderBridge(h)).toBe(true);
    expect(existsSync(bridgeAt(h, '5.3'))).toBe(true);
    // An older copy is rewritten.
    writeFileSync(bridgeAt(h, '5.2'), '# old');
    expect(bridgeStatus(h).versions.find((v) => v.version === '5.2')?.bridge).toBe('old');
    expect(refreshBlenderBridge(h)).toBe(true);
    expect(bridgeStatus(h).connected).toBe(true);
  });
});

/*
 * THE REAL BLENDER, HEADLESS. Its settings, scripts and extensions all point
 * into a throwaway folder (BLENDER_USER_RESOURCES), so the person's own
 * Blender setup is never read or written. The bridge is loaded the way it will
 * be — from scripts/startup, by Blender itself — and, since `-b` runs no
 * timers, pumped by hand.
 */
const BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender';
describe.skipIf(!existsSync(BLENDER))('the bridge inside Blender', () => {
  it('starts from scripts/startup and answers the blender command', async () => {
    const res = mkdtempSync(path.join(tmpdir(), 'bridge-blender-'));
    homes.push(res);
    mkdirSync(path.join(res, 'scripts', 'startup'), { recursive: true });
    writeFileSync(path.join(res, 'scripts', 'startup', BRIDGE_FILE), BRIDGE_PY);
    const port = 19876 + Math.floor(Math.random() * 500);
    const pumpForSeconds = 40;
    const child = spawn(
      BLENDER,
      [
        '-b',
        '--python-expr',
        [
          'import sys, time',
          "m = sys.modules.get('bobble_blender_bridge')",
          "print('BRIDGE', 'loaded' if m else 'missing', m and m._server is not None, flush=True)",
          `end = time.time() + ${pumpForSeconds}`,
          'while m and time.time() < end and not getattr(m, "_done", False):',
          '    time.sleep(m.pump() and 0.02)',
        ].join('\n'),
      ],
      {
        env: { ...process.env, BLENDER_USER_RESOURCES: res, BOBBLE_BLENDER_PORT: String(port) },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let out = '';
    child.stdout.on('data', (c) => {
      out += String(c);
    });
    try {
      const t0 = Date.now();
      while (!out.includes('BRIDGE') && Date.now() - t0 < 30_000)
        await new Promise((r) => setTimeout(r, 100));
      expect(out).toMatch(/BRIDGE loaded True/);

      const scene = await blenderExecute(
        'import bpy\nresult = {"objects": sorted(o.name for o in bpy.data.objects)}\nprint("hi")',
        { port, timeoutMs: 15_000 },
      );
      expect(scene.status).toBe('ok');
      expect(scene.result).toEqual({ objects: ['Camera', 'Cube', 'Light'] });
      expect(scene.stdout).toBe('hi\n');

      const made = await blenderExecute(
        'import bpy\nbpy.ops.mesh.primitive_uv_sphere_add()\nresult = {"active": bpy.context.active_object}',
        { port, timeoutMs: 15_000 },
      );
      expect(made.status).toBe('ok');
      expect(String(made.result?.active)).toMatch(/Sphere/); // a Blender object, as its repr

      const bad = await blenderExecute('raise ValueError("nope")', { port, timeoutMs: 15_000 });
      expect(bad.status).toBe('error');
      expect(bad.message).toMatch(/ValueError: nope/);
    } finally {
      child.kill();
    }
  }, 90_000);
});
