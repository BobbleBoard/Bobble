/**
 * THE ONE-TIME MOVE FROM "ALWAYS ON" TO A SWITCH.
 *
 * Before 2026-10-09 the Apple apps (Mail, Calendar, Contacts, Reminders,
 * Messages) were on for everyone, with no setting. Now they are a connector,
 * off by default. A person who already relied on them should not find a
 * morning brief that quietly stopped working, and a person who never used them
 * should not keep them on just because they once were.
 *
 * So, once, for a settings document written before the switch existed (it has
 * no `appleApps` key): the apps stay ON only if a scheduled routine that is
 * switched on uses them — it names the old `personal` capability, an old tool
 * name, or the apps by name — with the five apps that existed then ticked (Notes
 * is new, so it stays unticked). Otherwise they are off. Either way `migrated`
 * says which, and the renderer shows a one-time tip saying the apps are a
 * switch now and where it is.
 *
 * A fresh install (no settings.json at all) is not migrated: it never had the
 * apps on, and its defaults are already off.
 *
 * Pure: the caller reads the two files and writes the result.
 */
import {
  APPLE_APPS_BEFORE_NOTES,
  LEGACY_APPLE_TOOL_ALIASES,
} from '@pi-desktop/mac-connectors/tool-names';
import type { AppleAppsSettings } from './features/apple-apps-settings';
import { DEFAULT_APPLE_APPS_SETTINGS } from './features/apple-apps-settings';

/** Words in a routine's prompt that mean it reads the Apple apps. */
const USES_APPLE = new RegExp(
  [
    '\\bpersonal\\b',
    ...Object.keys(LEGACY_APPLE_TOOL_ALIASES).map((n) => `\\b${n}\\b`),
    '\\b(calendar|e-?mails?|mail|inbox|i?messages?|texts?|reminders?|contacts?)\\b',
  ].join('|'),
  'i',
);

/** Does any switched-on routine in scheduled-tasks.json use the Apple apps? */
export function routinesUseAppleApps(scheduledTasksJson: string | null): boolean {
  if (scheduledTasksJson === null) return false;
  let doc: unknown;
  try {
    doc = JSON.parse(scheduledTasksJson);
  } catch {
    return false;
  }
  const tasks = (doc as { tasks?: unknown })?.tasks;
  if (!Array.isArray(tasks)) return false;
  return tasks.some((t) => {
    const task = t as { enabled?: unknown; prompt?: unknown; name?: unknown };
    if (task.enabled === false) return false;
    const text = `${typeof task.name === 'string' ? task.name : ''}\n${typeof task.prompt === 'string' ? task.prompt : ''}`;
    return USES_APPLE.test(text);
  });
}

/**
 * The `appleApps` group an existing document should get, or null when there is
 * nothing to migrate (no document, or it already has the group).
 */
export function migrateAppleApps(
  rawSettings: unknown,
  scheduledTasksJson: string | null,
): AppleAppsSettings | null {
  if (rawSettings === null || typeof rawSettings !== 'object' || Array.isArray(rawSettings)) {
    return null;
  }
  if ('appleApps' in rawSettings) return null;
  if (routinesUseAppleApps(scheduledTasksJson)) {
    return {
      enabled: true,
      apps: [...APPLE_APPS_BEFORE_NOTES],
      migrated: 'kept-on',
      // Kept on, and still read only: an unattended routine can never send anyway.
      messagesReadOnly: true,
    };
  }
  return { ...DEFAULT_APPLE_APPS_SETTINGS, enabled: false, migrated: 'turned-off' };
}
