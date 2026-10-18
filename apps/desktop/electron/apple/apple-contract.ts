/**
 * The Apple apps connector's IPC — what the renderer asks main about the apps
 * on this Mac. Composed into ../ipc-contract.ts.
 *
 *  - `apple:status`: can Messages history be read (Full Disk Access)?
 *  - `apple:check-access`: "Allow now" — one harmless read per ticked app, so
 *    macOS's Automation questions come up on the page that explains them, not
 *    in the middle of a chat.
 *  - `apple:open-pane`: open the Privacy & Security pane the person needs.
 *
 * The switch itself is the `appleApps` setting (settings:set); main reads it at
 * every pi spawn (apple-apps-main.ts).
 */
import type { AppleApp } from '@pi-desktop/mac-connectors/tool-names';

export type MessagesHistoryState =
  /** chat.db opened: Full Disk Access is on. */
  | 'readable'
  /** chat.db exists and macOS refused it: Full Disk Access is off. */
  | 'needs-full-disk-access'
  /** No chat.db: Messages has never been set up on this Mac. */
  | 'no-database';

export interface AppleAppsStatus {
  /** False off macOS: the connector cannot work there at all. */
  readonly mac: boolean;
  readonly messagesHistory: MessagesHistoryState;
}

export interface AppleAccessResult {
  readonly app: AppleApp;
  readonly ok: boolean;
  /** What went wrong, in words, with what to do (never a raw osascript line). */
  readonly message?: string;
}

export type ApplePane = 'full-disk-access' | 'automation' | 'internet-accounts';

export type AppleInvokeMap = {
  'apple:status': { request: undefined; response: AppleAppsStatus };
  'apple:check-access': {
    request: { apps: AppleApp[] };
    response: { results: AppleAccessResult[] };
  };
  'apple:open-pane': { request: { pane: ApplePane }; response: { ok: boolean } };
  /**
   * The Google accounts the Mac's Mail app holds (their addresses) — how the
   * Google connector knows its account is there, read through Mail rather than
   * through any Google sign-in of Bobble's own.
   */
  'apple:google-accounts': {
    request: undefined;
    response: { accounts: string[]; error?: string };
  };
};

export const APPLE_INVOKE_CHANNELS = [
  'apple:status',
  'apple:check-access',
  'apple:open-pane',
  'apple:google-accounts',
] as const satisfies readonly (keyof AppleInvokeMap)[];
