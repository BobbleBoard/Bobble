/**
 * THE APP IS CALLED BOBBLE, EVERYWHERE THE MAC SHOWS IT.
 *
 * The user (2026-10-17): "all appearances of '@pi-desktop/desktop' need to go
 * as well the app should be identified in all places as 'Bobble'". Electron
 * names the app from package.json's `name`, the workspace package. So:
 *   - the Keychain item read "@pi-desktop/desktop Safe Storage";
 *   - the data folder was "Application Support/@pi-desktop/desktop";
 *   - the app menu's About, Hide and Quit carried that name.
 *
 * main.ts imports this before anything else. Before any module can read a
 * path, it sets the name, then carries the old data folder across once (a
 * rename, so nothing is copied or lost) and points userData at it. Should the
 * move fail, the old folder stays in use, so no data goes missing.
 */
import { existsSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

export const APP_NAME = 'Bobble';

app.setName(APP_NAME);

/*
 * A data folder given on the command line is the caller's: the probes pass
 * `--user-data-dir` for a throwaway one, and `appData` comes from the Mac's
 * user record, not $HOME. Overriding it put a probe in the person's real
 * folder, so a launch with one, or under a probe, leaves the path alone and
 * moves nothing.
 */
const pinned = app.commandLine.hasSwitch('user-data-dir') || process.env.PI_E2E === '1';
if (!pinned) {
  const appData = app.getPath('appData');
  const legacy = path.join(appData, '@pi-desktop', 'desktop');
  const target = path.join(appData, APP_NAME);
  if (!existsSync(target) && existsSync(legacy)) {
    try {
      renameSync(legacy, target);
      const parent = path.dirname(legacy);
      if (readdirSync(parent).length === 0) rmdirSync(parent);
    } catch {
      /* the old folder stays in use (below) */
    }
  }
  app.setPath('userData', existsSync(target) || !existsSync(legacy) ? target : legacy);
}
