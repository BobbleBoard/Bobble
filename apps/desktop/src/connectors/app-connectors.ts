/**
 * THE APP CONNECTORS IN THE RENDERER — Apple apps and Google Workspace, one
 * seam for every surface that shows them (onboarding's hands-on page,
 * Settings → Extensions, the Connectors page, the composer's + menu).
 *
 * Their switches are settings (`appleApps`, `googleWorkspace`); a flip is a
 * settings write plus a respawn of this chat when it is idle
 * (./apply-to-chat.ts). Google's sign-in lives in main (electron/google): this
 * store mirrors its status for the rows and the setup sheet, and every failure
 * comes back as a sentence the sheet shows as it is.
 */

import type { GoogleAccess, GoogleService } from '@bobble/google-workspace/tool-names';
import type { AppleApp } from '@bobble/mac-connectors/tool-names';
import { useMemo } from 'react';
import { create } from 'zustand';
import type { AppleAppsStatus } from '../../electron/apple/apple-contract';
import type { GoogleUiStatus } from '../../electron/google/google-contract';
import type { AppleAppsSettings } from '../../electron/settings/features/apple-apps-settings';
import type { GoogleWorkspaceSettings } from '../../electron/settings/features/google-workspace-settings';
import { useSettingsStore } from '../state/settings-store';
import { applyToThisChat } from './apply-to-chat';

export const APPLE_APPS_ID = 'apple-apps';
export const GOOGLE_WORKSPACE_ID = 'google-workspace';

/** The names the person reads, in the UI's order. */
export const APPLE_APP_LABELS: Readonly<Record<AppleApp, string>> = {
  mail: 'Mail',
  calendar: 'Calendar',
  contacts: 'Contacts',
  reminders: 'Reminders',
  notes: 'Notes',
  messages: 'Messages',
};

/** Each app's bundle id — for its real icon (`mac:app-icon`). */
export const APPLE_APP_BUNDLES: Readonly<Record<AppleApp, string>> = {
  mail: 'com.apple.mail',
  calendar: 'com.apple.iCal',
  contacts: 'com.apple.AddressBook',
  reminders: 'com.apple.reminders',
  notes: 'com.apple.Notes',
  messages: 'com.apple.MobileSMS',
};

export const GOOGLE_SERVICE_LABELS: Readonly<Record<GoogleService, string>> = {
  mail: 'Gmail',
  calendar: 'Calendar',
  drive: 'Drive',
  docs: 'Docs',
  sheets: 'Sheets',
  tasks: 'Tasks',
  contacts: 'Contacts',
};

/** Where an app connector stands, the way the gallery and the + menu read it. */
export type AppConnectorState = 'on' | 'off' | 'needs-setup';

export function appleState(s: AppleAppsSettings): AppConnectorState {
  return s.enabled && s.apps.length > 0 ? 'on' : 'off';
}

/**
 * GOOGLE THROUGH THE MAC. The user (2026-10-17): "we can't be asking a user to
 * set up a google anything, the point is simplicity". So Google's mail, calendar
 * and contacts are read through the Mac's own Mail, Calendar and Contacts —
 * the account goes in once with Apple's sign-in (System Settings → Internet
 * Accounts) — and that is this connector working. A Google key of one's own
 * stays as an advanced option, not a step.
 */
export function googleThroughMac(google: GoogleWorkspaceSettings | undefined): boolean {
  /* Google on IS reading through the Mac: its Mail, Calendar and Contacts are
     passed to the chat for it (apple-apps-settings appleAppsEnvValue), whatever
     the Apple apps switch says. */
  return google?.enabled === true;
}

export function googleState(s: GoogleWorkspaceSettings): AppConnectorState {
  // On reads through the Mac, so on is on; a key of one's own only adds Drive.
  return s.enabled ? 'on' : 'off';
}

/** Natural-language list: "Calendar, Mail and Notes". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The Apple row's status line. Pure. */
export function appleStatusLine(s: AppleAppsSettings, status: AppleAppsStatus | null): string {
  if (!s.enabled) return 'Off';
  if (s.apps.length === 0) return 'On · no apps ticked';
  const names = s.apps.map((a) => APPLE_APP_LABELS[a]);
  const parts = [`On · ${listWords(names)}`];
  if (s.apps.includes('messages') && status !== null) {
    if (status.messagesHistory === 'needs-full-disk-access') {
      parts.push('Messages history needs Full Disk Access');
    } else if (status.messagesHistory === 'no-database') {
      parts.push('Messages is not set up on this Mac');
    }
  }
  return parts.join(' · ');
}

/** The Google row's status line. Pure. */
export function googleStatusLine(
  s: GoogleWorkspaceSettings,
  status: GoogleUiStatus | null,
): string {
  if (!s.enabled) return 'Off';
  if (status?.signedIn !== true) return 'On · through Mail, Calendar and Contacts';
  const missing =
    status.missing.length > 0
      ? ` · Google did not allow ${listWords(status.missing.map((m) => GOOGLE_SERVICE_LABELS[m]))}`
      : '';
  return `On · signed in as ${status.account ?? 'your Google account'}${missing}`;
}

// ── the status store ────────────────────────────────────────────────────────

interface AppConnectorsStore {
  readonly google: GoogleUiStatus | null;
  readonly apple: AppleAppsStatus | null;
  /** The setup sheet is open (one per app — any surface can open it). */
  readonly googleSetupOpen: boolean;
  /** The last thing that went wrong in the sheet, in words. */
  readonly googleError: string | null;
  readonly googleBusy: 'client' | 'sign-in' | 'sign-out' | null;
  refresh: () => Promise<void>;
  openGoogleSetup: () => void;
  closeGoogleSetup: () => void;
  setGoogleClient: (json: string) => Promise<boolean>;
  clearGoogleClient: () => Promise<void>;
  signIn: (services: GoogleService[], access: GoogleAccess) => Promise<boolean>;
  cancelSignIn: () => Promise<void>;
  signOut: () => Promise<void>;
  openLink: (url: string) => void;
}

export const useAppConnectorsStore = create<AppConnectorsStore>((set, get) => ({
  google: null,
  apple: null,
  googleSetupOpen: false,
  googleError: null,
  googleBusy: null,

  refresh: async () => {
    const [google, apple] = await Promise.all([
      window.piDesktop.invoke('google:status', undefined).catch(() => null),
      window.piDesktop.invoke('apple:status', undefined).catch(() => null),
    ]);
    set({ google, apple });
  },

  openGoogleSetup: () => {
    set({ googleSetupOpen: true, googleError: null });
    void get().refresh();
  },
  closeGoogleSetup: () => set({ googleSetupOpen: false, googleError: null }),

  setGoogleClient: async (json) => {
    set({ googleBusy: 'client', googleError: null });
    try {
      const r = await window.piDesktop.invoke('google:set-client', { json });
      set({
        google: r.status,
        googleError: r.ok ? null : (r.error ?? 'That key could not be read.'),
      });
      return r.ok;
    } finally {
      set({ googleBusy: null });
    }
  },

  clearGoogleClient: async () => {
    const r = await window.piDesktop.invoke('google:clear-client', undefined);
    set({ google: r.status, googleError: null });
    applyToThisChat();
  },

  signIn: async (services, access) => {
    set({ googleBusy: 'sign-in', googleError: null });
    try {
      // What the sign-in asks for is also what the chat will use.
      await useSettingsStore
        .getState()
        .update({ googleWorkspace: { services, access, enabled: true } });
      const r = await window.piDesktop.invoke('google:sign-in', { services, access });
      set({
        google: r.status,
        googleError: r.ok ? null : (r.error ?? 'The sign-in did not finish.'),
      });
      if (r.ok) applyToThisChat();
      return r.ok;
    } finally {
      set({ googleBusy: null });
    }
  },

  cancelSignIn: async () => {
    await window.piDesktop.invoke('google:cancel-sign-in', undefined);
  },

  signOut: async () => {
    set({ googleBusy: 'sign-out', googleError: null });
    try {
      const r = await window.piDesktop.invoke('google:sign-out', undefined);
      set({ google: r.status });
      applyToThisChat();
    } finally {
      set({ googleBusy: null });
    }
  },

  openLink: (url) => {
    void window.piDesktop.invoke('google:open-link', { url });
  },
}));

// ── the switches ────────────────────────────────────────────────────────────

/** Change the Apple apps setting and let this chat pick it up. */
export async function setAppleApps(patch: Partial<AppleAppsSettings>): Promise<void> {
  await useSettingsStore.getState().update({ appleApps: patch });
  applyToThisChat();
}

/**
 * Let Bobble read Gmail, Google Calendar and contacts through the Mac: Google
 * on, and the Mac asked once for Mail, Calendar and Contacts. The Apple apps
 * connector is left exactly as the person set it.
 */
export async function turnOnGoogleThroughMac(): Promise<void> {
  if (useSettingsStore.getState().settings.googleWorkspace.enabled !== true) {
    await setGoogleWorkspace({ enabled: true });
  }
  await window.piDesktop
    .invoke('apple:check-access', { apps: ['mail', 'calendar', 'contacts'] })
    .catch(() => undefined);
}

/** Change the Google Workspace setting and let this chat pick it up. */
export async function setGoogleWorkspace(patch: Partial<GoogleWorkspaceSettings>): Promise<void> {
  await useSettingsStore.getState().update({ googleWorkspace: patch });
  applyToThisChat();
}

/**
 * Turn an app connector on or off from a surface that only knows its id (the
 * gallery, the + menu). Turning Google on when it has no sign-in opens the
 * setup sheet — the switch alone cannot make it work.
 */
export async function setAppConnector(id: string, on: boolean): Promise<void> {
  if (id === APPLE_APPS_ID) {
    const s = useSettingsStore.getState().settings.appleApps;
    await setAppleApps(
      on && s.apps.length === 0
        ? {
            enabled: true,
            apps: ['mail', 'calendar', 'contacts', 'reminders', 'notes', 'messages'],
          }
        : { enabled: on },
    );
    return;
  }
  if (id === GOOGLE_WORKSPACE_ID) {
    await setGoogleWorkspace({ enabled: on });
    /* Google arrives through Mail, Calendar and Contacts: the Mac is asked for
       them once, and the connector's own page lists the accounts with Add
       account (the user, 2026-10-22: "manage active account(s) in a list right
       there in the connector"). No sheet over it; its Advanced link opens one. */
    if (on && useAppConnectorsStore.getState().google?.signedIn !== true) {
      await turnOnGoogleThroughMac();
    }
  }
}

/** Both connectors' states, for the gallery and the + menu. */
export function useAppConnectorStates(): Readonly<Record<string, AppConnectorState>> {
  const apple = useSettingsStore((s) => s.settings.appleApps);
  const google = useSettingsStore((s) => s.settings.googleWorkspace);
  const status = useAppConnectorsStore((s) => s.google);
  return useMemo(
    () => ({
      [APPLE_APPS_ID]: appleState(apple),
      [GOOGLE_WORKSPACE_ID]: googleState(google),
    }),
    [apple, google, status],
  );
}
