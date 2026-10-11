/**
 * `appleApps` — THE APPLE APPS CONNECTOR'S SETTINGS, one group of DesktopSettings.
 *
 * The user (2026-10-09): "have the apple stuffs as a connector aswell, rather
 * than having apple stuffs default these two can be offered along with
 * computer use during onboarding". So Mail, Calendar, Contacts, Reminders,
 * Notes and Messages are OFF until the person turns them on — on onboarding's
 * hands-on page, in Settings → Extensions, on the Connectors page or from the
 * composer's + menu. Read at every pi spawn (electron/apple/apple-apps-main.ts
 * publishes `PI_DESKTOP_APPLE_APPS`); a flip respawns the chat's pi when idle.
 *
 * `migrated` records the one-time move from "always on" (see
 * ../apple-apps-migration.ts): what it decided, so the renderer can show its
 * tip once. Absent on a fresh install, which never had the apps on.
 *
 * Pure (the renderer imports it): type, defaults, clamp.
 */
import { APPLE_APPS, type AppleApp } from '@pi-desktop/mac-connectors/tool-names';
import { bool, type FeatureSettingsGroup, flatMerge, record } from './feature-group';

export interface AppleAppsSettings {
  /** The connector itself. Off: only `apple status` is in the chat. */
  enabled: boolean;
  /** The apps ticked, in canonical order. All six by default, so switching on is one click. */
  apps: AppleApp[];
  /**
   * What the one-time migration did for an install that had the apps always
   * on: kept them on (a routine uses them) or turned them off. Null otherwise.
   */
  migrated: 'kept-on' | 'turned-off' | null;
  /**
   * Messages READ ONLY, strictly (the user, 2026-10-10: "a strict by default read
   * only toggle on messages and emails"). On: there is no send command at all —
   * Bobble reads chats and searches them, and puts a reply in its answer for the
   * person to send. ON BY DEFAULT. (Mail only reads already.)
   */
  messagesReadOnly: boolean;
}

export const DEFAULT_APPLE_APPS_SETTINGS: AppleAppsSettings = {
  enabled: false,
  apps: [...APPLE_APPS],
  migrated: null,
  messagesReadOnly: true,
};

export function clampAppleAppsSettings(raw: unknown): AppleAppsSettings {
  const o = record(raw);
  const apps = Array.isArray(o.apps)
    ? APPLE_APPS.filter((a) => (o.apps as unknown[]).includes(a))
    : [...DEFAULT_APPLE_APPS_SETTINGS.apps];
  return {
    enabled: bool(o.enabled, DEFAULT_APPLE_APPS_SETTINGS.enabled),
    apps,
    migrated: o.migrated === 'kept-on' || o.migrated === 'turned-off' ? o.migrated : null,
    messagesReadOnly: bool(o.messagesReadOnly, DEFAULT_APPLE_APPS_SETTINGS.messagesReadOnly),
  };
}

/** The env value for a pi spawn: the apps kept read only (empty = Messages may send, asking). */
export function appleReadOnlyEnvValue(s: AppleAppsSettings): string {
  return s.messagesReadOnly ? 'messages' : '';
}

/** The env value for a pi spawn: the ticked apps when on, empty when off. */
export function appleAppsEnvValue(s: AppleAppsSettings): string {
  return s.enabled ? s.apps.join(',') : '';
}

export const appleAppsSettings: FeatureSettingsGroup<'appleApps', AppleAppsSettings> = {
  key: 'appleApps',
  defaults: DEFAULT_APPLE_APPS_SETTINGS,
  clamp: clampAppleAppsSettings,
  merge: (current, patch) =>
    patch === undefined ? current : flatMerge(clampAppleAppsSettings)(current, patch),
};
