import type { CanvasController } from '@bobble/canvas';
import type { PiDesktopBridge } from '../../electron/ipc-contract';
import type { usePermissionStore } from '../permissions/permission-store';
import type { useGenStore } from '../state/gen-store';
import type { useHfStore } from '../state/hf-store';
import type { useLlmStore } from '../state/llm-store';
import type { useModelSelectionStore } from '../state/model-selection-store';
import type { useOverviewStore } from '../state/overview-store';
import type { usePiStore } from '../state/pi-slice';
import type { useProjectStore } from '../state/project-store';
import type { useVmStore } from '../state/vm-store';
import type { useSettingsStore } from '../state/settings-store';

declare global {
  interface Window {
    /** Typed IPC surface exposed by electron/preload.ts via contextBridge. */
    piDesktop: PiDesktopBridge;
    /** E2E hook: accessor for the pi Zustand store. Present only when the
     * app was loaded with ?piE2E=1 (see state/pi-connect.ts). */
    __pi_store?: () => typeof usePiStore;
    /** The StoreSink the event router drives — probes raise notifications with it. */
    __pi_sink?: () => import('@bobble/engine').StoreSink;
    __pi_restart?: (opts?: { cwd?: string; sessionPath?: string }) => Promise<unknown>;
    /** The chat's working folder once the first send has made one (E2E). */
    __pi_workspace?: () => string | null;
    __pi_switch_session?: (sessionPath: string) => Promise<unknown>;
    __pi_send?: (text: string, images?: string[]) => Promise<unknown>;
    /** Probe-only: stop the running turn (see pi-connect abortPi). */
    __pi_abort?: () => void;
    /** E2E hook: accessor for the canvas controller (open browser/terminal
     * tabs). Present only when loaded with ?piE2E=1 (see CanvasTabsPanel.tsx). */
    __pi_canvas?: () => CanvasController;
    /** E2E only: the in-app navigation store (deep links, `navigate`). */
    __app_nav?: () => typeof import('../state/app-nav-store').useAppNavStore;
    /** E2E only: the theme store, so probes can flip dark/light. */
    // biome-ignore lint/suspicious/noExplicitAny: probe-only escape hatch
    __pi_theme?: () => any;
    /** E2E hook: recorded canvas shell-out invokes (open-with / reveal /
     * open-external), populated only under ?piE2E=1. The invoke itself is still
     * made — MAIN keeps a probe from launching Finder/Terminal/a browser
     * (electron/canvas/os-open.ts openPolicy; see chat/canvas/native-surfaces.ts). */
    __pi_canvas_ipc?: Array<{ channel: string; req: unknown }>;
    /** E2E hook: accessor for the desktop-settings store. Present only when
     * loaded with ?piE2E=1 (see state/settings-store.ts). */
    __settings_store?: () => typeof useSettingsStore;
    /** E2E hook: accessor for the inference/llm store (drive download +
     * status). Present only when loaded with ?piE2E=1 (see state/llm-store.ts). */
    __llm_store?: () => typeof useLlmStore;
    /** E2E hook: the permission sheet's store (?piE2E=1, permissions/permission-store.ts). */
    __perm_store?: () => typeof usePermissionStore;
    __select_model?: (modelId: string) => Promise<void>;
    /** E2E hook: accessor for the transient model-selection/router store (park a
     * `pendingDownload` to drive the auto-download Dialog). Present only with
     * ?piE2E=1 (see state/model-selection-store.ts). */
    __model_selection_store?: () => typeof useModelSelectionStore;
    /** E2E hook: accessor for the Browse-HF store (inject search results / files
     * without live network). Present only with ?piE2E=1 (see state/hf-store.ts). */
    __hf_store?: () => typeof useHfStore;
    /** E2E hook: accessor for the generation modality-catalog store (read the
     * image/audio/video/3d DTOs). Present only with ?piE2E=1 (see gen-store.ts). */
    __gen_store?: () => typeof useGenStore;
    /** E2E hook: accessor for the project (working-folder) store — set/clear the
     * working folder without a native dialog. Present only with ?piE2E=1 (see
     * state/project-store.ts). */
    __pi_project?: () => typeof useProjectStore;
    __pi_vm?: () => typeof useVmStore;
    /** E2E hook: accessor for the chat overview panel's open state. Present
     * only with ?piE2E=1 (see state/overview-store.ts). */
    __overview_store?: () => typeof useOverviewStore;
  }
}
