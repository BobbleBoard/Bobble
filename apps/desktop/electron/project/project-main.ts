/**
 * Main-process project (working-folder) handlers. Owns
 * `~/.bobble/projects.json` — the list of working folders + which one is
 * active. The active project scopes the renderer's pi session cwd + canvas
 * file-tree root; this module only persists the list and runs the native
 * folder picker for "New project". Trusted-sender gated like the other channels.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createLogger, type IpcHandlers, registerIpcHandlers } from '@bobble/shared';
import { dialog, type IpcMain } from 'electron';
import { ensureSandboxDir } from '../sandbox';
import { resolveProjectDir } from '../workspace/project-dir';
import type { ProjectEntry, ProjectInvokeMap } from './project-contract';

const log = createLogger('desktop:project');

/**
 * THE workspace this window last resolved — so a pi instance spawned later
 * inherits it.
 *
 * MEASURED: `createChildBridge` (subagents and corp roles) passed no
 * conversationId and, with no project selected, no cwd either — so every child
 * fell through to the SHARED `~/.bobble/sandbox/default`. A role would then
 * be working in a different directory from the chat that created it, which is
 * the one thing the workspace rule exists to prevent. The user: the workspace covers
 * "all the model's write commands, terminal python etc ... including engineers
 * and subagents".
 */
let lastResolvedWorkspace: string | null = null;
export function currentWorkspaceDir(): string | null {
  return lastResolvedWorkspace;
}

const HOME = os.homedir();
const PROJECTS_PATH = path.join(HOME, '.bobble', 'projects.json');

interface ProjectsDoc {
  version: 1;
  projects: ProjectEntry[];
  activeId: string | null;
  /** Full access for a chat with no folder (see the contract). */
  sandboxFullAccess?: boolean;
}

/** Stable, filesystem-independent id for a folder path (short base36 hash). */
function pathId(abs: string): string {
  let hash = 5381;
  for (let i = 0; i < abs.length; i++) hash = (hash * 33) ^ abs.charCodeAt(i);
  return `p_${(hash >>> 0).toString(36)}`;
}

function projectFor(abs: string): ProjectEntry {
  const clean = abs.replace(/\/+$/, '') || '/';
  return { id: pathId(clean), name: path.basename(clean) || clean, path: clean };
}

function safeRead(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/**
 * True when `project` is set but its working folder no longer exists on disk (or
 * is not a directory). The renderer surfaces this as a "using sandbox" warn on
 * the folder chip: a missing project path makes pi root the conversation at its
 * sandbox rather than HOME (electron/sandbox.ts resolveSessionCwd). `null` (no
 * active project) is never "missing".
 */
function pathMissing(project: ProjectEntry | null): boolean {
  if (project === null) return false;
  try {
    return !fs.statSync(project.path).isDirectory();
  } catch {
    return true; // gone / unreadable → treat as missing
  }
}

/**
 * True when the conversation is (or would be) rooted at the per-conversation
 * SANDBOX rather than a real project — i.e. there is no valid active project:
 * none selected, or the selected one's folder is gone. The composer folder chip
 * reads this to show "Sandbox"/"No project" (blind-test round-2 #2). Distinct
 * from `pathMissing`, which is specifically the "selected but dead" warn.
 */
function usingSandbox(active: ProjectEntry | null): boolean {
  return active === null || pathMissing(active);
}

function readDoc(): ProjectsDoc {
  const raw = safeRead(PROJECTS_PATH);
  if (raw === null) return { version: 1, projects: [], activeId: null };
  try {
    const parsed = JSON.parse(raw) as Partial<ProjectsDoc>;
    const projects = Array.isArray(parsed.projects)
      ? parsed.projects.filter(
          (p): p is ProjectEntry =>
            typeof p?.id === 'string' && typeof p?.name === 'string' && typeof p?.path === 'string',
        )
      : [];
    const activeId =
      typeof parsed.activeId === 'string' && projects.some((p) => p.id === parsed.activeId)
        ? parsed.activeId
        : null;
    return {
      version: 1,
      projects,
      activeId,
      ...(parsed.sandboxFullAccess === true ? { sandboxFullAccess: true } : {}),
    };
  } catch {
    return { version: 1, projects: [], activeId: null };
  }
}

/**
 * The active project's folder path when a valid project is selected AND its
 * folder still exists — else null (no project, or the folder is gone). Used to
 * root EVERY pi spawn (fresh start, chat/branch RESUME, or model-switch respawn)
 * at the active project. Without this, a resumed session respawns with no cwd, so
 * resolveSessionCwd restores the session's OWN recorded cwd — which is the
 * sandbox for any session first created outside a project — and the working dir
 * silently drops back to the sandbox even though the UI still shows the project
 * (The user: "!ls shows a sandbox even though I have Desktop selected").
 */
export function activeProjectPath(): string | null {
  const doc = readDoc();
  const active = doc.projects.find((p) => p.id === doc.activeId) ?? null;
  if (active === null || pathMissing(active)) return null;
  return active.path;
}

/**
 * Is the ACTIVE project in full-access mode?
 *
 * The user asked for a project mode with "full reign and full access … no
 * sandboxing". Read at pi spawn (see buildPiEnv), so the answer is whatever the
 * user last chose for the folder they are working in — and false whenever they
 * are not in a project at all, which is the sandboxed default.
 */
export function activeProjectFullAccess(): boolean {
  const doc = readDoc();
  const active = doc.projects.find((p) => p.id === doc.activeId) ?? null;
  // No folder: the sandbox's own switch (the + menu's Full Access, 2026-11-29).
  if (active === null || pathMissing(active)) return doc.sandboxFullAccess === true;
  return active.fullAccess === true;
}

/**
 * The active project's extra folders that still exist — read at pi spawn
 * (`BOBBLE_ALSO_FOLDERS`): the harness lets the model write there and says where
 * they are. None without a project: a sandboxed chat has only its own folder.
 */
export function activeProjectAlsoFolders(): string[] {
  const doc = readDoc();
  const active = doc.projects.find((p) => p.id === doc.activeId) ?? null;
  if (active === null || pathMissing(active)) return [];
  return (active.alsoFolders ?? []).filter((f) => {
    try {
      return fs.statSync(f).isDirectory();
    } catch {
      return false;
    }
  });
}

function writeDoc(doc: ProjectsDoc): void {
  try {
    fs.mkdirSync(path.dirname(PROJECTS_PATH), { recursive: true });
    fs.writeFileSync(PROJECTS_PATH, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  } catch (error) {
    log.warn('projects write failed', { error: String(error) });
  }
  for (const fn of folderListeners) {
    try {
      fn();
    } catch (error) {
      log.warn('folders listener failed', { error: String(error) });
    }
  }
}

/**
 * Every folder the person has given the model: each project's folder and the
 * folders added beside it. The sandbox computer shares a command's folders only
 * when they are among these (or a chat's own sandbox folder).
 */
export function knownFolders(): string[] {
  const doc = readDoc();
  const out = new Set<string>();
  for (const p of doc.projects) {
    if (!pathMissing(p)) out.add(p.path);
    for (const f of p.alsoFolders ?? []) out.add(f);
  }
  return [...out];
}

const folderListeners = new Set<() => void>();
/**
 * Told whenever the folders change (the working folder, the folders beside it,
 * Full Access): the sandbox computer re-shares what it can see (vm-main.ts).
 */
export function onFoldersChanged(fn: () => void): () => void {
  folderListeners.add(fn);
  return () => folderListeners.delete(fn);
}

/** Add (or reuse) a project for `abs`, persist it as active, and return the doc. */
function activatePath(abs: string): ProjectsDoc {
  const entry = projectFor(abs);
  const doc = readDoc();
  const projects = doc.projects.some((p) => p.id === entry.id)
    ? doc.projects
    : [entry, ...doc.projects];
  const next: ProjectsDoc = { version: 1, projects, activeId: entry.id };
  writeDoc(next);
  return next;
}

const handlers: IpcHandlers<ProjectInvokeMap> = {
  /*
   * ONE workspace decision per chat — the dropdown, or ~/Bobble/<name>. Main
   * resolves it because main owns the filesystem: the directory must EXIST
   * before any tool resolves a relative path against it.
   */
  'project:resolve-workspace': (req) => {
    // Remembered for every pi instance main spawns LATER — subagents and corp
    // roles included. See `currentWorkspaceDir`.

    const path = resolveProjectDir(
      req.selected,
      req.conversationName,
      os.homedir(),
      req.conversationId,
      req.sessionFile !== undefined && req.sessionFile !== ''
        ? { sessionFile: req.sessionFile, resumed: req.resumed === true }
        : undefined,
    );
    // TRACKABILITY: "where did the files go" has cost more runs than any other
    // question here. Say the answer, and what decided it, every time.
    lastResolvedWorkspace = path;
    log.info('workspace resolved', {
      path,
      from: req.selected ? 'project-dropdown' : 'bobble-default',
      name: req.conversationName,
    });
    return { path };
  },
  'project:list': () => {
    // STALE-CLEAR (round-2 #3): on load, an active project whose folder no longer
    // exists is cleared to none so the dead name is never surfaced anywhere; the
    // conversation then defaults to the sandbox and the files panel to "No project
    // selected". Persist the clear so it sticks across restarts.
    let doc = readDoc();
    const current = doc.projects.find((p) => p.id === doc.activeId) ?? null;
    if (current !== null && pathMissing(current)) {
      doc = { ...doc, activeId: null };
      writeDoc(doc);
    }
    const active = doc.projects.find((p) => p.id === doc.activeId) ?? null;
    return {
      projects: doc.projects,
      activeId: doc.activeId,
      activeMissing: pathMissing(active),
      usingSandbox: usingSandbox(active),
      sandboxFullAccess: doc.sandboxFullAccess === true,
    };
  },

  'project:set': (req) => {
    const doc = readDoc();
    // By explicit path (adds it if new); else by an existing id.
    if (typeof req.path === 'string' && req.path.length > 0) {
      const next = activatePath(req.path);
      const project = next.projects.find((p) => p.id === next.activeId) ?? null;
      return {
        project,
        projects: next.projects,
        activeMissing: pathMissing(project),
        usingSandbox: usingSandbox(project),
      };
    }
    const project = doc.projects.find((p) => p.id === req.id) ?? null;
    const next: ProjectsDoc = { ...doc, activeId: project?.id ?? doc.activeId };
    writeDoc(next);
    return {
      project,
      projects: next.projects,
      activeMissing: pathMissing(project),
      usingSandbox: usingSandbox(project),
    };
  },

  'project:new': async (req) => {
    let target = typeof req?.path === 'string' && req.path.length > 0 ? req.path : null;
    if (target === null) {
      const picked = await dialog.showOpenDialog({
        title: 'Choose a project folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        const doc = readDoc();
        const active = doc.projects.find((p) => p.id === doc.activeId) ?? null;
        return {
          project: null,
          projects: doc.projects,
          activeMissing: pathMissing(active),
          usingSandbox: usingSandbox(active),
        };
      }
      target = picked.filePaths[0] ?? null;
    }
    if (target === null) {
      const doc = readDoc();
      const active = doc.projects.find((p) => p.id === doc.activeId) ?? null;
      return {
        project: null,
        projects: doc.projects,
        activeMissing: pathMissing(active),
        usingSandbox: usingSandbox(active),
      };
    }
    const next = activatePath(target);
    const project = next.projects.find((p) => p.id === next.activeId) ?? null;
    log.info('project added', { path: project?.path });
    return {
      project,
      projects: next.projects,
      activeMissing: pathMissing(project),
      usingSandbox: usingSandbox(project),
    };
  },

  'project:clear': () => {
    const doc = readDoc();
    const next: ProjectsDoc = { ...doc, activeId: null };
    writeDoc(next);
    // No active project → always the sandbox.
    return { projects: next.projects, usingSandbox: true };
  },

  /*
   * FULL ACCESS, per project. The user asked for a mode that "gives the model full
   * reign and full access … no sandboxing", drawn in red with a ! in a circle.
   *
   * Persisted on the project rather than globally, because the whole point is
   * that it applies to the folder you deliberately turned it on for and nowhere
   * else. It is read at SPAWN (buildPiEnv decides whether to install the write
   * fence), so the renderer restarts pi after flipping it.
   */
  'project:set-full-access': (req) => {
    const doc = readDoc();
    const projects = doc.projects.map((p) =>
      p.id === req.id ? { ...p, fullAccess: req.fullAccess } : p,
    );
    const next: ProjectsDoc = { ...doc, projects };
    writeDoc(next);
    log.warn('project full access changed', { id: req.id, fullAccess: req.fullAccess });
    return { projects, project: projects.find((p) => p.id === req.id) ?? null };
  },

  'project:pick-folder': async () => {
    const picked = await dialog.showOpenDialog({
      title: 'Choose a working folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || picked.filePaths.length === 0) return { path: null };
    return { path: picked.filePaths[0] ?? null };
  },

  'project:pick-folders': async () => {
    const picked = await dialog.showOpenDialog({
      title: 'Add a folder',
      buttonLabel: 'Add',
      properties: ['openDirectory', 'createDirectory', 'multiSelections'],
    });
    return { paths: picked.canceled ? [] : picked.filePaths };
  },

  'project:set-also-folders': (req) => {
    const doc = readDoc();
    const folders = [...new Set(req.folders.filter((f) => typeof f === 'string' && f !== ''))];
    const projects = doc.projects.map((p) =>
      p.id === req.id
        ? { ...p, ...(folders.length > 0 ? { alsoFolders: folders } : { alsoFolders: [] }) }
        : p,
    );
    writeDoc({ ...doc, projects });
    log.warn('project folders changed', { id: req.id, folders: folders.length });
    return { projects, project: projects.find((p) => p.id === req.id) ?? null };
  },

  'project:set-sandbox-full-access': (req) => {
    const doc = readDoc();
    const next: ProjectsDoc = { ...doc, sandboxFullAccess: req.fullAccess === true };
    writeDoc(next);
    log.warn('sandbox full access changed', { fullAccess: req.fullAccess });
    return { sandboxFullAccess: next.sandboxFullAccess === true };
  },

  'project:project-sandbox': (req) => {
    // A stable per-project sandbox: `~/.bobble/sandbox/project-<id>`. Reusing
    // the conversation-sandbox machinery keeps it inside the fs write-fence and
    // sanitizes the id. Created on demand so resolveSessionCwd accepts it as an
    // explicit (existing) cwd.
    const id = typeof req?.id === 'string' && req.id.length > 0 ? req.id : 'default';
    return { path: ensureSandboxDir(`project-${id}`, HOME) };
  },
};

export function registerProjectIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
): void {
  registerIpcHandlers<ProjectInvokeMap>(ipcMain, handlers, { allowSender });
}
