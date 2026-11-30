/**
 * File-spill containment (blind-test round-2 #2). These cover the ROOT-CAUSE fix:
 * a RELATIVE path a tool writes must land in the resolved sandbox/project cwd, and
 * NEVER in HOME. The "fake tool runner" case drives the actual `write` tool
 * definition against a real temp workspace and asserts the byte hit the sandbox.
 *
 * NOTE: a REAL end-to-end check with a live local model (Gemma-class) issuing a
 * bare `write {path:"file1.txt"}` and confirming the file lands in the sandbox
 * (not /Users/<you>/) is still required to fully close the backlog item — that
 * needs the desktop app + a downloaded model and can't run in unit CI.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ExtensionContext } from '@mariozechner/pi-coding-agent';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  allowedWriteRoots,
  alsoFolders,
  createSandboxFileTools,
  dropOwnFolderCd,
  FS_FENCE_ENV,
  guardDestructiveRewrite,
  isInsideRoots,
  isNamedDestination,
  malformedPathComplaint,
  nestsOwnFolder,
  outsideWorkspaceRefusal,
  registerSandboxFileTools,
  repairDroppedRootSlash,
  resolveWorkspacePath,
  resolveWorkspaceRoot,
  saidPath,
  sandboxBaseDir,
  stripCodeFence,
  stripMarkdownEscapes,
  suggestWorkspaceRelative,
  syntaxCheckFor,
  syntaxComplaint,
  withReadPathHeader,
} from './sandbox-fs.js';

const norm = (p: string) => path.resolve(p);

describe('resolveWorkspacePath', () => {
  const sandbox = '/tmp/pi/sandbox/conv1';

  it('roots a bare relative path at the workspace — NOT HOME (the reported bug)', () => {
    expect(resolveWorkspacePath('file1.txt', sandbox)).toBe(path.join(sandbox, 'file1.txt'));
    expect(resolveWorkspacePath('notes/todo.md', sandbox)).toBe(
      path.join(sandbox, 'notes/todo.md'),
    );
    // Crucially it does NOT land under the user's home directory.
    expect(resolveWorkspacePath('file1.txt', sandbox).startsWith(os.homedir() + path.sep)).toBe(
      false,
    );
  });

  it('passes an absolute path through (normalized)', () => {
    expect(resolveWorkspacePath('/etc/hosts', sandbox)).toBe('/etc/hosts');
    expect(resolveWorkspacePath('/tmp/a/../b/c.txt', sandbox)).toBe('/tmp/b/c.txt');
  });

  it('expands ~ and a leading @ the way pi does (so the fence can catch them)', () => {
    expect(resolveWorkspacePath('~/evil.txt', sandbox)).toBe(path.join(os.homedir(), 'evil.txt'));
    expect(resolveWorkspacePath('@file1.txt', sandbox)).toBe(path.join(sandbox, 'file1.txt'));
  });

  it('collapses .. escapes so the fence sees the real target', () => {
    expect(resolveWorkspacePath('../../escape.txt', sandbox)).toBe('/tmp/pi/escape.txt');
  });

  it("does not nest the working folder inside itself when the path starts with the folder's own name", () => {
    // SEEN 2026-09-13: pi's cwd ~/Bobble, working folder ~/Bobble/hi-8, and
    // every write came as `hi-8/<name>` → ~/Bobble/hi-8/hi-8/<name>.
    const root = '/Users/user/Bobble/hi-8';
    const noDir = () => false;
    expect(resolveWorkspacePath('hi-8/racing_simulator_mockup.md', root, noDir)).toBe(
      '/Users/user/Bobble/hi-8/racing_simulator_mockup.md',
    );
    expect(resolveWorkspacePath('hi-8/racing-simulator/vite.config.ts', root, noDir)).toBe(
      '/Users/user/Bobble/hi-8/racing-simulator/vite.config.ts',
    );
    // A real hi-8/hi-8 directory on disk is honoured as written.
    expect(resolveWorkspacePath('hi-8/notes.md', root, () => true)).toBe(
      '/Users/user/Bobble/hi-8/hi-8/notes.md',
    );
    // Only the root's OWN name; another folder name is a genuine subfolder.
    expect(resolveWorkspacePath('hi-9/notes.md', root, noDir)).toBe(
      '/Users/user/Bobble/hi-8/hi-9/notes.md',
    );
    // The bare name is the root itself, not a file.
    expect(resolveWorkspacePath('hi-8', root, noDir)).toBe('/Users/user/Bobble/hi-8/hi-8');
  });
});

describe('isNamedDestination', () => {
  const home = '/Users/user';

  /* The exact damage the user found. Asked for ~/bobble-testbed/corp-run with the
   * workspace at the Desktop, the fence refused and told the model to use a
   * relative name — so the project was built at /Users/user/Desktop/corp-run and
   * reported as if it were at the requested path. */
  it('honours an absolute path the caller wrote out in full', () => {
    expect(
      isNamedDestination(
        '/Users/user/bobble-testbed/corp-run',
        '/Users/user/bobble-testbed/corp-run',
        home,
      ),
    ).toBe(true);
  });

  it('honours a ~-anchored path the same way', () => {
    expect(isNamedDestination('~/projects/game', '/Users/user/projects/game', home)).toBe(true);
  });

  /* A bare name is spill, not intent — it stays fenced to the workspace, which is
   * what the containment was for. */
  it('does not honour a bare relative name', () => {
    expect(isNamedDestination('corp-run', '/Users/user/Desktop/corp-run', home)).toBe(false);
  });

  it('never roots work at bare HOME', () => {
    expect(isNamedDestination('~', '/Users/user', home)).toBe(false);
  });

  /* A direct child of HOME is a dump, not a destination — this is the case the
   * pre-existing fence test guards, and honouring it would have re-opened the
   * spill the fence was built for. */
  it('refuses a bare file dumped straight into HOME', () => {
    expect(isNamedDestination('~/notes.txt', '/Users/user/notes.txt', home)).toBe(false);
  });

  it('refuses application state and the OS library', () => {
    expect(isNamedDestination('~/.ssh/x', '/Users/user/.ssh/x', home)).toBe(false);
    expect(isNamedDestination('~/Library/x', '/Users/user/Library/x', home)).toBe(false);
  });

  it('refuses an absolute path outside the user entirely', () => {
    expect(isNamedDestination('/etc/hosts', '/etc/hosts', home)).toBe(false);
  });
});

describe('isInsideRoots', () => {
  const roots = [norm('/tmp/ws'), norm('/tmp/sandbox')];
  it('accepts the root itself and nested paths', () => {
    expect(isInsideRoots('/tmp/ws', roots)).toBe(true);
    expect(isInsideRoots('/tmp/ws/a/b.txt', roots)).toBe(true);
    expect(isInsideRoots('/tmp/sandbox/x.txt', roots)).toBe(true);
  });
  it('rejects HOME, siblings, and prefix look-alikes', () => {
    expect(isInsideRoots(path.join(os.homedir(), 'evil.txt'), roots)).toBe(false);
    expect(isInsideRoots('/tmp/wsomething/x', roots)).toBe(false);
    expect(isInsideRoots('/etc/passwd', roots)).toBe(false);
  });
});

describe('resolveWorkspaceRoot', () => {
  it('prefers the desktop env hint, then ctx.cwd', () => {
    const home = '/Users/tester';
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'));
    const ws2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ws2-'));
    try {
      expect(resolveWorkspaceRoot(ws, { BOBBLE_WORKSPACE_ROOT: ws2 }, home)).toBe(norm(ws2));
      expect(resolveWorkspaceRoot(ws, {}, home)).toBe(norm(ws));
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
      fs.rmSync(ws2, { recursive: true, force: true });
    }
  });

  it('never roots at the bare HOME dir — a HOME candidate is skipped', () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'home-')));
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'));
    try {
      // env hint == HOME is skipped; ctx.cwd (a real temp dir != HOME) wins.
      expect(resolveWorkspaceRoot(ws, { BOBBLE_WORKSPACE_ROOT: home }, home)).toBe(norm(ws));
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it('falls through to a dedicated sandbox dir — NEVER HOME — when every candidate is HOME', () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'home-')));
    const originalCwd = process.cwd();
    try {
      // Force process.cwd() == HOME too so ALL candidates collapse to HOME.
      process.chdir(home);
      const root = resolveWorkspaceRoot(home, { BOBBLE_WORKSPACE_ROOT: home }, home);
      expect(root).not.toBe(norm(home));
      expect(root.startsWith(norm(sandboxBaseDir(home)))).toBe(true);
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('createSandboxFileTools — fake tool runner', () => {
  let ws: string;
  let outside: string;
  const ctx = (cwd: string) => ({ cwd }) as unknown as ExtensionContext;

  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'));
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-'));
  });
  afterEach(() => {
    fs.rmSync(ws, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  function writeTool() {
    const tools = createSandboxFileTools({ getRoot: () => ws });
    const write = tools.find((t) => t.name === 'write');
    if (write === undefined) throw new Error('write tool missing');
    return write;
  }

  it('CONTAINS a relative write into the sandbox, not HOME', async () => {
    const write = writeTool();
    const res = await write.execute(
      'call-1',
      { path: 'file1.txt', content: 'hello sandbox' },
      undefined,
      undefined,
      ctx(ws),
    );
    // The byte landed in the sandbox…
    expect(fs.readFileSync(path.join(ws, 'file1.txt'), 'utf8')).toBe('hello sandbox');
    // …and nowhere near HOME.
    expect(fs.existsSync(path.join(os.homedir(), 'file1.txt'))).toBe(false);
    expect(res.content[0]?.type).toBe('text');
  });

  it('creates parent dirs for a nested relative path inside the sandbox', async () => {
    const write = writeTool();
    await write.execute(
      'call-2',
      { path: 'sub/dir/note.md', content: '# hi' },
      undefined,
      undefined,
      ctx(ws),
    );
    expect(fs.readFileSync(path.join(ws, 'sub/dir/note.md'), 'utf8')).toBe('# hi');
  });

  it('REFUSES an absolute write that escapes the workspace (fence), writing nothing', async () => {
    const write = writeTool();
    const target = path.join(outside, 'evil.txt');
    await expect(
      write.execute('call-3', { path: target, content: 'nope' }, undefined, undefined, ctx(ws)),
    ).rejects.toThrow(/outside your workspace/);
    expect(fs.existsSync(target)).toBe(false);
  });

  it('REFUSES a ~ escape without touching HOME', async () => {
    const write = writeTool();
    // Resolves to <HOME>/pi-fence-should-never-write.txt — the fence rejects
    // BEFORE any fs call, so HOME is never touched.
    await expect(
      write.execute(
        'call-4',
        { path: '~/pi-fence-should-never-write.txt', content: 'nope' },
        undefined,
        undefined,
        ctx(ws),
      ),
    ).rejects.toThrow(/outside your workspace/);
    expect(fs.existsSync(path.join(os.homedir(), 'pi-fence-should-never-write.txt'))).toBe(false);
  });

  it('allowedWriteRoots always includes the sandbox base', () => {
    expect(allowedWriteRoots(ws)).toContain(norm(sandboxBaseDir()));
    expect(allowedWriteRoots(ws)).toContain(norm(ws));
  });
});

describe('registerSandboxFileTools gating', () => {
  it('registers the four overrides only when BOBBLE_FS_FENCE=1', () => {
    const names: string[] = [];
    const pi = { registerTool: (t: { name: string }) => names.push(t.name) } as never;

    expect(registerSandboxFileTools(pi, { env: {} })).toBe(false);
    expect(names).toHaveLength(0);

    expect(registerSandboxFileTools(pi, { env: { BOBBLE_FS_FENCE: '1' } })).toBe(true);
    expect(names.sort()).toEqual(['edit', 'ls', 'read', 'write']);
  });
});

/*
 * The user: "an earlier godot max effort run left a folder on my desktop that is
 * called 'users' and has a hilarious path in it:
 * /Users/user/Desktop/Users/user/Desktop/platformer_game".
 *
 * One dropped character turns an absolute path into a relative one that resolves
 * happily against the cwd — nothing errors, it just builds an absurd tree
 * somewhere real and reports success.
 */
describe('a dropped leading slash is not a relative path', () => {
  it('repairs the exact shape the user found', () => {
    expect(resolveWorkspacePath('Users/user/Desktop/platformer_game', '/Users/user/Desktop')).toBe(
      '/Users/user/Desktop/platformer_game',
    );
  });

  it('covers the other root-only directories', () => {
    expect(resolveWorkspacePath('Applications/Bobble.app', '/tmp/w')).toBe(
      '/Applications/Bobble.app',
    );
    expect(resolveWorkspacePath('var/log/x', '/tmp/w')).toBe('/var/log/x');
  });

  /* The repair must not eat genuine relative paths, which are the common case. */
  it('leaves real relative paths joined to the workspace', () => {
    expect(resolveWorkspacePath('src/main.ts', '/tmp/w')).toBe('/tmp/w/src/main.ts');
    expect(resolveWorkspacePath('notes.md', '/tmp/w')).toBe('/tmp/w/notes.md');
    expect(resolveWorkspacePath('./a/b', '/tmp/w')).toBe('/tmp/w/a/b');
  });

  it('does not fire on a lookalike that is not a root directory', () => {
    expect(resolveWorkspacePath('userscripts/x.js', '/tmp/w')).toBe('/tmp/w/userscripts/x.js');
    expect(resolveWorkspacePath('username.txt', '/tmp/w')).toBe('/tmp/w/username.txt');
  });

  it('still passes absolute paths straight through', () => {
    expect(resolveWorkspacePath('/Users/user/x', '/tmp/w')).toBe('/Users/user/x');
  });
});

describe('stripCodeFence — a markdown fence must never reach disk', () => {
  /*
   * MEASURED: an engineer wrote scenes/main.tscn ending in a bare ``` line.
   * Godot could not parse it, so a scene that was otherwise nearly right failed
   * to load and the team spent its remaining budget repairing the wrong thing.
   */
  it('drops a DANGLING closing fence (the measured case)', () => {
    const body = '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n```\n';
    expect(stripCodeFence(body, '/w/scenes/main.tscn')).toBe(
      '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n',
    );
  });

  it('unwraps a body fenced top and bottom', () => {
    expect(stripCodeFence('```gdscript\nextends Node2D\n```', '/w/s.gd')).toBe('extends Node2D');
    expect(stripCodeFence('```\nhello\n```\n', '/w/a.txt')).toBe('hello');
  });

  it('leaves ordinary content completely alone', () => {
    const plain = 'extends Node2D\n\nfunc _ready():\n\tprint("hi")\n';
    expect(stripCodeFence(plain, '/w/s.gd')).toBe(plain);
  });

  it('leaves INTERIOR fences alone — they are not wrappers', () => {
    const doc = 'intro\n```js\ncode\n```\noutro\n';
    expect(stripCodeFence(doc, '/w/notes.txt')).toBe(doc);
  });

  it('never touches markdown — a fence there is content, not an artifact', () => {
    const md = '```js\nconsole.log(1)\n```\n';
    expect(stripCodeFence(md, '/w/README.md')).toBe(md);
    expect(stripCodeFence(md, '/w/doc.mdx')).toBe(md);
  });

  it('is safe on empty and whitespace bodies', () => {
    expect(stripCodeFence('', '/w/a.txt')).toBe('');
    expect(stripCodeFence('   \n', '/w/a.txt')).toBe('   \n');
  });
});

describe('guardDestructiveRewrite — a rewrite that ran out partway', () => {
  /*
   * MEASURED: asked to fix a 56-line tkinter app, the model rewrote app.py,
   * wrote its own reasoning into the source as it went, and abandoned
   * mid-rewrite. 21 lines landed with every method gone. It still PARSES, so
   * py_compile passed and nothing noticed — the user asked for five bug fixes
   * and got an empty shell.
   */
  const big = Array.from({ length: 56 }, (_, i) => `line ${i}`).join('\n');
  const read = (body: string | null) => () => body;

  it('lets the same content through on fewer lines — pretty JSON rewritten as one line', () => {
    // MEASURED (the 4B): a 160-line math spec rewritten on one line was refused three times.
    const pretty = JSON.stringify(
      {
        title: 'Slope',
        params: ['m = 1 in -5..5'],
        steps: Array.from({ length: 30 }, (_, i) => ({ text: `step ${i}` })),
      },
      null,
      2,
    );
    expect(pretty.split('\n').length).toBeGreaterThan(90);
    const oneLine = JSON.stringify(JSON.parse(pretty));
    expect(guardDestructiveRewrite('/w/lesson.math.json', oneLine, read(pretty))).toBeNull();
    // …but a one-line file with most of the content gone is still refused.
    expect(
      guardDestructiveRewrite('/w/lesson.math.json', '{"title": "Slope"}', read(pretty)),
    ).not.toBeNull();
  });

  it('refuses a write that deletes most of an existing file', () => {
    const out = guardDestructiveRewrite('/w/app.py', 'line 0\nline 1\nline 2', read(big));
    expect(out).not.toBeNull();
    expect(out).toContain('56 lines');
    // It must say what to do instead, not merely refuse.
    expect(out).toContain('`edit`');
  });

  /*
   * IT MUST SAY THE FILE IS UNTOUCHED — measured live, run 5.
   *
   * The refusal used to warn that "the file on disk is the only copy" and never
   * state that nothing had been written. The CEO read a run of these refusals and
   * concluded: "The file is corrupted - it has multiple issues from the failed
   * writes. I need to completely rewrite it from scratch." The file on disk
   * compiled cleanly the whole time. A guard that protects a file while
   * convincing the model it destroyed it has done net harm — `syntaxComplaint`
   * already said "Nothing was written", and this had to as well.
   */
  it('states outright that the file on disk is unchanged', () => {
    const out = guardDestructiveRewrite('/w/app.py', 'line 0\nline 1\nline 2', read(big)) ?? '';
    expect(out).toContain('NOTHING WAS WRITTEN');
    expect(out).toMatch(/UNCHANGED/);
    expect(out).not.toContain('the only copy');
  });

  it('allows a new file — there is nothing to lose', () => {
    expect(guardDestructiveRewrite('/w/new.py', 'a\nb', read(null))).toBeNull();
  });

  it('allows an ordinary edit that keeps most of the file', () => {
    const trimmed = big.split('\n').slice(0, 40).join('\n');
    expect(guardDestructiveRewrite('/w/app.py', trimmed, read(big))).toBeNull();
  });

  it('allows churn in a small file, where it is ordinary', () => {
    const small = 'a\nb\nc\nd\n';
    expect(guardDestructiveRewrite('/w/tiny.py', 'a', read(small))).toBeNull();
  });

  it('allows a genuine full rewrite of similar size', () => {
    const rewritten = Array.from({ length: 50 }, (_, i) => `new ${i}`).join('\n');
    expect(guardDestructiveRewrite('/w/app.py', rewritten, read(big))).toBeNull();
  });
});

describe('guardDestructiveRewrite — losing definitions, not just lines', () => {
  /*
   * MEASURED, and it is why the line-count rule alone was not enough: a rewrite
   * took app.py from 38 lines to 29 — 76% retained, comfortably "safe" — while
   * `main()` and the __main__ block vanished, `convert` was left half-written
   * ending in `# ...`, and the model's own thinking was in the source as
   * `# Wait, I used self.fmt in __init__`. The file was ruined and the
   * arithmetic said fine.
   */
  const before = [
    'import os',
    'class ConvertApp:',
    '    def __init__(self, root):',
    '        self.root = root',
    ...Array.from({ length: 20 }, (_, i) => `        self.x${i} = ${i}`),
    '    def handle_drop(self, path):',
    '        self.convert(path)',
    '    def convert(self, path):',
    '        return path',
    'def main():',
    '    ConvertApp(None)',
  ].join('\n');
  const read = () => before;

  it('refuses a rewrite that drops a function it was not asked to remove', () => {
    const truncated = before
      .split('\n')
      .filter((l) => !l.startsWith('def main'))
      .join('\n');
    const out = guardDestructiveRewrite('/w/app.py', truncated, read);
    expect(out).not.toBeNull();
    expect(out).toContain('main');
    expect(out).toContain('`edit`');
  });

  /* Both refusal paths must say it, not just the line-count one. */
  it('also states outright that the file on disk is unchanged', () => {
    const truncated = before
      .split('\n')
      .filter((l) => !l.startsWith('def main'))
      .join('\n');
    const out = guardDestructiveRewrite('/w/app.py', truncated, read) ?? '';
    expect(out).toContain('NOTHING WAS WRITTEN');
    expect(out).toMatch(/UNCHANGED/);
    expect(out).not.toContain('the only copy');
  });

  it('allows a rewrite that keeps every definition', () => {
    const edited = before.replace('return path', 'return path.upper()');
    expect(guardDestructiveRewrite('/w/app.py', edited, read)).toBeNull();
  });

  it('allows adding definitions', () => {
    expect(
      guardDestructiveRewrite('/w/app.py', `${before}\ndef extra():\n    pass`, read),
    ).toBeNull();
  });

  it('still catches a gutting even when no definition survives to compare', () => {
    expect(guardDestructiveRewrite('/w/app.py', 'import os', read)).not.toBeNull();
  });
});

describe('stripMarkdownEscapes — prose escaping that reached a code file', () => {
  /*
   * MEASURED: a rewrite wrote `self.status\_var.set(...)` into a .py file. The
   * model escaped the underscore the way it would in prose; the file stopped
   * compiling, and three genuinely correct bug fixes in the same write were
   * worth nothing.
   */
  it('unescapes \\_ in source files', () => {
    expect(stripMarkdownEscapes('self.status\\_var.set(1)', '/w/app.py')).toBe(
      'self.status_var.set(1)',
    );
  });

  it('leaves markdown and LaTeX alone, where the escape is real', () => {
    for (const f of ['/w/README.md', '/w/notes.mdx', '/w/paper.tex']) {
      expect(stripMarkdownEscapes('a\\_b', f)).toBe('a\\_b');
    }
  });

  it('does NOT touch \\* — that is ordinary in a regex', () => {
    // The overcorrection this guard must not make: r"\*" is working code.
    const src = 'import re\npat = re.compile(r"\\*")';
    expect(stripMarkdownEscapes(src, '/w/app.py')).toBe(src);
  });

  it('leaves other backslash escapes untouched', () => {
    const src = 'print("a\\nb")\npath = "C:\\\\tmp"';
    expect(stripMarkdownEscapes(src, '/w/app.py')).toBe(src);
  });
});

/**
 * A REFUSAL HAS TO CARRY THE CORRECT CALL.
 *
 * The CloudConvert/localconvert run: the model wrote `/localconvert/index.html`,
 * was refused with a message that named the working folder, and "corrected" it to
 * `localconvert/index.html` — so every file of that run landed in
 * `<workspace>/localconvert/`, one level too deep. The old text was accurate and
 * still steered it wrong, because "write inside the working folder (X)" reads as
 * "put it under X's name".
 */
describe('outsideWorkspaceRefusal', () => {
  const ROOT = '/Users/user/bobble-testbed/localconvert';

  it('hands back the exact relative path to use', () => {
    const msg = outsideWorkspaceRefusal(
      'write',
      '/localconvert/index.html',
      '/localconvert/index.html',
      ROOT,
    );
    expect(msg).toContain('like "index.html"');
  });

  /* The user, 2026-11-22: "these paths should never be this convoluted". */
  it('is short and never repeats the long absolute paths', () => {
    const raw =
      '/private/var/folders/4h/xyz/T/pd-home/Bobble/make-a-15-second-motion-graphic/motion/video/index.html';
    const msg = outsideWorkspaceRefusal('write', raw, raw, ROOT);
    expect(msg).not.toContain(ROOT);
    expect(msg).not.toContain('/private/var');
    expect(msg).toContain('"…/video/index.html"');
    expect(msg.length).toBeLessThan(260);
  });

  it('says which tool refused', () => {
    const msg = outsideWorkspaceRefusal('edit', '~/evil.txt', '/Users/user/evil.txt', ROOT);
    expect(msg).toMatch(/^Not edited: "~\/evil.txt" is outside your workspace/);
  });

  /*
   * AN INSTALL DESTINATION IS NOT A DEAD END. MEASURED on the LocalConvert
   * benchmark: refused a write into /Applications/…/MacOS, the model stopped with
   * an empty bundle. The refusal names the route: build here, then cp.
   */
  it('tells an /Applications write to build here and install after', () => {
    const msg = outsideWorkspaceRefusal(
      'write',
      '/Applications/LocalConvert.app/Contents/MacOS/main.py',
      '/Applications/LocalConvert.app/Contents/MacOS/main.py',
      ROOT,
    );
    expect(msg).toContain('/Applications');
    expect(msg).toMatch(/Build it there/);
    expect(msg).toContain('cp -R');
  });

  it('covers the other places a thing gets installed to', () => {
    for (const dir of ['/usr/local/bin', '/opt', '/Library']) {
      const msg = outsideWorkspaceRefusal('write', `${dir}/thing`, `${dir}/thing`, ROOT);
      expect(msg, dir).toMatch(/install it with a shell command/);
    }
  });

  it('leaves an ordinary outside-the-workspace path on the plain message', () => {
    const msg = outsideWorkspaceRefusal('write', '/tmp/x.txt', '/tmp/x.txt', ROOT);
    expect(msg).toMatch(/^Not written: "\/tmp\/x.txt" is outside your workspace/);
    expect(msg).not.toMatch(/install/);
  });

  /* Kept: a deliberate write elsewhere must be declared. */
  it('keeps the say-where-it-went instruction', () => {
    const msg = outsideWorkspaceRefusal('write', '/x/y.txt', '/x/y.txt', ROOT);
    expect(msg).toMatch(/say where it went/);
  });
});

describe('suggestWorkspaceRelative', () => {
  // Under the real home: `~/…` expands against os.homedir(), so a root anywhere
  // else would share only `/Users` with it on some machines and not on others.
  const ROOT = path.join(os.homedir(), 'bobble-testbed', 'localconvert');

  it('drops a leading segment that duplicates the workspace basename', () => {
    expect(suggestWorkspaceRelative('/localconvert/index.html', ROOT)).toBe('index.html');
  });

  it('drops the whole root when it is echoed back absolutely', () => {
    expect(suggestWorkspaceRelative(`${ROOT}/src/app.js`, ROOT)).toBe('src/app.js');
  });

  /* A path with nothing in common with the root says nothing about where it
   * belongs here — suggest the filename, not someone else's directory tree. */
  it('suggests the bare filename for an unrelated absolute path', () => {
    expect(suggestWorkspaceRelative('/tmp/a/b/c.txt', ROOT)).toBe('c.txt');
    expect(suggestWorkspaceRelative('~/evil.txt', ROOT)).toBe('evil.txt');
  });

  it('never strips everything — something has to be written', () => {
    expect(suggestWorkspaceRelative('/localconvert', ROOT)).toBe('localconvert');
  });

  it('leaves a genuine relative path alone', () => {
    expect(suggestWorkspaceRelative('src/core/x.js', ROOT)).toBe('src/core/x.js');
  });
});

/**
 * A FILE THAT DOES NOT PARSE MUST NOT LAND.
 *
 * Run 3 wrote `</parameter> </function> [END OF EDITS]` into the middle of a
 * Python file — the model's own tool-call markup bleeding into content on a long
 * generation — and nothing noticed for the rest of the run. Every structural
 * check passed; the product was broken.
 */
describe('syntaxComplaint', () => {
  const ok = () => ({ status: 0, stderr: '' });
  const bad = (msg: string) => () => ({ status: 1, stderr: msg });

  it('says nothing when the file parses', () => {
    expect(syntaxComplaint('/w/a.py', 'x = 1\n', ok)).toBeNull();
  });

  /* No parser is a SKIP, not a verdict — the clean/broken/could-not-check
   * discipline. A .md or a .toml must never be refused for being unparseable. */
  it('says nothing for a kind of file no parser covers', () => {
    expect(syntaxComplaint('/w/notes.md', 'not code', bad('boom'))).toBeNull();
    expect(syntaxCheckFor('/w/notes.md')).toBeUndefined();
  });

  /* status null = the parser could not launch. Our missing python3 is not the
   * model's fault and must never block its write. */
  it('says nothing when the parser itself is not installed', () => {
    expect(syntaxComplaint('/w/a.py', 'garbage(', () => ({ status: null, stderr: '' }))).toBeNull();
  });

  it('refuses a file that does not parse, and quotes the parser', () => {
    const out = syntaxComplaint('/w/converter.py', 'def f(:\n', bad('SyntaxError: invalid syntax'));
    expect(out).toContain('converter.py does not parse');
    expect(out).toContain('SyntaxError: invalid syntax');
    expect(out).toContain('Nothing was written');
  });

  /* The measured cause deserves naming: a 4B breaks where the generation ran out. */
  it('points at the end of the file, where a long generation breaks', () => {
    const out = syntaxComplaint('/w/a.py', 'x', bad('bad'));
    expect(out).toMatch(/Check the END of what you sent/);
    expect(out).toMatch(/tool-call markup/);
  });

  it('rewrites the temp path back to the real filename', () => {
    let target = '';
    const out = syntaxComplaint('/w/real.py', 'x', (_c, t) => {
      target = t;
      return { status: 1, stderr: `File "${t}", line 3` };
    });
    expect(out).toContain('File "/w/real.py", line 3');
    expect(out).not.toContain(target);
  });

  it('covers the languages whose parsers are already on the machine', () => {
    expect(syntaxCheckFor('/w/a.py')).toEqual(['python3', '-m', 'py_compile']);
  });

  /*
   * NOT THE BARE NAME `node`. A pi child inherits the GUI app's PATH
   * (/usr/bin:/bin:/usr/sbin:/sbin on a launchd-started macOS app), where python3
   * lives and node does not — so `spawnSync('node', …)` returned status null, the
   * parser-not-installed skip fired, and JavaScript went unchecked for a whole
   * run while a truncated main.js sailed through. This process is already a node,
   * so process.execPath is a runtime that exists by definition. Measured: with a
   * GUI PATH, `node --check` → null (never ran); `process.execPath --check` → 1.
   */
  it('reaches a node that exists rather than one it hopes is on PATH', () => {
    expect(syntaxCheckFor('/w/a.js')).toEqual([process.execPath, '--check']);
    expect(syntaxCheckFor('/w/a.mjs')).toEqual([process.execPath, '--check']);
    expect(syntaxCheckFor('/w/a.js')?.[0]).not.toBe('node');
  });
});

describe('withReadPathHeader', () => {
  const ABS = '/Users/user/bobble-testbed/lc/src/main.js';

  it('names the file above its own body', () => {
    const out = withReadPathHeader(ABS, [{ type: 'text', text: 'const x = 1;' }]) as Array<{
      text: string;
    }>;
    expect(out[0]?.text).toBe(`${ABS} — 1 line, 12 characters, below:\nconst x = 1;`);
  });

  /* A 4B read a path line over 484 lines of markup and called it empty. */
  it('says how much is below it, and says so when a file is empty', () => {
    const body = '<!doctype html><html>\n<p>a</p>\n</html>';
    const out = withReadPathHeader(ABS, [{ type: 'text', text: body }]) as Array<{ text: string }>;
    expect(out[0]?.text.split('\n')[0]).toBe(`${ABS} — 3 lines, ${body.length} characters, below:`);
    const empty = withReadPathHeader(ABS, [{ type: 'text', text: '' }]) as Array<{ text: string }>;
    expect(empty[0]?.text.split('\n')[0]).toBe(`${ABS} — this file is empty.`);
  });

  it('always stamps an absolute path, never the relative one the model asked for', () => {
    const out = withReadPathHeader(ABS, [{ type: 'text', text: 'body' }]) as Array<{
      text: string;
    }>;
    expect(out[0]?.text.startsWith('/')).toBe(true);
  });

  /* An image read has no text part; the label still has to land somewhere. */
  /* A picture is said to be one: pi's "Read image file [image/png]" read as
     "1 line, 27 characters, below" under the old header (SEEN 2026-11-22). */
  it("labels an image read as a picture, without pi's line about it", () => {
    const out = withReadPathHeader(ABS, [
      { type: 'text', text: 'Read image file [image/png]' },
      { type: 'image', data: 'AAAA' },
    ]) as Array<{ type: string; text?: string }>;
    expect(out[0]).toEqual({ type: 'text', text: `${ABS} — a picture, below.` });
    expect(out[1]?.type).toBe('image');
    expect(out).toHaveLength(2);
  });

  it('keeps any other text beside the picture', () => {
    const parts = [
      { type: 'text', text: 'a' },
      { type: 'image', data: 'B' },
    ];
    const out = withReadPathHeader(ABS, parts) as Array<Record<string, unknown>>;
    expect(out[1]).toEqual({ type: 'text', text: 'a' });
    expect(out[2]).toEqual({ type: 'image', data: 'B' });
  });

  it('does not throw on a result shape it does not recognise', () => {
    expect(withReadPathHeader(ABS, undefined)).toBeUndefined();
    expect(withReadPathHeader(ABS, 'plain')).toBe('plain');
  });
});

describe('an edit that breaks a file is refused and rolled back', () => {
  /*
   * MEASURED, run 6 — the failure that sank the whole product.
   *
   * engineer-2 wrote src/core/converter.js (6,747 chars; syntax-checked, fine),
   * then `edit`ed it with an oldText of the file's OWN FIRST LINE, prepending a
   * second copy of the module ahead of the original. Every declaration ended up
   * defined twice:
   *
   *   SyntaxError: Identifier 'imageProcessor' has already been declared
   *
   * The conversion core could not be require()d at all. The team then built the
   * UI on it, packaged it with electron-builder, and shipped a 120MB DMG.
   *
   * The fence checked `params.content` — which only `write` has. `edit` carries
   * `edits: [{oldText,newText}]`, so it was never parsed. `node --check` exits 1
   * on that file; the check simply never ran on that path.
   */
  let ws: string;
  const ctx = (cwd: string) => ({ cwd }) as unknown as ExtensionContext;
  const tool = (name: string) => {
    const t = createSandboxFileTools({ getRoot: () => ws }).find((x) => x.name === name);
    if (t === undefined) throw new Error(`${name} tool missing`);
    return t;
  };

  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'editfence-'));
    process.env[FS_FENCE_ENV] = '1';
  });
  afterEach(() => {
    fs.rmSync(ws, { recursive: true, force: true });
    delete process.env[FS_FENCE_ENV];
  });

  const GOOD =
    "const formats = require('./formats.js');\nlet imageProcessor = null;\nmodule.exports = { formats };\n";

  it('refuses the duplicating edit that run 6 shipped', async () => {
    const file = path.join(ws, 'converter.js');
    fs.writeFileSync(file, GOOD);
    await expect(
      tool('edit').execute(
        'c1',
        {
          path: 'converter.js',
          // Exactly run 6's shape: match the first line, put a whole copy in front.
          edits: [{ oldText: "const formats = require('./formats.js');", newText: GOOD }],
        },
        undefined,
        undefined,
        ctx(ws),
      ),
    ).rejects.toThrow(/does not parse/);
  });

  it('leaves the file EXACTLY as it was — the refusal must be true', async () => {
    const file = path.join(ws, 'converter.js');
    fs.writeFileSync(file, GOOD);
    await tool('edit')
      .execute(
        'c2',
        {
          path: 'converter.js',
          edits: [{ oldText: "const formats = require('./formats.js');", newText: GOOD }],
        },
        undefined,
        undefined,
        ctx(ws),
      )
      .catch(() => {});
    expect(fs.readFileSync(file, 'utf8')).toBe(GOOD);
  });

  it('still allows an edit that keeps the file parseable', async () => {
    const file = path.join(ws, 'converter.js');
    fs.writeFileSync(file, GOOD);
    await tool('edit').execute(
      'c3',
      {
        path: 'converter.js',
        edits: [{ oldText: 'let imageProcessor = null;', newText: 'let imageProcessor = 1;' }],
      },
      undefined,
      undefined,
      ctx(ws),
    );
    expect(fs.readFileSync(file, 'utf8')).toContain('imageProcessor = 1');
  });

  /* A file with no checker must not be blocked by a check that cannot run. */
  it('does not interfere with a file kind it cannot parse', async () => {
    const file = path.join(ws, 'notes.md');
    fs.writeFileSync(file, '# title\nbody\n');
    await tool('edit').execute(
      'c4',
      { path: 'notes.md', edits: [{ oldText: 'body', newText: 'body {{{ unbalanced' }] },
      undefined,
      undefined,
      ctx(ws),
    );
    expect(fs.readFileSync(file, 'utf8')).toContain('unbalanced');
  });

  /* 2026-11-22: iterate on the file, not in the head (iterate-notes.ts). */
  it('says how to look at the first drawing, and names a near-copy rewrite', async () => {
    const svg = (x: number) =>
      `<svg xmlns="http://www.w3.org/2000/svg">\n${Array.from({ length: 14 }, (_, i) => `<rect x="${i === 3 ? x : i}" />`).join('\n')}\n</svg>\n`;
    const text = (r: unknown) => (r as { content: { text: string }[] }).content[0]?.text ?? '';
    // One tool for the session, as the app registers it.
    const write = tool('write');
    const first = await write.execute(
      'i1',
      { path: 'a.svg', content: svg(3) },
      undefined,
      undefined,
      ctx(ws),
    );
    expect(text(first)).toContain('Look at this first version now');
    const again = await write.execute(
      'i2',
      { path: 'a.svg', content: svg(99) },
      undefined,
      undefined,
      ctx(ws),
    );
    expect(text(again)).toContain('were already in the file');
    expect(text(again)).not.toContain('Look at this first version');
    const other = await write.execute(
      'i3',
      { path: 'b.svg', content: svg(1) },
      undefined,
      undefined,
      ctx(ws),
    );
    expect(text(other)).not.toContain('Look at this first version');
  });

  /* 2026-11-22: a refused write keeps its text in .held/ (the user's ask). */
  it('keeps a write outside the workspace in .held/ and says how to move it in', async () => {
    const err = await (
      tool('write').execute(
        'h1',
        { path: '/tmp/somewhere-else-x9/build.ts', content: 'export const a = 1;\n' },
        undefined,
        undefined,
        ctx(ws),
      ) as Promise<unknown>
    ).catch((e: Error) => e);
    const text = (err as Error).message;
    expect(text).toContain('is outside your workspace');
    expect(text).toContain('kept at `.held/build.ts`');
    expect(text).toContain('`mv .held/build.ts build.ts`');
    expect(fs.readFileSync(path.join(ws, '.held', 'build.ts'), 'utf8')).toBe(
      'export const a = 1;\n',
    );
  });

  it('keeps a write that does not parse, and the kept copy can be fixed a piece at a time', async () => {
    const broken = 'function a() {\n  return 1;\n\nfunction b() {\n  return (2;\n}\n';
    const err = await (
      tool('write').execute(
        'h2',
        { path: 'app.js', content: broken },
        undefined,
        undefined,
        ctx(ws),
      ) as Promise<unknown>
    ).catch((e: Error) => e);
    const text = (err as Error).message;
    expect(text).toContain('does not parse');
    expect(text).toContain('kept at `.held/app.js`');
    expect(text).toContain('fix it there with `edit`');
    expect(fs.existsSync(path.join(ws, 'app.js'))).toBe(false);
    // One fix of two: still broken, and the edit is allowed in .held/.
    await tool('edit').execute(
      'h3',
      { path: '.held/app.js', edits: [{ oldText: '  return (2;', newText: '  return 2;' }] },
      undefined,
      undefined,
      ctx(ws),
    );
    expect(fs.readFileSync(path.join(ws, '.held', 'app.js'), 'utf8')).toContain('return 2;');
  });

  it('never writes over an earlier kept copy', async () => {
    for (const id of ['h4', 'h5']) {
      await (
        tool('write').execute(
          id,
          { path: 'x.js', content: 'let = ;\n' },
          undefined,
          undefined,
          ctx(ws),
        ) as Promise<unknown>
      ).catch(() => null);
    }
    expect(fs.existsSync(path.join(ws, '.held', 'x.js'))).toBe(true);
    expect(fs.existsSync(path.join(ws, '.held', 'x-2.js'))).toBe(true);
  });

  /* 2026-11-22: one wrong entry used to throw the right ones away (edit-plan.ts). */
  it('applies what it can: a right entry, one off by indentation, and names only the wrong one', async () => {
    const file = path.join(ws, 'page.html');
    fs.writeFileSync(
      file,
      '<div>\n          <div class="icon">sun</div>\n          <h3>Panels</h3>\n  <p>keep</p>\n</div>\n',
    );
    const result = await tool('edit').execute(
      'c5',
      {
        path: 'page.html',
        edits: [
          { oldText: '<p>keep</p>', newText: '<p>kept</p>' },
          {
            oldText: '      <div class="icon">sun</div>\n      <h3>Panels</h3>',
            newText: '      <div class="icon">moon</div>\n      <h3>Panels</h3>',
          },
          { oldText: '<h4>Nowhere</h4>', newText: '<h4>x</h4>' },
        ],
      },
      undefined,
      undefined,
      ctx(ws),
    );
    expect(fs.readFileSync(file, 'utf8')).toBe(
      '<div>\n          <div class="icon">moon</div>\n          <h3>Panels</h3>\n  <p>kept</p>\n</div>\n',
    );
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain('Edited page.html (2 changes)');
    expect(text).toContain(
      "edits[1] was indented differently from the file; applied at the file's indentation.",
    );
    expect(text).toContain('Applied 2 of 3. NOT applied: edits[2]');
    expect(text).not.toContain(ws);
  });

  it('names the path the model used, never the absolute one, when nothing can be placed', async () => {
    fs.writeFileSync(path.join(ws, 'a.md'), 'one\n');
    await expect(
      tool('edit').execute(
        'c6',
        { path: 'a.md', edits: [{ oldText: 'two', newText: 'three' }] },
        undefined,
        undefined,
        ctx(ws),
      ),
    ).rejects.toThrow(/^Could not find the exact text in a\.md\./);
  });
});

describe('a path that is not a path', () => {
  it('refuses tool-call markup instead of making a file out of it', () => {
    // The exact value a 4B model sent on the Reminders run.
    const raw = 'private/var/x/reminders.json\n</parameter>\r\n<parameter=content>\n';
    const note = malformedPathComplaint(raw);
    expect(note).not.toBeNull();
    expect(note).toContain('NOTHING WAS WRITTEN');
    expect(note).toContain('tool-call syntax');
  });

  it('refuses a path with a line break even without markup', () => {
    expect(malformedPathComplaint('notes.txt\nhello')).toContain('line break');
  });

  it('says nothing about an ordinary path', () => {
    expect(malformedPathComplaint('src/index.ts')).toBeNull();
    expect(malformedPathComplaint('/Users/user/Desktop/a file.txt')).toBeNull();
    // A filename may legitimately contain angle brackets; only the tool-call
    // tags are markup.
    expect(malformedPathComplaint('a<b>c.txt')).toBeNull();
  });

  it('repairs a dropped slash on /private, which macOS paths are full of', () => {
    expect(repairDroppedRootSlash('private/var/folders/x/T/w/out.json')).toBe(
      '/private/var/folders/x/T/w/out.json',
    );
  });
});

describe('nestsOwnFolder — a folder nested inside itself by the shell', () => {
  const root = '/w/Bobble/make-an-as-close-as-possible';
  const none = () => false;
  it('refuses the mkdir and cd Nanbeige ran from inside the folder', () => {
    expect(
      nestsOwnFolder(
        'mkdir -p make-an-as-close-as-possible/src && cd make-an-as-close-as-possible && pwd',
        root,
        none,
      ),
    ).toMatch(/already inside `make-an-as-close-as-possible`/);
    expect(nestsOwnFolder('cd make-an-as-close-as-possible', root, none)).toMatch(/Not run/);
  });
  it('leaves ordinary commands, absolute paths and a real nested folder alone', () => {
    expect(nestsOwnFolder('mkdir -p src && cd src', root, none)).toBeNull();
    expect(nestsOwnFolder(`mkdir -p ${root}/src`, root, none)).toBeNull();
    expect(nestsOwnFolder('mkdir -p make-an-as-close-as-possible-2', root, none)).toBeNull();
    expect(nestsOwnFolder('cd make-an-as-close-as-possible', root, () => true)).toBeNull();
  });
});

describe('canonicalPath / isInsideRoots', () => {
  /* MEASURED 2026-11-22: on macOS /var is /private/var; a write inside the working
     folder, named one way, was refused against the root named the other way. */
  it('treats /var and /private/var as one place, for paths that do not exist yet', async () => {
    const { canonicalPath, isInsideRoots } = await import('./sandbox-fs.js');
    const fsMod = await import('node:fs');
    const osMod = await import('node:os');
    const pathMod = await import('node:path');
    const root = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'fence-'));
    const real = fsMod.realpathSync(root);
    const viaOther = real.startsWith('/private/')
      ? real.slice('/private'.length)
      : `/private${real}`;
    const target = pathMod.join(real, 'motion', 'video', 'index.html');
    expect(canonicalPath(target)).toBe(target);
    if (fsMod.existsSync(viaOther)) {
      expect(isInsideRoots(target, [viaOther])).toBe(true);
      expect(isInsideRoots(pathMod.join(viaOther, 'a', 'b.txt'), [real])).toBe(true);
    }
    expect(isInsideRoots('/somewhere/else.txt', [real])).toBe(false);
  });
});

describe('dropOwnFolderCd — `cd` into the folder it is already in runs, not refused', () => {
  const root = '/x/Bobble/chat/workspace';
  const none = () => false;
  it('`cd workspace && cmd` runs cmd from here, with a note', () => {
    const r = dropOwnFolderCd("cd workspace && python3 -c 'print(1)'", root, none);
    expect(r?.command).toBe("cd . && python3 -c 'print(1)'");
    expect(r?.note).toContain('`cd workspace` was skipped');
  });
  it('`cd workspace/src` goes to src', () => {
    expect(dropOwnFolderCd('cd workspace/src && ls', root, none)?.command).toBe('cd src && ls');
  });
  it('leaves other commands and a real nested folder alone', () => {
    expect(dropOwnFolderCd('cd src && ls', root, none)).toBeNull();
    expect(dropOwnFolderCd('ls workspace-notes', root, none)).toBeNull();
    expect(dropOwnFolderCd('cd workspace && ls', root, () => true)).toBeNull();
  });
  it('the mkdir half is still refused', () => {
    expect(nestsOwnFolder('mkdir -p workspace/src', root, none)).toMatch(/Not run/);
  });
});

/*
 * A message's attachments are in the workspace as `attachments/<name>`, the person's
 * own files as links to them (desktop attachments:place, 2026-11-29). A tool result
 * names one the way the model reached it, not where the link leads.
 */
describe('saidPath', () => {
  it('says a linked attachment by its place in the workspace', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-said-'));
    try {
      const ws = path.join(tmp, 'workspace');
      const desk = path.join(tmp, 'Desktop');
      fs.mkdirSync(path.join(ws, 'attachments'), { recursive: true });
      fs.mkdirSync(desk);
      fs.writeFileSync(path.join(desk, 'notes.md'), '# hi');
      fs.symlinkSync(path.join(desk, 'notes.md'), path.join(ws, 'attachments', 'notes.md'));
      expect(saidPath(path.join(ws, 'attachments', 'notes.md'), ws)).toBe('attachments/notes.md');
      // The other spelling of the same root (macOS /private/var) still comes out relative.
      const real = fs.realpathSync(ws);
      expect(saidPath(path.join(real, 'a.txt'), ws)).toBe('a.txt');
      // Outside the workspace it stays absolute.
      expect(saidPath(path.join(desk, 'notes.md'), ws)).toBe(
        fs.realpathSync(path.join(desk, 'notes.md')),
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('folders added beside the working folder (Add a folder…, 2026-11-29)', () => {
  it('are read from the desktop, absolute paths only', () => {
    expect(
      alsoFolders({ BOBBLE_ALSO_FOLDERS: JSON.stringify(['/Users/x/site', 'rel/no']) }),
    ).toEqual(['/Users/x/site']);
    expect(alsoFolders({})).toEqual([]);
    expect(alsoFolders({ BOBBLE_ALSO_FOLDERS: 'not json' })).toEqual([]);
  });

  it('are writable beside the working folder and the sandbox base', () => {
    const roots = allowedWriteRoots('/Users/x/app', '/Users/x', [
      '/Users/x/site',
      '/Volumes/d/assets',
    ]);
    expect(roots).toContain('/Users/x/app');
    expect(roots).toContain('/Users/x/site');
    expect(roots).toContain('/Volumes/d/assets');
    expect(allowedWriteRoots('/Users/x/app', '/Users/x', [])).toHaveLength(2);
  });
});
