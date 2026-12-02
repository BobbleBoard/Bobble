/**
 * A FREEZE LEAVES A RECORD.
 *
 * The user (2026-11-23): "significant lag/ performance issues in the app
 * unresponsiveness and such specifically noticed after swapping back between
 * different apps", and "a few complete app freezes". MEASURED the same day on copies
 * of their six heaviest chats (focus-return-probe.mjs): coming back to the window cost
 * 0 ms of long tasks in the app's own code, main's timer never late by more than 10 ms.
 * So whatever they feel happens where a probe cannot see it — the GPU process, the
 * compositor, the Mac short of memory — and the only way to know is to write down, on
 * their Mac, each time it happens, what was going on.
 *
 * Always on and cheap: a 250 ms timer in main (a late tick is a main-thread stall), the
 * windows' `unresponsive`/`responsive`, every child process that dies (the GPU process
 * among them), and focus changes for context. Each line carries the memory picture at
 * that moment. One small file, `~/.bobble/logs/stalls.jsonl`, kept under 1 MB (the
 * older half is dropped). Nothing leaves the Mac.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { app, BrowserWindow, type IpcMain, type WebContents } from 'electron';

const MAX_BYTES = 1_000_000;
/** A main-thread stall worth a line. */
/** A stall is the tick this late; a probe may ask for finer (BOBBLE_STALL_MS, e.g. 150). */
const STALL_MS = Math.max(50, Number(process.env.BOBBLE_STALL_MS) || 400);
const TICK_MS = 250;

export function stallLogPath(home: string = os.homedir()): string {
  return path.join(home, '.bobble', 'logs', 'stalls.jsonl');
}

function memory(): Record<string, number> {
  const mb = (n: number): number => Math.round(n / 1_048_576);
  let gpuMb = 0;
  let rendererMb = 0;
  try {
    for (const m of app.getAppMetrics()) {
      const ws = (m.memory?.workingSetSize ?? 0) * 1024;
      if (m.type === 'GPU') gpuMb += mb(ws);
      if (m.type === 'Tab') rendererMb += mb(ws);
    }
  } catch {
    /* metrics are best-effort */
  }
  return {
    freeMb: mb(os.freemem()),
    totalMb: mb(os.totalmem()),
    mainRssMb: mb(process.memoryUsage().rss),
    gpuMb,
    rendererMb,
  };
}

/**
 * WHAT MAIN WAS DOING WHEN IT STALLED.
 *
 * The freeze investigation (d57, item 4) found main stalling 0.6–1 s about a second
 * after the window gains focus, and could only guess at the cause: a stall line said
 * how long and how soon after focus, never what was running. Main's own work is noted
 * here — every invoke handler (its blocking first part and its whole span), and the
 * few known-heavy pieces (a prime's payload, a large line from pi) — and a stall line
 * names what was running or had just run in its window.
 */
interface MainWork {
  readonly what: string;
  /** Epoch ms it started. */
  readonly at: number;
  /** ms it held main before its first await (or in all, for synchronous work). */
  readonly blockMs: number;
  /** ms from start to settled, for async work. */
  readonly totalMs?: number;
  readonly info?: Record<string, unknown>;
}
const recentWork: MainWork[] = [];
const inFlight = new Map<number, { what: string; at: number }>();
let nextWork = 1;

/** Note a piece of main's work (kept for a minute, at most 400). */
export function noteMainWork(work: MainWork): void {
  recentWork.push(work);
  const cutoff = Date.now() - 60_000;
  while (recentWork.length > 400 || (recentWork[0] !== undefined && recentWork[0].at < cutoff)) {
    recentWork.shift();
  }
}

/** The work that overlapped [from, to] (epoch ms), slowest first, and what was in flight. */
export function workDuring(from: number, to: number): Record<string, unknown> {
  const overlapped = recentWork
    .filter((w) => w.at <= to && w.at + Math.max(w.blockMs, w.totalMs ?? 0) >= from - 50)
    .sort((a, b) => b.blockMs - a.blockMs)
    .slice(0, 6)
    .map((w) => ({
      what: w.what,
      startedMsBeforeEnd: to - w.at,
      blockMs: Math.round(w.blockMs),
      ...(w.totalMs !== undefined ? { totalMs: Math.round(w.totalMs) } : {}),
      ...(w.info !== undefined ? w.info : {}),
    }));
  const running = [...inFlight.values()].map((w) => `${w.what} (${to - w.at} ms)`);
  return { work: overlapped, ...(running.length > 0 ? { running } : {}) };
}

/**
 * EVERY HANDLER OF THE LAST FEW SECONDS, whatever it took — so a stall line can name
 * the slowest of the 2 s before it even when nothing crossed the ring's floor (which
 * then says, in itself, that no handler was the cause).
 */
interface HandlerRun {
  readonly what: string;
  readonly at: number;
  readonly blockMs: number;
  readonly totalMs: number;
}
const recentHandlers: HandlerRun[] = [];
const HANDLER_KEEP_MS = 5_000;

function noteHandler(run: HandlerRun): void {
  recentHandlers.push(run);
  const cutoff = Date.now() - HANDLER_KEEP_MS;
  while (
    recentHandlers.length > 2_000 ||
    (recentHandlers[0] !== undefined && recentHandlers[0].at + recentHandlers[0].totalMs < cutoff)
  ) {
    recentHandlers.shift();
  }
}

/**
 * The invoke handler that held main longest among those running in the `windowMs`
 * before `now` (its blocking part first, its whole span to break a tie). Null when
 * none ran.
 */
export function slowestHandler(
  now: number = Date.now(),
  windowMs = 2_000,
): { what: string; blockMs: number; totalMs: number; endedMsAgo: number } | null {
  let best: HandlerRun | null = null;
  for (const h of recentHandlers) {
    if (h.at + h.totalMs < now - windowMs || h.at > now) continue;
    if (
      best === null ||
      h.blockMs > best.blockMs ||
      (h.blockMs === best.blockMs && h.totalMs > best.totalMs)
    ) {
      best = h;
    }
  }
  if (best === null) return null;
  return {
    what: best.what,
    blockMs: Math.round(best.blockMs),
    totalMs: Math.round(best.totalMs),
    endedMsAgo: Math.max(0, Math.round(now - (best.at + best.totalMs))),
  };
}

/** The last prime's payload (`pi:prefill`), for the stall line. */
let lastPrime: { at: number; info: Record<string, unknown> } | null = null;

/** Note what a prime carried (prefill-main.ts), whatever it cost. */
export function notePrime(info: Record<string, unknown>): void {
  lastPrime = { at: Date.now(), info };
}

/** The last prime, with how long ago it went; null when none has. */
export function lastPrimeInfo(now: number = Date.now()): Record<string, unknown> | null {
  return lastPrime === null ? null : { agoMs: now - lastPrime.at, ...lastPrime.info };
}

/**
 * Time every `ipcMain.handle` registered after this: how long each holds main before
 * its first await, and how long it takes in all. Call once, before the handlers are
 * registered.
 */
export function timeInvokeHandlers(ipc: IpcMain): void {
  const handle = ipc.handle.bind(ipc);
  ipc.handle = (channel, listener) =>
    handle(channel, async (event, ...args) => {
      const id = nextWork++;
      const at = Date.now();
      const t0 = performance.now();
      inFlight.set(id, { what: channel, at });
      let blockMs = 0;
      try {
        const out = listener(event, ...args);
        blockMs = performance.now() - t0;
        return await out;
      } finally {
        inFlight.delete(id);
        const totalMs = performance.now() - t0;
        noteHandler({ what: channel, at, blockMs, totalMs });
        if (blockMs >= 10 || totalMs >= 250) {
          noteMainWork({ what: `ipc ${channel}`, at, blockMs, totalMs });
        }
      }
    });
}

export function createStallLog(file: string = stallLogPath()) {
  let lastFocus: { at: number; focused: boolean } | null = null;
  /** When a window last GAINED focus (lastFocus is any change, a blur included). */
  let focusGainedAt: number | null = null;
  const write = (kind: string, extra: Record<string, unknown> = {}): void => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try {
        if (fs.statSync(file).size > MAX_BYTES) {
          const text = fs.readFileSync(file, 'utf8');
          fs.writeFileSync(file, text.slice(Math.floor(text.length / 2)).replace(/^[^\n]*\n/, ''));
        }
      } catch {
        /* no file yet */
      }
      const line = {
        t: new Date().toISOString(),
        kind,
        ...extra,
        focused: BrowserWindow.getFocusedWindow() !== null,
        sinceFocusMs: lastFocus === null ? null : Date.now() - lastFocus.at,
        sinceFocusGainedMs: focusGainedAt === null ? null : Date.now() - focusGainedAt,
        ...memory(),
        load1: +(os.loadavg()[0] ?? 0).toFixed(2),
      };
      fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
    } catch {
      /* a log must never change what it watches */
    }
  };
  return {
    write,
    /** Start watching. Returns the stop. */
    start(): () => void {
      let last = Date.now();
      const timer = setInterval(() => {
        const now = Date.now();
        const late = now - last - TICK_MS;
        last = now;
        if (late >= STALL_MS) {
          write('main-stall', {
            ms: late,
            ...workDuring(now - late, now),
            slowestHandler2s: slowestHandler(now),
            lastPrime: lastPrimeInfo(now),
          });
        }
      }, TICK_MS);
      timer.unref?.();
      const onFocus = (): void => {
        lastFocus = { at: Date.now(), focused: true };
        focusGainedAt = lastFocus.at;
      };
      const onBlur = (): void => {
        lastFocus = { at: Date.now(), focused: false };
      };
      const onGone = (_e: unknown, d: { type: string; reason: string; exitCode: number }): void =>
        write('child-gone', { type: d.type, reason: d.reason, exitCode: d.exitCode });
      app.on('browser-window-focus', onFocus);
      app.on('browser-window-blur', onBlur);
      app.on('child-process-gone', onGone);
      return () => {
        clearInterval(timer);
        app.off('browser-window-focus', onFocus);
        app.off('browser-window-blur', onBlur);
        app.off('child-process-gone', onGone);
      };
    },
    /** A window's renderer: hangs and their end. */
    watch(contents: WebContents, label: string): void {
      let hungAt = 0;
      contents.on('unresponsive', () => {
        hungAt = Date.now();
        write('renderer-unresponsive', { window: label });
      });
      contents.on('responsive', () => {
        write('renderer-responsive', {
          window: label,
          hungMs: hungAt === 0 ? null : Date.now() - hungAt,
        });
      });
      contents.on('render-process-gone', (_e, d) =>
        write('renderer-gone', { window: label, reason: d.reason, exitCode: d.exitCode }),
      );
    },
  };
}

export type StallLog = ReturnType<typeof createStallLog>;
