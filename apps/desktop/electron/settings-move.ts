/**
 * ~/.pi/desktop → ~/.bobble, ONCE, WITHOUT LOSING ANYTHING.
 *
 * Bobble kept its settings, schedules, connector state, keys and chat sandboxes
 * in ~/.pi/desktop, beside pi's own ~/.pi/agent (which stays where it is). The
 * folder moves to ~/.bobble when the app first runs under its new name.
 *
 * A plain "rename if the new folder is not there yet" was not enough: ~/.bobble
 * can already exist when the move first runs (a test run had made
 * ~/.bobble/checkpoints), and the move would then have skipped, leaving the
 * app on an empty folder. So when both exist the old folder is MERGED in, entry
 * by entry:
 *   - an entry the new folder lacks is moved across by rename;
 *   - two folders of the same name are merged the same way;
 *   - two files of the same name: the old folder's copy is the person's own,
 *     made before the rename, so it takes the name, and the file that appeared
 *     in ~/.bobble since is set aside beside it (".after-rename"), not deleted.
 * Finally the emptied old folder becomes a hidden link to the new one, so chats,
 * cards and schedules saved under the old absolute paths keep working. If
 * anything fails part-way, nothing is lost and the next launch carries on.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmdirSync,
  symlinkSync,
} from 'node:fs';
import path from 'node:path';

const exists = (p: string): boolean => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

/** Move every entry of `from` into `to` (see the header for clashes). */
export function mergeMove(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const src = path.join(from, name);
    const dst = path.join(to, name);
    if (!exists(dst)) {
      renameSync(src, dst);
      continue;
    }
    const s = lstatSync(src);
    const d = lstatSync(dst);
    if (s.isDirectory() && !s.isSymbolicLink() && d.isDirectory() && !d.isSymbolicLink()) {
      mergeMove(src, dst);
      if (readdirSync(src).length === 0) rmdirSync(src);
      continue;
    }
    let aside = `${dst}.after-rename`;
    for (let n = 2; exists(aside); n++) aside = `${dst}.after-rename-${n}`;
    renameSync(dst, aside);
    renameSync(src, dst);
  }
}

/** Carry `<home>/.pi/desktop` over to `<home>/.bobble`. Safe to call on every launch. */
export function moveSettingsFolder(home: string): 'moved' | 'already' | 'none' {
  const oldDir = path.join(home, '.pi', 'desktop');
  const newDir = path.join(home, '.bobble');
  if (!exists(oldDir)) return 'none';
  if (lstatSync(oldDir).isSymbolicLink()) return 'already';
  if (!existsSync(newDir)) renameSync(oldDir, newDir);
  else {
    mergeMove(oldDir, newDir);
    // Something could not move: leave it for the next launch, and no link yet.
    if (readdirSync(oldDir).length > 0) return 'none';
    rmdirSync(oldDir);
  }
  symlinkSync(newDir, oldDir);
  return 'moved';
}
