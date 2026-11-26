/**
 * THE TIME, NOW AND THEN. The user (2026-11-26): a "time" extension so a request like
 * "do the best you can in 5 minutes" can be kept to. Once at least 30 s have passed
 * since the person's request (or since the last stamp), the next tool result that comes
 * back carries one short line:
 *
 *   <harness>14:05:12 · 3m 40s since the request</harness>
 *
 * Ten reads in ten seconds get no stamp each; a long render gets one when it returns.
 * The prompt says once that stamps come (TIME_PROMPT_LINE), so the model knows the
 * line is Bobble's and not the tool's.
 *
 * Cache-safe by construction: a stamp is written into the result when it is created
 * and never changes, so it only ever appends to the conversation, and the prompt line
 * is the same on every request.
 *
 * The clock restarts on the person's own messages only (`input` from the app), not on
 * the harness's continuations (source "extension"), which are part of the same work.
 */
import type { ExtensionAPI } from '@mariozechner/pi-coding-agent';
import { harnessTag } from '../state.js';

/** At least this long between two stamps. */
export const TIME_STAMP_EVERY_MS = 30_000;

/** One sentence in the system prompt, beside the `<harness>` line. */
export const TIME_PROMPT_LINE =
  'Every 30 seconds or so a tool result ends with the time, like <harness>14:05:12 · 3m 40s since the request</harness>: use it to keep to any time the person asks for.';

/** Off with BOBBLE_TIMESTAMPS=0 (or off/false). */
export function timeStampsEnabled(env: Record<string, string | undefined>): boolean {
  const v = (env.BOBBLE_TIMESTAMPS ?? '').trim().toLowerCase();
  return !(v === '0' || v === 'off' || v === 'false');
}

/** "3m 40s", "45s", "1h 02m". */
export function elapsedWords(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

/** The local wall clock, 24-hour: "14:05:12". */
export function clockWords(at: number): string {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

/** The pure part: when the next stamp is due, and its words. */
export function createTimeStamps(everyMs: number = TIME_STAMP_EVERY_MS) {
  let requestAt: number | null = null;
  let lastAt: number | null = null;
  return {
    /** The person's message arrived. */
    start(at: number): void {
      requestAt = at;
      lastAt = at;
    },
    /** Whether a request is being timed (the first result of a session without one starts it). */
    get started(): boolean {
      return requestAt !== null;
    },
    /** The stamp a tool result coming back at `at` carries, or null. */
    stamp(at: number): string | null {
      if (requestAt === null || lastAt === null) return null;
      if (at - lastAt < everyMs) return null;
      lastAt = at;
      return `${clockWords(at)} · ${elapsedWords(at - requestAt)} since the request`;
    },
  };
}

/**
 * Wire it: the clock starts on the person's message, a result past the interval gets
 * its line. Register BEFORE the path cleaner so the cleaner stays the last handler.
 */
export function wireTimeStamps(
  pi: ExtensionAPI,
  opts: { now?: () => number; everyMs?: number } = {},
): void {
  const now = opts.now ?? Date.now;
  const stamps = createTimeStamps(opts.everyMs);
  pi.on('input', (event) => {
    if (event.source !== 'extension') stamps.start(now());
  });
  /* A session driven without `input` events (a test rig, an older host) still gets a
     clock: the first run starts it. */
  pi.on('before_agent_start', () => {
    if (!stamps.started) stamps.start(now());
  });
  pi.on('tool_result', (event) => {
    const line = stamps.stamp(now());
    if (line === null) return;
    return {
      content: [...event.content, { type: 'text' as const, text: `\n\n${harnessTag(line)}` }],
    };
  });
}
