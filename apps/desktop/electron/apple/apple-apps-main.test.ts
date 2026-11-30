import type { OsascriptRunner } from '@bobble/mac-connectors/osascript';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ shell: { openExternal: vi.fn() } }));
vi.mock('../settings/settings-main', () => ({ readSettings: vi.fn() }));
/* The permission flow loads the computer-use helper, which resolves its path from
   Electron's `app` the moment it loads (53fdbd23); nothing here asks for a permission. */
vi.mock('../permissions/permissions-main', () => ({ startPermission: vi.fn() }));

const { ALLOW_NOW_SCRIPT, checkAppleAccess, messagesHistoryState, PANE_URLS } = await import(
  './apple-apps-main'
);

describe('messagesHistoryState (Full Disk Access, by opening chat.db)', () => {
  const err = (code: string) => Object.assign(new Error(code), { code });
  it('opened and closed: readable', () => {
    const close = vi.fn();
    expect(messagesHistoryState('/x', () => 7, close)).toBe('readable');
    expect(close).toHaveBeenCalledWith(7);
  });
  it('refused: Full Disk Access is off', () => {
    expect(
      messagesHistoryState('/x', () => {
        throw err('EPERM');
      }),
    ).toBe('needs-full-disk-access');
  });
  it('absent: Messages was never set up', () => {
    expect(
      messagesHistoryState('/x', () => {
        throw err('ENOENT');
      }),
    ).toBe('no-database');
  });
});

describe('"Allow now"', () => {
  it('runs one harmless read per app, never Messages (its question waits for the first send)', async () => {
    const scripts: string[] = [];
    const runner: OsascriptRunner = {
      async run(lines) {
        scripts.push(lines.join('\n'));
        return { stdout: '3\n', stderr: '', exitCode: 0, timedOut: false, truncated: false };
      },
    };
    const results = await checkAppleAccess(['calendar', 'messages', 'notes'], runner, 'darwin');
    expect(results).toEqual([
      { app: 'calendar', ok: true },
      { app: 'notes', ok: true },
    ]);
    expect(scripts).toHaveLength(2);
    expect(scripts[0]).toContain('count of calendars');
    expect(ALLOW_NOW_SCRIPT.messages).toBeUndefined();
  });
  it('a refusal comes back in words with where to grant it', async () => {
    const runner: OsascriptRunner = {
      async run() {
        return {
          stdout: '',
          stderr: 'execution error: Not authorized to send Apple events to Mail. (-1743)',
          exitCode: 1,
          timedOut: false,
          truncated: false,
        };
      },
    };
    const [r] = await checkAppleAccess(['mail'], runner, 'darwin');
    expect(r?.ok).toBe(false);
    expect(r?.message).toMatch(/Privacy & Security › Automation/);
  });
  it('the panes are the Privacy & Security ones', () => {
    expect(PANE_URLS['full-disk-access']).toContain('Privacy_AllFiles');
    expect(PANE_URLS.automation).toContain('Privacy_Automation');
  });
});
