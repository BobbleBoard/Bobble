/**
 * EVERYTHING HEAVY THE APP HAS RUNNING, AS THINGS THAT CAN BE STOPPED IN PLACE.
 *
 * The user (2026-09-16), after their Mac restarted under a 3D job: "these memory
 * safeguards should just not let ooms happen for sure … have safeguards in
 * place to stop generations/runs of any sort ideally pausing them rather than
 * terminating where possible, and it should in practically all places be
 * possible even mid diffusion generation … kernel level hangs are 100%
 * unacceptable, runs should be paused and even totally terminated if pausing
 * fails for some reason quickly."
 *
 * The guardian (packages/inference/src/guardian.ts) reads the machine and says
 * `pause` or `shed`; this is what those words reach. Every heavy run
 * registers itself here for as long as it runs — a uv generation worker, the
 * ComfyUI server while a job is in it, the 3D sidecar while a stage runs, a pi
 * child while a turn is in flight — with the process at the root of its tree.
 *
 * PAUSE is SIGSTOP on the whole tree (the root and every descendant, read from
 * `ps` at that moment: a worker's own children — a remesher, a bake — must
 * stop with it, or the pause is decoration). A stopped process submits no GPU
 * work, allocates nothing, holds what it has; the kernel gets the seconds it
 * needs to reclaim cache and the pointer keeps moving. A Metal command buffer
 * in flight completes on its own (the pacer in gen-service relies on the same
 * fact). RESUME is SIGCONT on the same set. TERMINATE is the entry's own
 * cancel where it has one (a cancelled job says why in its own words), then
 * SIGKILL on the tree if the process is still there a beat later — because a
 * stop that does not land is exactly the case the user named.
 *
 * Nothing in here decides. It signals what it is told, and reports what it did.
 */
import { execFile } from 'node:child_process';
import { createLogger } from '@bobble/shared';

const log = createLogger('desktop:pausables');

/**
 * Which kind of work a pausable is.
 *
 *   'gen'     a generation job (a uv worker, ComfyUI while a job is in it)
 *   'gen3d'   a 3D sidecar stage
 *   'agent'   a pi child while a turn is in flight (paused, never terminated)
 *   'service' a long-lived helper a feature runs beside the chat — the memory
 *             service, the editing-tools worker (PLAN.md R10)
 *   'train'   a training or export run
 *
 * The last two were added by the W0-A pre-wire ahead of their lanes, so a
 * service or a training worker registers with `guardRun` without an edit here.
 */
export type PausableKind = 'gen' | 'gen3d' | 'agent' | 'service' | 'train';

export interface Pausable {
  /** Stable per run, e.g. `gen:<jobId>`, `gen3d:<jobId>`, `pi:<pid>`. */
  readonly id: string;
  /** What the person will read: "the picture", "the 3D texture", "the chat". */
  readonly label: string;
  /** Which kind of work, for the order of termination and the log. */
  readonly kind: PausableKind;
  /** The root of the process tree to signal, when there is one right now. */
  readonly pid: () => number | undefined;
  /**
   * The entry's own way of ending the run with a reason (a queue cancel, a
   * sidecar `/cancel`) — preferred over the signal because the run's own
   * bookkeeping then ends cleanly and the person reads why. Optional: a tree
   * with no cancel of its own is simply killed.
   */
  readonly cancel?: (reason: string) => Promise<void> | void;
  /**
   * Agents are never killed by the guard — pausing them is enough (their
   * memory is the model server's, and that is parked separately).
   */
  readonly neverTerminate?: boolean;
  /** Not heavy on its own: does not put the guard on its fast cadence. */
  readonly light?: boolean;
  /**
   * Terminate spares the root and this many levels below it. For a run that
   * lives under a long-lived server the server is not the run: its own
   * `cancel` ends the worker, and the signal that follows must not take the
   * server with it. The 3D sidecar is `uv run` (the root) → the python server
   * (one level down) → the stage's worker (two down): `spareDepth: 1`.
   * MEASURED: the first cut killed the sidecar along with a CubePart stage —
   * twice, the second time sparing only the uv wrapper — and every stage
   * after it paid a restart.
   */
  readonly spareDepth?: number;
}

/**
 * The process table, read WITHOUT HOLDING MAIN.
 *
 * It was `execFileSync('ps', …)` with a 2 s timeout, once per entry, on every
 * pause and terminate — and those come exactly when the Mac is swapping, when
 * starting `ps` is slowest. Main (every window, every stream) waited for it: the
 * d57 freeze report, item 7. Null when it cannot be read.
 */
export function readProcessTable(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-axo', 'pid=,ppid='],
      { encoding: 'utf8', timeout: 2000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => resolve(error === null ? stdout : null),
    );
  });
}

/** Every pid under `root` with its depth (root = 0), root first — from one `ps` read. */
export function processTreeWithDepth(
  root: number,
  psOutput: string | null,
): { pid: number; depth: number }[] {
  if (psOutput === null) return [{ pid: root, depth: 0 }];
  const children = new Map<number, number[]>();
  for (const line of psOutput.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)/.exec(line);
    if (m === null) continue;
    const pid = Number(m[1]);
    const ppid = Number(m[2]);
    const list = children.get(ppid);
    if (list === undefined) children.set(ppid, [pid]);
    else list.push(pid);
  }
  const seen: { pid: number; depth: number }[] = [];
  const stack = [{ pid: root, depth: 0 }];
  while (stack.length > 0) {
    const next = stack.pop() as { pid: number; depth: number };
    if (seen.some((s) => s.pid === next.pid)) continue;
    seen.push(next);
    for (const c of children.get(next.pid) ?? []) stack.push({ pid: c, depth: next.depth + 1 });
  }
  return seen;
}

/** Every pid under `root`, root first — from one `ps` read. */
export function processTree(root: number, psOutput: string | null): number[] {
  return processTreeWithDepth(root, psOutput).map((s) => s.pid);
}

/** Send `signal` to each pid; the ones it reached. */
function signalAll(pids: readonly number[], signal: NodeJS.Signals): number[] {
  const hit: number[] = [];
  for (const pid of pids) {
    try {
      process.kill(pid, signal);
      hit.push(pid);
    } catch {
      // Gone already, or not ours.
    }
  }
  return hit;
}

export interface PausablesRegistry {
  readonly register: (entry: Pausable) => () => void;
  /** Anything registered right now — the guard samples fast while this is true. */
  readonly active: () => boolean;
  readonly list: () => readonly Pausable[];
  /**
   * Stop every registered tree in place. Returns the labels that were stopped.
   * Each root stops at once; its descendants follow as soon as the process
   * table is read (off main) — see `whenStopped`.
   */
  readonly pauseAll: (reason: string) => string[];
  /** Let every stopped tree run again. */
  readonly resumeAll: () => string[];
  /** End every registered run that may be ended (agents are only paused). */
  readonly terminateAll: (reason: string) => Promise<string[]>;
  /** Whether a pause is in force. */
  readonly paused: () => boolean;
  /** Settles once every stopped root's descendants are stopped too. */
  readonly whenStopped: () => Promise<void>;
}

/**
 * One entry's pause: the pids it stopped, root first and then by depth, so a
 * resume continues parents before children (the reverse of the stop).
 */
interface Stop {
  readonly pids: number[];
  /** Its descendants have been read and stopped. */
  tree: boolean;
}

export function createPausables(
  readTable: () => Promise<string | null> = readProcessTable,
): PausablesRegistry {
  const entries = new Map<string, Pausable>();
  /** pids stopped by the last pause, per entry — resumed exactly, never guessed. */
  const stopped = new Map<string, Stop>();
  let paused = false;

  /*
   * THE ROOT AT ONCE, THE TREE A MOMENT LATER. Stopping the root needs no
   * process table and cannot block, and a stopped root spawns no new children;
   * the children already running are stopped when the table comes back — they
   * ran through the old synchronous read too, which also held up main.
   */
  let treeRead: Promise<void> | null = null;
  const stopDescendants = (): Promise<void> => {
    if (treeRead !== null) return treeRead;
    treeRead = (async () => {
      // Again while a stop arrived during the read (bounded: a table per pass).
      for (let pass = 0; pass < 4 && [...stopped.values()].some((s) => !s.tree); pass++) {
        const waiting = [...stopped.values()].filter((s) => !s.tree);
        const table = await readTable();
        for (const stop of waiting) {
          // Resumed (or resumed and paused afresh) while the table was read.
          if (![...stopped.values()].includes(stop)) continue;
          stop.tree = true;
          const below = processTreeWithDepth(stop.pids[0] as number, table)
            .filter((t) => t.depth > 0)
            .sort((a, b) => a.depth - b.depth);
          // Deepest first, so no parent continues a child it is about to make.
          const hit = new Set(
            signalAll(
              [...below].reverse().map((t) => t.pid),
              'SIGSTOP',
            ),
          );
          stop.pids.push(...below.map((t) => t.pid).filter((pid) => hit.has(pid)));
        }
      }
    })().finally(() => {
      treeRead = null;
    });
    return treeRead;
  };

  const pauseEntry = (e: Pausable): boolean => {
    const root = e.pid();
    if (root === undefined) return false;
    if (signalAll([root], 'SIGSTOP').length === 0) return false;
    stopped.set(e.id, { pids: [root], tree: false });
    void stopDescendants();
    return true;
  };

  const resumeEntry = (id: string): boolean => {
    const stop = stopped.get(id);
    stopped.delete(id);
    if (stop === undefined) return false;
    // Parents first, then children — the reverse of the stop.
    signalAll(stop.pids, 'SIGCONT');
    return true;
  };

  return {
    register(entry) {
      entries.set(entry.id, entry);
      // Registered into a pause: it stops with the rest, at once.
      if (paused) pauseEntry(entry);
      return () => {
        // A run that ends while stopped must not leave stopped children behind.
        if (stopped.has(entry.id)) resumeEntry(entry.id);
        entries.delete(entry.id);
      };
    },
    active: () => [...entries.values()].some((e) => e.light !== true),
    list: () => [...entries.values()],
    paused: () => paused,
    whenStopped: () => treeRead ?? Promise.resolve(),
    pauseAll(reason) {
      paused = true;
      const labels: string[] = [];
      for (const e of entries.values()) {
        if (stopped.has(e.id)) continue;
        if (pauseEntry(e)) labels.push(e.label);
      }
      if (labels.length > 0) log.info('paused', { labels, reason });
      return labels;
    },
    resumeAll() {
      paused = false;
      const labels: string[] = [];
      for (const id of [...stopped.keys()]) {
        const e = entries.get(id);
        if (resumeEntry(id)) labels.push(e?.label ?? id);
      }
      if (labels.length > 0) log.info('resumed', { labels });
      return labels;
    },
    async terminateAll(reason) {
      const labels: string[] = [];
      for (const e of [...entries.values()]) {
        if (e.neverTerminate === true) continue;
        const root = e.pid();
        // The run's own cancel first — it ends cleanly and says why. A stopped
        // process cannot act on a cancel, so it is continued for the purpose.
        if (stopped.has(e.id)) resumeEntry(e.id);
        try {
          await e.cancel?.(reason);
        } catch (err) {
          log.warn('cancel failed', { id: e.id, error: String(err) });
        }
        // …and the signal a beat later for anything still there. SIGKILL is
        // uncatchable; a run that does not end here has already ended.
        if (root !== undefined) {
          await new Promise((r) => setTimeout(r, 400));
          const spare = e.spareDepth ?? -1;
          const tree = processTreeWithDepth(root, await readTable());
          const hit = signalAll(
            tree.filter((t) => t.depth > spare).map((t) => t.pid),
            'SIGKILL',
          );
          if (hit.length > 0) log.info('killed', { id: e.id, pids: hit, reason });
        }
        labels.push(e.label);
        entries.delete(e.id);
      }
      return labels;
    },
  };
}
