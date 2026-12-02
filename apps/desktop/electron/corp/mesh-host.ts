/**
 * The PERSISTENT-SESSION HOST for the agent mesh (the user's model — desktop side): it
 * implements the harness `RunAgentTurn` seam over REAL pi agents. Every mesh agent
 * (CEO, manager, engineers, specialists) is a PERSISTENT pi session that stays open
 * across turns — its history, its own tool calls and the server's warm KV all still
 * there when it is next spoken to — and its universal
 * `talk_to` / `commission_specialist` tools route through the mesh — so anyone can talk
 * to anyone. Writing a contract (manager → engineer), submitting it (engineer →
 * manager), and commissioning a specialist are all the SAME conversation.
 *
 * Turns run through the {@link AgentPool}, which opens each role's session ONCE and
 * keeps it (bounded, LRU-evicted, resumable from its file). It inherits the sampling,
 * the per-call abort watchdog, the live activity stream and the tool loop unchanged;
 * this host adds the communication tools as `ToolDefinition`s whose async `execute`
 * calls the mesh router — the exact shape the `consult` tool already uses to spawn an
 * advisor and await its reply.
 *
 * WHAT THIS REPLACED: an 8,000-character transcript TAIL, replayed into a brand-new
 * session on every turn. That is a summary handed to a stranger, and it cost a full
 * re-prefill each time. A role now simply remembers.
 *
 * VERIFICATION: the routing, the peer permissions, and the bounds this sits on ARE
 * unit-tested (mesh.ts / corp-mesh.ts). This host itself runs REAL pi sessions, so it
 * is verified end-to-end only on a LIVE run — no unit test exercises a real model.
 */

import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import {
  AgentMesh,
  buildCorpRoster,
  COMMISSION_SPECIALIST_TOOL,
  classifyVerification,
  DELEGATION_ACTIVATED,
  divisionBriefing,
  extractClaims,
  finalCheck,
  HAND_REASONS,
  HandLedger,
  type HandReason,
  MESH_SPECIALIST_KINDS,
  type MeshAgent,
  type MeshHop,
  NOT_READY_TO_DELEGATE,
  PAUSE_TOOL,
  PAUSE_TOOL_DEF,
  PauseLedger,
  pausedNote,
  RAISE_HAND_TOOL,
  RAISE_HAND_TOOL_DEF,
  type RaisedHand,
  READY_TO_DELEGATE_DEFINITION,
  READY_TO_DELEGATE_TOOL,
  REQUEST_TEST_TOOLS_DEFINITION,
  REQUEST_TEST_TOOLS_TOOL,
  type RoleAgentActivity,
  type RunAgentTurn,
  raisedHandReply,
  specialistId,
  TALK_TO_TOOL,
  type TalkFn,
  TEST_TOOL_KIT_NAMES,
  toolsForKits,
  treeDelta,
  type VerificationProfile,
  verificationBriefing,
  WAIT_TOOL,
  WAIT_TOOL_DEF,
  type WaitOutcome,
  withHandAlerts,
} from '@bobble/harness/corp';
import { unattachedScripts } from '@bobble/mac-connectors/godot';
import { createLogger } from '@bobble/shared';
import type { ExtensionFactory, ToolDefinition } from '@mariozechner/pi-coding-agent';
import { app } from 'electron';
import { getInferenceContextWindow, getInferenceUtility } from '../inference/llm-main';
import { AgentPool } from './agent-pool';
import { blindCriticEnabled, blindCriticReport } from './blind-critic';
import {
  blockedCapabilities,
  type Capability,
  capabilityBriefing,
  probeCapabilities,
} from './capabilities';
import type { CorpModelHandle } from './role-agent';
import {
  createSubmitWorkTool,
  SUBMIT_WORK_TOOL,
  type SubmittedWork,
  submissionNote,
} from './submit-work';
import { TeamBook } from './team-record';
import { repairNote, repairShadowTree } from './workspace-paths';

const log = createLogger('desktop:corp');

/**
 * A CHILD PROCESS THAT DOES NOT FREEZE THE APP. The final check's runs — Godot's
 * load, its crash test, a project's build script, pytest — used `spawnSync` in
 * the main process, so the whole window stopped answering for as long as each
 * took (up to 45 s for Godot, 120 s for a suite) on every final check. Same
 * result shape as spawnSync's, so the readers did not change; a timeout is an
 * error whose message says so.
 */
function runAsync(
  cmd: string,
  args: readonly string[],
  opts: { cwd?: string; timeout: number },
): Promise<{ stdout: string; stderr: string; status: number | null; error?: Error }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cmd, [...args], { cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({
        stdout,
        stderr,
        status: null,
        error: e instanceof Error ? e : new Error(String(e)),
      });
      return;
    }
    child.stdout?.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr?.on('data', (d) => {
      stderr += String(d);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, opts.timeout);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, status: null, error: e });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        stdout,
        stderr,
        status: code,
        ...(timedOut ? { error: new Error(`${cmd} timed out (ETIMEDOUT)`) } : {}),
      });
    });
  });
}

/** The ONLY string that means the project is fine. Everything else is a failure,
 * however it is worded — see the note in the bump. */
export const CLEAN_LOAD = 'It loaded with NO errors.';

/**
 * WHAT A TEXT-ONLY TEAM IS TOLD ABOUT ITS OWN EYES. MEASURED, corp run 3 of
 * 2026-10-25 (Spark-X2.6, which reads no images): the engineer and the visual
 * specialist each took a screenshot to check their work and were answered
 * "Current model does not support images" — and the scene in it was a grey
 * screen. Said once, up front, so nobody plans a check they cannot do and the
 * user is told what was not looked at.
 */
export const BLIND_TEAM_NOTE =
  'THIS TEAM CANNOT SEE IMAGES. The model every role runs on reads text only: a ' +
  'screenshot, a render or a preview comes back to you as nothing — the visual ' +
  'specialist included. Check what is on screen in words instead: the structure (a ' +
  "scene's node list, a page's DOM text), what a render REPORTS (`godot shot` says " +
  'how much of the frame is one flat colour), sizes, counts and logs. And when you ' +
  'report, say plainly which visual parts nobody looked at.';
/**
 * There is no runtime we know how to check for this project.
 *
 * A THIRD state, and the reason it has to be one. The bump decided "broken" as
 * `!state.startsWith(CLEAN_LOAD)` — two states, success or failure — so this
 * message, which is neither, read as failure. MEASURED on a Python app the team
 * had built correctly: the manager was told "STOP. I ran the project check
 * myself and IT DOES NOT LOAD" and "Fix exactly these errors and nothing else",
 * about a project with no errors and no check. It would have spent all six bumps
 * chasing a phantom.
 *
 * That is five of the six corp benchmarks — Python, web, decks, documents,
 * anything without a runtime we drive. Only Godot escaped, because Godot is the
 * only runtime `runtimeCheck` knows.
 */
const NO_CHECK = '(no automatic check exists for this kind of project.)';
/** Is this the "we could not check" state rather than a verdict? */
export function isUncheckable(state: string): boolean {
  return state.startsWith(NO_CHECK);
}

/**
 * LOADING IS NOT RUNNING.
 *
 * Run 33 produced a project that loaded with zero errors and then crashed Godot
 * with signal 11 the moment it drew a frame: its MainScene.tscn parsed fine but
 * made a `CanvasLayer` the root and attached `Player.gd` to it, so a character
 * script ran against a node type that has none of its methods. A parser cannot
 * see that; only running can.
 *
 * So a clean load is followed by twenty frames of actual play. `--write-movie`
 * with `--quit-after` renders and exits by itself, which is the only reason this
 * is safe to do from a synchronous seam.
 */
async function crashComplaint(cwd: string): Promise<string | null> {
  const movie = nodePath.join(tmpdir(), `pd-crash-${Date.now().toString(36)}.avi`);
  /*
   * OFF THE SCREEN AND OUT OF THE WAY. Drawing frames needs a real window (a
   * headless Godot draws nothing to crash on), so this opened one in the middle
   * of the person's screen on every final check of a Godot run, and took focus.
   * Placed far off-screen with Godot's own no-focus setting (an override.cfg,
   * only for this run and only where the project has none), as `godot shot`
   * does (mac-connectors godot.ts).
   */
  const override = nodePath.join(cwd, 'override.cfg');
  let ownOverride = false;
  try {
    readFileSync(override);
  } catch {
    try {
      writeFileSync(override, '[display]\n\nwindow/size/no_focus=true\n');
      ownOverride = true;
    } catch {
      /* read-only project: run without it */
    }
  }
  const r = await runAsync(
    'godot',
    [
      '--path',
      cwd,
      '--position',
      '-20000,-20000',
      '--write-movie',
      movie,
      '--fixed-fps',
      '30',
      '--quit-after',
      '20',
    ],
    { timeout: 45_000 },
  );
  if (ownOverride) {
    try {
      unlinkSync(override);
    } catch {
      /* already gone */
    }
  }
  try {
    unlinkSync(movie);
  } catch {
    /* never written */
  }
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  if (!/Program crashed with signal|handle_crash/.test(out)) return null;
  const script = /res:\/\/[\w./-]+\.gd/.exec(out)?.[0] ?? '';
  return (
    'It LOADS without errors and then CRASHES as soon as it draws a frame ' +
    `(signal 11)${script === '' ? '' : `, around ${script}`}. Parsing a scene is not ` +
    'running it. The usual cause is a node given a script meant for a different ' +
    'type — a CharacterBody2D script on a CanvasLayer or a Node2D, say, so the ' +
    'script calls methods that node does not have. Check that every `script =` in ' +
    'your scene is on a node of the type that script expects.'
  );
}

/**
 * "No errors" from an empty project is not success — see the note in
 * {@link runtimeCheck}. A game needs a scene, and project.godot has to name it.
 */
export function emptyProjectComplaint(cwd: string): string | null {
  const scenes: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 3 || scenes.length > 0) return;
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (name.startsWith('.')) continue;
      const full = nodePath.join(dir, name);
      try {
        if (statSync(full).isDirectory()) walk(full, depth + 1);
        else if (name.endsWith('.tscn')) scenes.push(name);
      } catch {
        /* unreadable */
      }
    }
  };
  walk(cwd, 0);
  let cfg = '';
  try {
    cfg = readFileSync(nodePath.join(cwd, 'project.godot'), 'utf8');
  } catch {
    return 'There is no project.godot at all, so this is not a Godot project yet.';
  }
  if (scenes.length === 0) {
    return (
      'It reported no errors — because there is NOTHING TO LOAD. There is not a ' +
      'single .tscn in the project, so Godot opened an empty window. A game needs a ' +
      'scene: build one with a script and save it, then point run/main_scene at it. ' +
      'No errors from an empty project is not success.'
    );
  }
  if (!/^\s*run\/main_scene\s*=/m.test(cfg)) {
    return (
      `It reported no errors, but project.godot has no \`run/main_scene\` line, so ` +
      `Godot has nothing to open. Point it at a scene you built (found: ${scenes.join(', ')}).`
    );
  }
  if (!/^\s*config_version\s*=/m.test(cfg)) {
    return (
      'It reported no errors, but project.godot has no `config_version=5` line — ' +
      'Godot is ignoring the file entirely and running defaults, not your game.'
    );
  }
  return null;
}

/*
 * THE GODOT CHEAT-SHEET LIVED HERE, AND HAS BEEN REMOVED.
 *
 * A REMEDIES table grew here mapping specific Godot errors to specific fixes —
 * malformed [input] maps, autoload path syntax, PackedScene incantations,
 * main_scene extensions. It measurably worked, and the user called it correctly:
 * "that sounds like overfitting the harness to this specific task." It was a
 * harness learning one engine.
 *
 * What stays is the mechanism, which is engine-agnostic: RUN the check, RUN the
 * build script, show the failing lines, show the file listing, and refuse to
 * call an empty or crashing project a success. Those work for a Rust binary or a
 * notebook exactly as well.
 *
 * The diagnostic value was real and is preserved in CORP-RUN-REPORT.md: it is
 * how we learned that every failure was one unfamiliar API call rather than a
 * reasoning failure.
 */

/**
 * Pull the actual lines an error points at. Godot names `file:line` (and
 * sometimes an absolute path); showing those lines beside the message is the
 * difference between "fix line 27" and being able to.
 */
export function excerptFailures(state: string, cwd: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of state.split('\n')) {
    /*
     * Godot writes file positions two ways, and only one of them is `file:line`:
     *   res://scenes/game.tscn:15 - Parse Error: …
     *   Error parsing '/abs/project.godot' at line 25: …
     * The second is the format of the failure that has killed the most runs, and
     * the first version of this regex missed it entirely — so the excerpt never
     * fired for exactly the case it was written for.
     */
    const m =
      /(?:res:\/\/|\/)([\w./ -]+?):(\d+)/.exec(line) ??
      /'[^']*?([\w./ -]+)'\s+at line\s+(\d+)/.exec(line);
    if (m === null) continue;
    const rel = (m[1] ?? '').trim();
    const at = Number(m[2]);
    const key = `${rel}:${at}`;
    if (seen.has(key) || out.length > 3) continue;
    seen.add(key);
    const abs = rel.startsWith(cwd) ? rel : nodePath.join(cwd, rel.replace(`${cwd}/`, ''));
    try {
      const body = readFileSync(abs, 'utf8').split('\n');
      const from = Math.max(0, at - 3);
      const to = Math.min(body.length, at + 2);
      const shown = body
        .slice(from, to)
        .map((t, i) => `${from + i + 1 === at ? '>>' : '  '} ${from + i + 1}| ${t}`)
        .join('\n');
      out.push(`--- ${rel} around line ${at} ---\n${shown}`);
    } catch {
      out.push(`--- ${rel} could not be read ---`);
    }
  }
  return out.length === 0 ? '' : `The lines those errors point at:\n${out.join('\n')}`;
}

/**
 * Directories that are never the product: installed dependencies and build
 * output. Kept as one set so every tree walk in this file agrees on it — the bug
 * below was one walker disagreeing with its three siblings.
 */
const IGNORED_TREE_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'venv',
  '.venv',
  '__pycache__',
  'target',
  'Pods',
]);

/**
 * The workspace's files, relative and sorted — context for a missing-file error,
 * and the "WHAT ALREADY EXISTS HERE" block every role is briefed with.
 *
 * DEPENDENCIES ARE NOT THE PROJECT. This skipped dotfiles and nothing else,
 * while the three other walkers in this file all skip `node_modules` too. The
 * moment a team runs `npm install`, ~7,000 files appear, `node_modules` sorts
 * ahead of `src`, and the 60-entry cap is spent before the walk ever reaches the
 * product.
 *
 * MEASURED, run 6: the manager commissioned a visual specialist to inspect the
 * app's UI, and its entire orientation read
 *
 *   WHAT ALREADY EXISTS HERE
 *     node_modules/@develar/schema-utils/CHANGELOG.md
 *     node_modules/@electron/asar/lib/asar.js          … 20 lines of this
 *
 * It never saw src/main/main.js or src/renderer/index.html. It spent 33 bash
 * calls hunting for paths it had invented — `apps/desktop/src`, `*.tsx` — and
 * finished with "No localconvert directory found". A briefing that describes
 * somebody else's package internals is worse than no briefing: it is confidently
 * wrong about the one fact the role most needs.
 */
/**
 * Name the reason an agent's turn ended, when we actually know it.
 *
 * Only ever states what the provider reported. `length` is the one that matters
 * in practice — a turn cut off at the output cap looks identical to a turn with
 * nothing to say, and telling them apart is what lets the caller respond
 * usefully instead of concluding the work does not exist.
 */
export function emptyReplyCause(stopReason: string | undefined): string {
  if (stopReason === 'length') {
    return ' — its turn was cut off at the output limit, mid-sentence, so whatever it was composing never arrived';
  }
  if (stopReason === 'error' || stopReason === 'aborted')
    return ` — its turn ended with a ${stopReason}`;
  return '';
}

export function listProject(cwd: string): string {
  const walk = (dir: string, prefix: string, out: string[]): void => {
    if (out.length > 60) return;
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (e.name.startsWith('.') || IGNORED_TREE_DIRS.has(e.name)) continue;
      const rel = prefix === '' ? e.name : `${prefix}/${e.name}`;
      if (e.isDirectory()) walk(nodePath.join(dir, e.name), rel, out);
      else out.push(rel);
    }
  };
  try {
    const out: string[] = [];
    walk(cwd, '', out);
    return out.length === 0 ? '  (nothing at all)' : out.map((f) => `  ${f}`).join('\n');
  } catch {
    return '  (could not be listed)';
  }
}

/**
 * Run the one command that proves whether a runtime-typed project actually loads,
 * and return what it printed. The harness does this itself because asking the
 * model to failed four consecutive runs (11 and 12 spent 66 and 65 tool calls
 * without running it once, and both shipped a project that does not open).
 *
 * Godot's `--headless --quit` loads every script and scene, prints every parse
 * error, and exits on its own — there is no `timeout` on macOS to fall back on,
 * so a command that self-terminates is the whole requirement.
 */
/**
 * RUN THE TESTS, and say what really happened.
 *
 * MEASURED: a run asked for a CSV merger "with tests". The team delivered
 * `test_merger.py` — 35 lines, correctly named, containing NO test functions at
 * all. It was a top-level script that made some files and called the merger.
 * `pytest` collected zero items and printed "no tests ran", which reads as fine
 * to anything not looking closely, and the claim "with tests" went undischarged.
 *
 * This is the pattern that works in this codebase: the harness DOES the check and
 * puts the real output in front of the model, rather than asking it to. Zero
 * collected tests is reported as the failure it is — a file named `test_*` that
 * contains no test is worse than no file, because it answers the question
 * falsely.
 *
 * Deliberately generic across ecosystems, and SILENT when there is nothing to
 * run: a task that never asked for tests must not be nagged about them.
 */
export async function testSuiteReport(cwd: string): Promise<string> {
  const has = (re: RegExp): boolean => {
    const walk = (dir: string, depth: number): boolean => {
      if (depth > 2) return false;
      let entries: string[] = [];
      try {
        entries = readdirSync(dir);
      } catch {
        return false;
      }
      for (const name of entries) {
        if (name.startsWith('.') || name === 'node_modules') continue;
        const full = nodePath.join(dir, name);
        try {
          if (statSync(full).isDirectory()) {
            if (walk(full, depth + 1)) return true;
          } else if (re.test(name)) return true;
        } catch {
          /* unreadable entry */
        }
      }
      return false;
    };
    return walk(cwd, 0);
  };

  if (!has(/^(test_.*|.*_test)\.py$/i)) return '';
  const res = await runAsync('python3', ['-m', 'pytest', '-q'], {
    cwd,
    timeout: 120_000,
  });
  const out = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim();
  /* A runner that is not installed has not run anything: saying the tests FAIL
     sends the team to fix code that may be fine. */
  if (/No module named pytest/i.test(out)) {
    return (
      'I could not run your tests: pytest is not installed in this environment. Run them ' +
      'the way the project expects (or install pytest) and report what passed.'
    );
  }
  if (/no tests ran|collected 0 items/i.test(out)) {
    return [
      'I RAN YOUR TESTS AND THERE ARE NONE.',
      '',
      out.split('\n').slice(-4).join('\n'),
      '',
      'A file named `test_*.py` that contains no test function is worse than no',
      'file: it answers "did you write tests?" falsely. pytest collects functions',
      'named `test_*` — top-level script code is never run. Write real tests, run',
      'them, and tell me what passed.',
    ].join('\n');
  }
  if (res.status !== 0) {
    return ['I RAN YOUR TESTS AND THEY FAIL:', '', out.split('\n').slice(-25).join('\n')].join(
      '\n',
    );
  }
  return `I ran your tests: ${out.split('\n').slice(-1)[0] ?? 'passed'}`;
}

/**
 * WRITTEN, BUT NOT REACHABLE. The file exists and nothing can ever get to it.
 *
 * MEASURED (run 9, Godot): the team wrote `main_scene.tscn` and `main_scene.gd`,
 * announced a working game, and never added `run/main_scene` to `project.godot`.
 * The scene was perfect and unreachable, so Godot started with nothing to run and
 * hung — which surfaced as a 45s timeout three layers away from the cause.
 *
 * This is the same shape as the two before it: `test_merger.py` containing no
 * test function, and a mesh entry id naming a seat that did not exist. A thing is
 * registered, and separately it is REACHABLE, and this harness keeps assuming the
 * first implies the second. So check the general property, not the Godot one:
 * which files does nothing else mention?
 *
 * Deliberately conservative, because a false accusation costs more than a miss:
 *   - matches on the STEM, so `player.gd` counts as referenced by `player.tscn`;
 *   - exempts conventional entry points, which nothing is supposed to reference;
 *   - exempts tests, which are discovered by name rather than referenced;
 *   - only considers files that must be wired up to do anything — a stray .md or
 *     .csv is a legitimate standalone deliverable and is never flagged.
 *
 * And it reports EVIDENCE, not a verdict. "Nothing references these" is a fact;
 * "these are broken" is a guess, and this file has already been burned once by
 * stating a conclusion it had not verified.
 */
const ENTRY_NAMES = new Set([
  'main.py',
  'app.py',
  '__init__.py',
  '__main__.py',
  'index.html',
  'index.js',
  'index.ts',
  'main.js',
  'main.ts',
  'main.go',
  'main.rs',
  'main.c',
  'main.cpp',
  'project.godot',
  'package.json',
  'pyproject.toml',
  'setup.py',
  'cargo.toml',
  'go.mod',
  'makefile',
  'dockerfile',
  'cmakelists.txt',
  'tsconfig.json',
]);

/** Files that are inert unless something points at them. Docs and data are
 * excluded on purpose: an unreferenced README is not a defect. */
const MUST_BE_WIRED = new Set([
  '.gd',
  '.tscn',
  '.tres',
  '.py',
  '.js',
  '.ts',
  '.jsx',
  '.tsx',
  '.css',
  '.scss',
  '.html',
  '.vue',
  '.svelte',
  '.glsl',
  '.shader',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
]);

function isTestFile(rel: string): boolean {
  const base = nodePath.basename(rel).toLowerCase();
  return (
    /^(test_.*|.*_test)\.[a-z]+$/.test(base) ||
    /\.(test|spec)\.[a-z]+$/.test(base) ||
    rel.toLowerCase().split('/').includes('tests') ||
    rel.toLowerCase().split('/').includes('test')
  );
}

export function orphanReport(cwd: string): string {
  const files: string[] = [];
  const walk = (dir: string, prefix: string, depth: number): void => {
    if (depth > 4 || files.length > 400) return;
    let entries: import('node:fs').Dirent[] = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const rel = prefix === '' ? e.name : `${prefix}/${e.name}`;
      if (e.isDirectory()) walk(nodePath.join(dir, e.name), rel, depth + 1);
      else files.push(rel);
    }
  };
  walk(cwd, '', 0);
  if (files.length < 2) return '';

  const text = new Map<string, string>();
  for (const rel of files) {
    try {
      const full = nodePath.join(cwd, rel);
      if (statSync(full).size > 400_000) continue;
      text.set(rel, readFileSync(full, 'utf8').toLowerCase());
    } catch {
      /* binary or unreadable — it simply cannot mention anything */
    }
  }

  const orphans = files.filter((rel) => {
    const base = nodePath.basename(rel).toLowerCase();
    if (ENTRY_NAMES.has(base) || isTestFile(rel)) return false;
    if (!MUST_BE_WIRED.has(nodePath.extname(base))) return false;
    const stem = base.slice(0, base.length - nodePath.extname(base).length);
    if (stem.length < 3) return false; // too short to match on without noise
    for (const [other, body] of text) {
      if (other === rel) continue;
      if (body.includes(stem)) return false;
    }
    return true;
  });
  if (orphans.length === 0) return '';

  return [
    'NOTHING REFERENCES THESE FILES:',
    '',
    ...orphans.slice(0, 8).map((f) => `  ${f}`),
    ...(orphans.length > 8 ? [`  …and ${orphans.length - 8} more`] : []),
    '',
    'I searched every other file in the workspace and none of them mention these',
    'by name. A file nothing points at never runs, however correct it is — it is',
    'not part of the product yet. Either wire each one in where it belongs (an',
    'import, an entry-point setting, a link, a scene reference) or delete it.',
    'If one is genuinely meant to stand alone, say which and why.',
  ].join('\n');
}

/**
 * Has anything been BUILT yet? The cheapest possible question, and nothing was
 * asking it.
 *
 * MEASURED, run 11: 2.5 minutes in, the manager had written its plan and its
 * first contract and no engineer had run. The workspace held `.bobble-chat` and
 * an empty `.scratch`. The harness read that turn ending as a HANDBACK and told
 * the manager "THIS IS THE FINAL CHECK. Do it now, in this turn", listing its
 * plan back to it as twelve claims about a finished product.
 *
 * The cause is the fourth instance of one mistake: `runtimeCheck` returns
 * `NO_CHECK` for anything that is not Godot, `broken` is false for it, and the
 * branch below is labelled "Clean". So "there is no check for this kind of
 * project" silently became "the work is done and it is fine" — after previously
 * meaning "it does not load", and before that letting "It loads." be printed
 * when nothing had been checked at all. Godot escapes only because its check is
 * what drives its loop; the other five benchmarks have no check, so every one of
 * them has been getting a final-check demand at the end of turn one.
 *
 * A blind critic found this by going and looking ("the directory is empty"), and
 * this is that finding turned into something that costs nothing and always runs.
 */
export function hasProduct(cwd: string): boolean {
  const walk = (dir: string, depth: number): boolean => {
    if (depth > 3) return false;
    let entries: import('node:fs').Dirent[] = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const e of entries) {
      // `.scratch` is the roles' own working area and `.bobble-chat` is the
      // folder's claim file — neither is a deliverable.
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      if (e.isDirectory()) {
        if (walk(nodePath.join(dir, e.name), depth + 1)) return true;
      } else return true;
    }
    return false;
  };
  return walk(cwd, 0);
}

export async function runtimeCheck(runtime: string | null, cwd: string): Promise<string> {
  if (runtime !== 'godot') return NO_CHECK;
  /*
   * BOTH STREAMS. Godot prints every error to STDERR and still exits 0, and
   * `execFileSync` returns STDOUT only — so the first version of this read an
   * empty stream, found no errors in it, and told the CEO "It loaded with NO
   * errors." The CEO then reported "Project loads cleanly" about a project with
   * five parse errors. It did exactly what the harness told it; the lie was
   * mine. Measured: 0 error lines on stdout, 5 on stderr, for the same project.
   */
  /*
   * SYNCHRONOUS ON PURPOSE, and it does block the main process for a few
   * seconds. `bump.nextPrompt` is a synchronous seam, and this only runs BETWEEN
   * turns of a corp run — never while anything is streaming — so the cost is a
   * brief pause in a window that is already showing a situation room. Worth
   * naming rather than leaving to be discovered: if nextPrompt ever becomes
   * async, this should be the first thing moved off the main thread.
   */
  const r = await runAsync('godot', ['--headless', '--quit', '--path', cwd], {
    // Kept SHORT because this blocks the main process (see the note above). A
    // load check that has not answered in 45s is a hang, not a slow project —
    // and adding a second godot call here made an over-long block visible as an
    // unresponsive window.
    timeout: 45_000,
  });
  const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const errs = text.split('\n').filter((l) => /ERROR|SCRIPT ERROR/.test(l));
  if (r.error !== undefined) {
    /*
     * A TIMEOUT IS A DIAGNOSIS, NOT AN ACCIDENT.
     *
     * `godot --headless --quit` exits by itself — unless it has nothing to run,
     * in which case it waits. MEASURED on this run: a project.godot with a valid
     * config_version and real scenes but NO `run/main_scene` hung for over two
     * minutes with no output at all. Reporting "spawnSync ETIMEDOUT" tells the
     * model nothing it can act on, and the cause is nearly always the same one,
     * which emptyProjectComplaint already knows how to name — it was just never
     * consulted on this branch.
     */
    const timedOut = /ETIMEDOUT|timed out/i.test(r.error.message);
    // The complaint opens "It reported no errors, but ..." — true on the success
    // branch it was written for, false here, where nothing was reported at all.
    // A harness statement that is not true is the thing this file keeps paying for.
    const why = emptyProjectComplaint(cwd)?.replace(/^It reported no errors,\s*but\s*/i, '');
    if (timedOut) {
      return [
        'The check TIMED OUT — Godot never exited.',
        '',
        why ??
          'That means it had nothing to run and sat waiting. Almost always the ' +
            'project has no `run/main_scene` set in project.godot, or that file is ' +
            'malformed, so Godot fell back to a window instead of loading and quitting.',
        '',
        `The project directory contains:\n${listProject(cwd)}`,
      ].join('\n');
    }
    return `The check could not run: ${r.error.message}`;
  }
  if (errs.length === 0) {
    /*
     * LOADING CLEANLY IS NOT THE SAME AS BEING A GAME.
     *
     * Run 29's project.godot was not Godot syntax at all — a YAML-ish build
     * config with GCC flags and `engine_hollywood` — and the project contained
     * no .tscn whatsoever. Godot ignores what it cannot parse, loads nothing,
     * and reports no errors. Both this check and my own verifier called that
     * clean, which would have ended the convergence loop on an empty directory.
     */
    const empty = emptyProjectComplaint(cwd);
    if (empty !== null) return empty;
    /*
     * …AND LOADING CLEANLY IS NOT RUNNING. Corp run 3 of 2026-10-25 delivered a
     * scene whose script was attached to no node (`ext_resource = …` where
     * `script = …` belongs): Godot loaded it without a word, so this said CLEAN
     * and the manager signed off a grey screen with a label. What Godot does
     * not report, the scene files do (unattachedScripts).
     */
    const unrun = unattachedScripts(cwd);
    if (unrun.length > 0) return [`${unrun.length} problem(s):`, ...unrun].join('\n');
    return (await crashComplaint(cwd)) ?? CLEAN_LOAD;
  }
  /*
   * RUN THE BUILD SCRIPT AND SEE IF THAT FIXES IT.
   *
   * Runs 30, 33 and 34 each wrote a build script AND hand-wrote the scene it was
   * meant to generate, and the hand-written one — `[sub_resource type=
   * "TextureRect"]`, a CanvasLayer root, function-call ext_resource syntax — is
   * what broke the project. The script was right there, unrun.
   *
   * So when the scene is the problem and a build script exists, run it and check
   * again. Either it produces a valid scene (and the run continues) or it does
   * not, and the model is told exactly why its own script fails — which is more
   * than it had before either way.
   */
  const sceneBroken = /\.tscn/i.test(text);
  if (sceneBroken) {
    const ran = await runBuildScript(cwd);
    if (ran !== null) {
      const retry = await runAsync('godot', ['--headless', '--quit', '--path', cwd], {
        timeout: 45_000,
      });
      const after = `${retry.stdout ?? ''}\n${retry.stderr ?? ''}`
        .split('\n')
        .filter((l) => /ERROR|SCRIPT ERROR/.test(l));
      if (after.length === 0) {
        log.info('corp repair: build script produced a working scene', { cwd });
        const empty = emptyProjectComplaint(cwd);
        if (empty === null) {
          return `${CLEAN_LOAD}\nNOTE: I ran your ${ran.name} for you and it produced a working scene. Point run/main_scene at what it saved and do not hand-edit the .tscn.`;
        }
      }
      return [
        `${errs.length} problem(s):`,
        errs.slice(0, 20).join('\n'),
        ran.report,
        after.length > 0 && after.length < errs.length
          ? `After running it, ${after.length} problem(s) remain.`
          : '',
      ]
        .filter((part) => part !== '')
        .join('\n');
    }
  }
  return [`${errs.length} problem(s):`, errs.slice(0, 20).join('\n'), await buildScriptReport(cwd)]
    .filter((part) => part !== '')
    .join('\n');
}

/**
 * If a scene-building script is sitting there unrun, RUN IT and report what it
 * said.
 *
 * Run 23 wrote a build.gd that calls `ResourceSaver.save()` — the remedy landed —
 * and then never executed it, so the project stayed sceneless and nobody ever saw
 * that the script was itself broken: `extends Node` with `_ready()` where
 * `--script` needs a SceneTree and `_init()`, a Node handed to `ResourceSaver`
 * instead of a packed scene, and an invented `MODE_2DOFTHREE` constant.
 *
 * An unrun script is not evidence of anything. Running it is bounded (`--script`
 * exits on its own) and turns a file nobody looked at into the specific errors
 * the model needs. Same principle as running the load check rather than asking
 * for it.
 */
async function runBuildScript(cwd: string): Promise<{ name: string; report: string } | null> {
  const report = await buildScriptReport(cwd);
  if (report === '') return null;
  const name = /I ALSO RAN YOUR ([\w./-]+)/.exec(report)?.[1] ?? 'build script';
  return { name, report };
}

async function buildScriptReport(cwd: string): Promise<string> {
  /*
   * LOOK IN SUBDIRECTORIES. Run 26 put its build script at `scripts/build_game.gd`
   * and a top-level-only readdir missed it entirely — so the runner I had just
   * added never fired on the very run it was written for.
   */
  const find = (dir: string, prefix: string, depth: number, out: string[]): void => {
    if (depth > 2) return;
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (name.startsWith('.')) continue;
      const full = nodePath.join(dir, name);
      const rel = prefix === '' ? name : `${prefix}/${name}`;
      try {
        if (statSync(full).isDirectory()) find(full, rel, depth + 1, out);
        else if (/^build.*\.gd$/i.test(name)) out.push(rel);
      } catch {
        /* unreadable entry */
      }
    }
  };
  const scripts: string[] = [];
  find(cwd, '', 0, scripts);
  if (scripts.length === 0) return '';
  const name = scripts[0] as string;
  const r = await runAsync('godot', ['--headless', '--script', name], {
    cwd,
    timeout: 45_000,
  });
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const errs = out.split('\n').filter((l) => /ERROR|SCRIPT ERROR/.test(l));
  if (errs.length === 0) {
    return (
      `\nI ALSO RAN YOUR ${name} — it reported no errors. If the scene it should ` +
      'produce is still missing, it is not actually saving one.'
    );
  }
  return (
    `\nI ALSO RAN YOUR ${name}, AND IT IS BROKEN:\n${errs.slice(0, 10).join('\n')}\n` +
    'Fix the build script first — nothing it should have produced exists until it runs clean.'
  );
}

/** A pi tool result carrying a single text block (the reply the calling agent reads). */
function textResult(text: string): {
  content: Array<{ type: 'text'; text: string }>;
  details: undefined;
} {
  return { content: [{ type: 'text', text }], details: undefined };
}

/** Build the two universal communication tools for `agent`, bound to the mesh router
 * `talk`: `talk_to` (its non-specialist peers) + `commission_specialist` (all
 * specialties — everyone gets it). Each tool's async execute calls `talk` and returns
 * the peer's reply, exactly like the consult tool awaits an advisor. */

/**
 * Where the office renderers live, as an ABSOLUTE path.
 *
 * The document specialist's prompt names `tools/office-gen/...`, but a corp run
 * has cwd set to the user's WORKSPACE, not the repo — so a relative path there
 * resolves to nothing and the specialist would conclude the scripts do not
 * exist and start hand-writing OOXML, which is the exact failure it was added
 * to prevent. Tell it the real location instead.
 */
/**
 * What the document specialist needs to actually RUN the renderers: where they
 * are, and which server they should talk to.
 *
 * The scripts default to :8099, which is the bare testbed. Inside the app the
 * supervisor picks a FREE port per launch, so that default is
 * connection-refused — and a specialist whose renderer "does not work" goes
 * straight back to hand-writing the file format, which is the one thing this
 * specialist exists to prevent. Give it the live URL and a command that works
 * as written.
 */
function officeGenNote(): string {
  const dir = officeGenDir();
  const base = getInferenceUtility()?.baseUrl ?? '';
  const env = base.length > 0 ? `PI_OFFICE_GEN_SERVER=${base} ` : '';
  return [
    ``,
    `Your office_make / office_edit / office_inspect tools ARE the pipeline; use them.`,
    `Should you ever need the scripts directly, they are at ${dir} and the one entry`,
    `point is office.py — the local model server is NOT on a fixed port, so:`,
    ``,
    `  ${env}python3 ${dir}/office.py make pptx --brief "<everything it should say>" --out <path>`,
    `  ${env}python3 ${dir}/office.py edit <file> --instruction "<the change>"`,
    ``,
    `If a run fails, report what it printed. Do NOT fall back to writing the file`,
    `format yourself — that has never once produced a file that opens.`,
  ].join('\n');
}

function officeGenDir(): string {
  return app.isPackaged
    ? nodePath.join(process.resourcesPath, 'office-gen')
    : nodePath.join(app.getAppPath(), '..', '..', 'tools', 'office-gen');
}

/** The manager's gate state for one run. Mutated by the gate tools. */
interface ManagerGateState {
  /** False until `ready_to_delegate` is called; the contract tools refuse. */
  delegationOpen: boolean;
  /** Tools granted by `request_test_tools` (also merged into every later turn's spec). */
  grantedTools: Set<string>;
  /** Activate granted tools in the agent's open session at once (AgentPool.addTools). */
  activate?: (agentId: string, names: readonly string[]) => boolean;
  /** What the manager said it was about to hand out. */
  planSummary: string;
}

/**
 * The slice of the mesh the communication tools need. Narrow on purpose: these
 * tools should be able to hand work out and stand by, and nothing else.
 */
export interface MeshDispatcher {
  dispatch(from: string, to: string, message: string): string;
  waitOn(from: string): Promise<WaitOutcome>;
  outstanding(from: string): string[];
  /** Messages queued for a busy agent, handed over and cleared (mesh.takeWaiting). */
  takeWaiting?(agentId: string): string;
}

/**
 * Work this agent hands DOWN runs in parallel; everything else is a question
 * whose answer is the point.
 *
 * A manager briefing engineer:1 must not block, or engineer:2 could never start
 * and there would be no round to wait on. But a commissioned specialist's
 * measurement, and a report UP the chain, are both things the sender needs in
 * hand before it can carry on — those stay synchronous.
 */
export function dispatchesTo(agent: MeshAgent, recipient: string): boolean {
  if (agent.role !== 'manager' && agent.role !== 'ceo') return false;
  return recipient.startsWith('engineer:');
}

/**
 * Who this agent reports to — derived from its ACTUAL peer list, never assumed.
 * A raised hand routed to an agent that is not a peer would vanish silently,
 * which is the failure mode the whole tool exists to remove. The lead reports to
 * nobody and so has no hand to raise.
 */
export function managerOf(agent: MeshAgent): string | undefined {
  if (agent.role === 'ceo' || agent.role === 'solo') return undefined;
  const up = agent.role === 'manager' ? 'ceo' : 'manager';
  return agent.peers.includes(up) ? up : undefined;
}

/* Exported for tests. What matters about a tool is not that it exists but that
 * it is ADVERTISED to the right agent — registered-but-unadvertised has been the
 * root cause of two separate "the model refuses to use it" investigations. */
export function communicationTools(
  agent: MeshAgent,
  talk: TalkFn,
  gates?: ManagerGateState,
  hands?: HandLedger,
  /** The mesh, for handing work out without waiting and for standing by. */
  waiter?: MeshDispatcher,
  /** Who has been stood down — the manager's side of waiting (PAUSE_TOOL_DEF). */
  paused?: PauseLedger,
): ToolDefinition[] {
  const colleagues = agent.peers.filter((p) => !p.startsWith('specialist:'));
  const tools: Array<Record<string, unknown>> = [];
  /*
   * Anything this agent returns may carry an alert about somebody who STOPPED —
   * The user's "<tool result> + additional info, <subagent> is stopped: <message>".
   * Wrapping at the return point rather than at each call site means a new tool
   * cannot forget to check; draining here is what stops the same alert repeating
   * on every result until it is ignored.
   */
  const withAlerts = (text: string): string =>
    hands === undefined ? text : withHandAlerts(text, hands.drain(agent.id));
  /*
   * THE DELEGATION GATE. Only the manager has one, and only until it says its
   * plan is concrete. The tools stay ADVERTISED throughout — an unadvertised
   * tool a model wants gets approximated by the nearest advertised name rather
   * than abandoned — so the gate lives in execute(), where the refusal text can
   * say what to do instead at the moment it is relevant.
   */
  const gated = (): string | null =>
    gates !== undefined && !gates.delegationOpen ? NOT_READY_TO_DELEGATE : null;

  if (colleagues.length > 0) {
    tools.push({
      name: TALK_TO_TOOL,
      label: TALK_TO_TOOL,
      description: `Send a message to a colleague and get their reply back. This is how you delegate, ask, and report — writing a contract to an engineer, submitting your work to the manager, and asking a question are all just messages. Recipients: ${colleagues.join(', ')}.`,
      promptSnippet: 'Message a colleague and get their reply.',
      parameters: {
        type: 'object',
        properties: {
          recipient: { type: 'string', enum: colleagues, description: 'Who to message.' },
          message: {
            type: 'string',
            description: 'What to say — a request, a contract, a question, or your result.',
          },
        },
        required: ['recipient', 'message'],
      },
      execute: async (_id: unknown, params: unknown) => {
        const refusal = gated();
        if (refusal !== null) return textResult(refusal);
        const p = (params ?? {}) as Record<string, unknown>;
        const recipient = typeof p.recipient === 'string' ? p.recipient : '';
        const message = typeof p.message === 'string' ? p.message : '';
        // Downward delegation HANDS OFF and returns; everything else waits for
        // the answer, because the answer is why it was asked.
        if (waiter !== undefined && dispatchesTo(agent, recipient)) {
          return textResult(withAlerts(waiter.dispatch(agent.id, recipient, message)));
        }
        return textResult(withAlerts(await talk(agent.id, recipient, message)));
      },
    });
  }

  /*
   * RAISE A HAND. Every agent that reports to somebody gets a second exit, so
   * being stuck stops looking like being finished.
   *
   * The mesh is SYNCHRONOUS — `talk_to` already blocks until the recipient's
   * turn returns, so "wait for a subagent to complete" is what every hand-off
   * does, and a manager-side blocking wait would deadlock on its own stack. The
   * half that was missing is this one: an agent that cannot proceed had only
   * `reply` available, and a reply reads as delivered work. That is how a stuck
   * engineer became "the engineer keeps replying with nothing… the tool isn't
   * functioning properly for this engineer" in a live run.
   */
  /*
   * STAND BY. Delegation hands work out without waiting for it, so this is how a
   * manager finds out how it went — and the user's standing order makes waiting a
   * legitimate action rather than the absence of one, which is what stops a
   * manager with idle hands from building the product itself.
   */
  /*
   * STAND SOMEBODY DOWN. The other half of waiting: a manager could wait for work
   * but never stop it, so an engineer heading the wrong way either finished anyway
   * or was told nothing. It also frees the machine — one model, so four "working"
   * engineers are four turns queued on one slot.
   */
  if (paused !== undefined && (agent.role === 'manager' || agent.role === 'ceo')) {
    tools.push({
      ...PAUSE_TOOL_DEF,
      label: PAUSE_TOOL,
      promptSnippet: 'Stand a subagent down until you message it again.',
      execute: async (_id: unknown, params: unknown) => {
        const p = (params ?? {}) as { agent?: unknown; why?: unknown };
        const who = typeof p.agent === 'string' ? p.agent.trim() : '';
        const why = typeof p.why === 'string' ? p.why : undefined;
        if (who === '') return textResult('Name who to stand down, e.g. engineer:2.');
        if (who === agent.id) return textResult('You cannot stand yourself down.');
        paused.pause(who);
        return textResult(withAlerts(pausedNote(who, why)));
      },
    });
  }

  if (waiter !== undefined && agent.role !== 'engineer') {
    tools.push({
      ...WAIT_TOOL_DEF,
      label: WAIT_TOOL,
      promptSnippet: 'Stand by until somebody finishes or needs you.',
      execute: async () => {
        const out = await waiter.waitOn(agent.id);
        const alerts = hands === undefined ? [] : hands.drain(agent.id);
        if (out.kind === 'idle' && alerts.length === 0) {
          return textResult(
            'Nobody is working for you right now, so there is nothing to wait for. ' +
              'Delegate the next round, or if the work is in, test it.',
          );
        }
        const lines: string[] = [];
        for (const f of out.finished) lines.push(`${f.to} came back:\n${f.reply}`);
        if (out.stillRunning.length > 0) {
          lines.push(`Still working: ${out.stillRunning.join(', ')}.`);
        } else if (out.finished.length > 0) {
          lines.push('That was everyone — nobody is still working for you.');
        }
        return textResult(withHandAlerts(lines.join('\n\n'), alerts));
      },
    });
  }

  const reportsTo = managerOf(agent);
  if (reportsTo !== undefined && hands !== undefined) {
    tools.push({
      ...RAISE_HAND_TOOL_DEF,
      label: RAISE_HAND_TOOL,
      promptSnippet: 'Stop and tell your manager you are stuck, instead of replying as if done.',
      execute: async (_id: unknown, params: unknown) => {
        const p = (params ?? {}) as Record<string, unknown>;
        const reason = (HAND_REASONS as readonly string[]).includes(String(p.reason))
          ? (p.reason as HandReason)
          : 'needs_help';
        const message = typeof p.message === 'string' ? p.message : '';
        const tried = typeof p.tried === 'string' ? p.tried : undefined;
        const hand: RaisedHand = {
          from: agent.id,
          reason,
          message,
          ...(tried !== undefined && tried.length > 0 ? { tried } : {}),
        };
        hands.raise(reportsTo, hand);
        return textResult(raisedHandReply(hand));
      },
    });
  }

  tools.push({
    name: COMMISSION_SPECIALIST_TOOL,
    label: COMMISSION_SPECIALIST_TOOL,
    description: `Bring in a specialist to measure or review the product, and get their report back. Specialties: ${MESH_SPECIALIST_KINDS.join(', ')}.`,
    promptSnippet: 'Commission a specialist to measure/review something.',
    parameters: {
      type: 'object',
      properties: {
        specialty: {
          type: 'string',
          enum: [...MESH_SPECIALIST_KINDS],
          description: 'Which specialist to bring in.',
        },
        request: {
          type: 'string',
          description: 'What you want them to check, measure, or answer.',
        },
      },
      required: ['specialty', 'request'],
    },
    execute: async (_id: unknown, params: unknown) => {
      const refusal = gated();
      if (refusal !== null) return textResult(refusal);
      const p = (params ?? {}) as Record<string, unknown>;
      const specialty = typeof p.specialty === 'string' ? p.specialty : MESH_SPECIALIST_KINDS[0];
      const request = typeof p.request === 'string' ? p.request : '';
      return textResult(await talk(agent.id, specialistId(specialty), request));
    },
  });

  /* THE TWO MANAGER GATES, as real tools. Present only for the role that has
   * them, so no other agent learns a verb it cannot use. */
  if (gates !== undefined) {
    tools.push({
      name: READY_TO_DELEGATE_TOOL,
      label: READY_TO_DELEGATE_TOOL,
      description: READY_TO_DELEGATE_DEFINITION.function.description,
      promptSnippet: 'Open delegation once the plan is concrete.',
      parameters: READY_TO_DELEGATE_DEFINITION.function.parameters,
      execute: async (_id: unknown, params: unknown) => {
        const p = (params ?? {}) as Record<string, unknown>;
        gates.delegationOpen = true;
        gates.planSummary = typeof p.plan_summary === 'string' ? p.plan_summary : '';
        return textResult(DELEGATION_ACTIVATED);
      },
    });
    tools.push({
      name: REQUEST_TEST_TOOLS_TOOL,
      label: REQUEST_TEST_TOOLS_TOOL,
      description: REQUEST_TEST_TOOLS_DEFINITION.function.description,
      promptSnippet: 'Request the kit to test the settled project.',
      parameters: REQUEST_TEST_TOOLS_DEFINITION.function.parameters,
      execute: async (_id: unknown, params: unknown) => {
        const p = (params ?? {}) as Record<string, unknown>;
        /* `{kit, why}` objects now, with bare strings still accepted — the
         * REASON is never inspected, by design: it exists to make asking for
         * every kit cost a sentence. */
        const asked = Array.isArray(p.kits) ? p.kits : [];
        const granted = toolsForKits(asked as (string | { kit: string })[]);
        if (granted.length === 0) {
          return textResult(
            `No kit named. Ask for one or more of: ${TEST_TOOL_KIT_NAMES.join(', ')}.`,
          );
        }
        for (const t of granted) gates.grantedTools.add(t);
        /*
         * IN HAND NOW, not "from the next message". The grant used to wait for
         * the next turn's tool list — and the persistent session never took a
         * new list at all, so it never came (corp run 7: asked for a shell in
         * its FINAL CHECK, "do it now, in this turn", it was told to finish
         * the turn first, and it never had one). Activated in the open session
         * it is usable from the very next step. Only when that could not happen
         * is the old wording kept, because it is then the truth.
         */
        if (gates.activate?.(agent.id, granted) === true) {
          return textResult(
            `Granted: ${granted.join(', ')} — yours now, in this turn. Use them to TEST ` +
              'what the team built, as an end user would.',
          );
        }
        return textResult(
          `Granted: ${granted.join(', ')}. These are available from your next message ` +
            'onward — finish this turn and they will be in your hands. Use them to TEST ' +
            'what the team built, as an end user would.',
        );
      },
    });
  }

  return tools as unknown as ToolDefinition[];
}

/**
 * THE ASK, RESTATED, on every message the manager receives.
 *
 * Run 10's manager measured the product once and then sent the same engineer the
 * same diagnosis four times, long after the file had been repaired — reasoning
 * from memory about a mutable world. Run 17 shipped a library with no entry point
 * at all, a requirement stated in a sentence of its own, twenty exchanges after it
 * had last seen that sentence.
 *
 * This used to carry an automated check's verdict too. It does not any more: an
 * automated result is only meaningful for the kind of project somebody
 * anticipated, and this has to work for a film as readily as a compiler. The
 * manager finds out how the product is doing by USING it, and by sending in an
 * auditor. What the harness can honestly supply is what was asked for, unchanged.
 */
export function taskNote(task?: string): string {
  if (task === undefined || task.trim() === '') return '';
  return `--- WHAT WAS ASKED FOR (unchanged — re-read it before you judge anything) ---\n${task.trim()}`;
}

/**
 * WHERE A PRODUCTION STARTS.
 *
 * The manager. There is no CEO inside the mesh — the only CEO is the chat the
 * user is talking to, which is blocked in `talk_to_manager` for as long as this
 * runs (the user: "don't spawn a fake CEO clone for the corp harness"). This used to
 * be the literal 'ceo', and when that seat was removed from the roster the entry
 * delivered to nobody: the run came straight back as `(there is no "ceo" to talk
 * to.)`, which the CEO then read as "the manager is unavailable" and built the
 * whole thing itself.
 */
export const MESH_ENTRY = 'manager';

/** Map a mesh role to a corp turn purpose (for sampling + telemetry). */
const ROLE_PURPOSE: Record<string, string> = {
  ceo: 'ceo',
  manager: 'manager',
  engineer: 'engineer',
  specialist: 'review',
};

/**
 * The settings a run passes STRAIGHT THROUGH to its agent host.
 *
 * Extracted and named because forgetting one is silent: `onSubmitted` was
 * declared on both sides and forwarded by neither, so run 7's single successful
 * `submit_work` — the first any run had produced — left no record, and the
 * transcript read as though the tool had never fired. A dropped observer does not
 * fail, it just makes you believe the wrong thing about the run. Keeping the list
 * in one pure function means it can be tested rather than trusted.
 */
export const PASSTHROUGH_KEYS = [
  'maxTokens',
  'maxLiveAgents',
  'maxStepsPerMessage',
  'onActivity',
  'onSubmitted',
  'onRepaired',
] as const;

/** Copy the passthrough settings that were actually supplied. `undefined` is left
 * out entirely rather than set, so the host's own defaults still apply under
 * `exactOptionalPropertyTypes`. */
export function hostPassthrough<T extends Record<string, unknown>>(
  opts: T,
): Partial<Pick<T, (typeof PASSTHROUGH_KEYS)[number] & keyof T>> {
  const out: Record<string, unknown> = {};
  for (const key of PASSTHROUGH_KEYS) {
    if (opts[key] !== undefined) out[key] = opts[key];
  }
  return out as Partial<Pick<T, (typeof PASSTHROUGH_KEYS)[number] & keyof T>>;
}

/** Config for {@link createMeshAgentHost}. */
export interface MeshAgentHostConfig {
  /** The resolved corp model (registry/auth/model) every agent runs on. */
  readonly handle: CorpModelHandle;
  /**
   * The mesh, as a REF, because the host is built before the mesh that owns it
   * and each agent's tools are assembled later — by which time it is set. Gives
   * downward delegation its hand-off and the manager its standby.
   */
  readonly meshRef?: { value?: MeshDispatcher };
  /** The SHARED product workspace every agent works in (engineers write here; everyone
   * reads the same tree — one product, one truth). */
  readonly cwd: string;
  /** The user's task, verbatim — restated to the manager with every message. */
  readonly task?: string;
  /**
   * Whether the team's model can read an image. False (a text-only model, as
   * Spark-X2.6 is): every role is told so up front, and the final check asks
   * for what can be checked in words instead of "look at the screenshot" — an
   * order nobody on the team could carry out (corp runs 3–4 of 2026-10-25).
   * Absent: assumed to see, as before.
   */
  readonly canSee?: boolean;
  /** Extra tool registrars for every role's session — the web and browser
   * factories the desktop host owns. Without these the names in a role's
   * allowlist (web_search, browser_*) resolve to nothing, which is what the mesh
   * path did: it declared them and wired neither. */
  readonly extensionFactories?: ExtensionFactory[];
  /** Extension PACKAGES every role's session loads — the chat's own tool dirs, so
   * a subagent has the chat's tools rather than a hand-picked subset. */
  readonly additionalExtensionPaths?: readonly string[];
  /** The roster (to look up each agent's system prompt / peers / built-in tools). */
  readonly roster: readonly MeshAgent[];
  /** Per-turn generation cap (default the model's own). */
  readonly maxTokens?: number;
  /** How many WORK tool calls one message may spend before the role is pushed to
   * conclude. The finishing tools are exempt — see the `freeTools` wiring below.
   * OPT-IN ONLY — there is no default. Tests set it to make a cap observable;
   * a real run has none (see the call site). */
  readonly maxStepsPerMessage?: number;
  /** Live activity sink for the situation room, tagged with the emitting agent. */
  readonly onActivity?: (agentId: string, record: RoleAgentActivity) => void;
  /** The project whose `.pi/corp/sessions/` holds the team's conversations, so a
   * role's memory outlives the run. Omitted → in-memory sessions (tests). */
  readonly projectDir?: string;
  /** Max simultaneously-open agent sessions before the least-recently-used is
   * evicted (its file kept; it resumes on the next message). */
  readonly maxLiveAgents?: number;
  /** Restore a persisted session file for an agent id — how a reopened project
   * gets its SAME team back rather than a new one wearing the same names. */
  readonly sessionFileFor?: (agentId: string) => string | undefined;
  /** Record where an agent's conversation landed, so it can be found next time. */
  readonly onSessionFile?: (agentId: string, file: string) => void;
  /** An engineer submitted work and its proof command was run. */
  readonly onSubmitted?: (agentId: string, work: SubmittedWork) => void;
  /** Each hop as it happens — the host derives the live plan from these. */
  readonly onHop?: (hop: MeshHop) => void;
  /** Observe files rescued out of a mangled nested path (see workspace-paths). */
  readonly onRepaired?: (agentId: string, count: number) => void;
}

/** A mesh host, plus the pool behind it (for lifecycle + telemetry). */
export type MeshAgentHost = RunAgentTurn & {
  /** The live/resumable agent sessions this host is driving. */
  readonly pool: AgentPool;
  /** Cut every in-flight agent turn short. Sessions stay open. */
  abort(): void;
  /** Close every open session. Their files are kept — they resume on next use. */
  dispose(): void;
};

/**
 * THE FINAL CHECK'S FIRST QUESTION — does it load, is there anything yet — with
 * the words said to the role that can act on them. Pure but for the reads of
 * the project folder (listProject, excerptFailures, hasProduct); `state` is
 * runtimeCheck's answer. 'final' means: nothing to send back, go on to the
 * claims. Tested per role and per state (mesh-host.test.ts), because the
 * message it replaced told a manager with nothing built and no edit rights to
 * "fix exactly these errors" in a folder with nothing in it.
 */
export function checkBump(input: {
  role: string;
  agentId: string;
  state: string;
  cwd: string;
}): { kind: 'send'; text: string } | { kind: 'final' } {
  const { role, agentId, state, cwd } = input;
  /*
   * ANYTHING THAT IS NOT THE CLEAN SENTENCE IS BROKEN.
   *
   * This tested for a leading "N problem(s):", so the
   * empty-project complaint I added — "There is no
   * project.godot at all" — fell through to the CLEAN branch
   * and run 32 was told "loads clean but nothing was said"
   * about a directory with two scripts and no project in it.
   * A new failure message must never be able to read as
   * success just because it is phrased differently.
   */
  /*
   * THREE STATES, NOT TWO. "Could not check" is not a verdict:
   * sending a correct project back to be repaired is worse
   * than not checking it, because it burns the verification
   * budget and tells the team something false about its work.
   */
  const broken = !state.startsWith(CLEAN_LOAD) && !isUncheckable(state);
  /*
   * AN EMPTY FOLDER IS NOT A BROKEN PROJECT. Corp run 1 of
   * 2026-10-25: the manager's turn was cut off before it had
   * briefed anyone, and it was told "Fix exactly these errors
   * and nothing else … Read the file named in each error" about
   * a folder holding only its notes. Nothing built yet is the
   * branch below; "does not load" is for a product that exists.
   */
  if (broken && hasProduct(cwd)) {
    log.info('corp bump: project does not load, sending it back', {
      agentId,
      state: state.split('\n')[0],
    });
    /*
     * SAID TO THE ROLE THAT CAN ACT ON IT. The manager cannot
     * edit the product (its writes there are refused, by
     * design), so telling it to "correct the line it names"
     * sent it into a refused write and a second brief to the
     * same engineer (corp run 1 of 2026-10-25). It routes the
     * errors; whoever can write fixes them.
     */
    const fix =
      role === 'manager'
        ? [
            'These are in files your engineers own, and you cannot edit the product.',
            'Send each error — its file, its line, the words Godot printed — to the',
            'engineer who owns that file (talk_to), and ask for exactly that fix and',
            'nothing else. Then wait for them; do not brief anyone else meanwhile.',
          ]
        : [
            'Fix exactly these errors and nothing else. Do not add features, do not',
            'refactor, do not write new files unless one of these says a file is',
            'missing. Read the file named in each error and correct the line it names.',
          ];
    return {
      kind: 'send',
      text: [
        'I ran the project check myself and it DOES NOT LOAD:',
        state,
        `The project directory contains:\n${listProject(cwd)}`,
        excerptFailures(state, cwd),
        fix.join('\n'),
      ]
        .filter((part) => part.trim() !== '')
        .join('\n\n'),
    };
  }
  /*
   * A HANDBACK NEEDS A PRODUCT. Nothing built yet means this is
   * a START, not a finish — see hasProduct for the run this
   * cost. Checked BEFORE `finalChecked` is set, so the real
   * handback still gets its one check later.
   *
   * CONTINUE, DO NOT STOP. My first version returned undefined
   * here, which ended the bump loop — and run 12 showed what
   * that was really holding up: the manager wrote a plan, ended
   * its turn without commissioning anybody, and nothing started
   * it again. `manager:done`, zero files, no engineer ever run.
   *
   * The premature final check had been MASKING that. It was
   * wrong about what it said, but it was the kick that made the
   * manager delegate, so removing it removed the kick too. The
   * weakness is real and predates both: a manager that stops
   * after planning is exactly the premature stop the bump was
   * built for (see RoleAgentRunInput.bump). So say the true
   * thing instead of the false one, and keep it going.
   * Bounded by maxBumps like every other bump.
   */
  if (!hasProduct(cwd)) {
    log.info('corp bump: nothing built yet, continue', { agentId });
    return {
      kind: 'send',
      text: [
        'NOTHING HAS BEEN BUILT YET. I looked in the workspace and there is',
        'no product in it — only your own notes.',
        '',
        'This is not a criticism of the plan. It is that a plan is not the',
        'thing the user asked for, and your turn ended without the work',
        'starting. Get it underway now:',
        role === 'manager'
          ? '— if delegation is not open yet, call ready_to_delegate; then talk_to an engineer with the contract you wrote (you do not build the product yourself).'
          : '— commission the contracts you just described, or build the first piece yourself if it is small enough.',
        '',
        'Do not reply to me with the plan again. The next thing that happens',
        'should be a file existing.',
      ].join('\n'),
    };
  }
  return { kind: 'final' };
}

/**
 * Build the {@link RunAgentTurn} the {@link import('@bobble/harness/corp').AgentMesh}
 * calls: each turn runs the target agent as a real pi run ({@link runRoleAgent}) with
 * its system prompt, its built-in tools, and its communication tools, prompting it with
 * its accumulated MEMORY + the incoming message, and returning its reply. The agent's
 * memory is kept (bounded) so the NEXT time it is talked to, it remembers. Never
 * throws — a session error becomes the reply.
 */
export function createMeshAgentHost(config: MeshAgentHostConfig): MeshAgentHost {
  const roster = new Map(config.roster.map((a) => [a.id, a]));
  const pool = new AgentPool({
    handle: config.handle,
    ...(config.projectDir !== undefined ? { projectDir: config.projectDir } : {}),
    ...(config.maxLiveAgents !== undefined ? { maxLive: config.maxLiveAgents } : {}),
    ...(config.sessionFileFor !== undefined ? { sessionFileFor: config.sessionFileFor } : {}),
    ...(config.onSessionFile !== undefined ? { onSessionFile: config.onSessionFile } : {}),
  });

  /*
   * THE `talk` CLOSURE PROBLEM.
   *
   * An agent's communication tools close over the mesh's `talk`, and they are
   * built ONCE, when its session opens. But `talk` arrives per TURN. So the tools
   * read it through this holder, which each turn updates — the tools stay the same
   * objects (the session keeps them), while the routing they use is always the
   * current one.
   */
  const talkRef = new Map<string, TalkFn>();
  const talkThrough =
    (agentId: string): TalkFn =>
    (from, to, msg) => {
      const live = talkRef.get(agentId);
      if (live === undefined) return Promise.resolve('(this conversation is no longer open.)');
      return live(from, to, msg);
    };

  /*
   * TELL THEM WHERE THEY ARE.
   *
   * MEASURED: an engineer whose cwd was `<run>/ws` wrote its files to
   * `ws/converter.py` — creating `<run>/ws/ws/`, a whole second copy of the
   * project one level down, invisible to the gate and to everyone else. It had
   * seen the workspace's absolute path in a relayed message and half-applied it.
   *
   * A small model given no anchor invents one. So every agent is told its
   * directory outright, and told that it is already the shell's cwd.
   */
  /*
   * ...AND THAT THE DIRECTORY THE TASK NAMES IS THE ONE THEY ARE STANDING IN.
   *
   * The note above was not enough on its own, because the TASK TEXT names the
   * same directory by absolute path — "set up a sample Godot game in
   * /Users/user/bobble-testbed/demo" — and the roles are rooted there. So "set up
   * the demo directory" reads as an instruction to CREATE one, and a whole team
   * built the product into `demo/demo/`. Measured: four engineers, seven files,
   * one level too deep, and the handback check then ran against the empty parent.
   *
   * Naming the collision is the fix — the fact, at the moment it can be acted on,
   * rather than another rule about paths.
   */
  const here = nodePath.basename(config.cwd);
  const workspaceNote = [
    ``,
    `YOUR WORKING DIRECTORY is ${config.cwd}`,
    `It is already the current directory for your shell and your file tools. Address`,
    `everything RELATIVE to it — a bare filename, or a path below it. Never prefix a`,
    `path with the workspace's own directories, and never write outside it.`,
    `The task may name this directory by its full path. When it says "${here}", it`,
    `means the directory you are ALREADY IN. It exists. Do not create a "${here}"`,
    `inside it — that buries the product one level down, where the user is not`,
    `looking and the checks do not run.`,
  ].join('\n');

  // The run-only roles get a corner they CAN write in, so "test it like a user"
  // is possible at all. Created up front: a manager that finds no such directory
  // will decide it was told wrong and write into the product instead.
  try {
    mkdirSync(nodePath.join(config.cwd, '.scratch'), { recursive: true });
  } catch {
    // a workspace we cannot prepare is one the run will fail on anyway
  }

  /* WHAT THE MANAGER CANNOT OTHERWISE SEE.
   *
   * The manager is told an engineer has not finished until `submit_work` has
   * ACCEPTED its work — and it has no way to observe that, because acceptance
   * happens inside the engineer's own turn. Its only evidence was the engineer's
   * word, which is exactly what the rule exists to distrust. So an accepted
   * submission is stamped onto the reply the manager actually reads. */
  const submitted = new Map<string, SubmittedWork>();
  /** Per-agent: what verifying means for the contract it was last handed. */
  const contractProfile = new Map<string, VerificationProfile>();
  /** Roles that have already had their one final claim check. */
  const finalChecked = new Set<string>();
  /* THE MANAGER'S GATES, for this run. `delegationOpen` starts false so the
   * contract tools refuse until the plan is settled; `grantedTools` starts
   * empty so the manager plans without a shell. */
  const managerGates: ManagerGateState = {
    delegationOpen: false,
    grantedTools: new Set<string>(),
    planSummary: '',
    activate: (agentId, names) => pool.addTools(agentId, names),
  };
  /* Raised hands for this run. One ledger, because a hand goes up during one
   * agent's turn and is read during another's. */
  const raisedHands = new HandLedger();
  /** The run-level profile, as a ref so the host can be built before it is known. */
  /** Agents that have already had the orientation block — first contact only. */
  const briefed = new Set<string>();
  /** Who the manager has stood down — see PAUSE_TOOL_DEF. */
  const paused = new PauseLedger();
  /** The tree each agent was last shown, so a later message can carry the delta. */
  const seenTree = new Map<string, string>();
  const taskProfileRef: { value: VerificationProfile } = {
    value: classifyVerification(config.task ?? ''),
  };

  const run: RunAgentTurn = async ({ agentId, message, talk }) => {
    // Live, not captured: the server restarts and a stale window would stick.
    const liveContextWindow = getInferenceContextWindow();
    const agent = roster.get(agentId);
    if (agent === undefined) return { reply: `(there is no ${agentId} on this team.)` };
    talkRef.set(agentId, talk);

    // NO REPLAYED TRANSCRIPT. The agent's session is still open (or resumes from
    // its file), so it already remembers everything it has done and been told —
    // this is just the next thing said to it.
    //
    // ...except the ONE fact that goes stale between messages. Run 10's manager
    // measured the product once, at 920s, and then sent the same diagnosis to the
    // same engineer four times — "cli.py is truncated at line 101" — long after
    // the file had been repaired. It was reasoning from memory about a mutable
    // world. So the manager, whose whole job is integrating other people's work,
    // gets the CURRENT verdict stapled to every message it receives. It is the
    // same lesson as L17 one level up: a check the model must decide to run is a
    // check that does not get run, so put the answer in front of it instead.
    /*
     * ORIENTATION, ONCE, ON THE WAY IN.
     *
     * A role's first message is its contract, and until now that was ALL it was.
     * Measured consequence: an engineer commissioned an hour into a run had no
     * idea what the other four had built, so it wrote `src/core/conversers/` beside
     * the `src/core/converters/` somebody else had finished 45 minutes earlier —
     * a different implementation, not a copy. 37 of 53 files ended up on paths
     * nothing referenced. Each agent was coherent; none of them was oriented.
     *
     * So the first thing a new colleague reads is the same thing a new colleague
     * would be told: a team is already here, this is what is in the tree, this is
     * how not to trample it — and then the contract. The overview is `listProject`
     * rather than prose because the only agent that could narrate it is the
     * manager, and the manager is the 4B that wrote a build log contradicting
     * itself in a single line. A file listing cannot be wrong.
     *
     * THE FULL BLOCK ONCE, THEN ONLY WHAT CHANGED. The first message is the KV
     * prefix, so re-sending a whole listing every turn would churn the cache; but
     * first-contact-only was not enough either, and run 2 showed why while it was
     * running. Everyone commissioned in the opening minutes is briefed against a
     * nearly-empty tree — a listing that tells them nothing — and never sees the
     * tree again. Run 1's duplicate came from an engineer commissioned an HOUR in;
     * a first-contact briefing would still have missed it.
     *
     * So later messages carry a DELTA: the paths that appeared since this agent
     * last heard from us. Append-only, so the cached prefix survives, and it is
     * the trick `taskNote` already uses on the manager — put the fact in front of
     * them rather than hoping they go looking. No prose: an engineer that sees a
     * path next to the one it was about to create does not need it explained.
     */
    /*
     * BEING MESSAGED IS WHAT PICKS A STOOD-DOWN AGENT BACK UP. There is no separate
     * resume, because a manager with something to say to somebody has by
     * definition stopped standing them down.
     *
     * WHAT PAUSE DOES AND DOES NOT DO, plainly: an agent only ever takes a turn
     * when somebody messages it, so marking it paused is already most of the
     * enforcement. What this does NOT do is cancel a turn already in flight —
     * `dispatch` starts the work immediately, and stopping a running turn is a
     * different mechanism (abort) with different consequences. So pausing somebody
     * mid-turn lets that turn finish and stops the NEXT one. Said out loud because
     * a manager told "stopped" about something still running would be the same
     * class of lie this harness keeps having to dig out.
     */
    paused.resume(agentId);

    const firstContact = !briefed.has(agentId);
    if (firstContact) briefed.add(agentId);
    const treeNow = listProject(config.cwd);
    const body =
      firstContact && agent.role !== 'manager'
        ? divisionBriefing({ overview: treeNow || 'Nothing yet.' }, message)
        : `${message}${treeDelta(seenTree.get(agentId), treeNow)}`;
    seenTree.set(agentId, treeNow);
    const incoming =
      agent.role === 'manager'
        ? /* NO "Message from <x>:" HEADER. The user: "you can just totally remove that
           header from the top of each message bubble it serves no purpose."
           The sender is already on the row the message arrives in, and the line
           was also what surfaced "Message from user:" inside a CEO-manager
           bubble, where it read as the user having said it. */
          `${body}\n\n${taskNote(config.task)}`
        : body;
    let reply = '';
    /** Tool calls this turn — what tells a spent step budget apart from silence. */
    let toolCallCount = 0;
    /** The role's real last stop reason — reported, never guessed at. */
    let lastStopReason: string | undefined;
    /*
     * PER-CONTRACT CLASSIFIER. A contract to draw a sprite sheet and a contract
     * to write a save-file parser need different proof even inside one project,
     * so the incoming message is classified and that is what this agent's
     * `submit_work` will demand — not the whole run's profile.
     */
    contractProfile.set(agentId, classifyVerification(`${config.task}\n${incoming}`));
    try {
      const result = await pool.talk(
        agentId,
        {
          purpose: ROLE_PURPOSE[agent.role] ?? 'engineer',
          systemPrompt:
            agent.id === specialistId('document')
              ? `${agent.systemPrompt}\n${workspaceNote}\n${officeGenNote()}${config.canSee === false ? `\n${BLIND_TEAM_NOTE}` : ''}`
              : `${agent.systemPrompt}\n${workspaceNote}${config.canSee === false ? `\n${BLIND_TEAM_NOTE}` : ''}`,
          // The comm-tool NAMES must be in the allowlist or the SDK never offers them.
          tools: [
            ...agent.tools,
            /* Kits the manager asked for via `request_test_tools`: activated in
             * its open session when granted, and merged here so a session
             * opened again later (evicted, resumed) has them too. */
            ...(agent.role === 'manager' ? [...managerGates.grantedTools] : []),
            TALK_TO_TOOL,
            COMMISSION_SPECIALIST_TOOL,
            ...(agent.role === 'manager' ? [READY_TO_DELEGATE_TOOL, REQUEST_TEST_TOOLS_TOOL] : []),
            ...(agent.role === 'engineer' ? [SUBMIT_WORK_TOOL] : []),
          ],
          /*
           * TOOL SEARCH IS FOR ROLES THAT DO WORK. Run 12's CEO spent 23 of its 31
           * turns in `tool_search`, on one model slot, while the engineer that was
           * a single missing import from a passing gate ran out of budget. The CEO
           * needs exactly two verbs — brief the manager, answer questions — and a
           * search tool is only an invitation to find a third.
           */
          /*
           * TOOL SEARCH IS FOR ROLES THAT DO WORK — and neither lead does.
           *
           * This excluded only the CEO, on run 12's measurement: 31 turns, 23 of
           * them `tool_search`, to send two messages. The manager has the same
           * two-verb job one level down — split the work, check what comes back —
           * and once every role gained the app's whole tool surface there was far
           * more corpus to trawl. Measured immediately after: a manager spent 13
           * turns in `tool_search`, tried twice to write the product itself, and
           * never messaged a single engineer. Its session was the only one that
           * existed besides the lead's.
           *
           * An agent with a capability and no work for it will find work for it.
           * The people who need to reach for an unfamiliar tool are the ones
           * actually building and measuring; they keep it.
           */
          enableToolSearch: agent.role !== 'ceo' && agent.role !== 'manager',
          customTools: [
            ...communicationTools(
              agent,
              talkThrough(agentId),
              agent.role === 'manager' ? managerGates : undefined,
              // ONE ledger for the whole run: a hand is raised in one agent's
              // turn and read in another's, so it cannot live on either.
              raisedHands,
              config.meshRef?.value,
              // Same reason as the hand ledger: pausing is a fact about the run's
              // scheduling, read in a different turn from the one that set it.
              paused,
            ),
            // ENGINEERS ONLY. This is how a piece comes back: what was built, how
            // they checked it, and — when a command makes sense for this kind of
            // work — the output of the harness running it, so the manager reads
            // what really happened rather than an account of it. Four runs in a
            // row produced working code that was verified BY HAND and reported done,
            ...(agent.role === 'engineer'
              ? [
                  createSubmitWorkTool({
                    cwd: config.cwd,
                    // Read at submit time: the tool is built once per role, the
                    // contract arrives per message.
                    profile: () =>
                      contractProfile.get(agentId) ?? classifyVerification(config.task ?? ''),
                    onSubmitted: (w) => {
                      submitted.set(agentId, w);
                      config.onSubmitted?.(agentId, w);
                    },
                  }) as unknown as ToolDefinition,
                ]
              : []),
          ],
          cwd: config.cwd,
          // A message sent while this role is mid-turn rides its next tool
          // result (role-agent's waitingMessages), not the end of the turn.
          waitingMessages: () => config.meshRef?.value?.takeWaiting?.(agentId) ?? '',
          thinking: true,
          samplingMode: 'thinking-general',
          // A BUDGET ON WORK, NOT ON FINISHING. One message gets a bounded number
          // of real tool calls; the tools that END a message — submitting proof,
          // replying to a colleague — are never charged and never blocked. Run 7
          // died in the gap this closes: an engineer spent thirty-odd bash calls
          // inside a single message rewriting one file, never finished its turn,
          // and so never submitted anything. Running out of budget now reads as
          // "conclude", which is the one thing a 4B model needs said out loud.
          /*
           * NO STEP CAP. The user: "let's not have a tool call cap".
           *
           * It was built to stop a role that never stops — run 7's engineer spent
           * thirty-odd bash calls rewriting one file and never submitted. But a
           * cap cannot tell that apart from a role doing a big job well, and it
           * kept deciding the outcome of ordinary work: 24 was raised to 60 for
           * exactly that reason, then 60 cut off a manager coordinating eleven
           * contracts, then a 3x coordinator multiple was needed on top. A limit
           * that has to be raised every time it fires is measuring the wrong
           * thing.
           *
           * `newTurnState` only builds a counter when maxSteps is defined, so
           * omitting it is a real absence rather than a large number. What the cap
           * was actually protecting against — a role that works forever and never
           * reports — is now handled where it belongs: a turn that ends with work
           * outstanding waits instead of ending the production.
           */
          ...(config.maxStepsPerMessage !== undefined
            ? { maxSteps: config.maxStepsPerMessage }
            : {}),
          /*
           * THE MODEL'S REAL GEOMETRY, not role-agent's defaults.
           *
           * Roles ran on DEFAULT_CONTEXT_WINDOW=16384 / DEFAULT_MAX_TOKENS=8192
           * while qwen3.5-4b declares 32768 / 28672 — half the context and 29% of
           * the output, from constants nobody picked for this model. mesh-host
           * never passed contextWindow at all, so the default was unreachable
           * even in principle.
           *
           * MEASURED: an engineer's turn spent its output on thinking and was cut
           * mid-tool-call; the write landed 359 bytes into main.js at
           * `preload: path.join(__`, and the run then spent an auditor round
           * finding it. Output budget is what a file write is made of.
           *
           * `maxTokens` is left to the model's own declared value by passing only
           * the window — role-agent already reads maxTokens from config when set,
           * and the provider clamps to what the server will accept.
           */
          ...(liveContextWindow !== null ? { contextWindow: liveContextWindow } : {}),
          // RUN, DO NOT WRITE — for everyone whose job is not building. The
          // manager needs a shell to see a failure with its own eyes; it does not
          // need one to write `gui_app.py`, which is what it did the moment it had
          // one. Engineers keep the ability to write; nobody else has it.
          /*
           * THE LEAD CAN BUILD. It is the chat the user was already talking to,
           * and the user is explicit: "the CEO should have all the tools ... it
           * should be able to write and work and do small things itself as well
           * as drive and test anything or make small changes."
           *
           * I had gated it, after a run where it wrote the product instead of
           * delegating. That fixed the wrong thing: a lead that CANNOT write is a
           * lead that has to convene a corporation to change one line, which is
           * absurd for the single-html-file case. The judgement of when a job
           * warrants a team belongs to the lead, and lives in its brief.
           *
           * The MANAGER is a different animal — it exists only inside a
           * corporation and its entire job is to hand work out, so writing the
           * product itself is never the right move for it. It stays gated.
           */
          mayWriteFiles: agent.role === 'engineer' || agent.role === 'ceo',
          /*
           * EVERY ROLE BUT THE MANAGER GETS THE APP'S TOOL SURFACE.
           *
           * The point of loading these is that a subagent should be a chat like
           * any other — the lead and the engineers and the specialists all build,
           * measure or research, and a thin hand-picked toolset is what made
           * `mcp_call` resolve to nothing for a specialist.
           *
           * The MANAGER is the one role whose job is explicitly not to work, and
           * handing it a builder's toolkit stopped it working as a manager.
           * MEASURED, either side of the change: before, the manager called
           * `talk_to` four times and the run created engineer-1..4 and a
           * specialist session. After, across six consecutive runs, it called
           * `talk_to` ZERO times — it ran bash and ls and did the job itself, and
           * no engineer session was ever created. `talk_to` was still offered and
           * still described in its prompt. Capability decided, as it always does.
           */
          ...(config.additionalExtensionPaths !== undefined && agent.role !== 'manager'
            ? { additionalExtensionPaths: config.additionalExtensionPaths }
            : {}),
          ...(config.extensionFactories !== undefined
            ? { extensionFactories: config.extensionFactories }
            : {}),
          freeTools: [
            TALK_TO_TOOL,
            COMMISSION_SPECIALIST_TOOL,
            /* The gates are not WORK — opening delegation and asking for a test
             * kit should never cost a step the manager needs for the job. */
            ...(agent.role === 'manager' ? [READY_TO_DELEGATE_TOOL, REQUEST_TEST_TOOLS_TOOL] : []),
            ...(agent.role === 'engineer' ? [SUBMIT_WORK_TOOL] : []),
          ],
          ...(config.maxTokens !== undefined ? { maxTokens: config.maxTokens } : {}),
        },
        incoming,
        {
          ...(config.onActivity !== undefined
            ? { onActivity: (r: RoleAgentActivity) => config.onActivity?.(agentId, r) }
            : {}),
          /*
           * THE MANAGER AND THE CEO GET THE SAME FINAL CHECK — mechanically.
           *
           * An engineer has `submit_work`, which is a tool boundary to hook. The
           * two roles ABOVE it have none: they just reply, and there was nothing
           * between "the team says it is done" and the answer going out. That is
           * how run 6 shipped a verdict that called its own sprites broken
           * placeholders and then asked the user to authorise the fix.
           *
           * So the bump does it: one extra user turn on the SAME session, built
           * from the reply the role JUST WROTE, with its own claims listed back.
           * Not prompt text it can skim at authoring time — its words, returned.
           *
           * The user: "the manager and CEO should be given the whole shebang about
           * how they are looking from the point of view of the ceo (who gave the
           * manager the vision) and the ceo from the point of view of the user
           * (who asked them for this) and are going to really look and tell: did
           * this work out in the end as requested."
           *
           * Bounded to ONE. This is a last look, not a loop.
           */
          ...(agent.role === 'manager' || agent.role === 'ceo'
            ? {
                bump: {
                  /*
                   * ITERATE AGAINST GROUND TRUTH, NOT A FIXED COUNT.
                   *
                   * Run 14 went from six load errors to three across two bumps
                   * and then simply ran out of them. The loop was working; it was
                   * being stopped early. So the bump now keeps going WHILE the
                   * project fails to load, driven by what the check actually
                   * says, and stops the moment it is clean. Six is a backstop
                   * against a role that cannot converge, not a work budget.
                   */
                  maxBumps: 6,
                  nextPrompt: async ({ finalText }: { finalText: string }) => {
                    /*
                     * NOT WHILE THE TEAM IS STILL BUILDING.
                     *
                     * MEASURED, corp run 1 of 2026-10-25 (Spark-X2.6 4B): the
                     * manager briefed engineer:1 — a hand-off that does not block
                     * — and its turn ended, as it should. This check ran on the
                     * spot, found no project.godot yet and said "STOP. I ran the
                     * project check myself and IT DOES NOT LOAD". The manager then
                     * tried to write the product itself (gated) and briefed the
                     * same engineer a second time. Its turn ending with work out
                     * is a pause, not a handback: the mesh parks it until someone
                     * comes back and gives it a turn with the news, and THAT
                     * turn's end is checked like any other.
                     */
                    if ((config.meshRef?.value?.outstanding(agentId).length ?? 0) > 0) {
                      log.info('corp bump: work still out, no check yet', { agentId });
                      return undefined;
                    }
                    const state = await runtimeCheck(taskProfileRef.value.runtime, config.cwd);
                    const early = checkBump({
                      role: agent.role,
                      agentId,
                      state,
                      cwd: config.cwd,
                    });
                    if (early.kind === 'send') return early.text;
                    // Clean. One last look at the claims, then done.
                    if (finalChecked.has(agentId)) return undefined;
                    finalChecked.add(agentId);
                    const claims = extractClaims(finalText);
                    if (claims.length === 0 && finalText.trim() === '') {
                      /*
                       * DO NOT CLAIM A CHECK THAT DID NOT RUN.
                       *
                       * `broken` is `!CLEAN_LOAD && !uncheckable`, so control
                       * reaches here in TWO states, and this message asserted the
                       * happier one for both. runtimeCheck is Godot-only (`if
                       * (runtime !== 'godot') return NO_CHECK`), so for every
                       * other kind of project it returns "no automatic check
                       * exists" — and the manager was then told, verbatim, "The
                       * project LOADS CLEANLY — I checked."
                       *
                       * MEASURED, the CloudConvert run: an Electron app whose
                       * `main.js` destructures a non-existent `dnd` export from
                       * `electron` and calls it at module scope. It throws before
                       * a window opens. Nothing had checked anything, and the
                       * harness said it had.
                       *
                       * The file already argues this exact point one branch up —
                       * "THREE STATES, NOT TWO. 'Could not check' is not a
                       * verdict" — and then the success path collapsed it back to
                       * two. A harness that laundered an unknown into a pass is
                       * worse than one that never checked: it is the false
                       * completion this project keeps having to dig out, coming
                       * from the one component that is supposed to be immune.
                       */
                      const verified = state.startsWith(CLEAN_LOAD);
                      log.info('corp bump: nothing was said', { agentId, verified });
                      return (
                        (verified
                          ? 'The project LOADS CLEANLY — I checked. '
                          : 'I could NOT check this project automatically — there is no runtime ' +
                            'check for this kind of project, so nobody has verified it loads. ' +
                            'Run it yourself the way a user would before you say it works. ') +
                        'You never replied, though. ' +
                        (agent.role === 'manager'
                          ? 'Do not build anything more. Ask the engineer who built it to `present` ' +
                            'it to the user and tell you what the preview showed, then reply with ' +
                            'what exists, where it is, and how to run it.'
                          : 'Do not build anything more. `present` it so the user actually gets it ' +
                            'in front of them, look at the preview that comes back, and then say ' +
                            'what exists and what it does.')
                      );
                    }
                    /*
                     * GATHER THE EVIDENCE BEFORE DECIDING THERE IS NOTHING TO SAY.
                     *
                     * This used to `return undefined` right here whenever the
                     * agent made no extractable claim, which put every check
                     * below it — the suite, the orphans, the auditor — behind the
                     * implementer's own choice of words. An audit that only
                     * happens when the builder asserted something is an audit the
                     * builder controls, which is the exact coupling the blind
                     * critic exists to remove. The checks run either way now, and
                     * we stop only when NOBODY has anything to report.
                     */
                    // The harness runs the suite itself — see testSuiteReport.
                    // Empty when the project has no tests, so a task that never
                    // asked for any is never nagged about them.
                    const tests = await testSuiteReport(config.cwd);
                    // Files nothing points at — see orphanReport. Also silent
                    // when there is nothing to say.
                    const orphans = orphanReport(config.cwd);
                    /*
                     * THE PART CODE CANNOT CHECK. Everything above is a
                     * deterministic critic — it opens the project, runs the
                     * suite, asks what nothing points at. None of them can say
                     * whether the thing is any GOOD, and the roles that can have
                     * all watched the build and are grading the delta.
                     *
                     * So one auditor with no history, no claims and no ability to
                     * write. It runs HERE, inside the `finalChecked` guard, which
                     * means once per handback rather than once per bump — a fresh
                     * context cannot reuse the KV prefix, and on this machine that
                     * prefill is the single most expensive thing we can spend.
                     * One, not six.
                     */
                    const critic = blindCriticEnabled()
                      ? await blindCriticReport({
                          handle: config.handle,
                          cwd: config.cwd,
                          // The ORIGINAL ask, never the agent's restatement of
                          // it — a bar the implementer got to phrase is not a bar.
                          task: config.task ?? '',
                        })
                      : '';
                    // Nobody has anything to report — no claims to discharge, no
                    // suite, no orphans, no auditor. Stop, as before.
                    if (claims.length === 0 && tests === '' && orphans === '' && critic === '') {
                      return undefined;
                    }
                    log.info('corp bump: final check', {
                      agentId,
                      claims: claims.length,
                      critic: critic !== '',
                    });
                    return [
                      // No claims means nothing to quote back; the evidence below
                      // still stands on its own.
                      ...(claims.length > 0
                        ? [
                            finalCheck({
                              claims,
                              profile: contractProfile.get(agentId) ?? taskProfileRef.value,
                              perspective: agent.role === 'ceo' ? 'ceo' : 'manager',
                              ...(config.canSee === false ? { canSee: false } : {}),
                              ...(config.task !== undefined ? { vision: config.task } : {}),
                            }),
                            '',
                          ]
                        : []),
                      /*
                       * SAY WHICH OF THE TWO THIS IS. The clean branch told every
                       * role "It loads." — including when no check had run at
                       * all, which is the harness asserting something it did not
                       * verify, to the one agent whose job is to stop exactly
                       * that. When we cannot check, the honest move is to say so
                       * and hand the burden back rather than quietly bless it.
                       */
                      ...(tests !== '' ? [tests, ''] : []),
                      ...(orphans !== '' ? [orphans, ''] : []),
                      ...(critic !== '' ? [critic, ''] : []),
                      ...(isUncheckable(state)
                        ? [
                            'I COULD NOT CHECK THIS ONE AUTOMATICALLY — there is no runtime',
                            'check I know how to run for this kind of project. So nothing has',
                            'verified it except you. RUN IT YOURSELF, the way the user will,',
                            'and say what you actually saw happen.',
                            ...(agent.role === 'manager'
                              ? ['(No shell yet? request_test_tools gives you one.)']
                              : []),
                          ]
                        : [
                            `I RAN THE PROJECT CHECK MYSELF: ${state}`,
                            '',
                            ...(agent.role === 'manager'
                              ? [
                                  'It loads. Before you sign off, ask the engineer who built it to',
                                  '`present` it to the user and to run it the way the user will, and',
                                  'tell you what happened. Loading is not the same as working.',
                                ]
                              : [
                                  'It loads. Before you sign off, `present` it — that is what puts the',
                                  'finished thing in front of the user and hands you back a picture of',
                                  'what they will see. Look at that picture. If it is empty or wrong,',
                                  'the project loading is not the same as the game working.',
                                ]),
                          ]),
                    ].join('\n');
                  },
                },
              }
            : {}),
        },
      );
      reply = result.finalText.trim();
      /*
       * WHAT THIS AGENT HAS SEEN INCLUDES WHAT IT JUST WROTE. The snapshot was
       * only taken when a turn began, so every file an agent wrote in its own
       * turn came back on its next message as "APPEARED SINCE YOU LAST WORKED —
       * other people wrote these" (corp run 1 of 2026-10-25: engineer:1 was told
       * other people wrote its own three files). Taken again at the turn's end,
       * the list holds only other people's work.
       */
      seenTree.set(agentId, listProject(config.cwd));
      toolCallCount = result.toolCalls?.length ?? 0;
      lastStopReason = result.lastStopReason;
      const work = submitted.get(agentId);
      if (work !== undefined) {
        submitted.delete(agentId);
        // The manager reads the evidence, not the engineer's summary of it — and
        // anything the engineer noticed outside its own files rides along, because
        // routing that is the manager's job and nobody else's.
        reply = `${reply}\n\n${submissionNote(agentId, work)}`;
      }
      // Rescue anything written into a re-stated copy of the workspace path
      // BEFORE the next agent looks at the tree. Run 11 lost its whole product
      // this way: the engineer built it four levels down in `ws/private/tmp/…/ws`
      // and then submitted `python3 run_tests.py` eight times, refused every time
      // with "No such file or directory". Cheap (a handful of stats) and silent
      // when there is nothing to move, which is almost always.
      const rescued = repairShadowTree(config.cwd);
      if (rescued.length > 0) {
        config.onRepaired?.(agentId, rescued.length);
        reply = `${reply}\n\n${repairNote(rescued)}`;
      }
    } catch (err) {
      reply = `(${agentId} hit a problem: ${err instanceof Error ? err.message : String(err)})`;
    }
    /*
     * AN EMPTY REPLY MUST SAY WHY — AND MUST NOT INVENT ONE.
     *
     * `(no reply)` was the whole verdict of the first corp run that completed:
     * seven files written, and the caller got a blank. So this says what
     * happened. But what it SAID was a fabrication:
     *
     *   "ran out of steps after N tool calls … Its work may be on disk but none
     *    of it was reported."
     *
     * Neither clause was observed. There is no step cap in a mesh run at all —
     * `maxStepsPerMessage` is a passthrough nothing sets, so no counter is ever
     * built — and the harness had no idea whether anything was on disk; it
     * guessed, hedged, and then the promote-tool's own sentence two lines later
     * said "Nothing was delivered". The user, reading it: "is that an automated
     * harness line? remove it."
     *
     * MEASURED COST, run 15: the manager's turn was cut off at the OUTPUT cap
     * (`stopReason: 'length'`), not a step budget. The CEO was told a cause that
     * had not happened, went looking for a summary that did not exist, and
     * reported to the user that no code had been produced — over 53 files.
     *
     * Now it reports the reason the run actually ended with, and nothing else.
     * WHERE the work is is answered separately and factually, by listing the
     * workspace (see runCorpForBridge) — a hedge is not needed when the tree is
     * right there.
     */
    if (reply === '') {
      reply =
        toolCallCount > 0
          ? `(${agentId} made ${toolCallCount} tool call${toolCallCount === 1 ? '' : 's'} and ` +
            `then ended its turn without writing a reply${emptyReplyCause(lastStopReason)}. ` +
            `Ask it directly for a short summary of what it did, what works, and what is left.)`
          : `(${agentId} replied with nothing at all.)`;
    }
    return { reply };
  };

  return Object.assign(run, {
    pool,
    abort: () => pool.abortAll(),
    dispose: () => pool.disposeAll(),
  });
}

/** The outcome of a live corp mesh run. */
export interface CorpMeshRunResult {
  /** The CEO's final reply — the product of the whole emergent conversation. */
  readonly reply: string;
  /** Every talk that happened (telemetry / the situation room). */
  readonly hops: readonly MeshHop[];
  /** How many agent turns ran. */
  readonly turns: number;
  /** What happened when the product's own check was RUN. `ok` is the only honest
   * "it works" in the whole result — everything else is what people said. */
  /** What the machine was probed to have before the team was briefed. */
  readonly capabilities: readonly Capability[];
  /** Named toolchains that were missing — what a human needs to look at. */
  readonly blocked: readonly string[];
}

/**
 * Run a whole task as a LIVE corp mesh: build the roster, stand up the persistent
 * host, and prompt the CEO — the build emerges from the CEO talking to the manager,
 * the manager to the engineers and specialists, everyone to anyone. Files land in
 * `cwd` (the shared product). Returns the CEO's final reply + the hop transcript.
 * Never throws (the mesh swallows seam errors into replies).
 */
export async function runCorpMeshTask(opts: {
  readonly handle: CorpModelHandle;
  /** Whether the model can read an image (see MeshAgentHostConfig.canSee). */
  readonly canSee?: boolean;
  readonly task: string;
  readonly cwd: string;
  readonly engineerCount?: number;
  readonly maxTokens?: number;
  readonly onActivity?: (agentId: string, record: RoleAgentActivity) => void;
  /** Each hop as it happens — lets the caller show work being handed out live. */
  readonly onHop?: (hop: MeshHop) => void;
  /** Cooperative stop: fires the mesh's abort so no new agent turns start. */
  readonly signal?: AbortSignal;
  /** Where the TEAM is kept — `.pi/corp/` under this directory. Defaults to the
   * product workspace, so a project's agents live with the code they work on.
   * Explicit `null` runs an anonymous, in-memory team (tests). */
  readonly teamDir?: string | null;
  /** Tool registrars for every role — see MeshAgentHostConfig.extensionFactories. */
  readonly extensionFactories?: ExtensionFactory[];
  /** Extension packages every role loads — see MeshAgentHostConfig. */
  readonly additionalExtensionPaths?: readonly string[];
  readonly maxLiveAgents?: number;
  /** How many times a failing product check is handed back to the team before the
  /** Observe every `submit_work`, accepted or refused. This was declared on the
   * host and NOT forwarded here, so run 7's one successful submission — the first
   * a run had ever produced — left no trace in the transcript, and the run read as
   * though the tool had never fired. */
  readonly onSubmitted?: (agentId: string, work: SubmittedWork) => void;
  /** Observe files rescued out of a mangled nested path (see workspace-paths). */
  readonly onRepaired?: (agentId: string, count: number) => void;
  /** How many WORK tool calls one message may spend before the role is pushed to
   * conclude. Opt-in only; a real run sets no cap. */
  readonly maxStepsPerMessage?: number;
  /** Skip the capability probe (tests — it shells out). */
  readonly skipCapabilityProbe?: boolean;
  /**
   * Hand back a way to ASK THE CEO A QUESTION while the run is alive.
   *
   * `corp:ask` bailed with "that production isn't loaded any more" for every
   * corp run ever started: it required `task.engine`, and a mesh run has no
   * engine. The mesh IS the implementation, so a follow-up question has never
   * once reached a running corporation — the user asked one mid-run and was told to
   * start a new chat.
   */
  readonly onAskable?: (ask: (question: string) => Promise<string>) => void;
}): Promise<CorpMeshRunResult> {
  /*
   * WHAT THIS MACHINE ACTUALLY HAS, measured before anyone is prompted.
   *
   * Not a permission gate — a PLANNING input. A manager that writes twenty pieces
   * of work against Godot on a machine with no Godot has wasted the night, and a
   * team that discovers pyyaml is missing on its last turn has wasted it
   * differently. Present things become facts the team can rely on; absent ones
   * become a named gap it must work around and report, rather than a run that
   * dies at 4am with nobody awake to fix it.
   */
  const capabilities: Capability[] =
    opts.skipCapabilityProbe === true ? [] : await probeCapabilities(opts.task);
  const briefing = capabilityBriefing(capabilities);
  /*
   * THE VERIFICATION CLASSIFIER, at the very start of the run.
   *
   * The user: "determine at the very start of the task via a classifier if visual
   * verification is going to be applicable and then per contract do the same,
   * and then seed the prompt accordingly." Seeded HERE so "check it works"
   * already has a meaning by the time anybody has written a line, rather than
   * arriving as a surprise at submission time.
   */
  const taskProfile = classifyVerification(opts.task);
  const verifyBrief = verificationBriefing(taskProfile);
  const openingMessage = [opts.task, briefing, verifyBrief]
    .filter((part) => part !== '')
    .join('\n\n');

  const roster = buildCorpRoster({
    task: opts.task,
    ...(opts.engineerCount !== undefined ? { engineerCount: opts.engineerCount } : {}),
  });
  // The team lives with the product unless told otherwise, so reopening the
  // project reaches the SAME people rather than new ones wearing their names.
  const teamDir = opts.teamDir === null ? undefined : (opts.teamDir ?? opts.cwd);
  const team = new TeamBook(teamDir, opts.task);
  const roleOf = new Map(roster.map((a) => [a.id, a.role]));

  /* The mesh does not exist yet — the host it runs on is built first — so the
   * tools take it by reference and read it when an agent actually calls one. */
  const meshRef: { value?: MeshDispatcher } = {};
  const host = createMeshAgentHost({
    handle: opts.handle,
    ...(opts.canSee !== undefined ? { canSee: opts.canSee } : {}),
    cwd: opts.cwd,
    roster,
    task: opts.task,
    ...(opts.additionalExtensionPaths !== undefined
      ? { additionalExtensionPaths: opts.additionalExtensionPaths }
      : {}),
    ...(opts.extensionFactories !== undefined
      ? { extensionFactories: opts.extensionFactories }
      : {}),
    ...(teamDir !== undefined ? { projectDir: teamDir } : {}),
    ...hostPassthrough(opts),
    meshRef,
    sessionFileFor: (id) => team.sessionFileFor(id),
    onSessionFile: (id, file) => team.remember(id, roleOf.get(id) ?? 'engineer', file),
  });
  const mesh = new AgentMesh(host, roster, undefined, opts.onHop);
  // Close the loop: the tools were built holding this ref, empty until now.
  meshRef.value = mesh;
  // A stop must reach BOTH layers: the mesh refuses new talks, and the host cuts
  // whatever is already running. Only one of those existed before, so a spent
  // budget left the in-flight agent churning.
  const stop = () => {
    mesh.abort();
    host.abort();
  };
  if (opts.signal !== undefined) {
    if (opts.signal.aborted) stop();
    else opts.signal.addEventListener('abort', stop, { once: true });
  }
  try {
    /*
     * THE RUN ENDS WHEN THE CEO SAYS THE VISION IS MET. Nothing automated decides.
     *
     * This used to run a discovered check and hand its failure back to the CEO,
     * bounded by `maxGateRounds`, and the run's verdict was that check's exit
     * code. The user's correction, and it is the right one: that is a coding-shaped
     * assumption welded into a harness that has to be able to make a film, a
     * document, a dataset — things with no test suite and no exit code. Worse, an
     * automated check that is WRONG holds up a product that is fine, and there is
     * no appeal.
     *
     * The verification is the hierarchy itself, which is how it works with people:
     * the engineer says it is done, the manager USES the thing and looks for what
     * is broken, an auditor traces anything wrong back to whoever owns it, that
     * engineer is sent a fresh contract, and the manager re-checks. When the
     * manager is satisfied it goes to the CEO, who asks the only question that
     * finally matters — is this what was actually asked for? — and either accepts
     * it or sends it back down with what is missing.
     *
     * So this awaits one thing: the CEO's answer. Everything else is the team's
     * own business, and the loops live where the judgement lives.
     */
    opts.onAskable?.(
      async (question: string) =>
        (
          await host({
            agentId: MESH_ENTRY,
            from: 'user',
            message: question,
            talk: async () => '(not routed for a direct question)',
          })
        ).reply,
    );
    const reply = await mesh.run(MESH_ENTRY, openingMessage);
    return {
      reply,
      hops: mesh.hops,
      turns: mesh.turns,
      capabilities,
      blocked: blockedCapabilities(capabilities),
    };
  } finally {
    // Close the live sessions; their FILES stay, so the next run resumes them.
    host.dispose();
  }
}
