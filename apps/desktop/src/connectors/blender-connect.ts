/**
 * BLENDER IN ONE CLICK, the renderer's side: the Blender card's state and its
 * Connect / Disconnect (electron/blender/blender-main.ts does the work).
 *
 * The state is re-read while the card is on screen, because what it says
 * changes outside the app: Blender opening and closing, and a Blender that was
 * open before Connect only picks the bridge up when it is reopened.
 */
import { create } from 'zustand';
import type { BlenderBridgeState } from '../../electron/blender/blender-contract';

interface BlenderConnectStore {
  state: BlenderBridgeState | null;
  busy: boolean;
  /** The last Connect/Disconnect's sentence when it did not work. */
  problem: string | null;
  refresh: () => Promise<void>;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
}

const invoke = (): Window['piDesktop'] | undefined =>
  typeof window === 'undefined' ? undefined : window.piDesktop;

export const useBlenderConnect = create<BlenderConnectStore>((set) => ({
  state: null,
  busy: false,
  problem: null,
  refresh: async () => {
    const s = await invoke()
      ?.invoke('blender:status', undefined)
      .catch(() => null);
    if (s) set({ state: s });
  },
  connect: async () => {
    set({ busy: true, problem: null });
    const r = await invoke()
      ?.invoke('blender:connect', undefined)
      .catch(() => null);
    set({
      busy: false,
      state: r?.state ?? null,
      problem: r === null || r === undefined ? 'Could not reach the app.' : r.ok ? null : r.message,
    });
  },
  disconnect: async () => {
    set({ busy: true, problem: null });
    const r = await invoke()
      ?.invoke('blender:disconnect', undefined)
      .catch(() => null);
    set({ busy: false, state: r?.state ?? null, problem: r?.ok === false ? r.message : null });
  },
}));

/** Whether the card should offer Connect: nothing reaches Blender yet. */
export function blenderNeedsConnect(s: BlenderBridgeState): boolean {
  return !s.connected;
}

/** Whether Blender counts as set up for the gallery's dot (ours or Lab's add-on). */
export function blenderReady(s: BlenderBridgeState): boolean {
  return s.connected || s.labInstalled || s.listening !== 'none';
}

/** The card's one status line. */
export function blenderLine(s: BlenderBridgeState): string {
  if (s.connected) {
    if (s.listening === 'bobble') return 'Connected · Blender is open and answering';
    if (s.listening === 'lab') return "Connected · answering through Blender Lab's add-on for now";
    if (s.running)
      return 'Connected · reopen Blender to finish (it was open before it was connected)';
    return 'Connected · Bobble reaches Blender whenever it is open';
  }
  if (s.listening !== 'none') return "Reaching Blender through Blender Lab's add-on";
  if (!s.hasOpened) return 'Not connected · open Blender once, then Connect';
  return 'Not connected · one click, nothing to set up inside Blender';
}
