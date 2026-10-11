/**
 * `googleWorkspace` — THE GOOGLE WORKSPACE CONNECTOR'S SETTINGS, one group of
 * DesktopSettings.
 *
 * The switch and the ticks only. The sign-in itself (the person's own key, the
 * account, the sealed refresh token) lives in `~/.pi/desktop/google.json`
 * (electron/google/google-store.ts), never in this document. Off by default;
 * on but not signed in reads everywhere as "Finish Google setup". Read at
 * every pi spawn (electron/google/google-main.ts publishes PI_DESKTOP_GOOGLE).
 *
 * Pure (the renderer imports it): type, defaults, clamp.
 */
import {
  GOOGLE_SERVICES,
  type GoogleAccess,
  type GoogleService,
} from '@pi-desktop/google-workspace/tool-names';
import { bool, type FeatureSettingsGroup, flatMerge, record } from './feature-group';

export interface GoogleWorkspaceSettings {
  /** The connector itself. Off: only `google status` is in the chat. */
  enabled: boolean;
  /** The services ticked — what the next sign-in asks Google for. All by default. */
  services: GoogleService[];
  /** Read only, or read and write (drafts, events, uploads; sends always ask). */
  access: GoogleAccess;
  /**
   * Gmail READ ONLY, strictly, whatever `access` says (the user, 2026-10-10: "a
   * strict by default read only toggle on messages and emails"). On: no draft
   * or send command, and the sign-in asks Google only to read mail. ON BY DEFAULT.
   */
  mailReadOnly: boolean;
}

export const DEFAULT_GOOGLE_WORKSPACE_SETTINGS: GoogleWorkspaceSettings = {
  enabled: false,
  services: [...GOOGLE_SERVICES],
  access: 'read-write',
  mailReadOnly: true,
};

export function clampGoogleWorkspaceSettings(raw: unknown): GoogleWorkspaceSettings {
  const o = record(raw);
  return {
    enabled: bool(o.enabled, DEFAULT_GOOGLE_WORKSPACE_SETTINGS.enabled),
    services: Array.isArray(o.services)
      ? GOOGLE_SERVICES.filter((s) => (o.services as unknown[]).includes(s))
      : [...DEFAULT_GOOGLE_WORKSPACE_SETTINGS.services],
    access: o.access === 'read' ? 'read' : 'read-write',
    mailReadOnly: bool(o.mailReadOnly, DEFAULT_GOOGLE_WORKSPACE_SETTINGS.mailReadOnly),
  };
}

export const googleWorkspaceSettings: FeatureSettingsGroup<
  'googleWorkspace',
  GoogleWorkspaceSettings
> = {
  key: 'googleWorkspace',
  defaults: DEFAULT_GOOGLE_WORKSPACE_SETTINGS,
  clamp: clampGoogleWorkspaceSettings,
  merge: (current, patch) =>
    patch === undefined ? current : flatMerge(clampGoogleWorkspaceSettings)(current, patch),
};
