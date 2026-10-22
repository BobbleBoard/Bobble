import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BlenderUnreachableError,
  blenderExecute,
  formatReply,
  notListeningMessage,
  renderCode,
} from './blender.js';
import { registerBlenderTools } from './index.js';

/** A stand-in for Blender Lab's add-on: NUL-terminated JSON in, NUL-terminated JSON out. */
function fakeAddon(answer: (req: Record<string, unknown>) => unknown) {
  const seen: Record<string, unknown>[] = [];
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const end = buf.indexOf(0);
      if (end < 0) return;
      const req = JSON.parse(buf.subarray(0, end).toString('utf8')) as Record<string, unknown>;
      seen.push(req);
      sock.write(`${JSON.stringify(answer(req))}\0`);
    });
  });
  return new Promise<{ port: number; seen: typeof seen; close: () => void }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as net.AddressInfo).port;
      resolve({ port, seen, close: () => server.close() });
    });
  });
}

let close: (() => void) | null = null;
afterEach(() => {
  close?.();
  close = null;
});

describe('blenderExecute — the add-on’s own wire', () => {
  it('sends one execute request and reads the NUL-terminated reply', async () => {
    const addon = await fakeAddon(() => ({ status: 'ok', result: { count: 3 }, stdout: 'hi\n' }));
    close = addon.close;
    const reply = await blenderExecute('result["count"] = 3', { port: addon.port });
    expect(addon.seen).toEqual([
      { type: 'execute', code: 'result["count"] = 3', strict_json: false },
    ]);
    expect(reply).toEqual({ status: 'ok', result: { count: 3 }, stdout: 'hi\n' });
  });

  it('says why when nothing listens — not installed, not open, or add-on off', async () => {
    const free = await new Promise<number>((resolve) => {
      const s = net.createServer().listen(0, '127.0.0.1', () => {
        const p = (s.address() as net.AddressInfo).port;
        s.close(() => resolve(p));
      });
    });
    const refused = (env: { installed: boolean; running: boolean; ours?: boolean }) =>
      blenderExecute('x', {
        port: free,
        addonInstalled: () => env.installed,
        bridgeInstalled: () => env.ours ?? false,
        blenderRunning: async () => env.running,
      });
    await expect(refused({ installed: false, running: false })).rejects.toThrow(
      /isn't connected to Bobble yet.*Connect Blender/,
    );
    // Bobble's bridge in place, but Blender was open before Connect: reopen it.
    await expect(refused({ installed: false, ours: true, running: true })).rejects.toThrow(
      /already open when it was connected.*reopen Blender/,
    );
    // A slow running-check (pgrep) must still win over the socket's 'close'.
    await expect(
      blenderExecute('x', {
        port: free,
        addonInstalled: () => true,
        bridgeInstalled: () => false,
        blenderRunning: () => new Promise((r) => setTimeout(() => r(false), 50)),
      }),
    ).rejects.toThrow(/Blender isn't open/);
    await expect(refused({ installed: true, running: false })).rejects.toThrow(
      /Blender isn't open\. Open it with `open -a Blender`/,
    );
    await expect(refused({ installed: true, running: true })).rejects.toBeInstanceOf(
      BlenderUnreachableError,
    );
    expect(
      await notListeningMessage({
        addonInstalled: () => true,
        bridgeInstalled: () => false,
        blenderRunning: async () => true,
      }),
    ).toMatch(/not listening on port 9876.*Connect Blender/s);
  });
});

describe('formatReply', () => {
  it('shows the result, what was printed, or the traceback', () => {
    expect(formatReply({ status: 'ok', result: { a: 1 } }).text).toContain('"a": 1');
    expect(formatReply({ status: 'ok', result: {} }).text).toMatch(/put nothing in `result`/);
    const err = formatReply({ status: 'error', message: 'Traceback…\nNameError: x' });
    expect(err.isError).toBe(true);
    expect(err.text).toContain('NameError: x');
    expect(formatReply({ status: 'ok', result: {}, stdout: 'printed this\n' }).text).toContain(
      'printed:\nprinted this',
    );
  });

  it('render code carries its parameters as data, not as code', () => {
    const code = renderCode('/tmp/a "b".png', 'quick', 50);
    expect(code).toContain('json.loads(');
    expect(code).toContain('BLENDER_WORKBENCH');
  });
});

describe('registerBlenderTools', () => {
  const registrar = () => {
    const names: string[] = [];
    return { names, pi: { registerTool: (t: { name: string }) => names.push(t.name) } as never };
  };

  it('registers nothing where Blender is not installed', () => {
    const r = registrar();
    registerBlenderTools(r.pi, { platform: 'darwin', blenderApp: null });
    expect(r.names).toEqual([]);
  });

  it('registers scene, run and render where it is', () => {
    const r = registrar();
    registerBlenderTools(r.pi, { platform: 'darwin', blenderApp: '/Applications/Blender.app' });
    expect(r.names).toEqual([
      'blender_scene',
      'blender_run',
      'blender_install',
      'blender_api',
      'blender_render',
    ]);
  });
});

describe('blender run starts in the chat folder (FLIP run 11)', () => {
  it('changes Blender to the working folder first, and names a file script', async () => {
    const { blenderPreamble } = await import('./index.js');
    const pre = blenderPreamble('/Users/x/Bobble/get flip "fluids"', '/Users/x/Bobble/ff.py');
    expect(pre).toBe(
      'import os as _bobble_os\n' +
        '_bobble_os.chdir("/Users/x/Bobble/get flip \\"fluids\\"")\n' +
        '__file__ = "/Users/x/Bobble/ff.py"\n',
    );
    expect(blenderPreamble('/w')).toBe('import os as _bobble_os\n_bobble_os.chdir("/w")\n');
  });
});

describe('blender install (FLIP runs 11 and 13)', () => {
  it('installs a 4.2+ extension through the user repository and enables it', async () => {
    const { installCode } = await import('./blender.js');
    const code = installCode('/Users/x/Bobble/flip fluids.zip');
    expect(code).toContain('path = "/Users/x/Bobble/flip fluids.zip"');
    expect(code).toContain('bpy.ops.extensions.package_install_files(');
    expect(code).toContain('repo="user_default", enable_on_install=True');
    // An older add-on still has its own path, enabled by module name.
    expect(code).toContain('bpy.ops.preferences.addon_install(filepath=path, overwrite=True)');
    expect(code).toContain('bpy.ops.preferences.addon_enable(module=m)');
    expect(code).toContain('result["enabled_now"]');
  });
});

describe('a Blender error leads with what went wrong (FLIP run 16)', () => {
  it('puts the exception first and drops the add-on server frames', async () => {
    const { blenderErrorText } = await import('./blender.js');
    const raw = [
      'Traceback (most recent call last):',
      '  File "/x/extensions/lab_blender_org/mcp/mcp_to_blender_server.py", line 230, in _execute_code',
      '    exec(code, namespace)',
      '    ~~~~^^^^^^^^^^^^^^^^^',
      '  File "<string>", line 5, in <module>',
      'FileNotFoundError: No such file: /tmp/flipfluids.py',
    ].join('\n');
    const text = blenderErrorText(raw);
    expect(text.split('\n')[0]).toBe(
      'Blender raised FileNotFoundError: No such file: /tmp/flipfluids.py',
    );
    expect(text).not.toContain('mcp_to_blender_server');
    expect(text).not.toContain('exec(code, namespace)');
    expect(text).toContain('File "<string>", line 5');
    expect(blenderErrorText('something odd')).toBe('Blender raised an error:\nsomething odd');
  });
});

describe('blender api (FLIP runs 13–18)', () => {
  it('asks the running Blender for operators and properties by a word', async () => {
    const { apiCode } = await import('./blender.js');
    const code = apiCode('FLIP');
    expect(code).toContain('term = "flip"');
    expect(code).toContain('get_rna_type()');
    expect(code).toContain('bpy.types.Object, bpy.types.Scene');
    expect(code).toContain('result["operators"] = ops');
  });
});

describe('blender run hints at the moment of the mistake (FLIP run 20)', () => {
  it('points an installer script at blender install, and a missing operator at blender api', async () => {
    const { runHint } = await import('./blender.js');
    expect(
      runHint(
        'for e in bpy.context.preferences.extensions: pass',
        "Blender raised TypeError: 'PreferencesExtensions' object is not iterable",
        true,
      ),
    ).toMatch(/blender install <file\.zip>.*blender api <word>/s);
    expect(
      runHint(
        'bpy.ops.fluid.add_domain()',
        'Calling operator "bpy.ops.fluid.add_domain" error, could not be found',
        true,
      ),
    ).toMatch(/blender api <word>/);
    expect(runHint('bpy.ops.mesh.primitive_cube_add()', 'result: {}', false)).toBe('');
  });
});

describe('blender run executes as if from the 3D viewport (FLIP run 21)', () => {
  it('wraps the code in a VIEW_3D temp_override, falling back to a plain run', async () => {
    const { inViewContext } = await import('./blender.js');
    const wrapped = inViewContext(
      'bpy.ops.flip_fluid_operators.add_quick_liquid()\nresult["ok"] = 1',
    );
    expect(wrapped).toContain(
      '_bobble_code = "bpy.ops.flip_fluid_operators.add_quick_liquid()\\nresult[\\"ok\\"] = 1"',
    );
    expect(wrapped).toContain('temp_override(**_bobble_ctx)');
    expect(wrapped).toContain('exec(compile(_bobble_code, "<string>", "exec"), globals())');
  });
});
