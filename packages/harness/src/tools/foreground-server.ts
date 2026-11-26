/**
 * A SERVER STARTED IN THE FOREGROUND IS SEEN — AND STOPPED — IN SECONDS.
 *
 * MEASURED (4B, the visual suite, "build me an interactive widget"): the model
 * wrote its page, then ran `python3 -m http.server 8080` to look at it. A
 * server never returns, so the call sat until the five-minute clock
 * (withDefaultTimeout) took it back — five of the task's eight minutes, spent
 * waiting on a process whose one line of output said it was ready.
 *
 * NO LIST OF SERVER COMMANDS. The user, of the launcher blocklist this replaced:
 * "the deterministic guard here is again something we need to let go of, how
 * can you make this general and reliable". The evidence here is a fact about
 * the running program, not a guess from its name: a process THIS command
 * started is LISTENING on a TCP port, and the command has gone quiet. That is
 * what a server is — http.server, vite, a Flask app, a binary nobody has
 * heard of — and a test run that opens a port while it prints its progress
 * is not quiet.
 *
 * Then the command is stopped through the tool's own abort (pi kills the
 * process tree) and control comes back with what it printed and why: a
 * server that should keep running is started with `background: true`, and a
 * page needs no server at all — present opens the file. And the way through,
 * as every refusal here has one: the same command run again is left alone.
 */
import { execFile } from 'node:child_process';

/** One listening TCP socket: the process holding it and its port. */
export interface Listener {
  readonly pid: number;
  readonly port: string;
}

/** How the running system is read. Injected in tests. */
export interface ServerProbe {
  /** Every TCP socket in LISTEN that this user can see. */
  listeners(): Promise<Listener[]>;
  /** pid → parent pid, for every process. */
  parents(): Promise<Map<number, number>>;
  /** pid → CPU seconds used so far, for every process (absent: busy is not judged). */
  cpu?(): Promise<Map<number, number>>;
}

const run = (file: string, args: readonly string[]): Promise<string> =>
  new Promise((resolve) => {
    // lsof exits 1 when nothing matches; the output is what counts.
    execFile(file, args, { timeout: 4000 }, (_err, stdout) => resolve(String(stdout ?? '')));
  });

/** `lsof -Fpn` output → listeners. */
export function parseLsof(out: string): Listener[] {
  const found: Listener[] = [];
  let pid = 0;
  for (const line of out.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1)) || 0;
    else if (line.startsWith('n') && pid > 0) {
      const port = /:(\d+)$/.exec(line.slice(1))?.[1];
      if (port !== undefined && !found.some((l) => l.pid === pid && l.port === port)) {
        found.push({ pid, port });
      }
    }
  }
  return found;
}

/** `ps -A -o pid=,ppid=` output → pid → parent. */
export function parsePs(out: string): Map<number, number> {
  const parents = new Map<number, number>();
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined) parents.set(Number(m[1]), Number(m[2]));
  }
  return parents;
}

/** `ps -A -o pid=,time=` output → pid → CPU seconds (`[dd-]hh:mm:ss`, or macOS's `m:ss.ss`). */
export function parseCpu(out: string): Map<number, number> {
  const cpu = new Map<number, number>();
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(?:(\d+)-)?([\d:.]+)\s*$/.exec(line);
    if (m?.[1] === undefined || m[3] === undefined) continue;
    const parts = m[3].split(':').map(Number);
    if (parts.some((n) => Number.isNaN(n))) continue;
    const secs = parts.reduce((acc, n) => acc * 60 + n, 0) + Number(m[2] ?? 0) * 86_400;
    cpu.set(Number(m[1]), secs);
  }
  return cpu;
}

export const systemProbe: ServerProbe = {
  listeners: async () => parseLsof(await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'])),
  parents: async () => parsePs(await run('ps', ['-A', '-o', 'pid=,ppid='])),
  cpu: async () => parseCpu(await run('ps', ['-A', '-o', 'pid=,time='])),
};

/**
 * CPU seconds a command is BUSY with between two looks, to count as working.
 *
 * MEASURED 2026-11-22: `motion render` was stopped twice as a server. HyperFrames
 * serves the page to a headless browser on a local port while it renders, and
 * prints nothing until the MP4 is done: a port and silence, the whole definition.
 * What a renderer has and a server does not is work: its processes burn CPU, a
 * server waiting for a request burns none. A quiet command is left to finish while
 * pi's process tree is still using a sixth of a core (busy elsewhere in the tree
 * only delays a real stop to the clock, the old behaviour).
 */
export const BUSY_CPU_SECONDS = 0.3;

/** Is `pid` `root` or one of its descendants? */
export function descendsFrom(
  pid: number,
  root: number,
  parents: ReadonlyMap<number, number>,
): boolean {
  let p = pid;
  for (let hops = 0; p > 1 && hops < 128; hops += 1) {
    if (p === root) return true;
    p = parents.get(p) ?? 0;
  }
  return false;
}

/**
 * A COMMAND WAITING ON ONE OF BOBBLE'S OWN TOOLS IS WORKING, NOT SERVING.
 *
 * MEASURED 2026-11-26 (the 9-second ad, QFN): `motion render` runs inside pi through
 * the bash CLI bridge, so HyperFrames' page server is a new process under pi, and the
 * shim waiting on it prints nothing. Its page had thrown before its timeline
 * registered; HyperFrames says exactly that after ~15 s of preflight, idle, and the
 * guard stopped it at ~6 s, twice. The model never read the error and spent 90 calls
 * bisecting its page. The bridge counts the tool calls it is running; while one is,
 * nothing is judged a server (the tool has its own timeout).
 */
const IN_FLIGHT = Symbol.for('bobble.harness.toolCliCallsInFlight');
type InFlightHolder = { [IN_FLIGHT]?: number };

/** The bridge began running a tool for a command; call the result when it ends. */
export function toolCallStarted(): () => void {
  const g = globalThis as InFlightHolder;
  g[IN_FLIGHT] = (g[IN_FLIGHT] ?? 0) + 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    g[IN_FLIGHT] = Math.max(0, (g[IN_FLIGHT] ?? 1) - 1);
  };
}

/** How many tool calls the bridge is running now. */
export function toolCallsInFlight(): number {
  return (globalThis as InFlightHolder)[IN_FLIGHT] ?? 0;
}

/**
 * Is `pid` this command's? Under `root`, reached only through processes that were not
 * alive when the command began. MEASURED 2026-11-26: a `sleep 25; cat log` was stopped
 * "as a server" for a port that a render started earlier with `background: true` had
 * just opened. Under pi and new, but its parent, the background job, was older than
 * the sleep.
 */
export function startedSince(
  pid: number,
  root: number,
  parents: ReadonlyMap<number, number>,
  before: ReadonlyMap<number, number>,
): boolean {
  if (pid === root) return false;
  let p = pid;
  for (let hops = 0; p > 1 && hops < 128; hops += 1) {
    if (p === root) return true;
    if (before.has(p)) return false;
    p = parents.get(p) ?? 0;
  }
  return false;
}

/**
 * The command as the way through remembers it: what it runs, not how much of its
 * output is shown. MEASURED 2026-11-26: told "run the same command again", the model
 * ran it with `| tail -25` for `| tail -20` and was stopped a second time.
 */
export function commandKey(command: string): string {
  return command
    .replace(/\s+2>&1(?=\s|$)/g, ' ')
    .replace(/(?:\s*\|\s*(?:tail|head)(?:\s+(?:-n\s*)?-?\d+|\s+-[a-zA-Z]+)*)+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What the model reads when its command was a server. */
export function serverStoppedText(output: string, port: string): string {
  const printed = output.replace(/\n*Command aborted\s*$/, '').trimEnd();
  return [
    ...(printed === '' ? [] : [printed, '']),
    `Stopped: this command went quiet with a port open — a process it started was listening ` +
      `on port ${port}, printing nothing and using no CPU. That is a server waiting for ` +
      'requests: it never returns on its own, so it would have held this turn until the ' +
      'clock ran out. A page needs no server: present opens the file itself. To ' +
      'keep a server running while you work, run it with `background: true`. If this was ' +
      'not a server and should run to the end, run the same command again — it will not ' +
      'be stopped a second time.',
  ].join('\n');
}

export interface ForegroundServerOptions {
  readonly probe?: ServerProbe;
  /** The process whose descendants the command's processes are (this pi). */
  readonly root?: number;
  /** How long a command runs before it is looked at. */
  readonly graceMs?: number;
  /** How often it is looked at after that. */
  readonly everyMs?: number;
  /** How long it must have printed nothing, with a port open, to be a server. */
  readonly quietMs?: number;
  /** Whether one of Bobble's own tools is running for a command (default: the bridge's count). */
  readonly ownToolBusy?: () => boolean;
}

/**
 * Wrap a bash tool so a command that turns out to be a foreground server is
 * stopped as soon as that is certain, instead of when the clock runs out.
 */
export function withForegroundServerStop<T extends { execute: (...a: never[]) => unknown }>(
  base: T,
  opts: ForegroundServerOptions = {},
): T {
  const probe = opts.probe ?? systemProbe;
  const root = opts.root ?? process.pid;
  const graceMs = opts.graceMs ?? 2500;
  const everyMs = opts.everyMs ?? 2000;
  const quietMs = opts.quietMs ?? 6000;
  const ownToolBusy = opts.ownToolBusy ?? (() => toolCallsInFlight() > 0);
  /** Commands stopped once (by commandKey) — the way through is to run them again. */
  const stoppedOnce = new Set<string>();
  return {
    ...base,
    async execute(...args: never[]) {
      const a = args as unknown[];
      const params = a[1] as { command?: unknown } | undefined;
      const command = typeof params?.command === 'string' ? params.command : '';
      if (command === '' || stoppedOnce.has(commandKey(command))) {
        return (base.execute as (...x: never[]) => Promise<unknown>)(...args);
      }
      // Who was alive before: nothing the command starts can be in this set.
      const before = await probe.parents().catch(() => new Map<number, number>());
      const outer = a[2] as AbortSignal | undefined;
      const stop = new AbortController();
      const relay = (): void => stop.abort(outer?.reason);
      if (outer?.aborted === true) stop.abort(outer.reason);
      else outer?.addEventListener('abort', relay, { once: true });
      a[2] = stop.signal;
      let lastOutputAt = Date.now();
      const onUpdate = a[3] as ((u: unknown) => void) | undefined;
      a[3] = (u: unknown): void => {
        lastOutputAt = Date.now();
        onUpdate?.(u);
      };
      let server: Listener | null = null;
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      /**
       * CPU seconds each process in this pi's tree had used at the previous look.
       * The whole tree, not only what the command started, and PER PROCESS:
       * MEASURED 2026-11-22 on a real `motion render` (2–8 CPU-seconds every 2 s),
       * a summed total DROPPED by 5 s whenever one of its helper processes exited,
       * since its time left the sum — and a look landing then read a busy render as
       * idle and stopped it (the third motion run). So the work between two looks is
       * what each live process added, plus all of a process that is new since.
       */
      let lastCpu: Map<number, number> | null = null;
      const treeCpu = async (
        parents: ReadonlyMap<number, number>,
      ): Promise<Map<number, number> | null> => {
        if (probe.cpu === undefined) return null;
        const cpu = await probe.cpu();
        const mine = new Map<number, number>();
        for (const [pid, secs] of cpu) if (descendsFrom(pid, root, parents)) mine.set(pid, secs);
        return mine;
      };
      const workSince = (
        prev: ReadonlyMap<number, number>,
        now: ReadonlyMap<number, number>,
      ): number => {
        let work = 0;
        for (const [pid, secs] of now) work += Math.max(0, secs - (prev.get(pid) ?? 0));
        return work;
      };
      const look = async (): Promise<void> => {
        if (finished) return;
        try {
          if (Date.now() - lastOutputAt >= quietMs && !ownToolBusy()) {
            const [open, parents] = await Promise.all([probe.listeners(), probe.parents()]);
            const mine = open.find((l) => startedSince(l.pid, root, parents, before));
            if (mine !== undefined && !finished) {
              // Busy is working, not waiting: judge again at the next look.
              const now = await treeCpu(parents).catch(() => null);
              const previous = lastCpu;
              lastCpu = now;
              const busy =
                now !== null && (previous === null || workSince(previous, now) >= BUSY_CPU_SECONDS);
              if (!busy && !finished) {
                server = mine;
                stop.abort(new Error('foreground server'));
                return;
              }
            }
          }
        } catch {
          // A probe that fails is a probe that says nothing; the clock still holds.
        }
        if (!finished) timer = setTimeout(() => void look(), everyMs);
      };
      timer = setTimeout(() => void look(), graceMs);
      try {
        return await (base.execute as (...x: never[]) => Promise<unknown>)(...args);
      } catch (e) {
        const found = server as Listener | null;
        if (found === null || outer?.aborted === true) throw e;
        stoppedOnce.add(commandKey(command));
        throw new Error(serverStoppedText(e instanceof Error ? e.message : String(e), found.port));
      } finally {
        finished = true;
        if (timer !== undefined) clearTimeout(timer);
        outer?.removeEventListener('abort', relay);
      }
    },
  } as T;
}
