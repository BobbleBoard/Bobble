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
import { app, BrowserWindow, type WebContents } from 'electron';

const MAX_BYTES = 1_000_000;
/** A main-thread stall worth a line. */
const STALL_MS = 400;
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

export function createStallLog(file: string = stallLogPath()) {
  let lastFocus: { at: number; focused: boolean } | null = null;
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
        if (late >= STALL_MS) write('main-stall', { ms: late });
      }, TICK_MS);
      timer.unref?.();
      const onFocus = (): void => {
        lastFocus = { at: Date.now(), focused: true };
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
