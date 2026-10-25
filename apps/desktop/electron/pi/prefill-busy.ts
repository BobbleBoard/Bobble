/**
 * IS THE MODEL FREE FOR A PRIME?
 *
 * A prime is a request like any other on the model server. While a corp run, a
 * subagent, a scheduled run or another window's turn is decoding, a prime does
 * not run — it waits in the server's queue, and the composer's "Getting this
 * ready" pill waits with it, for as long as the run lasts. The user, 2026-10-25,
 * on a corp run with the manager waiting and an engineer working: "what is the
 * 'getting this ready' doing here? that appears way too much when things are
 * already running or happening". When it finally runs it writes this chat's
 * prompt over whatever the run had on the slot.
 *
 * So a prime is refused while anything else holds the model, and the window is
 * told when the model is free again (prefill-main.ts), which is when a prime can
 * actually help. Pure.
 */
import type { ActivityMark } from '../activity/chat-activity';

/**
 * Why a prime must not start now, in words, or null when the model is free.
 *
 * A generation job does not decode on the chat server (a park for its memory is
 * the renderer's `parked` gate), and another prime is superseded by this one in
 * the handler — neither holds the model.
 */
export function primeRefusal(active: readonly ActivityMark[]): string | null {
  const holder = active.find((m) => m.kind !== 'prime' && m.kind !== 'gen');
  if (holder === undefined) return null;
  if (holder.kind === 'subagent') {
    return holder.id.startsWith('corp:')
      ? 'the team is using the model'
      : 'a subagent is using the model';
  }
  if (holder.kind === 'chat') return 'a turn is using the model';
  if (holder.kind === 'scheduled') return 'a scheduled run is using the model';
  return 'something else is using the model';
}

/**
 * Should a prime already in flight be cancelled because this went busy?
 *
 * Everything that refuses a prime also ends one, except a chat turn: the window
 * that sent it decides that itself (attachment-prefill.ts `abortsOnSend`) — a
 * prime the turn begins with is the turn's own prefix, and cancelling it would
 * make the turn read those tokens again.
 */
export function endsPrime(active: readonly ActivityMark[]): boolean {
  return active.some((m) => m.kind !== 'prime' && m.kind !== 'gen' && m.kind !== 'chat');
}
