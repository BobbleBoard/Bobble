/**
 * The macOS permissions flow's IPC — composed into ../ipc-contract.ts.
 *
 *  - `permissions:status` — where each permission stands, and whether a grant
 *    is waiting for Bobble to reopen.
 *  - `permissions:start` — the person said yes: raise macOS's own dialog, or
 *    open System Settings at the pane with the guide beside it.
 *  - `permissions:open-settings` — straight to the pane, with the guide.
 *  - `permissions:reset` — forget a grant made for an older copy of Bobble
 *    (it shows as on and does nothing), so macOS asks again.
 *  - `permissions:restart` — reopen Bobble, for the grants that need it.
 *  - `permissions:guide` — "Guide me": boxes over System Settings on where to
 *    click next (never over macOS's own dialogs).
 *  - `permissions:answer` — the person's answer to a sheet main put up.
 *
 * Pushes: `permissions:ask` (main needs a permission for something the person
 * asked for, so the sheet comes up) and `permissions:changed`.
 */
import type { FlowStep, PermissionId, PermissionState } from './catalog';

export interface PermissionStatus {
  readonly state: PermissionState;
  /** Granted in System Settings, but counts only after Bobble reopens. */
  readonly restartPending: boolean;
}

export type PermissionsInvokeMap = {
  'permissions:status': {
    request: undefined;
    response: {
      mac: boolean;
      states: Record<PermissionId, PermissionStatus>;
      /** Each pane's name on THIS Mac (macOS 27 calls Accessibility's "System & App Protection Override"). */
      panes: Record<PermissionId, string>;
    };
  };
  'permissions:start': {
    request: { id: PermissionId; app?: string };
    response: { step: FlowStep; state: PermissionState };
  };
  'permissions:open-settings': {
    request: { id: PermissionId };
    response: { ok: boolean };
  };
  'permissions:reset': {
    request: { id: PermissionId };
    response: { ok: boolean; error?: string };
  };
  'permissions:restart': { request: undefined; response: { ok: boolean } };
  /** Guide me / I'm stuck: System Settings at the pane, with boxes on where to click. */
  'permissions:guide': { request: { id: PermissionId; on?: boolean }; response: { ok: boolean } };
  'permissions:answer': {
    request: { requestId: string; answer: 'yes' | 'no' };
    response: { ok: boolean };
  };
};

export type PermissionsEventMap = {
  'permissions:ask': {
    requestId: string;
    id: PermissionId;
    /** What the person asked for that needs it, in a few words ("use Godot"). */
    context?: string;
    /** The app, for Automation. */
    app?: string;
  };
  'permissions:changed': { id: PermissionId; state: PermissionState; step: FlowStep };
};

export const PERMISSIONS_INVOKE_CHANNELS = [
  'permissions:status',
  'permissions:start',
  'permissions:open-settings',
  'permissions:reset',
  'permissions:restart',
  'permissions:guide',
  'permissions:answer',
] as const satisfies readonly (keyof PermissionsInvokeMap)[];

export const PERMISSIONS_EVENT_CHANNELS = [
  'permissions:ask',
  'permissions:changed',
] as const satisfies readonly (keyof PermissionsEventMap)[];
