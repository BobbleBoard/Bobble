/**
 * The Video editor's cut, encoded: one run of `pi-mac --video-export`
 * (packages/pi-mac/swift/Sources/pi-mac/VideoExport.swift), which lays the
 * shots end to end on an AVFoundation composition and exports one MP4.
 *
 * Electron-free (the unit test runs it against a fake helper). The helper
 * answers with one JSON line; every way it can fail becomes a sentence:
 *   - `{ ok: false, error }` (exit 1): its own sentence, said as it is;
 *   - exit 2 (usage): a helper from before this mode existed — this build's
 *     helper cannot encode video, which is NO_VIDEO_HELPER_REASON;
 *   - a timeout, a crash, unreadable output: a plain "didn't finish".
 */
import { execFile } from 'node:child_process';
import { NO_VIDEO_HELPER_REASON } from './editor-files';

export interface CutRequest {
  readonly segments: readonly {
    readonly path: string;
    readonly start: number;
    readonly end: number;
  }[];
  readonly out: string;
  readonly sound: boolean;
}

export type CutResult =
  | { readonly ok: true; readonly path: string; readonly duration: number }
  | { readonly ok: false; readonly reason: string };

/** What a run of the helper came back with. */
export interface HelperRun {
  readonly code: number;
  readonly stdout: string;
  readonly timedOut?: boolean;
}

export type RunHelper = (helper: string, args: readonly string[]) => Promise<HelperRun>;

/** A cut of a few minutes encodes in seconds; ten minutes is something gone wrong. */
export const CUT_TIMEOUT_MS = 10 * 60 * 1000;

export const runHelper: RunHelper = (helper, args) =>
  new Promise((resolve) => {
    execFile(
      helper,
      [...args],
      { timeout: CUT_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error === null) {
          resolve({ code: 0, stdout: String(stdout) });
          return;
        }
        const e = error as NodeJS.ErrnoException & { code?: number | string; killed?: boolean };
        resolve({
          code: typeof e.code === 'number' ? e.code : -1,
          stdout: String(stdout ?? ''),
          ...(e.killed === true ? { timedOut: true } : {}),
        });
      },
    );
  });

const DIDNT_FINISH = "The video didn't finish saving. Try again.";

export async function encodeCut(
  helper: string,
  req: CutRequest,
  run: RunHelper = runHelper,
): Promise<CutResult> {
  const result = await run(helper, ['--video-export', JSON.stringify(req)]);
  if (result.timedOut === true) return { ok: false, reason: DIDNT_FINISH };
  if (result.code === 2) return { ok: false, reason: NO_VIDEO_HELPER_REASON };
  const line = result.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))
    .pop();
  if (line === undefined) return { ok: false, reason: DIDNT_FINISH };
  try {
    const parsed = JSON.parse(line) as {
      ok?: boolean;
      error?: string;
      result?: { path?: string; duration?: number };
    };
    if (parsed.ok === true && typeof parsed.result?.path === 'string') {
      return { ok: true, path: parsed.result.path, duration: parsed.result.duration ?? 0 };
    }
    if (typeof parsed.error === 'string' && parsed.error !== '') {
      return { ok: false, reason: parsed.error };
    }
  } catch {
    // Unreadable output is a run that did not finish.
  }
  return { ok: false, reason: DIDNT_FINISH };
}
