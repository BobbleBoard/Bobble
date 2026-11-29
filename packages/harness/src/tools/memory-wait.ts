/**
 * A JOB WAITING FOR MEMORY, AS THE MODEL READS IT.
 *
 * The app tells the tool call when the machine holds its job for memory
 * (image-bridge-client's BridgeNote, `wait: true`). The line printed for it
 * starts with {@link MEMORY_WAIT_PREFIX}, which is also how a foreground bash
 * command running the tool is recognised as waiting and handed back
 * (bash-jobs.ts) — so the model learns at once that the job is held, why, and
 * that it starts on its own, instead of polling a silent job.
 *
 * MEASURED 2026-11-29: blind, Inkling polled one picture for ten minutes; a
 * Spark 4B read a refusal as "this Mac has only ~10 GB" and retried with a
 * lighter finish, which needs the same memory.
 */

/** The start of the line; the app's own card line starts the same way. */
export const MEMORY_WAIT_PREFIX = 'Waiting for memory';

/** The model's line for a held job: what the app said, and what to do about it. */
export function memoryWaitLine(note: string, kind: '3d' | 'picture'): string {
  const said = note.startsWith(MEMORY_WAIT_PREFIX) ? note : `${MEMORY_WAIT_PREFIX} — ${note}`;
  const lever =
    kind === '3d' ? ' A different finish needs the same memory; resolution "low" needs less.' : '';
  return `${said}. It starts by itself as soon as there is room — carry on with other work meanwhile.${lever}`;
}

/** Does this output carry a memory wait (a line that starts with the prefix)? */
export function hasMemoryWait(text: string): boolean {
  return text.split('\n').some((line) => line.startsWith(MEMORY_WAIT_PREFIX));
}
