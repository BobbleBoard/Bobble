/**
 * THE APPLE APPS CONNECTOR, MAIN'S HALF.
 *
 *  - An env contributor (../pi/pi-env.ts): every pi spawn gets
 *    `BOBBLE_APPLE_APPS` — the ticked apps while the connector is on, empty
 *    while it is off — so mac-connectors registers exactly those tools (or only
 *    `apple status`). Read fresh at each spawn, so a flip plus a respawn is live.
 *  - `apple:status`: whether Messages history can be read. Main opens chat.db
 *    read-only and closes it — no row is read — because Full Disk Access is
 *    granted to the app and only a real open says whether it is on.
 *  - `apple:check-access` ("Allow now"): one harmless read per ticked app
 *    (`count calendars`), so macOS's Automation questions appear on the page
 *    that explains them. Mail and Notes open in the background for a moment.
 *    Messages is not asked here: its Automation question belongs to the first
 *    send, after the person's own Send click.
 *  - `apple:open-pane`: the Privacy & Security pane to turn something on.
 *
 * UNDER A PROBE (`PI_E2E=1`) nothing here touches macOS: no osascript, no
 * System Settings, and the chat.db answer comes from `PI_E2E_APPLE_FDA`
 * (granted | denied | missing) — a look probe must never raise a TCC prompt or
 * open a window on the person's screen.
 */
import { closeSync, openSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import {
  type OsascriptRunner,
  runOsascript,
  systemOsascriptRunner,
} from '@bobble/mac-connectors/osascript';
import {
  APPLE_APPS_ENV,
  APPLE_READ_ONLY_ENV,
  type AppleApp,
} from '@bobble/mac-connectors/tool-names';
import { createLogger, type IpcHandlers, registerIpcHandlers } from '@bobble/shared';
import { type IpcMain, shell } from 'electron';
import { startPermission } from '../permissions/permissions-main';
import { registerPiEnvContributor } from '../pi/pi-env';
import { appleAppsEnvValue, appleReadOnlyEnvValue } from '../settings/features/apple-apps-settings';
import { readSettings } from '../settings/settings-main';
import type {
  AppleAccessResult,
  AppleInvokeMap,
  ApplePane,
  MessagesHistoryState,
} from './apple-contract';

const log = createLogger('desktop:apple-apps');

const underProbe = (): boolean => process.env.PI_E2E === '1';

/** Where Messages keeps its history. */
export function chatDbPath(home: string = homedir()): string {
  return path.join(home, 'Library', 'Messages', 'chat.db');
}

/** Open (and close) chat.db to learn whether Full Disk Access is on. Pure but for `open`. */
export function messagesHistoryState(
  file: string,
  open: (p: string) => number = (p) => openSync(p, 'r'),
  close: (fd: number) => void = closeSync,
): MessagesHistoryState {
  try {
    close(open(file));
    return 'readable';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    return code === 'ENOENT' ? 'no-database' : 'needs-full-disk-access';
  }
}

/** One harmless read per app — the question macOS asks once, asked on purpose. */
export const ALLOW_NOW_SCRIPT: Readonly<Partial<Record<AppleApp, readonly string[]>>> = {
  calendar: ['tell application "Calendar" to return (count of calendars) as text'],
  reminders: ['tell application "Reminders" to return (count of lists) as text'],
  contacts: ['tell application "Contacts" to return (count of groups) as text'],
  mail: ['tell application "Mail" to return (count of accounts) as text'],
  notes: ['tell application "Notes" to return (count of folders) as text'],
};

/** Run "Allow now" for these apps with this runner. Never throws. */
export async function checkAppleAccess(
  apps: readonly AppleApp[],
  runner: OsascriptRunner,
  platform: NodeJS.Platform = process.platform,
): Promise<AppleAccessResult[]> {
  const out: AppleAccessResult[] = [];
  for (const app of apps) {
    const body = ALLOW_NOW_SCRIPT[app];
    if (body === undefined) continue; // Messages: asked at the first send.
    const r = await runOsascript(runner, body, [], app, { platform, timeoutMs: 60_000 });
    out.push(r.error === undefined ? { app, ok: true } : { app, ok: false, message: r.error });
  }
  return out;
}

export const PANE_URLS: Readonly<Record<ApplePane, string>> = {
  'full-disk-access': 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  automation: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  // Apple's own "add an account" pane: its Google sign-in is Apple's, verified
  // by Google, and puts Gmail, Calendar and Contacts into the Mac's apps.
  'internet-accounts': 'x-apple.systempreferences:com.apple.Internet-Accounts-Settings.extension',
};

/**
 * The Gmail accounts in Mail, by address. A Google account added in Internet
 * Accounts shows up in Mail as an IMAP account on Google's server; its user
 * name is the address.
 */
export const GOOGLE_ACCOUNTS_SCRIPT: readonly string[] = [
  'set out to ""',
  'tell application "Mail"',
  'repeat with a in every account',
  'set srv to ""',
  'try',
  'set srv to (server name of a) as text',
  'end try',
  'if srv contains "gmail" or srv contains "google" then',
  'set out to out & ((user name of a) as text) & (character id 30)',
  'end if',
  'end repeat',
  'end tell',
  'return out',
];

/** The addresses out of {@link GOOGLE_ACCOUNTS_SCRIPT}'s output. Pure. */
export function parseGoogleAccounts(stdout: string): string[] {
  return [
    ...new Set(
      stdout
        .split('\u001e')
        .map((a) => a.trim())
        .filter((a) => a.length > 0),
    ),
  ];
}

const handlers: IpcHandlers<AppleInvokeMap> = {
  'apple:status': () => {
    const mac = process.platform === 'darwin';
    if (underProbe()) {
      const fake = process.env.PI_E2E_APPLE_FDA;
      return {
        mac: true,
        messagesHistory:
          fake === 'granted'
            ? 'readable'
            : fake === 'missing'
              ? 'no-database'
              : 'needs-full-disk-access',
      };
    }
    return { mac, messagesHistory: mac ? messagesHistoryState(chatDbPath()) : 'no-database' };
  },
  'apple:check-access': async (req) => {
    if (underProbe()) {
      log.info('apple: allow-now skipped under a probe', { apps: req.apps });
      return {
        results: req.apps.filter((a) => a !== 'messages').map((app) => ({ app, ok: true })),
      };
    }
    return { results: await checkAppleAccess(req.apps, systemOsascriptRunner()) };
  },
  'apple:google-accounts': async () => {
    if (underProbe()) {
      const fake = process.env.PI_E2E_GOOGLE_ACCOUNT;
      return { accounts: fake !== undefined && fake !== '' ? [fake] : [] };
    }
    const r = await runOsascript(systemOsascriptRunner(), GOOGLE_ACCOUNTS_SCRIPT, [], 'mail', {
      timeoutMs: 30_000,
    });
    return r.error === undefined
      ? { accounts: parseGoogleAccounts(r.stdout) }
      : { accounts: [], error: r.error };
  },
  'apple:open-pane': async (req) => {
    // Full Disk Access and Automation go through the guided flow: System
    // Settings with the guide beside it, watching the switch.
    if ((req.pane === 'full-disk-access' || req.pane === 'automation') && !underProbe()) {
      await startPermission(req.pane);
      return { ok: true };
    }
    const url = PANE_URLS[req.pane];
    if (url === undefined) return { ok: false };
    if (underProbe()) {
      log.info('apple: open-pane skipped under a probe', { pane: req.pane });
      return { ok: true };
    }
    try {
      await shell.openExternal(url);
      return { ok: true };
    } catch (error) {
      log.warn('apple: could not open System Settings', { error: String(error) });
      return { ok: false };
    }
  },
};

/** Wire the Apple apps connector into main: its env for every pi spawn, and its IPC. */
export function registerAppleAppsIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
): void {
  registerPiEnvContributor(() => ({
    [APPLE_APPS_ENV]: appleAppsEnvValue(
      readSettings().appleApps,
      readSettings().googleWorkspace.enabled,
    ),
    [APPLE_READ_ONLY_ENV]: appleReadOnlyEnvValue(readSettings().appleApps),
  }));
  registerIpcHandlers<AppleInvokeMap>(ipcMain, handlers, { allowSender });
}
