/**
 * Whether the chat's OVERVIEW panel is open — the right-hand column of cards
 * (environment, context, outputs, changes, background) that the user asked
 * for on 2026-10-14, after the same panel in other desktop chat apps.
 *
 * A store because the toggle lives in the top bar and the panel beside the
 * canvas, and the two cannot be one component. Remembered across launches in
 * localStorage: whether you keep the overview open is a habit, not a property
 * of one chat, and it costs nothing if the storage is unavailable.
 */
import { create } from 'zustand';

const KEY = 'pd-overview-open-v1';

function readOpen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function writeOpen(open: boolean): void {
  try {
    localStorage.setItem(KEY, open ? '1' : '0');
  } catch {
    // A full or blocked localStorage costs the remembered state, nothing more.
  }
}

interface OverviewState {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** Where the panel sits now: docked beside the chat, or floating over it.
   * The top bar reads it to keep its buttons in the window's corner. */
  placement: 'dock' | 'overlay';
  setPlacement: (placement: 'dock' | 'overlay') => void;
}

export const useOverviewStore = create<OverviewState>((set, get) => ({
  open: readOpen(),
  setOpen: (open) => {
    writeOpen(open);
    set({ open });
  },
  toggle: () => get().setOpen(!get().open),
  placement: 'dock',
  setPlacement: (placement) => {
    if (get().placement !== placement) set({ placement });
  },
}));

// E2E hook, on the same `?piE2E` opt-in as `__pi_store`.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  window.__overview_store = () => useOverviewStore;
}
