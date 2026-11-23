/**
 * WHICH CHAT A FORK CAME FROM, KEPT BY THE APP.
 *
 * The user (2026-11-22): "when editing a message it duplicated the chat". MEASURED in
 * the sessions folder: an edit of a chat's first message made a second file whose
 * header has no `parentSession` and whose header id differs from the id in its own file
 * name. That is pi's SessionManager opening a path that is not on disk yet
 * (`setSessionFile` → a fresh `newSession()`, path kept): the fork's file is written
 * only with its first message, and pi was restarted onto it before then — so the link
 * back to the chat it came from was dropped, and the sidebar's chain collapsing
 * (fs-handlers `keepChainTips`) saw two unrelated chats with the same title.
 *
 * So the app writes the link down itself when it forks (pi:fork knows both files), and
 * the listing reads it for any file whose header lost it. Nothing in pi's files changes.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export function chatParentsPath(home: string = os.homedir()): string {
  return path.join(home, '.bobble', 'chat-parents.json');
}

/** child session file → the session file it was forked from (absolute paths). */
export function readChatParents(home: string = os.homedir()): Record<string, string> {
  try {
    const raw = JSON.parse(fs.readFileSync(chatParentsPath(home), 'utf8')) as unknown;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string' && v !== '' && k !== v) out[path.resolve(k)] = path.resolve(v);
    }
    return out;
  } catch {
    return {};
  }
}

/** Write down that `child` was forked from `parent`. Returns whether it was new. */
export function recordChatParent(
  child: string,
  parent: string,
  home: string = os.homedir(),
): boolean {
  if (child === '' || parent === '') return false;
  const c = path.resolve(child);
  const p = path.resolve(parent);
  if (c === p) return false;
  const map = readChatParents(home);
  if (map[c] === p) return false;
  try {
    const file = chatParentsPath(home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ ...map, [c]: p }, null, 2)}\n`);
    return true;
  } catch {
    // An unwritable map only costs this fork its place in its chat's row.
    return false;
  }
}

/** A session's parent: its header's, else the one the app wrote down. */
export function parentOf(
  file: string,
  headerParent: string | null,
  parents: Readonly<Record<string, string>>,
): string | null {
  if (headerParent !== null && headerParent !== '') return headerParent;
  return parents[path.resolve(file)] ?? null;
}
