import { describe, expect, it } from 'vitest';
import { firstMove, isPermissionId, PERMISSION_IDS, PERMISSIONS } from './catalog';

describe('the permission catalog', () => {
  it('says, for every permission, what yes gives and what no stops', () => {
    for (const id of PERMISSION_IDS) {
      const p = PERMISSIONS[id];
      expect(p.yes.length, id).toBeGreaterThan(0);
      expect(p.no.length, id).toBeGreaterThan(0);
      expect(p.whatMacosShows, id).not.toBe('');
      expect(p.settingsUrl, id).toMatch(/^x-apple\.systempreferences:/);
      expect(p.settingsSteps.length, id).toBeGreaterThan(0);
    }
  });

  it('raises Screen Recording’s dialog only if Bobble never has (macOS shows it once)', () => {
    expect(firstMove('screen-recording', 'denied', false)).toBe('dialog');
    expect(firstMove('screen-recording', 'denied', true)).toBe('settings');
  });

  it('raises Accessibility’s dialog every time: it also puts Bobble in the list', () => {
    expect(firstMove('accessibility', 'denied', true)).toBe('dialog');
  });

  it('asks Allow/Deny only while macOS has not asked; after a no, Settings', () => {
    expect(firstMove('microphone', 'not-asked', false)).toBe('dialog');
    expect(firstMove('microphone', 'denied', true)).toBe('settings');
  });

  it('sends Full Disk Access straight to Settings: macOS has no dialog for it', () => {
    expect(firstMove('full-disk-access', 'denied', false)).toBe('settings');
  });

  it('knows its own ids', () => {
    expect(isPermissionId('screen-recording')).toBe(true);
    expect(isPermissionId('camera')).toBe(false);
  });
});
