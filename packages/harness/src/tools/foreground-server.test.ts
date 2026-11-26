import { describe, expect, it } from 'vitest';
import {
  commandKey,
  descendsFrom,
  type Listener,
  parseCpu,
  parseLsof,
  parsePs,
  type ServerProbe,
  serverStoppedText,
  startedSince,
  toolCallStarted,
  toolCallsInFlight,
  withForegroundServerStop,
} from './foreground-server';

const ROOT = 100;

/** A bash stand-in: runs until its signal aborts (a server) or `ms` passes. */
function fakeBash(opts: { ms?: number; chatter?: number } = {}) {
  return {
    execute: (
      _id: string,
      _params: { command: string },
      signal: AbortSignal,
      onUpdate?: (u: unknown) => void,
    ) =>
      new Promise((resolve, reject) => {
        const talk =
          opts.chatter === undefined
            ? undefined
            : setInterval(() => onUpdate?.({ content: [] }), opts.chatter);
        const done = setTimeout(() => {
          if (talk) clearInterval(talk);
          resolve({ content: [{ type: 'text', text: 'ok' }] });
        }, opts.ms ?? 10_000);
        signal.addEventListener('abort', () => {
          clearTimeout(done);
          if (talk) clearInterval(talk);
          reject(new Error('Serving HTTP on :: port 8080 ...\n\nCommand aborted'));
        });
      }),
  };
}

/** The system as the probe reads it: before the command, and once it runs. */
function probe(listening: readonly Listener[], tree: Record<number, number>): ServerProbe {
  let calls = 0;
  return {
    listeners: async () => [...listening],
    // The first read is the "before" snapshot: only the root is alive.
    parents: async () => {
      calls += 1;
      const now: Record<number, number> = calls === 1 ? { [ROOT]: 1 } : { [ROOT]: 1, ...tree };
      return new Map(Object.entries(now).map(([k, v]) => [Number(k), v] as [number, number]));
    },
  };
}

const fast = { root: ROOT, graceMs: 5, everyMs: 5, quietMs: 15 };

describe('a foreground server is stopped once it is certain', () => {
  it('stops a quiet command whose own process listens, and says what to do instead', async () => {
    const tool = withForegroundServerStop(fakeBash(), {
      ...fast,
      probe: probe([{ pid: 201, port: '8080' }], { 200: ROOT, 201: 200 }),
    });
    const t0 = Date.now();
    const err = await (
      tool.execute(
        '1',
        { command: 'python3 -m http.server 8080' },
        new AbortController().signal,
      ) as Promise<unknown>
    ).catch((e: Error) => e);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(err).toBeInstanceOf(Error);
    const text = (err as Error).message;
    expect(text).toContain('Serving HTTP on :: port 8080');
    expect(text).toContain('listening on port 8080');
    expect(text).toContain('present opens the file itself');
    expect(text).toContain('background: true');
    expect(text).not.toContain('Command aborted');
  });

  it('leaves the same command alone the second time — the way through', async () => {
    const tool = withForegroundServerStop(fakeBash({ ms: 60 }), {
      ...fast,
      probe: probe([{ pid: 201, port: '8080' }], { 200: ROOT, 201: 200 }),
    });
    const signal = new AbortController().signal;
    await (tool.execute('1', { command: 'serve .' }, signal) as Promise<unknown>).catch(() => null);
    await expect(tool.execute('2', { command: 'serve .' }, signal)).resolves.toEqual({
      content: [{ type: 'text', text: 'ok' }],
    });
  });

  it('does not stop a command that keeps printing (a test run with a port open)', async () => {
    const tool = withForegroundServerStop(fakeBash({ ms: 120, chatter: 5 }), {
      ...fast,
      probe: probe([{ pid: 201, port: '3000' }], { 200: ROOT, 201: 200 }),
    });
    await expect(
      tool.execute('1', { command: 'npm test' }, new AbortController().signal),
    ).resolves.toBeDefined();
  });

  it('ignores a port held by a process that was already running, or not its own', async () => {
    // Already alive before the command (a server started earlier in the background).
    const earlier = withForegroundServerStop(fakeBash({ ms: 80 }), {
      ...fast,
      probe: {
        listeners: async () => [{ pid: ROOT, port: '9000' }],
        parents: async () => new Map([[ROOT, 1]]),
      },
    });
    await expect(
      earlier.execute('1', { command: 'sleep 1' }, new AbortController().signal),
    ).resolves.toBeDefined();
    // Somebody else's server, not a descendant of this pi.
    const elsewhere = withForegroundServerStop(fakeBash({ ms: 80 }), {
      ...fast,
      probe: probe([{ pid: 999, port: '5432' }], { 200: ROOT, 999: 1 }),
    });
    await expect(
      elsewhere.execute('1', { command: 'sleep 1' }, new AbortController().signal),
    ).resolves.toBeDefined();
  });

  it('a Stop from the person stays a Stop', async () => {
    const tool = withForegroundServerStop(fakeBash(), {
      ...fast,
      graceMs: 10_000,
      probe: probe([], {}),
    });
    const user = new AbortController();
    const running = tool.execute('1', { command: 'sleep 100' }, user.signal) as Promise<unknown>;
    setTimeout(() => user.abort(), 5);
    await expect(running).rejects.toThrow(/Command aborted/);
  });
});

describe('reading the system', () => {
  it('parses lsof -Fpn and ps', () => {
    expect(parseLsof('p201\nf5\nn*:8080\nf6\nn[::1]:8080\np300\nn127.0.0.1:5173\n')).toEqual([
      { pid: 201, port: '8080' },
      { pid: 300, port: '5173' },
    ]);
    expect(parsePs('  100     1\n  200   100\n')).toEqual(
      new Map([
        [100, 1],
        [200, 100],
      ]),
    );
    const parents = new Map([
      [201, 200],
      [200, 100],
      [100, 1],
    ]);
    expect(descendsFrom(201, 100, parents)).toBe(true);
    expect(descendsFrom(100, 201, parents)).toBe(false);
    expect(serverStoppedText('', '8080')).toMatch(
      /^Stopped: this command went quiet with a port open/,
    );
  });
});

describe('a busy command is working, not serving (2026-11-22, `motion render`)', () => {
  /** The same system, with the command's processes using `step` CPU seconds more at every read. */
  const withCpu = (base: ServerProbe, step: number): ServerProbe => {
    let used = 0;
    return {
      ...base,
      cpu: async () => {
        used += step;
        return new Map([[201, used]]);
      },
    };
  };

  it('leaves a quiet renderer that holds a port but keeps the CPU busy to finish', async () => {
    const tool = withForegroundServerStop(fakeBash({ ms: 150 }), {
      ...fast,
      probe: withCpu(probe([{ pid: 201, port: '50680' }], { 200: ROOT, 201: 200 }), 1.2),
    });
    await expect(
      tool.execute('1', { command: 'motion render motion/survey' }, new AbortController().signal),
    ).resolves.toEqual({ content: [{ type: 'text', text: 'ok' }] });
  });

  it('counts work in processes older than the command (a reused headless browser)', async () => {
    let used = 0;
    let reads = 0;
    const tree = (o: Record<number, number>) =>
      new Map(Object.entries(o).map(([k, v]) => [Number(k), v] as [number, number]));
    const tool = withForegroundServerStop(fakeBash({ ms: 150 }), {
      ...fast,
      probe: {
        listeners: async () => [{ pid: 201, port: '50680' }],
        // The "before" read already has the browser (150); the command adds 200 and 201.
        parents: async () => {
          reads += 1;
          return reads === 1
            ? tree({ [ROOT]: 1, 150: ROOT })
            : tree({ [ROOT]: 1, 150: ROOT, 200: ROOT, 201: 200 });
        },
        // 150 (the browser) was alive before the command: it is the one working.
        cpu: async () => {
          used += 1.2;
          return new Map([
            [150, used],
            [201, 0],
          ]);
        },
      },
    });
    await expect(
      tool.execute('1', { command: 'motion render .' }, new AbortController().signal),
    ).resolves.toEqual({ content: [{ type: 'text', text: 'ok' }] });
  });

  it('is not fooled when a busy helper exits and its time leaves the tree', async () => {
    let reads = 0;
    const base = probe([{ pid: 201, port: '50680' }], { 200: ROOT, 201: 200, 202: 200 });
    const tool = withForegroundServerStop(fakeBash({ ms: 150 }), {
      ...fast,
      probe: {
        ...base,
        // 202 worked hard and then exited; 201 keeps working at 1 s per look.
        cpu: async () => {
          reads += 1;
          return reads === 1
            ? new Map([
                [201, 1],
                [202, 9],
              ])
            : new Map([[201, 1 + reads]]);
        },
      },
    });
    await expect(
      tool.execute('1', { command: 'motion render' }, new AbortController().signal),
    ).resolves.toEqual({ content: [{ type: 'text', text: 'ok' }] });
  });

  it('still stops an idle server once its CPU stays flat', async () => {
    const tool = withForegroundServerStop(fakeBash(), {
      ...fast,
      probe: withCpu(probe([{ pid: 201, port: '8080' }], { 200: ROOT, 201: 200 }), 0),
    });
    const err = await (
      tool.execute(
        '1',
        { command: 'python3 -m http.server' },
        new AbortController().signal,
      ) as Promise<unknown>
    ).catch((e: Error) => e);
    expect((err as Error).message).toContain('listening on port 8080');
  });

  it('reads ps CPU time on macOS and Linux', () => {
    const cpu = parseCpu('  201   0:01.50\n  202 01:02:03\n  203 2-00:00:01\n');
    expect(cpu.get(201)).toBeCloseTo(1.5);
    expect(cpu.get(202)).toBe(3723);
    expect(cpu.get(203)).toBe(172_801);
  });
});

describe("what is not this command's server (2026-11-26, the 9-second ad)", () => {
  it("leaves a command alone while one of Bobble's own tools runs for it", async () => {
    // `motion render` through the CLI bridge: HyperFrames' page server is new and under
    // pi, the shim prints nothing, and the render had not failed yet.
    const tool = withForegroundServerStop(fakeBash({ ms: 80 }), {
      ...fast,
      ownToolBusy: () => true,
      probe: probe([{ pid: 201, port: '57334' }], { 200: ROOT, 201: 200 }),
    });
    await expect(
      tool.execute(
        '1',
        { command: 'motion render --project motion/ad' },
        new AbortController().signal,
      ),
    ).resolves.toBeDefined();
  });

  it('counts the tool calls the bridge runs, and each ends once', () => {
    const at = toolCallsInFlight();
    const end = toolCallStarted();
    expect(toolCallsInFlight()).toBe(at + 1);
    end();
    end();
    expect(toolCallsInFlight()).toBe(at);
  });

  it('ignores a new port under a background job that was already running', async () => {
    // 300 = the render started earlier with background: true (alive before the sleep);
    // 301 = the page server it opened during the sleep.
    let calls = 0;
    const tool = withForegroundServerStop(fakeBash({ ms: 80 }), {
      ...fast,
      probe: {
        listeners: async () => [{ pid: 301, port: '59084' }],
        parents: async () => {
          calls += 1;
          const tree: [number, number][] =
            calls === 1
              ? [
                  [ROOT, 1],
                  [300, ROOT],
                ]
              : [
                  [ROOT, 1],
                  [300, ROOT],
                  [301, 300],
                  [400, ROOT],
                ];
          return new Map(tree);
        },
      },
    });
    await expect(
      tool.execute(
        '1',
        { command: 'sleep 25; cat .logs/motion.log' },
        new AbortController().signal,
      ),
    ).resolves.toBeDefined();
  });

  it('says whose a process is', () => {
    const before = new Map([
      [ROOT, 1],
      [300, ROOT],
    ]);
    const parents = new Map([
      [ROOT, 1],
      [300, ROOT],
      [301, 300],
      [400, ROOT],
      [401, 400],
    ]);
    expect(startedSince(401, ROOT, parents, before)).toBe(true);
    expect(startedSince(301, ROOT, parents, before)).toBe(false);
    expect(startedSince(ROOT, ROOT, parents, before)).toBe(false);
  });

  it('remembers the command, not how much of its output was shown', async () => {
    expect(commandKey('motion render --project motion/ad 2>&1 | tail -20')).toBe(
      'motion render --project motion/ad',
    );
    expect(commandKey('motion render  --project motion/ad 2>&1 | tail -25')).toBe(
      'motion render --project motion/ad',
    );
    expect(commandKey('npm run dev | head -n 5')).toBe('npm run dev');
    expect(commandKey('grep -c x f | tail')).toBe('grep -c x f');
    expect(commandKey('cat a | sort')).toBe('cat a | sort');
    const tool = withForegroundServerStop(fakeBash({ ms: 60 }), {
      ...fast,
      probe: probe([{ pid: 201, port: '8080' }], { 200: ROOT, 201: 200 }),
    });
    const signal = new AbortController().signal;
    await (
      tool.execute('1', { command: 'serve . 2>&1 | tail -20' }, signal) as Promise<unknown>
    ).catch(() => null);
    await expect(
      tool.execute('2', { command: 'serve . 2>&1 | tail -25' }, signal),
    ).resolves.toEqual({
      content: [{ type: 'text', text: 'ok' }],
    });
  });
});
