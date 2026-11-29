/**
 * A COMMAND THAT DOES NOT COME BACK BECOMES A BACKGROUND TASK, NOT A CASUALTY.
 *
 * The user (2026-11-27): "when commands hang or timeout now, make it into a
 * background command, add a dedicated button and let the model keep going and
 * manage it (stop or give input) however it wants."
 *
 * Before this, every way a command failed to return ended the same way: the
 * clock (withDefaultTimeout) or the server check (foreground-server.ts) killed
 * its process tree, and the model was told to run it again with
 * `background: true`. A five-minute build that needed six lost all five; a
 * server the model wanted was stopped and started a second time; an installer
 * asking "Proceed? [y/N]" got no answer because stdin was /dev/null, and sat
 * there until the clock.
 *
 * Now the bash tool runs through {@link createJobBashOperations}: the same
 * shell and spawn pi uses, with one difference that matters — the process is
 * held by a JOB, not by the tool call. When the call has to give control back
 * (the clock, a server that is certainly serving, a command waiting for input,
 * or the person pressing "Run in background"), the job lets go of the call and
 * keeps the process: its output goes on into a log in the workspace, its stdin
 * stays open, and the model is told the job's number and the four words that
 * manage it (`job output|input|stop|wait`). The call returns; the turn goes on.
 *
 * `background: true` is the same path entered on purpose: the command starts,
 * gets two seconds to fail where the model can see it (a typo, a port in use),
 * and is then a job.
 *
 * ONE REGISTRY PER PROCESS, on a `Symbol.for` global, because pi imports the
 * extension again for every session ([[slot ownership]]) and a job must outlive
 * the import that started it. The jobs are this pi's children: when pi exits,
 * they are stopped with it (an orphaned server is how a port stays taken).
 *
 * Pure of pi at runtime except for the shell config: everything that reads the
 * running system is injected, so the transitions are unit-tested against real
 * child processes and a fake clock-free probe.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import path from 'node:path';
import { toolCallsInFlight } from './foreground-server.js';
import {
  HARNESS_JOBS_STATUS_KEY,
  type HarnessJobsStatus,
  JOB_TOOL_NAMES,
  type JobReason,
  type JobState,
  type JobStatusItem,
  type JobToolName,
} from './job-names.js';
import { hasMemoryWait } from './memory-wait.js';

export {
  HARNESS_JOBS_STATUS_KEY,
  type HarnessJobsStatus,
  JOB_TOOL_NAMES,
  type JobReason,
  type JobState,
  type JobStatusItem,
  type JobToolName,
};

/** How the running system is read for the idle check. Injected in tests. */
export interface JobProbe {
  /** pid → parent pid, for every process. */
  parents(): Promise<Map<number, number>>;
  /** pid → CPU seconds used so far, for every process. */
  cpu(): Promise<Map<number, number>>;
  /** Every TCP socket in LISTEN this user can see. */
  listeners(): Promise<{ pid: number; port: string }[]>;
}

export interface JobTimings {
  /** Quiet this long, with a port open under it and no CPU used → a server. */
  readonly serverQuietMs: number;
  /** Quiet this long after a line with no end (a prompt) → waiting for input. */
  readonly promptQuietMs: number;
  /** Quiet this long, with no CPU used → stuck, given back as a job. */
  readonly idleQuietMs: number;
  /** How often a running foreground command is looked at. */
  readonly lookEveryMs: number;
  /** CPU seconds over the quiet window that still count as idle. */
  readonly idleCpuSeconds: number;
  /** How long `background: true` waits before handing the command back. */
  readonly askedSettleMs: number;
  /** How long `job input` waits for an answer to what it typed. */
  readonly inputEchoMs: number;
  /** After SIGTERM, how long before SIGKILL. */
  readonly stopGraceMs: number;
}

export const DEFAULT_JOB_TIMINGS: JobTimings = {
  serverQuietMs: 6000,
  promptQuietMs: 4000,
  idleQuietMs: 30_000,
  lookEveryMs: 2000,
  idleCpuSeconds: 0.3,
  askedSettleMs: 2000,
  inputEchoMs: 1500,
  stopGraceMs: 3000,
};

/** Bytes of output a job keeps in memory (its log has all of it). */
const BUFFER_BYTES = 256 * 1024;
/** Lines of output the panel shows per job. */
const TAIL_LINES = 24;
/** Finished jobs remembered per session (the oldest are forgotten). */
const KEEP_FINISHED = 20;

/** What the bash call knows that the shell spawn does not. */
interface CallInfo {
  readonly callId: string;
  readonly command: string;
  readonly session?: string;
  /** `background: true`: hand the command back after a short settle. */
  readonly asked?: boolean;
  /** Is one of Bobble's own commands running (no idle judgement then)? */
  readonly own?: boolean;
}

interface Job {
  readonly id: number;
  readonly callId: string;
  readonly command: string;
  readonly cwd: string;
  readonly session?: string;
  readonly startedAt: number;
  readonly child: ChildProcess;
  readonly pid?: number;
  /** Still owned by its tool call. */
  foreground: boolean;
  state: JobState;
  reason?: JobReason;
  backgroundedAt?: number;
  endedAt?: number;
  exitCode?: number | null;
  port?: string;
  /** Output kept in memory: the last {@link BUFFER_BYTES}. */
  buffer: string;
  /** Every byte it has printed. */
  total: number;
  /** `total` at the model's last look (`job output` shows what came after). */
  seen: number;
  lastOutputAt: number;
  /** The last thing printed has no line end — a prompt, most likely. */
  partialLine: boolean;
  /** Absolute log path once backgrounded. */
  logPath?: string;
  logStream?: WriteStream;
  stopping: boolean;
  /** Who stopped it: the model already knows; the person's stop is news to it. */
  stoppedBy?: 'model' | 'person';
  /** Hands a foreground job to the background; set while its call waits. */
  release?: (reason: JobReason, extra?: { port?: string }) => void;
  /** Resolves when the process has exited. */
  exited: Promise<void>;
}

/** The error a released call rejects with; {@link withJobs} turns it into a result. */
export class JobBackgrounded extends Error {
  constructor(readonly jobId: number) {
    super(`backgrounded:${jobId}`);
  }
}

type Listener = () => void;

/** Every job this pi has run, and what is waiting to be said about them. */
export class JobRegistry {
  readonly jobs = new Map<number, Job>();
  private nextId = 1;
  private listeners = new Set<Listener>();
  /** Finished-in-the-background notices not yet told to the model, per session. */
  private notices: { session?: string; text: string }[] = [];
  readonly timings: JobTimings;
  readonly probe: JobProbe | undefined;
  /** Is the CLI bridge running one of Bobble's own tools for a command? */
  readonly ownToolBusy: () => boolean;

  constructor(
    opts: { timings?: Partial<JobTimings>; probe?: JobProbe; ownToolBusy?: () => boolean } = {},
  ) {
    this.timings = { ...DEFAULT_JOB_TIMINGS, ...opts.timings };
    this.probe = opts.probe;
    this.ownToolBusy = opts.ownToolBusy ?? (() => false);
  }

  /** Called on every change worth showing (throttle it on the far side). */
  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * The ONE listener under `key`, replacing the last one set there. pi imports
   * the extension again for every session, and each import publishes with its
   * own context: the newest import's publisher is the only one that may speak.
   */
  setListener(key: string, fn: Listener): void {
    this.keyed.set(key, fn);
  }
  private keyed = new Map<string, Listener>();

  changed(): void {
    for (const fn of [...this.listeners, ...this.keyed.values()]) {
      try {
        fn();
      } catch {
        // A publisher that fails says nothing; the job goes on.
      }
    }
  }

  /** @internal */
  add(job: Omit<Job, 'id'>): Job {
    const full = { ...job, id: this.nextId } as Job;
    this.nextId += 1;
    this.jobs.set(full.id, full);
    this.forgetOld(full.session);
    return full;
  }

  private forgetOld(session: string | undefined): void {
    const finished = [...this.jobs.values()].filter(
      (j) => j.session === session && j.state !== 'running' && !j.foreground,
    );
    for (const j of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) {
      this.jobs.delete(j.id);
    }
  }

  /** The jobs that have left their call, for this session (all sessions: undefined). */
  list(session?: string): Job[] {
    return [...this.jobs.values()].filter(
      (j) => !j.foreground && (session === undefined || j.session === session),
    );
  }

  get(id: number, session?: string): Job | undefined {
    const j = this.jobs.get(id);
    if (j === undefined || j.foreground) return undefined;
    if (session !== undefined && j.session !== undefined && j.session !== session) return undefined;
    return j;
  }

  /** The foreground job a tool call is running, if any. */
  forCall(callId: string): Job | undefined {
    return [...this.jobs.values()].find((j) => j.callId === callId);
  }

  /**
   * The person pressed "Run in background" on a running command. True when it
   * was in the foreground and is now a job.
   */
  backgroundCall(callId: string): boolean {
    const job = this.forCall(callId);
    if (job === undefined || !job.foreground || job.release === undefined) return false;
    job.release('person');
    return true;
  }

  /** A server was found under this call: hand it back rather than stop it. */
  backgroundServer(callId: string, port: string): boolean {
    const job = this.forCall(callId);
    if (job === undefined || !job.foreground || job.release === undefined) return false;
    job.release('server', { port });
    return true;
  }

  /** @internal — a notice for the model's next tool result. */
  notice(session: string | undefined, text: string): void {
    this.notices.push({ session, text });
  }

  /** Every notice for this session, removed as they are read. */
  takeNotices(session?: string): string[] {
    const mine = this.notices.filter((n) => session === undefined || n.session === session);
    this.notices = this.notices.filter((n) => !mine.includes(n));
    return mine.map((n) => n.text);
  }

  /** Stop every running job now (pi is exiting). Synchronous. */
  killAll(): void {
    for (const j of this.jobs.values()) {
      if (j.state === 'running' && j.pid !== undefined) killGroup(j.pid, 'SIGKILL');
    }
  }

  /** The payload the panel reads. */
  status(session?: string): HarnessJobsStatus {
    return {
      jobs: this.list(session)
        .sort((a, b) => b.startedAt - a.startedAt)
        .map((j) => toStatusItem(j)),
    };
  }
}

const REGISTRY = Symbol.for('bobble.harness.bashJobs');
type RegistryHolder = { [REGISTRY]?: JobRegistry };

/** This pi's one registry, created on first use and stopped with the process. */
export function jobRegistry(): JobRegistry {
  const g = globalThis as RegistryHolder;
  if (g[REGISTRY] === undefined) {
    const reg = new JobRegistry({
      probe: systemJobProbe,
      ownToolBusy: () => toolCallsInFlight() > 0,
    });
    g[REGISTRY] = reg;
    process.once('exit', () => reg.killAll());
  }
  return g[REGISTRY];
}

function killGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // Already gone.
    }
  }
}

/** The last `n` lines of `text`, without a trailing blank. */
export function lastLines(text: string, n: number): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  return lines.slice(-n).join('\n');
}

/** A short, safe log name from the command's first real word. */
export function logNameFor(command: string, id: number): string {
  const word =
    /^\s*(?:\S+=\S+\s+)*(?:cd\s+\S+\s*&&\s*)?([\w.-]+)/.exec(command)?.[1]?.replace(/^.*\//, '') ??
    'job';
  return `.logs/${word.slice(0, 24) || 'job'}-${id}.log`;
}

function toStatusItem(j: Job): JobStatusItem {
  return {
    id: j.id,
    callId: j.callId,
    command: j.command,
    state: j.state,
    ...(j.reason !== undefined ? { reason: j.reason } : {}),
    startedAt: j.startedAt,
    ...(j.backgroundedAt !== undefined ? { backgroundedAt: j.backgroundedAt } : {}),
    ...(j.endedAt !== undefined ? { endedAt: j.endedAt } : {}),
    ...(j.exitCode !== undefined ? { exitCode: j.exitCode } : {}),
    ...(j.pid !== undefined ? { pid: j.pid } : {}),
    ...(j.logPath !== undefined ? { log: path.relative(j.cwd, j.logPath) } : {}),
    cwd: j.cwd,
    tail: lastLines(j.buffer, TAIL_LINES).slice(-3000),
    ...(j.port !== undefined ? { port: j.port } : {}),
    ...(j.state === 'running' && j.partialLine && looksLikePrompt(j.buffer)
      ? { waiting: true }
      : {}),
    ...(j.session !== undefined ? { session: j.session } : {}),
  };
}

/**
 * Does the output end the way a question does? The last line has no line end
 * and closes on what prompts close on: `?`, `:`, `>`, `]`, `)`, `$` or `#`,
 * with or without a space. Not a list of programs — the shape of a prompt.
 */
export function looksLikePrompt(buffer: string): boolean {
  if (buffer === '' || /\n$/.test(buffer)) return false;
  const last = buffer.slice(buffer.lastIndexOf('\n') + 1);
  return /[?:>\])$#]\s*$/.test(last) && last.trim().length > 0;
}

const run = (file: string, args: readonly string[]): Promise<string> =>
  new Promise((resolve) => {
    // lsof exits 1 when nothing matches; the output is what counts.
    execFile(file, args, { timeout: 4000 }, (_e, out) => resolve(String(out ?? '')));
  });

/** `lsof -Fpn` → listening sockets: pid and port. */
export function parseListeners(out: string): { pid: number; port: string }[] {
  const found: { pid: number; port: string }[] = [];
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

/** `ps -A -o pid=,ppid=` → pid → parent. */
function parsePs(out: string): Map<number, number> {
  const parents = new Map<number, number>();
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined) parents.set(Number(m[1]), Number(m[2]));
  }
  return parents;
}

/** `ps -A -o pid=,time=` → pid → CPU seconds. */
function parseCpu(out: string): Map<number, number> {
  const cpu = new Map<number, number>();
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(?:(\d+)-)?([\d:.]+)\s*$/.exec(line);
    if (m?.[1] === undefined || m[3] === undefined) continue;
    const parts = m[3].split(':').map(Number);
    if (parts.some((n) => Number.isNaN(n))) continue;
    cpu.set(Number(m[1]), parts.reduce((acc, n) => acc * 60 + n, 0) + Number(m[2] ?? 0) * 86_400);
  }
  return cpu;
}

export const systemJobProbe: JobProbe = {
  parents: async () => parsePs(await run('ps', ['-A', '-o', 'pid=,ppid='])),
  cpu: async () => parseCpu(await run('ps', ['-A', '-o', 'pid=,time='])),
  listeners: async () =>
    parseListeners(await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'])),
};

/** CPU seconds used so far by `root` and everything under it. */
export function treeCpu(
  root: number,
  parents: ReadonlyMap<number, number>,
  cpu: ReadonlyMap<number, number>,
): Map<number, number> {
  const mine = new Map<number, number>();
  for (const [pid, secs] of cpu) {
    let p = pid;
    for (let hops = 0; p > 1 && hops < 128; hops += 1) {
      if (p === root) {
        mine.set(pid, secs);
        break;
      }
      p = parents.get(p) ?? 0;
    }
  }
  return mine;
}

/** Is `pid` `root` or under it? */
function treeHas(root: number, pid: number, parents: ReadonlyMap<number, number>): boolean {
  let p = pid;
  for (let hops = 0; p > 1 && hops < 128; hops += 1) {
    if (p === root) return true;
    p = parents.get(p) ?? 0;
  }
  return false;
}

/** What each live process added since `prev`, plus all of a new one. */
function workSince(prev: ReadonlyMap<number, number>, now: ReadonlyMap<number, number>): number {
  let work = 0;
  for (const [pid, secs] of now) work += Math.max(0, secs - (prev.get(pid) ?? 0));
  return work;
}

const CALL = new AsyncLocalStorage<CallInfo>();

/** A shell config: the binary and the args before the command (`-c`). */
export interface ShellConfig {
  readonly shell: string;
  readonly args: readonly string[];
}

/**
 * pi's `BashOperations`, with the process held by a job. Same shell, same
 * detached process group, same env; stdin is a pipe so a question can be
 * answered; and a call that must give control back releases the job instead of
 * killing it.
 */
export function createJobBashOperations(
  registry: JobRegistry,
  shellConfig: () => ShellConfig,
): {
  exec: (
    command: string,
    cwd: string,
    opts: {
      onData: (data: Buffer) => void;
      signal?: AbortSignal;
      timeout?: number;
      env?: NodeJS.ProcessEnv;
    },
  ) => Promise<{ exitCode: number | null }>;
} {
  return {
    exec: (command, cwd, { onData, signal, timeout, env }) =>
      new Promise((resolve, reject) => {
        const info = CALL.getStore();
        const { shell, args } = shellConfig();
        let child: ChildProcess;
        try {
          child = spawn(shell, [...args, command], {
            cwd,
            detached: true,
            env: env ?? process.env,
            stdio: ['pipe', 'pipe', 'pipe'],
          });
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
          return;
        }
        // A command that never reads stdin must not take the pi down with EPIPE.
        child.stdin?.on('error', () => undefined);
        let markExited: () => void = () => undefined;
        const exited = new Promise<void>((r) => {
          markExited = r;
        });
        const job = registry.add({
          callId: info?.callId ?? `call-${Date.now().toString(36)}`,
          command: info?.command ?? command,
          cwd,
          ...(info?.session !== undefined ? { session: info.session } : {}),
          startedAt: Date.now(),
          child,
          ...(child.pid !== undefined ? { pid: child.pid } : {}),
          foreground: true,
          state: 'running',
          buffer: '',
          total: 0,
          seen: 0,
          lastOutputAt: Date.now(),
          partialLine: false,
          stopping: false,
          exited,
        });
        const t = registry.timings;
        let settled = false;
        let clock: ReturnType<typeof setTimeout> | undefined;
        let looker: ReturnType<typeof setTimeout> | undefined;
        let asked: ReturnType<typeof setTimeout> | undefined;
        const clearTimers = (): void => {
          if (clock !== undefined) clearTimeout(clock);
          if (looker !== undefined) clearTimeout(looker);
          if (asked !== undefined) clearTimeout(asked);
          signal?.removeEventListener('abort', onAbort);
        };

        const onChunk = (data: Buffer): void => {
          const text = data.toString('utf8');
          job.buffer = (job.buffer + text).slice(-BUFFER_BYTES);
          job.total += data.length;
          job.lastOutputAt = Date.now();
          job.partialLine = !/\n$/.test(text);
          if (job.logStream !== undefined) job.logStream.write(data);
          if (job.foreground) onData(data);
          else registry.changed();
          /*
           * HELD FOR MEMORY: HANDED BACK NOW. One of Bobble's own commands said
           * its job is waiting for memory (memory-wait.ts). It will start by
           * itself, maybe minutes later, and the model was sitting in the call
           * with nothing to read; now it gets the reason and the job, and
           * carries on. Only Bobble's own commands print that line.
           */
          if (
            job.foreground &&
            (info?.own === true || registry.ownToolBusy()) &&
            hasMemoryWait(text)
          ) {
            job.release?.('waiting');
          }
        };
        child.stdout?.on('data', onChunk);
        child.stderr?.on('data', onChunk);

        job.release = (reason, extra) => {
          if (settled || !job.foreground) return;
          settled = true;
          clearTimers();
          job.foreground = false;
          job.reason = reason;
          job.backgroundedAt = Date.now();
          if (extra?.port !== undefined) job.port = extra.port;
          // Everything it printed so far goes into the log, then it streams on.
          const logPath = path.join(cwd, logNameFor(job.command, job.id));
          try {
            mkdirSync(path.dirname(logPath), { recursive: true });
            const stream = createWriteStream(logPath, { flags: 'a' });
            stream.on('error', () => undefined);
            stream.write(job.buffer);
            job.logPath = logPath;
            job.logStream = stream;
          } catch {
            // No log is not a reason to lose the job; its buffer still holds the tail.
          }
          job.release = undefined;
          registry.changed();
          reject(new JobBackgrounded(job.id));
        };

        const onAbort = (): void => {
          // The person stopped the TURN while this was still its command: stop it.
          if (job.foreground && job.pid !== undefined) killGroup(job.pid, 'SIGKILL');
        };
        if (signal?.aborted === true) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });

        // The clock gives control back; the command keeps running.
        if (timeout !== undefined && timeout > 0) {
          clock = setTimeout(() => job.release?.('clock'), timeout * 1000);
        }
        if (info?.asked === true) {
          asked = setTimeout(() => job.release?.('asked'), t.askedSettleMs);
        }

        // Quiet and not working: a prompt, or stuck.
        let lastCpu: Map<number, number> | null = null;
        let lastCpuAt = 0;
        const look = async (): Promise<void> => {
          if (!job.foreground || settled) return;
          const quiet = Date.now() - job.lastOutputAt;
          const promptLike = job.partialLine && looksLikePrompt(job.buffer);
          // One of Bobble's own commands is working, not waiting (it has its own clock).
          const own = info?.own === true || registry.ownToolBusy();
          if (!own && registry.probe !== undefined && job.pid !== undefined) {
            try {
              const [parents, cpu] = await Promise.all([
                registry.probe.parents(),
                registry.probe.cpu(),
              ]);
              const now = treeCpu(job.pid, parents, cpu);
              const prev = lastCpu;
              const prevAt = lastCpuAt;
              lastCpu = now;
              lastCpuAt = Date.now();
              const idleCpu = prev !== null && workSince(prev, now) < t.idleCpuSeconds;
              // The CPU window must span the quiet one it is judging.
              const spans = prev !== null && Date.now() - prevAt >= Math.min(quiet, t.lookEveryMs);
              if (job.foreground && !settled && idleCpu && spans) {
                if (quiet >= t.serverQuietMs) {
                  const open = await registry.probe.listeners();
                  const mine = open.find((l) => treeHas(job.pid as number, l.pid, parents));
                  if (mine !== undefined && job.foreground && !settled) {
                    job.release?.('server', { port: mine.port });
                    return;
                  }
                }
                if (promptLike && quiet >= t.promptQuietMs) {
                  job.release?.('prompt');
                  return;
                }
                if (quiet >= t.idleQuietMs) {
                  job.release?.('idle');
                  return;
                }
              }
            } catch {
              // A probe that fails says nothing; the clock still holds.
            }
          }
          if (job.foreground && !settled) looker = setTimeout(() => void look(), t.lookEveryMs);
        };
        looker = setTimeout(() => void look(), t.lookEveryMs);

        // Exit: the call's result when it still owns the job, a notice when not.
        let finished = false;
        const finish = (code: number | null): void => {
          if (finished) return;
          finished = true;
          job.exitCode = code;
          job.endedAt = Date.now();
          job.state = job.stopping ? 'stopped' : code === 0 ? 'done' : 'error';
          job.release = undefined;
          markExited();
          if (job.logStream !== undefined) job.logStream.end();
          if (!settled) {
            settled = true;
            clearTimers();
            job.foreground = false;
            // A command that finished in its call is not a background task.
            registry.jobs.delete(job.id);
            if (signal?.aborted === true) reject(new Error('aborted'));
            else resolve({ exitCode: code });
            return;
          }
          // The model stopped it itself and was told so; anything else is news.
          if (job.stoppedBy !== 'model') {
            registry.notice(
              job.session,
              finishedNotice(toStatusItem(job), job.stoppedBy === 'person'),
            );
          }
          registry.changed();
        };
        let exitTimer: ReturnType<typeof setTimeout> | undefined;
        child.once('error', (e) => {
          if (!settled) {
            settled = true;
            clearTimers();
            registry.jobs.delete(job.id);
            reject(e);
          }
        });
        child.once('exit', (code) => {
          // A `&` job can hold the pipe open after the shell is gone; do not wait on it.
          exitTimer = setTimeout(() => finish(code), 100);
        });
        child.once('close', (code) => {
          if (exitTimer !== undefined) clearTimeout(exitTimer);
          finish(code);
        });
      }),
  };
}

/** How long, in words: "12s", "4m 05s", "1h 02m". */
export function durationWords(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

const REASON_WORDS: Record<JobReason, (j: JobStatusItem) => string> = {
  clock: () => 'It had not finished when its time was up,',
  server: (j) =>
    `It is a server: a process it started is listening${j.port !== undefined ? ` on port ${j.port}` : ''} and it went quiet,`,
  prompt: () => 'It printed a question and is waiting for an answer,',
  idle: () =>
    `It printed nothing and used no CPU for ${durationWords(DEFAULT_JOB_TIMINGS.idleQuietMs)} — it may be waiting for input, or stuck —`,
  person: () => 'The person moved it to the background,',
  asked: () => 'It is running in the background as you asked,',
  waiting: () => 'It is waiting for memory and starts by itself when there is room,',
};

/** How the model is told to run a job action, in the mode it works in. */
export function jobWord(
  action: 'list' | 'output' | 'input' | 'stop' | 'wait',
  id: number,
  cli: boolean,
  text?: string,
): string {
  if (cli)
    return `\`job ${action}${action === 'list' ? '' : ` ${id}`}${text !== undefined ? ` ${JSON.stringify(text)}` : ''}\``;
  const args =
    action === 'list'
      ? ''
      : `id: ${id}${text !== undefined ? `, text: ${JSON.stringify(text)}` : ''}`;
  return `job_${action}(${args})`;
}

/** What the model reads when its command became job `j`. */
export function backgroundedText(j: JobStatusItem, cli: boolean): string {
  const printed = j.tail === '' ? '' : `${j.tail}\n\n`;
  const why = REASON_WORDS[j.reason ?? 'clock'](j);
  const waiting = j.reason === 'prompt' || j.reason === 'idle';
  return (
    `${printed}${why} so it is now background job ${j.id}, still running` +
    `${j.log !== undefined ? ` (all of its output goes to ${j.log})` : ''}. ` +
    'Carry on with your work; it will not hold you up. ' +
    `${waiting ? `Answer it: ${jobWord('input', j.id, cli, 'y')}. ` : ''}` +
    `New output: ${jobWord('output', j.id, cli)}. ` +
    `${waiting ? '' : `Type into it: ${jobWord('input', j.id, cli, 'text')}. `}` +
    `Stop it: ${jobWord('stop', j.id, cli)}. Wait for it to finish: ${jobWord('wait', j.id, cli)}.` +
    (j.reason === 'clock' || j.reason === 'idle' || j.reason === 'waiting'
      ? ' It has not finished, so what it makes may not be there yet.'
      : '')
  );
}

/** One line for the model when a background job ends. */
export function finishedNotice(j: JobStatusItem, byPerson = false): string {
  const last = lastLines(j.tail, 1).slice(0, 160);
  const how = byPerson ? 'was stopped by the person' : endedWords(j);
  return `Background job ${j.id} (\`${shortCommand(j.command)}\`) ${how}${last === '' ? '' : `; its last line: ${last}`}.`;
}

/** "finished", "was stopped", "failed (exit 1)". */
function endedWords(j: Pick<JobStatusItem, 'state' | 'exitCode'>): string {
  return j.state === 'done'
    ? 'finished'
    : j.state === 'stopped'
      ? 'was stopped'
      : `failed (exit ${j.exitCode ?? 'by a signal'})`;
}

/** The command, short enough for one line. */
export function shortCommand(command: string, max = 60): string {
  const one = command.replace(/\s+/g, ' ').trim();
  return one.length <= max ? one : `${one.slice(0, max - 1)}…`;
}

/** The `background` parameter bash offers. */
const BACKGROUND_PARAM = {
  type: 'boolean',
  /* WORD FOR WORD the old `withBackgroundOption` text: the bash schema rides every
     request, so a change here is a re-prefill of every chat (canonical-prompt
     snapshot). It is still true: the call returns (after two seconds, so a
     command that fails at once is seen), and the log's path is in the result. */
  description:
    'Run this in the background and return immediately. Use it for anything that ' +
    'does not finish on its own — a server, a watcher, a GUI. Output goes to a log ' +
    'file whose path comes back in the result.',
} as const;

function sessionOf(ctx: unknown): string | undefined {
  try {
    return (
      ctx as { sessionManager?: { getSessionId?: () => string } } | undefined
    )?.sessionManager?.getSessionId?.();
  } catch {
    return undefined;
  }
}

/**
 * Run the bash tool's calls inside the job context, offer `background`, and
 * turn a released call into an ordinary result: what it printed, and how to
 * manage the job. Replaces `withBackgroundOption`, whose `nohup … &` lost the
 * process the moment it started.
 */
export function withJobs<T extends { parameters?: unknown; execute: (...a: never[]) => unknown }>(
  base: T,
  registry: JobRegistry,
  opts: {
    cli: () => boolean;
    /** Commands that are Bobble's own (no idle judgement for them). */
    own?: (command: string) => boolean;
  },
): T {
  const params = base.parameters as { properties?: Record<string, unknown> } | undefined;
  const parameters =
    params?.properties === undefined
      ? base.parameters
      : { ...params, properties: { ...params.properties, background: BACKGROUND_PARAM } };
  return {
    ...base,
    parameters,
    async execute(...args: never[]) {
      const a = args as unknown[];
      const callId = typeof a[0] === 'string' ? a[0] : '';
      const p = (a[1] ?? {}) as Record<string, unknown>;
      const command = typeof p.command === 'string' ? p.command : '';
      const session = sessionOf(a[4]);
      const asked = p.background === true;
      if ('background' in p) {
        const { background: _drop, ...rest } = p;
        a[1] = rest;
      }
      const info: CallInfo = {
        callId,
        command,
        ...(session !== undefined ? { session } : {}),
        ...(asked ? { asked: true } : {}),
        ...(opts.own?.(command) === true ? { own: true } : {}),
      };
      try {
        return await CALL.run(info, () =>
          (base.execute as (...x: never[]) => Promise<unknown>)(...args),
        );
      } catch (e) {
        if (!(e instanceof JobBackgrounded)) throw e;
        const job = registry.jobs.get(e.jobId);
        if (job === undefined) throw e;
        job.seen = job.total;
        return {
          content: [{ type: 'text', text: backgroundedText(toStatusItem(job), opts.cli()) }],
          details: { backgroundJob: job.id },
        };
      }
    },
  } as T;
}

// ── the job tools ───────────────────────────────────────────────────────────

/** What came out since the model last looked, at most `max` characters. */
function unread(job: Job, max = 6000): string {
  const fresh = job.total - job.seen;
  job.seen = job.total;
  if (fresh <= 0) return '';
  const text = job.buffer.slice(-Math.min(fresh, job.buffer.length));
  return text.length > max ? `…${text.slice(-max)}` : text;
}

/** "job 3 is running (2m 05s)." / "job 3 finished after 12s." */
export function stateLine(j: JobStatusItem): string {
  if (j.state === 'running') {
    return `Job ${j.id} is running (${durationWords(Date.now() - j.startedAt)})${j.waiting === true ? ' and looks like it is waiting for input' : ''}.`;
  }
  return `Job ${j.id} ${endedWords(j)} after ${durationWords((j.endedAt ?? Date.now()) - j.startedAt)}.`;
}

/** Stop a job: SIGTERM to its group, SIGKILL after a grace. */
export async function stopJob(
  registry: JobRegistry,
  job: Job,
  by: 'model' | 'person' = 'model',
): Promise<void> {
  if (job.state !== 'running' || job.pid === undefined) return;
  job.stopping = true;
  job.stoppedBy = by;
  killGroup(job.pid, 'SIGTERM');
  const grace = new Promise<'grace'>((r) =>
    setTimeout(() => r('grace'), registry.timings.stopGraceMs),
  );
  if ((await Promise.race([job.exited.then(() => 'exited' as const), grace])) === 'grace') {
    killGroup(job.pid, 'SIGKILL');
    await Promise.race([job.exited, new Promise((r) => setTimeout(r, 1000))]);
  }
  registry.changed();
}

/** Stop a job by number, for the person's Stop button. True when it was running. */
export async function stopJobById(
  registry: JobRegistry,
  id: number,
  by: 'model' | 'person' = 'person',
): Promise<boolean> {
  const job = registry.get(id);
  if (job === undefined || job.state !== 'running') return false;
  await stopJob(registry, job, by);
  return true;
}

/**
 * The person typed into a job from the panel. Only the keys reach it: what the
 * model has not read yet stays unread for it.
 */
export function typeIntoJob(
  registry: JobRegistry,
  id: number,
  text: string,
  enter = true,
): boolean {
  const job = registry.get(id);
  const stdin = job?.child.stdin;
  if (job === undefined || job.state !== 'running' || stdin === null || stdin === undefined) {
    return false;
  }
  if (stdin.destroyed || !stdin.writable) return false;
  stdin.write(`${text}${enter ? '\n' : ''}`);
  return true;
}

/** Forget a finished job (the panel's "Clear"). */
export function forgetJob(registry: JobRegistry, id: number): boolean {
  const job = registry.get(id);
  if (job === undefined || job.state === 'running') return false;
  registry.jobs.delete(id);
  registry.changed();
  return true;
}

export interface JobArgs {
  id?: number;
  text?: string;
  /** input: press Enter after the text (default true). */
  enter?: boolean;
  /** wait: the most seconds to wait (default 60). */
  seconds?: number;
}

/** Run one job action. `session` scopes it to the asking chat. */
export async function runJobAction(
  registry: JobRegistry,
  action: 'list' | 'output' | 'input' | 'stop' | 'wait',
  p: JobArgs,
  session: string | undefined,
  signal?: AbortSignal,
): Promise<string> {
  if (action === 'list') {
    const jobs = registry.list(session).sort((a, b) => a.id - b.id);
    if (jobs.length === 0) return 'No background jobs.';
    return jobs
      .map((j) => {
        const item = toStatusItem(j);
        const last = lastLines(j.buffer, 1).slice(0, 120);
        const state =
          j.state === 'running'
            ? `running ${durationWords(Date.now() - j.startedAt)}${item.waiting === true ? ', waiting for input' : ''}`
            : endedWords(j);
        return `${j.id}  ${state}  ${shortCommand(j.command)}${last === '' ? '' : `\n    ${last}`}`;
      })
      .join('\n');
  }
  const id = Number(p.id);
  const job = Number.isFinite(id) ? registry.get(id, session) : undefined;
  if (job === undefined) {
    const ids = registry.list(session).map((j) => j.id);
    return `There is no background job ${p.id ?? '(no number given)'}. ${ids.length > 0 ? `The jobs are ${ids.join(', ')}.` : 'There are none.'}`;
  }
  switch (action) {
    case 'output': {
      const out = unread(job);
      return `${stateLine(toStatusItem(job))}\n${out === '' ? '(nothing new since you last looked)' : out}`;
    }
    case 'input': {
      if (job.state !== 'running') return `${stateLine(toStatusItem(job))} It cannot take input.`;
      const text = `${p.text ?? ''}${p.enter === false ? '' : '\n'}`;
      job.seen = job.total;
      await new Promise<void>((r) => {
        const stdin = job.child.stdin;
        if (stdin === null || stdin.destroyed || !stdin.writable) r();
        else stdin.write(text, () => r());
      });
      await Promise.race([
        job.exited,
        new Promise((r) => setTimeout(r, registry.timings.inputEchoMs)),
      ]);
      const out = unread(job);
      return `Typed ${JSON.stringify(p.text ?? '')}${p.enter === false ? '' : ' and Enter'} into job ${job.id}. ${stateLine(toStatusItem(job))}\n${out === '' ? '(it printed nothing back yet)' : out}`;
    }
    case 'stop': {
      if (job.state !== 'running') return stateLine(toStatusItem(job));
      await stopJob(registry, job, 'model');
      const out = unread(job);
      return `Stopped job ${job.id}.${out === '' ? '' : `\nIts last output:\n${out}`}`;
    }
    case 'wait': {
      const seconds = Math.min(Math.max(1, Number(p.seconds ?? 60) || 60), 280);
      if (job.state === 'running') {
        await Promise.race([
          job.exited,
          new Promise((r) => setTimeout(r, seconds * 1000)),
          new Promise((r) => signal?.addEventListener('abort', r, { once: true })),
        ]);
      }
      const out = unread(job);
      return `${job.state === 'running' ? `Waited ${seconds}s. ` : ''}${stateLine(toStatusItem(job))}\n${out === '' ? '(no new output)' : out}`;
    }
    default:
      return 'Unknown action.';
  }
}

const ID = { type: 'number', description: 'The job number.' } as const;

/** The five job tools, for pi.registerTool. */
export function jobToolDefinitions(registry: JobRegistry) {
  const tool = (
    name: JobToolName,
    description: string,
    properties: Record<string, unknown>,
    required: readonly string[],
  ) => ({
    name,
    label: name.replace('_', ' '),
    description,
    parameters: { type: 'object', properties, required: [...required] },
    async execute(
      _callId: string,
      params: JobArgs,
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: unknown,
    ) {
      const action = name.slice(4) as 'list' | 'output' | 'input' | 'stop' | 'wait';
      const text = await runJobAction(registry, action, params ?? {}, sessionOf(ctx), signal);
      return { content: [{ type: 'text' as const, text }], details: undefined };
    },
  });
  return [
    tool(
      'job_list',
      'List the commands running in the background, and the ones that finished.',
      {},
      [],
    ),
    tool(
      'job_output',
      'What a background job printed since you last looked, and whether it is still running.',
      { id: ID },
      ['id'],
    ),
    tool(
      'job_input',
      'Type text into a background job, as if at its prompt (Enter is pressed after it), and see what it prints back.',
      {
        id: ID,
        text: { type: 'string', description: 'The text to type.' },
        enter: { type: 'boolean', description: 'Press Enter after the text (default true).' },
      },
      ['id', 'text'],
    ),
    tool('job_stop', 'Stop a background job.', { id: ID }, ['id']),
    tool(
      'job_wait',
      'Wait until a background job finishes (at most `seconds`), then see its output.',
      {
        id: ID,
        seconds: { type: 'number', description: 'The most seconds to wait (default 60).' },
      },
      ['id'],
    ),
  ];
}
