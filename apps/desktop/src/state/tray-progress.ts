/**
 * WHAT THE TRAY BUTTON ITSELF SAYS — before anyone opens it.
 *
 * The user (2026-10-19): "model downloads need to have the indication now …
 * some sort of universal 'status' button at the top somewhere, something that
 * shows for example download progress and any other running things going on."
 * The task tray (the button beside the sidebar toggle) already lists downloads,
 * loads and the tasks you left, but the button was a bare bell: a download at
 * 40% looked the same as one at 95%, and the same as nothing moving at all.
 * So the button draws a ring:
 *   - `fraction` — something says how far: the downloads' and loads' combined
 *     progress, a filling ring with its percent in the label;
 *   - `busy` — something is running that cannot say how far (a load with no
 *     estimate, a task you left): the ring turns;
 *   - `none` — nothing moving: the bell alone, with its dot for news.
 */
import type { TrayTask } from './task-tray';
import type { TransferRow } from './tray-transfers';

export type TrayProgress =
  | { readonly kind: 'none' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'fraction'; readonly value: number };

export function trayProgress(
  transfers: readonly Pick<TransferRow, 'fraction'>[],
  tasks: readonly Pick<TrayTask, 'state'>[],
): TrayProgress {
  const known = transfers
    .map((t) => t.fraction)
    .filter((f): f is number => f !== null && Number.isFinite(f));
  if (known.length > 0) {
    const value = known.reduce((a, f) => a + Math.min(1, Math.max(0, f)), 0) / known.length;
    return { kind: 'fraction', value };
  }
  if (transfers.length > 0 || tasks.some((t) => t.state === 'running')) return { kind: 'busy' };
  return { kind: 'none' };
}
