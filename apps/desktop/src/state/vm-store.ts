/**
 * The sandbox computer, as the window sees it: its status (pushed by main on
 * every change), what the setup sheet offers, and the few things a person does
 * with it. A change that moves where commands run (switching it on or off, the
 * first setup finishing) restarts pi, because pi reads that at spawn — the same
 * way a Full Access change does.
 */
import type { VmSizes } from '@bobble/vm';
import { create } from 'zustand';
import type { VmSetupInfo, VmStatus } from '../../electron/vm/vm-contract';
import { restartPi } from './pi-connect';
import { usePiStore } from './pi-slice';

interface VmState {
  readonly status: VmStatus | null;
  readonly info: VmSetupInfo | null;
  /** The setup sheet is open. */
  readonly sheetOpen: boolean;
  load: () => Promise<void>;
  loadInfo: () => Promise<VmSetupInfo | null>;
  openSheet: () => void;
  closeSheet: () => void;
  install: (image: string, sizes: VmSizes) => Promise<{ ok: boolean; message?: string }>;
  cancelInstall: () => Promise<void>;
  start: () => Promise<{ ok: boolean; message?: string }>;
  stop: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  setSizes: (s: { memoryMiB?: number; cpus?: number }) => Promise<void>;
  remove: () => Promise<{ ok: boolean; message?: string }>;
}

/** pi reads where commands run at spawn: restart it on the same session. */
async function respawnPi(): Promise<void> {
  try {
    const sessionFile = usePiStore.getState().session?.sessionFile;
    await restartPi(sessionFile !== undefined ? { sessionPath: sessionFile } : {});
  } catch {
    /* the next chat picks it up */
  }
}

/** Whether commands go to the VM, from a status (set up, switched on). */
export function vmInUse(s: VmStatus | null): boolean {
  return (
    s?.enabled === true &&
    (s.phase === 'stopped' ||
      s.phase === 'starting' ||
      s.phase === 'running' ||
      s.phase === 'stopping')
  );
}

let listening = false;

export const useVmStore = create<VmState>((set, get) => ({
  status: null,
  info: null,
  sheetOpen: false,

  load: async () => {
    const status = await window.piDesktop.invoke('vm:status', undefined).catch(() => null);
    set({ status });
    if (!listening) {
      listening = true;
      window.piDesktop.onEvent('vm:changed', (next) => {
        const was = get().status;
        set({ status: next });
        // Set up just now: commands move to it, so pi must know.
        if (was?.phase === 'installing' && next.phase === 'running') void respawnPi();
      });
    }
  },

  loadInfo: async () => {
    const info = await window.piDesktop.invoke('vm:setup-info', undefined).catch(() => null);
    set({ info });
    return info;
  },

  openSheet: () => {
    set({ sheetOpen: true });
    void get().loadInfo();
  },
  closeSheet: () => set({ sheetOpen: false }),

  install: async (image, sizes) => {
    const r = await window.piDesktop
      .invoke('vm:install', { image, sizes })
      .catch((e) => ({ ok: false, message: String(e) }));
    return r;
  },
  cancelInstall: async () => {
    await window.piDesktop.invoke('vm:cancel-install', undefined).catch(() => null);
  },
  start: async () =>
    window.piDesktop
      .invoke('vm:start', undefined)
      .catch((e) => ({ ok: false, message: String(e) })),
  stop: async () => {
    await window.piDesktop.invoke('vm:stop', undefined).catch(() => null);
  },
  setEnabled: async (enabled) => {
    const status = await window.piDesktop.invoke('vm:set-enabled', { enabled }).catch(() => null);
    if (status !== null) set({ status });
    await respawnPi();
  },
  setSizes: async (s) => {
    const status = await window.piDesktop.invoke('vm:set-sizes', s).catch(() => null);
    if (status !== null) set({ status });
  },
  remove: async () => {
    const r = await window.piDesktop
      .invoke('vm:remove', undefined)
      .catch((e) => ({ ok: false, message: String(e) }));
    await respawnPi();
    return r;
  },
}));

if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  window.__pi_vm = () => useVmStore;
}
