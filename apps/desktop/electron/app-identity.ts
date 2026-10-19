/**
 * THE APP IS CALLED BOBBLE, EVERYWHERE THE MAC SHOWS IT.
 *
 * The user (2026-10-17): "all appearances of '@bobble/desktop' need to go
 * as well the app should be identified in all places as 'Bobble'". Electron
 * names the app from package.json's `name`, the workspace package. So:
 *   - the Keychain item read "@bobble/desktop Safe Storage";
 *   - the data folder was "Application Support/@bobble/desktop";
 *   - the app menu's About, Hide and Quit carried that name.
 *
 * main.ts imports this before anything else. Before any module can read a
 * path, it sets the name, then carries the old data folder across once (a
 * rename, so nothing is copied or lost) and points userData at it. Should the
 * move fail, the old folder stays in use, so no data goes missing.
 */
import { existsSync, readdirSync, renameSync, rmdirSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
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

/*
 * THE OLD NAMES STILL WORK. The settings env vars were PI_DESKTOP_*; a shell
 * that still exports one is read as its BOBBLE_* twin unless the new name is
 * set. Children inherit the result, so every process sees the new names.
 */
const OLD_ENV = 'PI_DESKTOP_';
for (const [key, value] of Object.entries(process.env)) {
  if (!key.startsWith(OLD_ENV) || value === undefined) continue;
  const twin = `BOBBLE_${key.slice(OLD_ENV.length)}`;
  if (process.env[twin] === undefined) process.env[twin] = value;
}

/*
 * …AND THE SETTINGS FOLDER. Bobble kept its settings, schedules, connector
 * state and keys in ~/.pi/desktop (beside pi's own ~/.pi/agent, which stays).
 * They move once, by rename, to ~/.bobble. This follows $HOME, so a probe moves
 * only its own throwaway home. If the move fails nothing is lost: the old
 * folder is still there to move next time.
 */
{
  const home = homedir();
  const oldSettings = path.join(home, '.pi', 'desktop');
  const newSettings = path.join(home, '.bobble');
  if (!existsSync(newSettings) && existsSync(oldSettings)) {
    try {
      renameSync(oldSettings, newSettings);
      // Chats, schedules and cards saved before the move name their folders
      // by absolute path under the old one (a chat's sandbox, a presented
      // file). A hidden link keeps every one of those paths working.
      symlinkSync(newSettings, oldSettings);
    } catch {
      /* left where it is; the next launch tries again */
    }
  }
}
