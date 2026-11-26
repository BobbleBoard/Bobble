/**
 * QUITTING MID-REPLY PAUSES IT, AND THE NEXT LAUNCH CARRIES IT ON (D22, the user
 * 2026-11-26: "closing an app mid session should gracefully pause it and then resume
 * … automatically").
 *
 * The quit is held a moment (quit-hold.ts `beforeDispose`) while the window pauses
 * what it is running, the same pause as the composer's button, so the reply so far is
 * kept in the chat; the window names the chat it paused and it is written here. The
 * next launch takes the record (once) and opens that chat, which shows "Session
 * stopped" and resumes by itself unless that is turned off.
 *
 * Kept free of Electron so the file half is testable in plain Node.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface QuitPaused {
  readonly sessionFile: string;
  /** When the quit paused it (ms epoch). */
  readonly at: number;
}

/** A record older than this is a chat from another week: not picked up again. */
export const QUIT_PAUSED_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export function quitPausedPath(home: string = os.homedir()): string {
  return path.join(home, '.bobble', 'quit-paused.json');
}

export function writeQuitPaused(rec: QuitPaused, home: string = os.homedir()): void {
  const file = quitPausedPath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(rec));
}

/** The record, once: read, removed, and checked (null when absent, stale or torn). */
export function takeQuitPaused(
  home: string = os.homedir(),
  now: number = Date.now(),
): QuitPaused | null {
  const file = quitPausedPath(home);
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  try {
    fs.unlinkSync(file);
  } catch {
    /* read once is what matters; a stuck file is read again and dropped as stale */
  }
  try {
    const o = JSON.parse(raw) as { sessionFile?: unknown; at?: unknown };
    if (typeof o.sessionFile !== 'string' || o.sessionFile === '') return null;
    if (typeof o.at !== 'number' || now - o.at > QUIT_PAUSED_MAX_AGE_MS || o.at > now + 60_000) {
      return null;
    }
    return { sessionFile: o.sessionFile, at: o.at };
  } catch {
    return null;
  }
}

/**
 * The hold's half: ask the window to pause, and wait for its answer. `ask` sends the
 * request; the window's answer arrives through {@link QuitPauser.answer}. Resolves on
 * the answer, or after `capMs` when the window never answers (a hung renderer must not
 * hold the quit).
 */
export interface QuitPauser {
  pause: (ask: () => boolean) => Promise<void>;
  answer: () => void;
}

export function createQuitPauser(capMs: number): QuitPauser {
  let waiting: (() => void) | null = null;
  return {
    pause: (ask) =>
      new Promise<void>((resolve) => {
        const done = (): void => {
          clearTimeout(timer);
          waiting = null;
          resolve();
        };
        const timer = setTimeout(done, capMs);
        waiting = done;
        // No window to ask: nothing to wait for.
        if (!ask()) done();
      }),
    answer: () => waiting?.(),
  };
}
