/**
 * A TURN THAT STOPPED BEFORE IT WAS DONE, AND HOW IT CARRIES ON.
 *
 * The user (2026-11-22): "I constantly try to resume and it auto pauses again and
 * doesn't actually do anything. If I leave in the middle of a session then it should
 * pause and there should be a 'resume' button prominently at the bottom … 'Session
 * Stopped' … Auto resume on interruptions."
 *
 * MEASURED, the loop: Resume continued the frozen reply over a raw `/completion` on the
 * local llama-server. With a model on another computer there is no such server, the
 * call answered "no local model server is running", and Resume was offered again —
 * forever. And even locally that path could not run a tool, so an agent's turn paused
 * between steps went nowhere.
 *
 * So Resume carries the turn on THROUGH THE AGENT: one short message, and the model
 * picks up from the last step it finished (pi leaves an aborted or failed reply out of
 * what the model reads, so it is not asked to continue half a sentence it cannot see).
 * That message is drawn as a quiet "Resumed" line, not as something the person said.
 */
import type { ChatMsg } from '@bobble/engine';

/** What Resume sends. Plain words: the model reads them as the person's. */
export const RESUME_PROMPT = 'Continue where you left off.';

export function isResumePrompt(text: string): boolean {
  return text.trim() === RESUME_PROMPT;
}

/**
 * How a chat's last turn ended when it did not finish.
 *  - `error`   the reply failed (the server died, the remote box dropped, a fetch failed)
 *  - `aborted` it was stopped (a pause, a Stop, or the app freeing the model)
 *  - `cut`     the app went away mid-turn: the person's message, or a tool's result,
 *              with no reply after it
 */
export type UnfinishedKind = 'error' | 'aborted' | 'cut';

export interface UnfinishedTurn {
  kind: UnfinishedKind;
  /** The failure in the provider's words, when there was one. */
  error?: string;
}

/** The chat's last turn when it did not finish, or null (finished, or still running). */
export function unfinishedTurn(messages: readonly ChatMsg[]): UnfinishedTurn | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m === undefined) continue;
    // Notes and the person's own shell lines are not part of the model's turn.
    if (m.kind === 'notice' || m.kind === 'bashExec') continue;
    if (m.kind === 'user') return { kind: 'cut' };
    if (m.kind === 'toolResult') return { kind: 'cut' };
    if (m.isStreaming === true) return null;
    if (m.stopReason === 'error') {
      return m.errorMessage !== undefined && m.errorMessage !== ''
        ? { kind: 'error', error: m.errorMessage }
        : { kind: 'error' };
    }
    if (m.stopReason === 'aborted') return { kind: 'aborted' };
    // Tool calls with no results after them: the app went away while they ran.
    if (m.stopReason === 'toolUse') return { kind: 'cut' };
    return null;
  }
  return null;
}

/**
 * Auto-resume waits, per stopped turn. Two tries, then the card waits for the person:
 * a failure that keeps coming back (a model that will not load) must not loop.
 */
export const AUTO_RESUME_DELAYS_MS = [2_000, 10_000] as const;

/** The failure, in words a person can act on (no raw provider text in the card). */
export function stoppedReason(turn: UnfinishedTurn | null, cause: 'user' | 'interrupted'): string {
  if (cause === 'user') return 'You paused this reply. Resume picks it up where it stopped.';
  if (turn === null) return 'The model was interrupted. Resume picks it up where it stopped.';
  if (turn.kind === 'cut') return 'Bobble closed before this was finished.';
  if (turn.kind === 'error') {
    const e = (turn.error ?? '').toLowerCase();
    if (/fetch failed|econnrefused|enotfound|network|socket|other side closed|timed? ?out/.test(e))
      return 'The connection to the model dropped.';
    if (/exited|crash|terminated|killed/.test(e)) return 'The model stopped running.';
    return 'The model stopped before it was finished.';
  }
  return 'The model was interrupted.';
}
