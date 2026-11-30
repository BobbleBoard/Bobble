/**
 * Sandbox-fenced file tools (blind-test round-2 #2 — the FILE-SPILL root cause).
 *
 * ROOT CAUSE. Round-1 rooted the pi child's *process* cwd at the per-conversation
 * sandbox (`~/.bobble/sandbox/<id>/`), verified with lsof. That is NOT enough:
 * pi's built-in `write`/`edit`/`read`/`ls` tools each bake in a `cwd` at
 * construction (`createXToolDefinition(cwd)`), then resolve a RELATIVE path
 * argument with `resolveToCwd(path, cwd)` — and in the desktop's RPC/`new_session`
 * flow that baked cwd can drift to the user's HOME, so a bare
 * `write {path:"file1.txt"}` lands in `/Users/<you>/file1.txt` instead of the
 * sandbox. Re-pointing the process cwd cannot fix a cwd that was captured
 * elsewhere.
 *
 * FIX. We register OUR OWN `write`/`edit`/`read`/`ls` tools with the SAME names.
 * pi's agent-session merges extension-registered tools OVER the built-ins by name
 * (`_refreshToolRegistry`: built-ins first, then extension tools `set()` on top),
 * so ours win. Each wrapper:
 *   1. resolves a relative path against a WORKSPACE ROOT we control — the
 *      env hint the desktop publishes at spawn, else pi's per-session `ctx.cwd`,
 *      else `process.cwd()` — and NEVER the bare HOME dir (a HOME candidate is
 *      skipped and, if nothing else is valid, a dedicated fallback sandbox dir is
 *      used), and
 *   2. for the MUTATING tools (`write`, `edit`) applies a write fence: the
 *      resolved absolute path must sit inside an allowed root (the workspace root
 *      or the sandbox base) — a `~/…`, `/etc/…`, or `../../…` escape is refused
 *      with an actionable error the model can recover from.
 * `read`/`ls` are only re-rooted (a read never spills a file), so the model can
 * still read an absolute path it was handed.
 *
 * The heavy lifting (actual fs writes, edit hunk matching, read truncation, ls
 * formatting + rendering) is delegated to pi's own tool `execute`, constructed
 * with our resolved root and handed an already-absolute path — so behavior +
 * UI stay identical to the built-ins, we only correct WHERE relative paths land
 * and fence escapes.
 *
 * Gated on `BOBBLE_FS_FENCE=1` (the desktop sets it on every spawn) so a
 * plain CLI `pi` user of this extension keeps the unfenced built-ins.
 *
 * Electron-free (node fs/os/path only) so it stays unit-testable in the harness
 * package.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  createEditToolDefinition,
  createLsToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  type ExtensionAPI,
  type ExtensionContext,
  type ToolDefinition,
} from '@mariozechner/pi-coding-agent';
import type { Static, TSchema } from '@sinclair/typebox';
import { planEdits, planNote } from './edit-plan.js';
import { lookNote, rewriteNote } from './iterate-notes.js';
import { pathForModel } from './workspace-relative.js';

/** Env gate: the desktop sets this on every pi spawn (pi-main buildPiEnv). */
export const FS_FENCE_ENV = 'BOBBLE_FS_FENCE';
/** Env hint carrying the resolved sandbox/project cwd the desktop spawned pi at. */
export const WORKSPACE_ROOT_ENV = 'BOBBLE_WORKSPACE_ROOT';

/** Root under which every conversation's private sandbox lives (mirrors
 * electron/sandbox.ts `sandboxBaseDir`; kept local so this stays electron-free). */
export function sandboxBaseDir(home: string = os.homedir()): string {
  return path.join(home, '.bobble', 'sandbox');
}

/** Strip a trailing separator so root/prefix comparisons are exact. */
function normalizeRoot(p: string): string {
  const abs = path.resolve(p.trim());
  return abs.length > 1 && abs.endsWith(path.sep) ? abs.slice(0, -1) : abs;
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Expand a raw path argument the way pi's `resolveToCwd`/`expandPath` do — drop a
 * leading `@`, expand `~`/`~/…` to HOME — WITHOUT joining to a cwd yet, so the
 * caller can decide the base. Returns an absolute path unchanged.
 */
function expandUserPath(raw: string): string {
  let s = raw.trim();
  if (s.startsWith('@')) s = s.slice(1);
  if (s === '~') return os.homedir();
  if (s.startsWith('~/')) return path.join(os.homedir(), s.slice(2));
  return s;
}

/**
 * A path that is not a path — the model's own tool-call syntax, arriving as an
 * argument value.
 *
 * MEASURED, the Reminders run. A 4B model on the Qwen3.5 XML tool-call template
 * emitted a `write` whose `path` was:
 *
 *   private/var/…/reminders.json\n</parameter>\r\n<parameter=content>\n
 *
 * The closing tag of one parameter and the opening tag of the next, swallowed
 * into the first parameter's value. Nothing rejected it: the fence resolved it,
 * created the directories, and answered "Successfully wrote 433 bytes" — so the
 * model was told its malformed call had WORKED, and the next four calls were
 * empty. A shell would have said "no such file"; we said yes and made one.
 *
 * Refusing is the whole fix. The model can re-emit the call; it cannot recover
 * from being told a broken one succeeded.
 */
const TOOL_CALL_MARKUP = /<\/?(?:parameter|function|tool_call)\b|<\/parameter>|<\|/;

export function malformedPathComplaint(raw: string): string | null {
  if (TOOL_CALL_MARKUP.test(raw)) {
    return `That path is not a path — it contains your own tool-call syntax: ${JSON.stringify(
      raw.slice(0, 120),
    )}. The value of one parameter ran into the next. NOTHING WAS WRITTEN. Re-send the call with each parameter closed before the next one opens, and the path as a plain filename or absolute path with no markup in it.`;
  }
  if (/[\r\n\t]/.test(raw)) {
    return `That path contains a line break or tab: ${JSON.stringify(
      raw.slice(0, 120),
    )}. NOTHING WAS WRITTEN. A path is a single line — put the file body in the content parameter, not in the path.`;
  }
  return null;
}

/**
 * Resolve `raw` against `root`: absolute (or `~`-expanded to absolute) paths pass
 * through (still normalized so `..` segments collapse); a relative path is joined
 * to the workspace root — NEVER to HOME. This is the load-bearing fix for the
 * reported bug: `resolveWorkspacePath("file1.txt", sandbox)` → `<sandbox>/file1.txt`.
 */
export function resolveWorkspacePath(
  raw: string,
  root: string,
  isDir: (p: string) => boolean = isDirectory,
): string {
  const expanded = expandUserPath(raw);
  if (path.isAbsolute(expanded)) return path.resolve(expanded);
  const repaired = repairDroppedRootSlash(expanded);
  if (repaired !== undefined) return repaired;
  const inside = dropOwnRootSegment(expanded, root, isDir);
  if (inside !== undefined) return path.resolve(root, inside);
  return path.resolve(root, expanded);
}

function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * `hi-8/notes.md` inside a working folder that IS `…/hi-8` → `notes.md`.
 *
 * SEEN 2026-09-13 (the user's racing-simulator chat): pi's cwd was ~/Bobble, the
 * chat's own folder ~/Bobble/hi-8 was created on the first message and
 * announced as the working folder, and the model — told both — wrote every
 * file as `hi-8/<name>`. Joined to the root that built ~/Bobble/hi-8/hi-8/…,
 * so its own `open ~/Bobble/hi-8/<name>` found nothing and the canvas could
 * not read a file where the call had named it. A folder nested inside itself
 * is never what was meant; the one case kept is a real `hi-8/hi-8` directory
 * already on disk. Returns the path without the duplicate segment, or
 * undefined when the path does not start with the root's own name.
 */
export function dropOwnRootSegment(
  relative: string,
  root: string,
  isDir: (p: string) => boolean,
): string | undefined {
  const segs = relative.split(/[/\\]+/).filter((s) => s !== '' && s !== '.');
  const own = path.basename(normalizeRoot(root));
  if (segs.length < 2 || own.length === 0 || segs[0] !== own) return undefined;
  if (isDir(path.join(root, own))) return undefined;
  return segs.slice(1).join(path.sep);
}

/**
 * `mkdir -p hi-8/src` inside the working folder `…/hi-8` — the shell's half of
 * {@link dropOwnRootSegment}. SEEN 2026-10-19 (Nanbeige, a Wordle clone): the
 * model's first command was `mkdir -p make-an-as-close-as-possible/src && cd
 * make-an-as-close-as-possible` from inside that very folder. bash is not
 * fenced, so the nested folder now existed — and that turned off the file
 * tools' repair (a real `hi-8/hi-8` is respected), so every later write went a
 * level deeper, a third level once, and `node src/server.js` found nothing.
 * Returns the refusal, or null when the command does not do this (or when the
 * nested folder already exists for real).
 */
export function nestsOwnFolder(
  command: string,
  root: string,
  isDir: (p: string) => boolean = isDirectory,
): string | null {
  const own = path.basename(normalizeRoot(root));
  if (own.length < 3 || isDir(path.join(root, own))) return null;
  const esc = own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(
    `(?:^|[;&|(]\\s*)(mkdir(?:\\s+-[a-zA-Z]+)*|cd)\\s+['"]?(?:\\./)?${esc}(?=[/'"\\s;&|)]|$)`,
  ).exec(command.trim());
  if (m === null) return null;
  const verb = m[1]?.startsWith('cd') === true ? 'cd' : 'mkdir';
  return (
    `Not run: you are already inside \`${own}\` — it is your current directory. ` +
    `\`${verb} ${own}/…\` names a second \`${own}\` folder inside it, and your files ` +
    `would land a level too deep. Leave the folder's name off: \`mkdir -p src\` makes ` +
    `\`${own}/src\`, and \`write src/app.js\` writes there.`
  );
}

/**
 * `cd hi-8 && …` inside the working folder `…/hi-8`: the folder it is already
 * in. REWRITTEN, not refused. MEASURED (Inkling, the fight-game sheet,
 * 2026-11-25): it put `cd workspace &&` in front of every command, the whole
 * command was refused each time ("Not run: you are already inside"), and it
 * read the refusals as broken output: a dozen identical tries at one picture
 * size before the run was stopped. `cd hi-8` becomes `cd .` and `cd hi-8/src`
 * becomes `cd src`, so the rest of the line runs exactly as written. Returns
 * the command and the note for the result, or null when there is no such cd
 * (or a real `hi-8/hi-8` exists, where the cd means what it says).
 */
export function dropOwnFolderCd(
  command: string,
  root: string,
  isDir: (p: string) => boolean = isDirectory,
): { command: string; note: string } | null {
  const own = path.basename(normalizeRoot(root));
  if (own.length < 3 || isDir(path.join(root, own))) return null;
  const esc = own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(^|[;&|(]\\s*)cd\\s+(['"]?)(?:\\./)?${esc}(?:/([^\\s'";&|)]*))?\\2(?=[\\s;&|)]|$)`,
    'g',
  );
  let hit = false;
  const out = command.replace(re, (_m, lead: string, _q: string, sub: string | undefined) => {
    hit = true;
    const rest = (sub ?? '').replace(/\/+$/, '');
    return `${lead}cd ${rest === '' ? '.' : rest}`;
  });
  if (!hit) return null;
  return {
    command: out,
    note:
      `(\`cd ${own}\` was skipped: you are already inside \`${own}\`, so the rest of ` +
      'the command ran from here. Leave the folder name off next time.)',
  };
}

/**
 * Top-level directories that only ever exist AT the filesystem root.
 *
 * Nobody keeps a relative folder called `Users/` or `Applications/` inside their
 * project, so a relative path starting with one of these is a dropped leading
 * slash, not a real relative path.
 */
const ROOT_LEVEL_DIRS = new Set([
  'Users',
  // macOS: /var, /tmp and /etc are symlinks INTO /private, so a dropped slash
  // shows up as `private/var/folders/…` — which joined happily to the workspace
  // and produced `<workspace>/private/var/folders/…/Bobble/reminders.json`.
  'private',
  'Applications',
  'Library',
  'System',
  'Volumes',
  'home',
  'usr',
  'var',
  'etc',
  'opt',
  'tmp',
]);

/**
 * `Users/user/Desktop/game` → `/Users/user/Desktop/game`.
 *
 * The user found the damage this does: "an earlier godot max effort run left a folder
 * on my desktop that is called 'users' and has a hilarious path in it:
 * /Users/user/Desktop/Users/user/Desktop/platformer_game".
 *
 * A single dropped character turns an absolute path into a relative one that
 * resolves happily against the working directory, so nothing errors — it just
 * builds an absurd tree somewhere real and reports success. Joining is the wrong
 * answer whenever the first segment is a directory that only exists at the root:
 * the user's home is not inside their Desktop.
 *
 * Returns undefined when the path is a genuine relative path, leaving the normal
 * join alone.
 */
export function repairDroppedRootSlash(relative: string): string | undefined {
  const first = relative.split(path.sep)[0] ?? '';
  if (!ROOT_LEVEL_DIRS.has(first)) return undefined;
  return path.resolve(path.sep + relative);
}

/*
 * The syntax check now lives in ./syntax-check.ts, so the CORP ROLES can use it
 * too — it was unreachable from `role-agent.ts`, which cannot value-import this
 * file (it pulls the pi barrel). Re-exported here so existing importers and
 * tests are unchanged.
 */
export { type RunSyntaxCheck, syntaxCheckFor, syntaxComplaint } from './syntax-check.js';

import {
  defaultRunSyntaxCheck as runSyntaxCheck,
  syntaxCheckFor,
  syntaxComplaint,
} from './syntax-check.js';

/**
 * Directories under HOME that are never a place to put a user's work, even when
 * something asks for them by name. `Library` is the OS's; a dot-directory is
 * application state.
 */
const HOME_DIRS_OFF_LIMITS = new Set(['Library']);

/**
 * True when `raw` NAMES a destination rather than merely spilling into one.
 *
 * THIS IS THE FIX FOR THE WORST BUG IN THE FILE TOOLS. The fence used to refuse
 * every path outside the workspace and tell the model to "use a relative path
 * like <basename>" — so a model asked for `~/bobble-testbed/corp-run` obediently
 * wrote `corp-run`, which resolved against the working folder and built the whole
 * project at `/Users/user/Desktop/corp-run` instead. Nothing errored. The model
 * reported the path it had been ASKED for, and the user went to that folder and found
 * nothing: "I can't as the user go and see the run even primitively following its
 * instructions going to the folder and the file and pressing f5, won't do
 * anything." The same mechanism built a duplicate tree at
 * `/Users/user/Desktop/bobble-testbed/platformer` and the absurd
 * `/Users/user/Desktop/Users/user/Desktop/platformer_game` the user reported earlier.
 *
 * Silently relocating a user's files is worse than either writing them or
 * refusing. So an ABSOLUTE (or `~`-anchored) path under the user's home is
 * honoured: writing it out in full is what intent looks like, and it is how the
 * user's own instruction reaches the disk. A bare relative name is still fenced
 * to the workspace, which is what the containment was actually for.
 */
/**
 * The workspace-relative path a refused write almost certainly MEANT.
 *
 * Drops leading segments the root already accounts for, because duplicating them
 * is the mistake being corrected. Never drops the last segment — something has to
 * be written — and for a path that shares nothing with the root (`~/evil.txt`,
 * `/tmp/a/b/c.txt`) suggests the bare filename rather than replanting a stranger's
 * directory tree inside the workspace.
 */
export function suggestWorkspaceRelative(raw: string, root: string): string {
  const expanded = expandUserPath(raw);
  const segs = expanded.split(/[/\\]+/).filter((s) => s !== '' && s !== '.');
  if (segs.length === 0) return 'file';
  const rootSegs = new Set(
    normalizeRoot(root)
      .split(/[/\\]+/)
      .filter((s) => s !== ''),
  );
  let i = 0;
  while (i < segs.length - 1 && rootSegs.has(segs[i] ?? '')) i += 1;
  if (i === 0 && path.isAbsolute(expanded)) return segs.at(-1) ?? 'file';
  return segs.slice(i).join('/');
}

/**
 * WHAT A REFUSED PATH IS TOLD — the exact call to make instead, not a folder to
 * guess against.
 *
 * MEASURED, the localconvert run. The old text already named the root:
 *
 *   Refusing to write outside the workspace: "/localconvert/index.html" resolves
 *   to /localconvert/index.html. Write inside the working folder
 *   (/Users/user/bobble-testbed/localconvert). …
 *
 * The model's very next call was `write "localconvert/index.html"` — it read
 * "write inside the working folder (X)" as "put it under X's name" — and every
 * artifact of that run landed in `localconvert/localconvert/`. Naming the root
 * was not enough; the phrasing invited the duplicate. So say the answer: the
 * literal relative path to pass, and the trap not to fall into, with the wrong
 * result spelled out so there is nothing left to infer.
 *
 * This is the same lesson as the `use` tool's dead-end message and the
 * capability's "you now have" — a refusal the model cannot act on correctly is a
 * refusal that sends it somewhere worse.
 */
/**
 * Places a finished thing gets INSTALLED to, as opposed to written in.
 *
 * MEASURED on the LocalConvert benchmark. The task says "a desktop app in my
 * Applications folder", so the model ran `mkdir -p
 * /Applications/LocalConvert.app/Contents/MacOS` — which SUCCEEDED, because
 * bash is not fenced — and then tried to write main.py into it, which was
 * refused, because the file tools are. It was left with an empty app bundle in
 * /Applications, a refused write, and a plan at 0/16, and it stopped.
 *
 * The refusal was correct and useless. There IS a route to what the user asked
 * for: build it in the workspace, then install it with a shell copy, which bash
 * can do. Saying so is the difference between a fence and a dead end — the same
 * lesson this file already learned once about suggesting a relative path.
 */
const INSTALL_DIRS = ['/Applications', '/usr/local/bin', '/opt', '/Library'];

function installDestination(abs: string): string | null {
  const target = normalizeRoot(abs);
  return INSTALL_DIRS.find((d) => target === d || target.startsWith(`${d}${path.sep}`)) ?? null;
}

/** A long absolute path as its last two parts ("…/video/index.html"); a short one as given. */
function shortPath(raw: string): string {
  const parts = raw.split('/').filter((x) => x !== '');
  return raw.length <= 48 || parts.length <= 2 ? `"${raw}"` : `"…/${parts.slice(-2).join('/')}"`;
}

/**
 * A REFUSED WRITE KEEPS ITS TEXT.
 *
 * The user (2026-11-22): "instead of invalidating a potentially minute long file
 * write, write it somewhere, maybe a temporary designated folder, and inform an
 * error and tell it in the error message to move it to where it wants it to be."
 * A refusal used to throw away everything the model had just generated (a 30 KB
 * page is minutes on a local model), and the only way on was to generate it all
 * again. Now the text lands in `.held/` in the workspace, the error names it, and
 * the fix is a `mv` or an `edit` of the kept copy. `.held/` is scratch: the refusals
 * below do not apply inside it, so a kept copy can be fixed a piece at a time.
 */
export const HELD_DIR = '.held';

/** Is `abs` inside the workspace's holding folder? */
export function isHeld(abs: string, root: string): boolean {
  const held = path.join(canonicalPath(root), HELD_DIR);
  const real = canonicalPath(abs);
  return real === held || real.startsWith(`${held}${path.sep}`);
}

/** Keep `content` at `.held/<name>` (never over an earlier one); the path as the model says it, or null. */
export function holdWrite(root: string, abs: string, content: string): string | null {
  try {
    const dir = path.join(root, HELD_DIR);
    fs.mkdirSync(dir, { recursive: true });
    const ext = path.extname(abs);
    const stem = path.basename(abs, ext) || 'file';
    let name = `${stem}${ext}`;
    for (let n = 2; fs.existsSync(path.join(dir, name)); n += 1) name = `${stem}-${n}${ext}`;
    fs.writeFileSync(path.join(dir, name), content);
    return `${HELD_DIR}/${name}`;
  } catch {
    return null;
  }
}

/** The line a refusal ends with when the text was kept: where it is, and the one command that finishes the job. */
export function heldNote(held: string, target: string, why: 'outside' | 'fix' | 'replace'): string {
  const move = `\`mv ${held} ${target}\``;
  if (why === 'outside') {
    return `Your text is kept at \`${held}\`, so nothing is lost: move it into place with ${move}, or to a path of your choosing inside the workspace.`;
  }
  if (why === 'replace') {
    return `Your new version is kept at \`${held}\`, so nothing is lost: if you really mean to replace the file, run ${move}; otherwise \`edit\` only the parts you mean to change.`;
  }
  return `Your text is kept at \`${held}\`, so nothing is lost: fix it there with \`edit\` (do not send it all again), then run ${move}.`;
}

export function outsideWorkspaceRefusal(
  toolName: string,
  raw: string,
  abs: string,
  root: string,
  held: string | null = null,
): string {
  const suggestion = suggestWorkspaceRelative(raw, root);
  const trap = `${path.basename(normalizeRoot(root))}/${suggestion}`;
  const install = installDestination(abs);
  if (install !== null) {
    return (
      `Not written: the file tools write only inside your workspace. Build it there ` +
      `(path "${suggestion}"), get it working, then install it with a shell command: ` +
      `\`cp -R <the built thing> "${install}/"\`. Say where it ended up.` +
      (held === null ? '' : ` ${heldNote(held, suggestion, 'outside')}`)
    );
  }
  if (held !== null) {
    return (
      `Not written: ${shortPath(raw)} is outside your workspace. ${heldNote(held, suggestion, 'outside')} ` +
      'To put it outside the workspace on purpose, copy it there with a shell command and say where it went.'
    );
  }
  /*
   * SHORT AND CLEAN (the user, 2026-11-22, on the old text: "a crazy error message,
   * especially for small models … these paths should never be this convoluted").
   * It used to repeat three long absolute paths. The model needs the one fix.
   */
  void trap;
  return (
    `Not ${toolName === 'write' ? 'written' : toolName === 'edit' ? 'edited' : 'done'}: ${shortPath(raw)} is outside your workspace. ` +
    `Use a path inside it, like "${suggestion}". To put something elsewhere on purpose, ` +
    'make it in the workspace, copy it with a shell command, and say where it went.'
  );
}

export function isNamedDestination(raw: string, abs: string, home: string): boolean {
  const expanded = expandUserPath(raw);
  if (!path.isAbsolute(expanded)) return false;
  const homeRoot = normalizeRoot(home);
  const target = normalizeRoot(abs);
  if (target === homeRoot) return false; // never root work at bare HOME
  if (!target.startsWith(homeRoot + path.sep)) return false;
  const rest = target.slice(homeRoot.length + 1);
  // A DIRECT child of HOME is a dump, not a destination: `~/notes.txt` is the
  // spill this fence exists to stop, while `~/projects/game/main.gd` is a place
  // someone chose. Naming a folder is the difference.
  if (!rest.includes(path.sep)) return false;
  const first = rest.split(path.sep)[0] ?? '';
  return !first.startsWith('.') && !HOME_DIRS_OFF_LIMITS.has(first);
}

/**
 * The path with symlinks resolved, for a path that may not exist yet: the longest
 * existing ancestor is resolved and the rest re-appended. MEASURED 2026-11-22: on
 * macOS `/var` IS `/private/var`, so a write inside the working folder, named one
 * way, was refused against the root named the other way.
 */
export function canonicalPath(p: string): string {
  const abs = normalizeRoot(p);
  let head = abs;
  const tail: string[] = [];
  while (true) {
    try {
      const real = fs.realpathSync.native(head);
      return tail.length === 0 ? real : path.join(real, ...tail.reverse());
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return abs;
      tail.push(path.basename(head));
      head = parent;
    }
  }
}

/**
 * How a tool result names `abs` to the model: relative to the workspace. The path as
 * the model reached it comes first, so `attachments/notes.md` — a link the app put in
 * the workspace to the person's own file (desktop attachments:place) — is said as
 * that, not as where the link leads; then the resolved spellings (macOS's `/var` is
 * `/private/var`).
 */
export function saidPath(abs: string, root: string): string {
  const logical = normalizeRoot(abs);
  const said = pathForModel(logical, normalizeRoot(root));
  if (said !== logical) return said;
  return pathForModel(canonicalPath(abs), canonicalPath(root));
}

/** True when `abs` is `root` itself or nested under it, symlinks resolved on both sides. */
export function isInsideRoots(abs: string, roots: readonly string[]): boolean {
  const targets = [normalizeRoot(abs), canonicalPath(abs)];
  return roots.some((r) => {
    const rs = [r, canonicalPath(r)];
    return targets.some((t) => rs.some((root) => t === root || t.startsWith(root + path.sep)));
  });
}

/**
 * Choose the workspace root a projectless/absolute-free file op resolves against.
 * Priority: the explicit env hint the desktop publishes, then pi's per-session
 * `ctx.cwd`, then the process cwd — each accepted only when it is an existing dir
 * that is NOT the bare HOME dir. When everything collapses to HOME (or nothing is
 * valid) a dedicated fallback sandbox dir is used, so a bare `write foo.txt` can
 * never land in HOME even if pi handed us a HOME cwd.
 */
export function resolveWorkspaceRoot(
  ctxCwd: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): string {
  const homeRoot = normalizeRoot(home);
  const candidates = [env[WORKSPACE_ROOT_ENV], ctxCwd, process.cwd()];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || candidate.length === 0) continue;
    const normalized = normalizeRoot(candidate);
    if (normalized === homeRoot) continue; // never root file ops at bare HOME
    if (isDir(normalized)) return normalized;
  }
  const fallback = path.join(sandboxBaseDir(home), '_fallback');
  try {
    fs.mkdirSync(fallback, { recursive: true });
  } catch {
    // Best effort — if even this fails the caller still gets a non-HOME path.
  }
  return normalizeRoot(fallback);
}

/** The env the desktop names the folders added beside the working folder in (a JSON list). */
export const ALSO_FOLDERS_ENV = 'BOBBLE_ALSO_FOLDERS';

/**
 * The folders the person added beside the working folder (Add a folder…, the user,
 * 2026-11-29: "a single or few folders that by default are the only placed the
 * model can access"). Absolute paths, from the desktop at spawn; none for a plain
 * CLI pi.
 */
export function alsoFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env[ALSO_FOLDERS_ENV];
  if (raw === undefined || raw === '') return [];
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list)
      ? list.filter((f): f is string => typeof f === 'string' && path.isAbsolute(f))
      : [];
  } catch {
    return [];
  }
}

/** The allowed write roots for a resolved workspace root: the root itself, the
 * per-conversation sandbox base (so a sandbox write is always permitted), and the
 * folders added beside it. */
export function allowedWriteRoots(
  root: string,
  home: string = os.homedir(),
  also: readonly string[] = alsoFolders(),
): string[] {
  return [
    normalizeRoot(root),
    normalizeRoot(sandboxBaseDir(home)),
    ...also.map((f) => normalizeRoot(f)),
  ];
}

/** A ToolDefinition with the default (widest) generics — what `registerTool`
 * accepts, and what pi's `createXToolDefinition` factories widen to. */
export type AnyToolDef = ToolDefinition;

/** Read the `path` field off raw tool args (write/edit/read use `path`, ls omits). */
function argPath(params: unknown): string | undefined {
  if (params === null || typeof params !== 'object') return undefined;
  const value = (params as { path?: unknown }).path;
  return typeof value === 'string' ? value : undefined;
}

/**
 * Wrap one pi tool definition so its relative paths resolve against the live
 * workspace root and (when `fence`) escapes are refused. `getRoot` is evaluated
 * per-call from `ctx` so a resumed/switched session's cwd is honored — the tool
 * is registered once but the root is never stale.
 *
 * Only the model-facing fields are carried over (name/description/schema +
 * execute); pi's TUI `renderCall`/`renderResult` are intentionally dropped — the
 * desktop renders tool rows itself and RPC mode never invokes them, and keeping
 * them would fight TypeBox generic variance for no runtime benefit.
 */
/**
 * Strip a MARKDOWN code fence that a model wrapped its file content in.
 *
 * (Nothing to do with the sandbox fence above — this is ``` .)
 *
 * MEASURED: an engineer wrote `scenes/main.tscn` ending in a bare ``` line. Godot
 * cannot parse it, so a scene that was otherwise close to correct failed to load
 * and the run spent its remaining budget repairing the wrong thing. The model had
 * emitted a closing fence without an opening one — the tail of a habit, not a
 * decision — and no amount of prompting reliably suppresses that.
 *
 * Two unambiguous shapes are removed:
 *   - the WHOLE body wrapped: ```lang\n …\n``` → the middle.
 *   - a DANGLING closer: a body whose last non-empty line is exactly ``` with no
 *     opening fence anywhere → drop that line.
 *
 * Anything else is left alone, and `.md` files are skipped entirely: a fence in
 * markdown is content, not an artifact.
 */
/**
 * A REWRITE THAT GUTS AN EXISTING FILE IS ALMOST NEVER INTENDED.
 *
 * MEASURED: asked to fix a 56-line tkinter app, the model rewrote app.py, wrote
 * its own reasoning into the source as it went ("# Wait, it's value=\"Ready\"",
 * "# I'll just rewrite the whole thing carefully"), and abandoned mid-rewrite.
 * What landed was 21 lines with every method gone — handle_drop, convert and
 * main all deleted. It still PARSES, so py_compile is happy; the app is
 * destroyed. The user asked for five bugs fixed and got an empty shell.
 *
 * Generic on purpose: losing most of an existing file in a single write is a
 * mistake in any language and any project, and the model that does it has no
 * idea — it believes it wrote the whole file. Deleting code deliberately is
 * what `edit` is for, which is also more precise.
 *
 * Deliberately conservative, because a false refusal costs real work: it only
 * fires on a file that had real content to lose, and only when MOST of it would
 * go. Returns the refusal text, or null to allow.
 */
/** Definition-ish lines: `def x`, `class X`, `function x`, `export function x`,
 * `const x = (…) =>`. Language-agnostic enough to catch the shape that matters —
 * "this file used to declare things it no longer declares". */
function definitionsIn(body: string): Set<string> {
  const out = new Set<string>();
  for (const line of body.split('\n')) {
    const m =
      /^\s*(?:export\s+)?(?:async\s+)?(?:def|class|function)\s+([A-Za-z_][\w]*)/.exec(line) ??
      /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_][\w]*)\s*=\s*(?:async\s*)?\(/.exec(line);
    if (m?.[1] !== undefined) out.add(m[1]);
  }
  return out;
}

export function guardDestructiveRewrite(
  absPath: string,
  next: string,
  readFile: (p: string) => string | null,
): string | null {
  const before = readFile(absPath);
  if (before === null) return null; // new file — nothing to lose
  const beforeLines = before.split('\n').filter((l) => l.trim() !== '').length;
  if (beforeLines < 25) return null; // too small to have structure worth guarding
  const afterLines = next.split('\n').filter((l) => l.trim() !== '').length;

  /*
   * DEFINITIONS ARE THE REAL SIGNAL, not line count.
   *
   * The first version of this guard only compared line counts at 50%, and a
   * measured rewrite slipped straight through: 38 lines to 29 — 76% retained,
   * comfortably "safe" — while `main()` and the `__main__` block vanished, a
   * method was left half-written ending in `# ...`, and the model's own thinking
   * was in the source as `# Wait, I used self.fmt in __init__`. The file was
   * ruined and the arithmetic said fine.
   *
   * What actually happened is that the file stopped declaring things it used to
   * declare. That is the property to check, and it holds in any language: losing
   * a function you did not mention is a rewrite that ran out, not an edit.
   */
  const lost = [...definitionsIn(before)].filter((d) => !definitionsIn(next).has(d));
  if (lost.length > 0) {
    return (
      `Refusing this write: ${path.basename(absPath)} currently defines ` +
      `${lost.map((d) => `\`${d}\``).join(', ')}, and the version you are writing does not. ` +
      'Dropping a definition you were not asked to remove is almost always a rewrite that ran ' +
      `out partway. NOTHING WAS WRITTEN — ${path.basename(absPath)} on disk is UNCHANGED and ` +
      'intact, exactly as it was before this call. Read it if you want to see it. Use `edit` to ' +
      'change the parts you mean to change; if you really are replacing the file, include every ' +
      'definition you intend to keep.'
    );
  }

  if (afterLines >= beforeLines * 0.5) return null;
  /* THE SAME CONTENT ON FEWER LINES IS NOT A LOSS — MEASURED (the 4B, a math
     spec): pretty JSON rewritten as one line, 160 lines → 1, 3,204 → 3,040
     characters, refused three times; the model then deleted the file. What is
     measured is what is written, without its layout. */
  const dense = (t: string) => t.replace(/\s+/g, '').length;
  if (dense(next) >= dense(before) * 0.5) return null;
  return (
    `Refusing this write: it would cut ${path.basename(absPath)} from ${beforeLines} lines to ` +
    `${afterLines}, deleting most of what is there. That is almost always a rewrite that ran ` +
    `out partway rather than a deliberate deletion. NOTHING WAS WRITTEN — ${path.basename(absPath)} ` +
    'on disk is UNCHANGED and intact, exactly as it was before this call. Read it if you want to ' +
    'see it. If you meant to change part of it, use `edit`, which touches only the lines you name. ' +
    'If you really do mean to replace the whole file, write the COMPLETE new contents in one ' +
    'go, including every function you intend to keep.'
  );
}

/**
 * MARKDOWN ESCAPES THAT LEAKED INTO CODE.
 *
 * MEASURED: a rewrite wrote `self.status\_var.set(...)` into a .py file — the
 * model escaped the underscore the way it would in prose, and the backslash went
 * to disk. The file stopped compiling, so three genuinely correct bug fixes in
 * the same write were worth nothing.
 *
 * Same shape as the code fence this file already strips: an artifact of the
 * model's OUTPUT format reaching a file that is not markdown.
 *
 * ONLY `\_`, deliberately. `\*` looks like the same mistake but is ordinary in
 * a regex (`r"\*"`), and stripping it would corrupt working code — the exact
 * kind of overcorrection this guard exists to prevent. A backslash-underscore
 * has no meaning in Python, JS or TS: it is an invalid string escape and a
 * syntax error outside one. Markdown and LaTeX keep theirs, where it is real.
 */
export function stripMarkdownEscapes(content: string, absPath: string): string {
  if (/\.(md|markdown|mdx|tex|latex)$/i.test(absPath)) return content;
  return content.replace(/\\_/g, '_');
}

export function stripCodeFence(content: string, absPath: string): string {
  if (/\.(md|markdown|mdx)$/i.test(absPath)) return content;
  const lines = content.split('\n');
  const firstIdx = lines.findIndex((l) => l.trim() !== '');
  let lastIdx = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i]?.trim() !== '') {
      lastIdx = i;
      break;
    }
  }
  if (firstIdx === -1 || lastIdx <= firstIdx) return content;
  const first = lines[firstIdx]?.trim() ?? '';
  const last = lines[lastIdx]?.trim() ?? '';
  const opens = /^```[\w+-]*$/.test(first);
  const closes = last === '```';
  // Whole body wrapped → keep the middle.
  if (opens && closes) return lines.slice(firstIdx + 1, lastIdx).join('\n');
  // Dangling closer with no opener anywhere → drop just that line.
  if (closes && !lines.some((l, i) => i < lastIdx && /^```[\w+-]*$/.test(l.trim()))) {
    return [...lines.slice(0, lastIdx), ...lines.slice(lastIdx + 1)].join('\n');
  }
  return content;
}

function fenceTool<S extends TSchema, D>(
  base: ToolDefinition<S, D>,
  fence: boolean,
  getRoot: (ctx: ExtensionContext) => string,
  home: string = os.homedir(),
): AnyToolDef {
  /** The first drawing or page this session writes gets the "look at it now" line. */
  let looked = false;
  const wrapped: AnyToolDef = {
    name: base.name,
    label: base.label,
    description: base.description,
    ...(base.promptSnippet !== undefined ? { promptSnippet: base.promptSnippet } : {}),
    ...(base.promptGuidelines !== undefined ? { promptGuidelines: base.promptGuidelines } : {}),
    parameters: base.parameters,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const root = getRoot(ctx);
      const raw = argPath(params);
      // A malformed call is refused BEFORE resolution — resolving it is what
      // turned tool-call markup into a real directory tree (see above).
      if (raw !== undefined) {
        const malformed = malformedPathComplaint(raw);
        if (malformed !== null) throw new Error(malformed);
      }
      // ls with no `path` → the built-in defaults to "."; make that "." resolve
      // against OUR root by passing the root explicitly.
      const abs = raw === undefined ? root : resolveWorkspacePath(raw, root);
      // Said in the result when the root's own name was dropped from the path,
      // so the model learns where things are instead of nesting the folder.
      const ownName = path.basename(normalizeRoot(root));
      const droppedOwn =
        raw !== undefined &&
        !path.isAbsolute(expandUserPath(raw)) &&
        dropOwnRootSegment(expandUserPath(raw), root, isDirectory) !== undefined;
      if (
        raw !== undefined &&
        fence &&
        !isInsideRoots(abs, allowedWriteRoots(root, home)) &&
        !isNamedDestination(raw, abs, home)
      ) {
        const text = (params as Record<string, unknown>).content;
        const held =
          base.name === 'write' && typeof text === 'string'
            ? holdWrite(root, abs, stripMarkdownEscapes(stripCodeFence(text, abs), abs))
            : null;
        throw new Error(outsideWorkspaceRefusal(base.name, raw, abs, root, held));
      }
      // A kept copy in `.held/` is scratch: no guard below applies to it.
      const scratch = fence && isHeld(abs, root);
      const said0 = (): string => saidPath(abs, root);
      // Hand pi an already-absolute path so its own resolveToCwd is a passthrough
      // and it writes/reads EXACTLY where we fenced.
      const next = { ...(params as Record<string, unknown>), path: abs } as unknown as Static<S>;
      // ...and never let a markdown code fence reach disk (see stripCodeFence).
      const body = (next as Record<string, unknown>).content;
      if (typeof body === 'string') {
        const cleaned = stripMarkdownEscapes(stripCodeFence(body, abs), abs);
        // ...and never let a rewrite silently gut an existing file.
        const destructive = scratch ? null : guardDestructiveRewrite(abs, cleaned, readIfPresent);
        if (destructive !== null) {
          const held = fence ? holdWrite(root, abs, cleaned) : null;
          throw new Error(
            held === null ? destructive : `${destructive}\n${heldNote(held, said0(), 'replace')}`,
          );
        }
        // ...and never let a file that does not parse reach disk (see syntaxComplaint).
        const unparseable = scratch ? null : syntaxComplaint(abs, cleaned, runSyntaxCheck);
        if (unparseable !== null) {
          const held = fence ? holdWrite(root, abs, cleaned) : null;
          throw new Error(
            held === null ? unparseable : `${unparseable}\n\n${heldNote(held, said0(), 'fix')}`,
          );
        }
        (next as Record<string, unknown>).content = cleaned;
      }
      /*
       * AN `edit` CAN BREAK A FILE JUST AS THOROUGHLY AS A `write`.
       *
       * Everything above inspects `params.content` — which only `write` has.
       * `edit` carries `edits: [{oldText,newText}]`, so for its entire life the
       * syntax fence has not applied to it. A guard on one door is not a guard;
       * this file already learned that once, in hang-guard.ts.
       *
       * MEASURED, run 6. engineer-2 wrote src/core/converter.js (6,747 chars,
       * syntax-checked, fine), then `edit`ed it with an oldText of the file's
       * OWN FIRST LINE — `const formats = require('./formats.js');` — which
       * prepended a fresh copy of the module ahead of the original. Every
       * declaration ended up defined twice:
       *
       *   SyntaxError: Identifier 'imageProcessor' has already been declared
       *
       * The conversion core of the product could not be `require`d at all, and
       * the team built the rest of the app, packaged it, and shipped a DMG on
       * top of it. `node --check` exits 1 on that file — the check simply never
       * ran.
       *
       * The edits are pi's to apply, so this verifies the RESULT rather than
       * re-implementing them: snapshot, let it apply, re-read, parse. A file
       * that does not parse is put back exactly as it was and the writer is told
       * why — the same contract `write` has, and the same promise the refusal
       * makes ("NOTHING WAS WRITTEN").
       */
      const checkable =
        fence && !scratch && base.name === 'edit' && syntaxCheckFor(abs) !== undefined;
      const before = checkable ? readIfPresent(abs) : null;
      /*
       * AN EDIT BATCH IS PLACED BEFORE pi SEES IT (see edit-plan.ts): entries off by
       * indentation alone are put at the file's indentation, the ones that match are
       * applied, and only the ones that do not come back. pi alone would discard the
       * whole batch for one wrong entry.
       */
      let planNoteText = '';
      if (base.name === 'edit') {
        const p = next as Record<string, unknown>;
        const edits = Array.isArray(p.edits)
          ? (p.edits as unknown[])
          : typeof p.oldText === 'string' && typeof p.newText === 'string'
            ? [{ oldText: p.oldText, newText: p.newText }]
            : null;
        const current = edits === null ? null : (before ?? readIfPresent(abs));
        const plan = edits !== null && current !== null ? planEdits(current, edits) : null;
        if (
          plan !== null &&
          edits !== null &&
          plan.apply.length > 0 &&
          (plan.left.length > 0 || plan.reindented.length > 0)
        ) {
          p.edits = plan.apply;
          delete p.oldText;
          delete p.newText;
          planNoteText = planNote(plan, edits.length);
        }
      }
      // What a write replaces, for the near-copy note (iterate-notes.ts).
      const prior = fence && base.name === 'write' && !scratch ? readIfPresent(abs) : null;
      let result: Awaited<ReturnType<typeof base.execute>>;
      try {
        result = await base.execute(toolCallId, next, signal, onUpdate as never, ctx);
      } catch (e) {
        /* pi's own errors name the absolute path ("Could not find edits[0] in
         * /var/folders/…/index.html"); the model is told the path it uses. */
        const said = saidPath(abs, root);
        if (e instanceof Error && e.message.includes(abs)) {
          throw new Error(e.message.split(abs).join(said));
        }
        throw e;
      }
      if (checkable) {
        const after = readIfPresent(abs);
        if (after !== null && after !== before) {
          const broke = syntaxComplaint(abs, after, runSyntaxCheck);
          if (broke !== null) {
            if (before !== null) fs.writeFileSync(abs, before);
            throw new Error(broke);
          }
        }
      }
      let iterateNote = planNoteText;
      if (fence && base.name === 'write' && !scratch) {
        const written = (next as Record<string, unknown>).content;
        const copy = typeof written === 'string' ? rewriteNote(prior, written) : null;
        const look = prior === null && !looked ? lookNote(saidPath(abs, root)) : null;
        if (look !== null) looked = true;
        iterateNote = [iterateNote, copy, look]
          .filter((t): t is string => t !== null && t !== '')
          .join('\n');
      }
      const placedNote = iterateNote.length > 0 ? withResultNote(result, iterateNote) : result;
      const noted = droppedOwn
        ? withResultNote(
            placedNote,
            `(\`${ownName}/\` is the working folder itself — inside it, \`${path.relative(root, abs)}\` is enough.)`,
          )
        : placedNote;
      // Paths in the result as the model should say them: relative to the workspace.
      const said = saidPath(abs, root);
      if (base.name !== 'read') return withSaidPath(noted, abs, said);
      const r = noted as unknown as Record<string, unknown>;
      return { ...r, content: withReadPathHeader(said, r.content) } as typeof result;
    },
  };
  return wrapped;
}

/**
 * pi's "Successfully wrote 28387 bytes to /var/…/make-a-landing-page/index.html" as
 * "Wrote index.html (28387 bytes)": the absolute path the model never needs, gone.
 */
function withSaidPath<T>(result: T, abs: string, said: string): T {
  const r = result as unknown as { content?: unknown };
  if (!Array.isArray(r.content)) return result;
  const parts = r.content as Array<Record<string, unknown>>;
  return {
    ...(result as object),
    content: parts.map((p) => {
      if (p?.type !== 'text' || typeof p.text !== 'string') return p;
      const t = String(p.text)
        .replace(
          /^Successfully wrote (\d+) bytes to (\S+)/,
          (_m, n) => `Wrote ${said} (${n} bytes)`,
        )
        .replace(
          /^Successfully replaced (\d+) block\(s\) in (\S+?)\.?$/m,
          (_m, n) => `Edited ${said} (${n} ${n === '1' ? 'change' : 'changes'})`,
        )
        .split(abs)
        .join(said);
      return { ...p, text: t };
    }),
  } as T;
}

/** Append a line to a tool result's first text part (a structural no-op otherwise). */
function withResultNote<T>(result: T, note: string): T {
  const r = result as unknown as { content?: unknown };
  if (!Array.isArray(r.content)) return result;
  const parts = r.content as Array<Record<string, unknown>>;
  const i = parts.findIndex((p) => p?.type === 'text' && typeof p.text === 'string');
  if (i === -1) return result;
  return {
    ...(result as object),
    content: parts.map((p, n) => (n === i ? { ...p, text: `${String(p.text)}\n${note}` } : p)),
  } as T;
}

/**
 * Stamp a `read` result with the absolute path it came from.
 *
 * `write` and `edit` already name their target — "Successfully wrote N bytes to
 * <abs>", "Successfully replaced N block(s) in <abs>" — and those paths are
 * absolute precisely because we hand pi an already-resolved one (see the
 * `next` construction in the wrapper). `read` alone returns the file body and
 * nothing else, so a role that reads five files accumulates five unlabelled
 * blobs and has to infer which is which from the content. That inference is the
 * same class of bug as every other "the harness left it implicit" failure in
 * this file — and it is one line to remove.
 *
 * Also load-bearing for compaction: a stamped blob is provably recoverable from
 * disk, which is what makes it safe to evict first.
 *
 * THE LINE SAYS WHAT FOLLOWS IT (2026-11-15). A bare path, then the body: the
 * reading-layer A/B (Spark-X2.6 4B Q8) read a 34 KB page saved as .html — a
 * path line, then 484 lines of markup — and thought "the read output shows
 * nothing visible except the file path line … read returned empty", and went
 * to grep. The header now says how many lines and characters are below it, and
 * an empty file says it is empty, so "empty" is never an inference.
 */
export function withReadPathHeader(abs: string, content: unknown): unknown {
  if (!Array.isArray(content)) return content;
  const parts = content as Array<Record<string, unknown>>;
  /* A PICTURE IS A PICTURE: pi's text part for it is "Read image file [image/png]",
     which the line count turned into "1 line, 27 characters, below" (SEEN 2026-11-22). */
  if (parts.some((p) => p?.type === 'image')) {
    return [
      { type: 'text', text: `${abs} — a picture, below.` },
      ...parts.filter((p) => p?.type !== 'text' || !/^Read image file/.test(String(p.text))),
    ];
  }
  const i = parts.findIndex((p) => p?.type === 'text' && typeof p.text === 'string');
  // An image read has no text part to prefix — give it its own.
  if (i === -1) return [{ type: 'text', text: abs }, ...parts];
  return parts.map((p, n) =>
    n === i ? { ...p, text: `${readHeader(abs, String(p.text))}\n${String(p.text)}` } : p,
  );
}

/** `<abs> — 484 lines, 34,334 characters, below:` (or that the file is empty). */
export function readHeader(abs: string, body: string): string {
  if (body.trim() === '') return `${abs} — this file is empty.`;
  const lines = body.split('\n').length;
  const n = (x: number) => x.toLocaleString('en-US');
  return `${abs} — ${n(lines)} ${lines === 1 ? 'line' : 'lines'}, ${n(body.length)} characters, below:`;
}

/** Read a file, or null if it is not there — the shape both guards want. */
function readIfPresent(p: string): string | null {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Spawn a syntax checker. ONE definition, used by both the `write` path and the
 * post-`edit` verification — the bug this exists to prevent was exactly two
 * mutation paths disagreeing about whether files get parsed.
 *
 * ELECTRON_RUN_AS_NODE=1 here is the deliberate INVERSE of cleanChildEnv, and
 * for the opposite reason. The model's own commands must not inherit it (it
 * breaks any Electron they launch); this one must have it, because the binary
 * being spawned is `process.execPath` — our own runtime — and we want it to
 * behave as node rather than start an app. Harmless under a plain node, which
 * ignores it.
 */

export interface SandboxFsOptions {
  /** Override the workspace-root resolver (tests). Default: {@link resolveWorkspaceRoot}. */
  readonly getRoot?: (ctx: ExtensionContext) => string;
  /** Injected HOME (tests). */
  readonly home?: string;
  /**
   * A last layer over each fenced tool, applied at registration — the office
   * formats hang here (office-tool.ts withOfficeFormats): a `write` to a .pptx
   * becomes the pipeline making one, an `edit` of it a pipeline edit, a `read`
   * its outline. The fence underneath is unchanged.
   */
  readonly wrap?: (tool: AnyToolDef) => AnyToolDef;
}

/**
 * Build the four fenced tool definitions (`write`, `edit`, `read`, `ls`). `write`
 * and `edit` are fenced (mutations); `read` and `ls` are only re-rooted. Exposed
 * for unit tests, which pass a fixed `getRoot` + injected pi operations.
 */
export function createSandboxFileTools(options: SandboxFsOptions = {}): AnyToolDef[] {
  const home = options.home ?? os.homedir();
  const getRoot =
    options.getRoot ??
    ((ctx: ExtensionContext) => resolveWorkspaceRoot(ctx.cwd, process.env, home));
  // Each pi definition is constructed with a placeholder cwd — the wrapper always
  // passes an already-absolute path, so this cwd is never actually consulted.
  const placeholder = normalizeRoot(sandboxBaseDir(home));
  return [
    fenceTool(createWriteToolDefinition(placeholder), true, getRoot, home),
    fenceTool(createEditToolDefinition(placeholder), true, getRoot, home),
    fenceTool(createReadToolDefinition(placeholder), false, getRoot, home),
    fenceTool(createLsToolDefinition(placeholder), false, getRoot, home),
  ];
}

/**
 * Register the sandbox-fenced file tools, overriding pi's built-ins by name.
 * No-op unless `BOBBLE_FS_FENCE=1` — a plain CLI `pi` user keeps the built-ins.
 * Returns true when the override was installed (for tests / telemetry).
 */
export function registerSandboxFileTools(
  pi: ExtensionAPI,
  options: SandboxFsOptions & { env?: NodeJS.ProcessEnv } = {},
): boolean {
  const env = options.env ?? process.env;
  if (env[FS_FENCE_ENV] !== '1') return false;
  for (const tool of createSandboxFileTools(options)) {
    pi.registerTool(options.wrap !== undefined ? options.wrap(tool) : tool);
  }
  return true;
}
