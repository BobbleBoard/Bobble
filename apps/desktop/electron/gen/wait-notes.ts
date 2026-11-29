/**
 * WHAT A JOB WAITING FOR MEMORY SAYS — to the person on its card, and now to
 * the model that asked for it.
 *
 * The queue's hold ("Waiting for memory — …") used to reach only the card in
 * the chat. The tool call the model was waiting on printed nothing. MEASURED
 * 2026-11-29 (deliverables/inkling-game-assets-2026-11-29): Inkling polled a
 * picture for ten minutes, reading `job output` and `vm_stat`, with "nothing
 * new" every time. A Spark 4B refused with "needs about 15.2 GB and only
 * 7.8 GB is available" concluded the Mac "has only ~10 GB total", retried with
 * a lighter finish (the same peak) and then looked for a `3d guide` command
 * that does not exist. One vocabulary here, so the card, the bridge and the
 * refusal say the same thing.
 */

/** The start of every hold line, on the card and in the tool's output. */
export const WAITING_FOR_MEMORY = 'Waiting for memory';

/** The card's line for a job the machine is holding. */
export function waitingNote(reason: string): string {
  return `${WAITING_FOR_MEMORY} — ${reason}`;
}

/** Is this card line a hold for memory? */
export function isWaitingNote(note: string | undefined): boolean {
  return note?.startsWith(WAITING_FOR_MEMORY) === true;
}

/**
 * The refusal, with the levers that actually help.
 *
 * `cheaper` is what a lower resolution of the same job peaks at (GB), when there
 * is one: the model's only lever inside the request. A different finish is
 * named as NOT one, because that is what a model reaches for first.
 */
export function memoryRefusal(
  reason: string,
  cheaper?: { resolution: string; gb: number },
): string {
  const lever =
    cheaper !== undefined
      ? ` Resolution "${cheaper.resolution}" needs about ${cheaper.gb.toFixed(1)} GB.`
      : '';
  return (
    `Not enough memory free right now — ${reason}. The finish (pbr, color or grey) does not ` +
    `change how much it needs.${lever} It also fits once other apps give memory back: ` +
    'close one, or wait a minute and ask again.'
  );
}
