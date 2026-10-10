import { describe, expect, it } from 'vitest';
import { migrateAppleApps, routinesUseAppleApps } from './apple-apps-migration';
import {
  appleAppsEnvValue,
  clampAppleAppsSettings,
  DEFAULT_APPLE_APPS_SETTINGS,
} from './features/apple-apps-settings';
import { clampSettings, DEFAULT_SETTINGS, seedFromOnboarding } from './settings-logic';

const tasks = (...t: { prompt: string; name?: string; enabled?: boolean }[]) =>
  JSON.stringify({
    enabled: true,
    tasks: t.map((x, i) => ({
      id: `t${i}`,
      name: x.name ?? 'Task',
      enabled: x.enabled ?? true,
      prompt: x.prompt,
    })),
  });

describe('appleApps settings', () => {
  it('ships OFF, with all six apps ticked so switching on is one click', () => {
    expect(DEFAULT_APPLE_APPS_SETTINGS).toEqual({
      enabled: false,
      apps: ['mail', 'calendar', 'contacts', 'reminders', 'notes', 'messages'],
      migrated: null,
    });
    expect(DEFAULT_SETTINGS.appleApps).toEqual(DEFAULT_APPLE_APPS_SETTINGS);
    expect(clampSettings({}).appleApps.enabled).toBe(false);
  });
  it('clamps an untrusted value: unknown apps dropped, canonical order kept', () => {
    expect(
      clampAppleAppsSettings({ enabled: true, apps: ['notes', 'safari', 'mail'], migrated: 'x' }),
    ).toEqual({ enabled: true, apps: ['mail', 'notes'], migrated: null });
  });
  it('the env a pi spawn gets: the ticked apps when on, empty when off', () => {
    expect(appleAppsEnvValue({ enabled: true, apps: ['calendar', 'notes'], migrated: null })).toBe(
      'calendar,notes',
    );
    expect(appleAppsEnvValue({ enabled: false, apps: ['calendar'], migrated: null })).toBe('');
  });
  it('onboarding carries the choice into the first settings document', () => {
    const base = {
      source: 'neither' as const,
      imports: { mcp: false, theme: false, sessions: false, skills: false },
      theme: { flavor: 'bobble' as const, mode: 'light' as const },
      experience: 'new' as const,
      tutorial: true,
      permissionMode: 'reviewer' as const,
      capabilities: DEFAULT_SETTINGS.capabilities,
      importedSessionCount: 0,
    };
    expect(seedFromOnboarding(base, null).appleApps.enabled).toBe(false);
    const on = seedFromOnboarding({ ...base, appleApps: { enabled: true, apps: ['mail'] } }, null);
    expect(on.appleApps).toEqual({ enabled: true, apps: ['mail'], migrated: null });
  });
});

describe('the one-time migration from "always on"', () => {
  it('keeps the apps on where a switched-on routine uses them (the five that existed; Notes stays off)', () => {
    const decided = migrateAppleApps(
      { theme: {} },
      tasks({ prompt: 'Turn on the "personal" capability, then write me a short brief.' }),
    );
    expect(decided).toEqual({
      enabled: true,
      apps: ['mail', 'calendar', 'contacts', 'reminders', 'messages'],
      migrated: 'kept-on',
    });
  });
  it('turns them off otherwise — and says so, for the tip', () => {
    expect(migrateAppleApps({ theme: {} }, tasks({ prompt: 'Run the test suite.' }))).toEqual({
      ...DEFAULT_APPLE_APPS_SETTINGS,
      migrated: 'turned-off',
    });
    expect(migrateAppleApps({ theme: {} }, null)?.migrated).toBe('turned-off');
  });
  it('happens once: a document that already has the group is left alone', () => {
    expect(
      migrateAppleApps({ appleApps: { enabled: false } }, tasks({ prompt: 'my calendar' })),
    ).toBeNull();
    expect(migrateAppleApps(null, null)).toBeNull();
    expect(migrateAppleApps([], null)).toBeNull();
  });
  it('reads a routine by its old tool names and app words, and skips switched-off ones', () => {
    expect(routinesUseAppleApps(tasks({ prompt: 'call calendar_list_events for today' }))).toBe(
      true,
    );
    expect(routinesUseAppleApps(tasks({ prompt: 'Summarise my unread email' }))).toBe(true);
    expect(routinesUseAppleApps(tasks({ prompt: "What's on my calendar?", enabled: false }))).toBe(
      false,
    );
    expect(routinesUseAppleApps(tasks({ prompt: 'Check the dependencies' }))).toBe(false);
    expect(routinesUseAppleApps('not json')).toBe(false);
  });
});
