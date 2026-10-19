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
import { existsSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import { moveSettingsFolder } from './settings-move';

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
 * …AND THE SETTINGS FOLDER: ~/.pi/desktop is carried over to ~/.bobble once,
 * merging into one that already exists, with a hidden link left at the old
 * path (settings-move.ts). It follows $HOME, so a probe moves only its own
 * throwaway home. A failure loses nothing; the next launch carries on.
 */
try {
  moveSettingsFolder(homedir());
} catch {
  /* left where it is; the next launch tries again */
}
