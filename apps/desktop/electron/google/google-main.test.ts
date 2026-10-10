import { SCOPE } from '@pi-desktop/google-workspace/scopes';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { on: vi.fn() },
  safeStorage: null,
  shell: { openExternal: vi.fn() },
}));
vi.mock('../settings/settings-main', () => ({ readSettings: vi.fn() }));

const { usableServices } = await import('./google-main');

describe('which services a chat gets', () => {
  it('ticked in Settings, asked for at sign-in, and granted by Google — all three', () => {
    const account = {
      services: ['mail', 'calendar', 'drive'] as const,
      scopes: [SCOPE.gmailRead, SCOPE.driveRead],
      access: 'read' as const,
    };
    // Calendar was asked for but not granted; Tasks is ticked but was never asked for.
    expect(
      usableServices(['mail', 'calendar', 'drive', 'tasks'], {
        ...account,
        services: [...account.services],
      }),
    ).toEqual(['mail', 'drive']);
    expect(usableServices(['mail'], undefined)).toEqual([]);
  });
});
