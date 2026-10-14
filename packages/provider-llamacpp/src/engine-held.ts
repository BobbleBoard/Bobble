/**
 * IS THE APP HOLDING THE MODEL PARKED ON PURPOSE?
 *
 * A connection refused has two very different causes. The server crashed or was
 * stopped — then three minutes is plenty to wait for a respawn. Or the app's
 * memory guard parked it to keep the Mac responsive (the machine swapping hard
 * beside a Blender bake, say) and brings it back when memory returns — which
 * can take longer than three minutes, and the turn should simply wait for it.
 * MEASURED 2026-10-09 (the FLIP Fluids test, run 9): the 27B parked between two
 * of a live turn's requests, and the turn died with "the model engine was not
 * running" while the guard was still holding it.
 *
 * The app writes `PI_DESKTOP_ENGINE_FILE` on every status change: `{"parked":
 * true, "reason": "memory"}` while parked, `{}` otherwise — the same one-file
 * cure as the vision and utility state, re-read on every poll so a child that
 * spawned before the park still hears it. No file, no env: not held.
 */
import { readFileSync } from 'node:fs';

export interface EngineHold {
  readonly parked: boolean;
  /** Why the app parked it: `memory` (the guard), `room` (a generation), `idle`. */
  readonly reason?: string;
}

export function readEngineHold(file = process.env.PI_DESKTOP_ENGINE_FILE): EngineHold {
  if (file === undefined || file === '') return { parked: false };
  try {
    const o = JSON.parse(readFileSync(file, 'utf8')) as { parked?: unknown; reason?: unknown };
    return {
      parked: o.parked === true,
      ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
    };
  } catch {
    return { parked: false };
  }
}

/** The longest a request waits on a park the app is holding (then it says so). */
export const ENGINE_HELD_MAX_MS = 30 * 60_000;

/** The words a turn ends on when the hold outlasts that — read by the turn card. */
export const ENGINE_HELD_MESSAGE =
  'Bobble unloaded the model to keep your Mac responsive, and the memory has not come back yet.';
