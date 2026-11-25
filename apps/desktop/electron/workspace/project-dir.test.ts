/**
 * THE DROPDOWN IS THE END ALL BE ALL.
 *
 * The user: "if they have a project selected that dropdown right there is the end all
 * be all, everything is THAT DROPDOWN'S SELECTION. always always always nothing
 * competes with that." Otherwise ~/Bobble/<conversation name>.
 */
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bobbleProjectPath,
  chatWorkspacesPath,
  conversationNameFrom,
  inheritChatWorkspace,
  projectSlug,
  readChatWorkspaces,
  resolveProjectDir,
} from './project-dir';

/*
 * A TEMP HOME, NEVER THE REAL ONE. `resolveProjectDir` CREATES the directory, so
 * an earlier version of this file — which passed '/Users/user' — quietly made
 * ~/Bobble/godot-game-demo and ~/Bobble/sales-data-tool in the user's home every
 * time the suite ran. I found them while hunting a leak in the app, and they
 * were mine. A test that writes outside its sandbox is the same silent-damage
 * shape this whole module exists to prevent.
 */
const HOME = mkdtempSync(join(tmpdir(), 'bobble-home-'));

describe('resolveProjectDir', () => {
  it('uses the selected project EXACTLY, whatever it is', () => {
    // A selected project is used verbatim — inside the temp home so the test
    // cannot create directories anywhere real.
    const picked = join(HOME, 'Desktop');
    const spaced = join(HOME, 'work', 'my app');
    expect(resolveProjectDir(picked, 'anything', HOME)).toBe(picked);
    expect(resolveProjectDir(spaced, 'anything', HOME)).toBe(spaced);
  });

  /* The model's folder is `workspace` inside the chat's titled folder (2026-11-22). */
  it('falls back to ~/Bobble/<name>/workspace only when there is NO project', () => {
    expect(resolveProjectDir(null, 'Godot game demo', HOME)).toBe(
      join(HOME, 'Bobble', 'godot-game-demo', 'workspace'),
    );
    expect(resolveProjectDir('', 'Godot game demo', HOME)).toBe(
      join(HOME, 'Bobble', 'godot-game-demo', 'workspace'),
    );
    expect(resolveProjectDir('   ', 'Sales Data Tool', HOME)).toBe(
      join(HOME, 'Bobble', 'sales-data-tool', 'workspace'),
    );
  });
});

describe('projectSlug — this is a folder a human opens in Finder', () => {
  it('stays readable: spaces become hyphens, not nothing', () => {
    expect(projectSlug('Godot game demo')).toBe('godot-game-demo');
    expect(projectSlug('Sales   Data  Tool')).toBe('sales-data-tool');
  });

  it('cannot escape the base directory', () => {
    expect(projectSlug('../../etc/passwd')).not.toContain('/');
    expect(projectSlug('../../etc/passwd')).not.toMatch(/^\./);
    expect(projectSlug('...')).toBe('untitled');
    expect(projectSlug('/')).toBe('untitled');
  });

  it('never yields an empty segment', () => {
    expect(projectSlug('')).toBe('untitled');
    expect(projectSlug('!!!')).toBe('untitled');
  });

  it('is deterministic and length-capped', () => {
    expect(projectSlug('a'.repeat(200)).length).toBeLessThanOrEqual(60);
    expect(projectSlug('Same Name')).toBe(projectSlug('Same Name'));
  });

  it('bobbleProjectPath lands under ~/Bobble', () => {
    expect(bobbleProjectPath('My Deck', HOME)).toBe(join(HOME, 'Bobble', 'my-deck'));
  });
});

describe('duplicate chat names get their own folders', () => {
  /*
   * Chat titles are GENERATED, so collisions are ordinary — "Godot game demo"
   * came up repeatedly in one afternoon of testing. Sharing a directory would
   * let a second chat overwrite the first one's work silently, which is the same
   * shape as every other path bug in this harness.
   */
  const tmp = mkdtempSync(join(tmpdir(), 'bobble-dirs-'));

  it('gives a second chat with the same title its own -2 folder', () => {
    const a = resolveProjectDir(null, 'Godot game demo', tmp, 'chat-a');
    const b = resolveProjectDir(null, 'Godot game demo', tmp, 'chat-b');
    expect(a).not.toBe(b);
    expect(a.endsWith('godot-game-demo/workspace')).toBe(true);
    expect(b.endsWith('godot-game-demo-2/workspace')).toBe(true);
  });

  it('is STABLE — the same chat always lands in the same folder', () => {
    const first = resolveProjectDir(null, 'Sales tool', tmp, 'chat-x');
    const again = resolveProjectDir(null, 'Sales tool', tmp, 'chat-x');
    expect(again).toBe(first);
  });

  it('adopts a folder the user made by hand rather than skipping past it', () => {
    // The projectless base is <home>/Bobble/<slug>.
    mkdirSync(join(tmp, 'Bobble', 'hand-made'), { recursive: true });
    expect(resolveProjectDir(null, 'hand made', tmp, 'chat-h')).toBe(
      join(tmp, 'Bobble', 'hand-made', 'workspace'),
    );
  });

  it('a SELECTED project is never slugged or de-duplicated', () => {
    // The dropdown is verbatim: two chats on one project share it, by design.
    const p = join(tmp, 'A Real Project');
    expect(resolveProjectDir(p, 'anything', tmp, 'chat-1')).toBe(p);
    expect(resolveProjectDir(p, 'anything', tmp, 'chat-2')).toBe(p);
  });
});

describe('the placeholder folder is renamed when the title arrives', () => {
  /*
   * MEASURED on the first clean run: a chat is nameless at its first turn (the
   * harness derives a title from the first message), so the folder is created as
   * `new-chat` and the real name lands seconds later. Without a rename the chat
   * ends up with TWO folders and its work split across them.
   */
  const tmp = mkdtempSync(join(tmpdir(), 'bobble-rename-'));

  it('renames new-chat to the real title while it is still empty', () => {
    const first = resolveProjectDir(null, 'new chat', tmp, 'chat-r');
    expect(first).toBe(join(tmp, 'Bobble', 'new-chat', 'workspace'));

    const renamed = resolveProjectDir(null, 'Todo CLI tool', tmp, 'chat-r');
    expect(renamed).toBe(join(tmp, 'Bobble', 'todo-cli-tool', 'workspace'));
    expect(existsSync(join(tmp, 'Bobble', 'new-chat'))).toBe(false);
  });

  it('does NOT move work that already exists — the name is cosmetic by then', () => {
    const dir = resolveProjectDir(null, 'new chat', tmp, 'chat-busy');
    writeFileSync(join(dir, 'main.py'), 'print(1)');
    const after = resolveProjectDir(null, 'Some Real Title', tmp, 'chat-busy');
    // A fresh folder for the new name; the written file stays where the model put it.
    expect(existsSync(join(dir, 'main.py'))).toBe(true);
    expect(after).not.toBe(dir);
  });

  it("never steals another chat's placeholder", () => {
    resolveProjectDir(null, 'new chat', tmp, 'chat-owner');
    const other = resolveProjectDir(null, 'Different Title', tmp, 'chat-thief');
    expect(other).toBe(join(tmp, 'Bobble', 'different-title', 'workspace'));
    expect(existsSync(join(tmp, 'Bobble', 'new-chat'))).toBe(true);
  });
});

describe('conversationNameFrom — the name exists before any tool runs', () => {
  /*
   * The generated title reads better but arrives too late: it is derived FROM
   * the first message, and by then a corp run has written into the placeholder,
   * which correctly blocks the rename. Every clean run ended stuck at
   * ~/Bobble/new-chat. The first message is available at send.
   */
  it('takes the first few words, not the whole sentence', () => {
    expect(
      conversationNameFrom(
        'Ask the manager to build a small command line todo list tool in python, with add, list, done and remove',
      ),
    ).toBe('Ask the manager to build');
    // The bug this replaces produced a sixty-character directory.
    expect(
      projectSlug(conversationNameFrom('Build a small command line todo tool in python')).length,
    ).toBeLessThan(40);
  });

  it('drops throat-clearing so the name is about the work', () => {
    expect(conversationNameFrom('please build me a todo app')).toBe('build me a todo app');
    expect(conversationNameFrom('Can you make a slideshow about ferns')).toBe(
      'make a slideshow about ferns',
    );
  });

  it('falls back rather than producing an empty name', () => {
    expect(conversationNameFrom('')).toBe('new chat');
    expect(conversationNameFrom('   ')).toBe('new chat');
  });

  it('produces a readable folder', () => {
    expect(projectSlug(conversationNameFrom('Build a todo list tool in python'))).toBe(
      'build-a-todo-list-tool',
    );
  });
});

describe('names read like names, not truncations', () => {
  /* MEASURED live: the first working run produced `make-me-a-python-script-that`
   * from "Please make me a python script that renames photos by their EXIF date". */
  it('trims a trailing relative pronoun', () => {
    expect(conversationNameFrom('Please make me a python script that renames photos')).toBe(
      'make me a python script',
    );
  });

  it('trims trailing connectors generally', () => {
    expect(conversationNameFrom('build a dashboard which shows sales')).toBe(
      'build a dashboard which shows sales',
    );
    // Six words first, THEN the trim — 'from' never survives to be counted.
    expect(conversationNameFrom('write a parser for the logs from')).toBe(
      'write a parser for the logs',
    );
  });

  it('never trims away the whole name', () => {
    expect(conversationNameFrom('the')).toBe('the');
    expect(conversationNameFrom('a of to')).toBe('a');
  });
});

describe('a saved chat keeps its folder across launches', () => {
  /*
   * MEASURED 2026-10-08 (chart-reentry-probe, RESTART=1): the claim file held
   * the WINDOW's id, minted again every launch, so the chat reopened after a
   * restart was given `radar-make-a-radar-chart-2` — its later work in a second
   * folder, and its chart's relative path pointing at the folder without it.
   */
  const home = () => mkdtempSync(join(tmpdir(), 'bobble-map-'));

  it('the same chat in a new window (a new id) gets the same folder back', () => {
    const h = home();
    const chat = { sessionFile: '/s/radar.jsonl', resumed: false };
    const first = resolveProjectDir(null, 'radar chart', h, 'window-1', chat);
    const reopened = resolveProjectDir(null, 'radar chart', h, 'window-2', {
      ...chat,
      resumed: true,
    });
    expect(reopened).toBe(first);
    expect(first.endsWith('radar-chart/workspace')).toBe(true);
  });

  it('another chat of the same name still gets its own folder, in the same window', () => {
    const h = home();
    const a = resolveProjectDir(null, 'radar chart', h, 'window-1', {
      sessionFile: '/s/a.jsonl',
      resumed: false,
    });
    const b = resolveProjectDir(null, 'radar chart', h, 'window-1', {
      sessionFile: '/s/b.jsonl',
      resumed: false,
    });
    expect(b).not.toBe(a);
    expect(b.endsWith('radar-chart-2/workspace')).toBe(true);
    // …and each keeps its own after a restart.
    expect(
      resolveProjectDir(null, 'radar chart', h, 'window-9', {
        sessionFile: '/s/b.jsonl',
        resumed: true,
      }),
    ).toBe(b);
  });

  it('a chat from before the map adopts its folder when reopened, not a new -2', () => {
    const h = home();
    // Made by an old launch: claimed by a window id nobody holds any more.
    const old = resolveProjectDir(null, 'sales tool', h, 'old-window');
    const reopened = resolveProjectDir(null, 'sales tool', h, 'new-window', {
      sessionFile: '/s/sales.jsonl',
      resumed: true,
    });
    expect(reopened).toBe(old);
  });

  it("a NEW chat does not adopt another chat's older folder", () => {
    const h = home();
    const old = resolveProjectDir(null, 'sales tool', h, 'old-window');
    const fresh = resolveProjectDir(null, 'sales tool', h, 'new-window', {
      sessionFile: '/s/fresh.jsonl',
      resumed: false,
    });
    expect(fresh).not.toBe(old);
  });
});

describe('workspaceIn', () => {
  it('makes `workspace` in a new chat folder, and keeps an older chat working where its files are', async () => {
    const { workspaceIn } = await import('./project-dir');
    const { mkdtempSync, writeFileSync: wf, existsSync: ex } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const fresh = mkdtempSync(join(tmpdir(), 'ws-new-'));
    expect(workspaceIn(fresh)).toBe(join(fresh, 'workspace'));
    expect(ex(join(fresh, 'workspace'))).toBe(true);
    const old = mkdtempSync(join(tmpdir(), 'ws-old-'));
    wf(join(old, 'index.html'), '<p>old chat</p>');
    expect(workspaceIn(old)).toBe(old);
  });
});

describe('inheritChatWorkspace — an edit keeps its chat’s folder (2026-11-22)', () => {
  it('maps the fork’s new session file to the folder its base had', () => {
    const home = mkdtempSync(join(tmpdir(), 'inherit-'));
    mkdirSync(join(home, '.bobble'), { recursive: true });
    const dir = join(home, 'Bobble', 'make-a-motion', 'workspace');
    writeFileSync(chatWorkspacesPath(home), JSON.stringify({ '/s/base.jsonl': dir }));
    expect(inheritChatWorkspace('/s/base.jsonl', '/s/fork.jsonl', home)).toBe(true);
    expect(readChatWorkspaces(home)['/s/fork.jsonl']).toBe(dir);
    // Nothing to inherit, or nothing new: no change.
    expect(inheritChatWorkspace('/s/none.jsonl', '/s/x.jsonl', home)).toBe(false);
    expect(inheritChatWorkspace('/s/base.jsonl', '/s/fork.jsonl', home)).toBe(false);
  });
});

describe('a chat file that continues another keeps its folder (2026-11-23)', () => {
  it('follows the header’s parentSession, and the link the app wrote at a fork', () => {
    const home = mkdtempSync(join(tmpdir(), 'lineage-'));
    mkdirSync(join(home, '.bobble'), { recursive: true });
    const sessions = join(home, 'sessions');
    mkdirSync(sessions, { recursive: true });
    const base = join(sessions, 'base.jsonl');
    const resumed = join(sessions, 'resumed.jsonl');
    const forked = join(sessions, 'forked.jsonl');
    writeFileSync(base, `${JSON.stringify({ type: 'session', id: 'b' })}\n`);
    writeFileSync(resumed, `${JSON.stringify({ type: 'session', id: 'r', parentSession: base })}\n`);
    // A fork whose header lost the link (pi reopened it before it was written).
    writeFileSync(forked, `${JSON.stringify({ type: 'session', id: 'f' })}\n`);
    writeFileSync(join(home, '.bobble', 'chat-parents.json'), JSON.stringify({ [forked]: resumed }));
    const first = resolveProjectDir(null, 'find the maths round', home, 'win-1', {
      sessionFile: base,
      resumed: false,
    });
    writeFileSync(join(first, 'notes.md'), 'x');
    const again = resolveProjectDir(null, 'find the maths round', home, 'win-2', {
      sessionFile: forked,
      resumed: true,
    });
    expect(again).toBe(first);
    expect(readChatWorkspaces(home)[forked]).toBe(readChatWorkspaces(home)[base]);
  });
});
