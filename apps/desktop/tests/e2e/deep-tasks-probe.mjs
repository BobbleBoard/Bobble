/**
 * DEEPER THAN THE SURFACE — the user (2026-09-15): "why don't you try a bit deeper
 * testing and ensure you can get expected and proper behavior eg. calling
 * subagents/tools to get office docs created/edited rather than doing it
 * manually … we should for example be able to get really good datavisuals,
 * tables, svgs drawings, and get the same quality standalone as when we ask
 * for presentations or documents (which should utilize these of course) and
 * the ability to find data/extract anything from the web, really any
 * research/presentation task should be able to be achieved relatively easily
 * and findings presented well. similar items apply to coding … note issues
 * you find, run these deeper tests all headed."
 *
 * Real app, real model, one fresh chat per task, hidden unless HEADED=1 (then: the
 * window is on screen and never takes focus). Each task is a plain request a
 * person would type; what is judged is what a person would judge — did the
 * right tool get used rather than a hand-rolled substitute, did a file of the
 * right kind land in the chat's folder, was it presented, did the reply say
 * so — plus the time it took and every tool error along the way.
 *
 *   MODEL=qwen3.5-4b-mtp ENGINE=rapid-mlx/mtp TASKS=svg,chart,… \
 *     SHOT_DIR=/tmp/deep node apps/desktop/tests/e2e/deep-tasks-probe.mjs
 *
 * TASK_FILE=<json> adds requests of your own; name them in TASKS.
 *
 * Results: <SHOT_DIR>/results.md (one row per task) and a screenshot per task.
 */

import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';
import {
  judgeModelFile,
  judgeStage,
  rawSurfaceFor,
  readStagesInPage,
  stageKey,
} from './media-stages.mjs';

const MODEL = process.env.MODEL ?? 'qwen3.5-4b-mtp';
const ENGINE = process.env.ENGINE ?? 'rapid-mlx/mtp';
const SHOT_DIR = process.env.SHOT_DIR ?? '/tmp/deep';
const TURN_CAP_MS = Number(process.env.TURN_CAP_S ?? 720) * 1000;
/*
 * TEACH=1 — THE TEACHER TAKEOVER, HEADED IN THE APP (the box gym's MODE=teach, as a
 * person would watch it). A task with a `target` runs as the student (MODEL) until its
 * turn ends or STUDENT_CAP_S; then the train brief file gets brief-teach.md plus the
 * target, the chat switches to TEACHER_MODEL (a remote model, e.g. remote:box-flashnext)
 * and the trigger line continues it. Each run is saved as runs/<id>/{record.json,
 * bodies.jsonl, files/, session.jsonl}, the layout tools/harness-train/build_dataset.mjs
 * reads. Needs PI_DIAG_PROMPTS=<file> PI_DIAG_PROMPTS_FULL=1 for the bodies.
 */
const TEACH = process.env.TEACH === '1';
const TEACHER_MODEL = process.env.TEACHER_MODEL ?? 'remote:box-flashnext';
const STUDENT_CAP_MS = Number(process.env.STUDENT_CAP_S ?? 300) * 1000;
const TEACH_TRIGGER = 'Keep going until it is really right.';
/* ONE NATURAL TURN (RECON_ONE_TURN=1): the plan and the pictures, then the teacher's own
   turn and nothing after it. MEASURED 2026-11-26 over 8 staged runs: every trace was a
   natural first finish (51–94 calls, already close to the pictures) plus two forced
   "keep going" rounds of pixel polish (another 40–180 calls). With the triggers cut,
   every example read "present, carry on unasked, present again", 97–276 calls whatever
   the piece, so a student would learn one fixed routine. brief-reconstruct-one.md. */
const ONE_TURN = process.env.RECON_ONE_TURN === '1';
const TRAIN_DIR = path.resolve(import.meta.dirname, '../../../../tools/harness-train');
const BRIEF_FILE = path.join(SHOT_DIR, 'train-brief.md');
if (TEACH) {
  mkdirSync(SHOT_DIR, { recursive: true });
  writeFileSync(BRIEF_FILE, '');
  // Read by the harness on every turn (train-brief.ts): empty while the student works.
  process.env.BOBBLE_TRAIN_BRIEF_FILE = BRIEF_FILE;
}
mkdirSync(SHOT_DIR, { recursive: true });

/**
 * RECONSTRUCTION (TEACH=1 on a task with `reference`): the teacher works from the first
 * turn, with the finished project in its brief (brief-reconstruct.md, read on every turn
 * and stripped from the training example). The user, 2026-11-22: generate "plausible CoT
 * and drafts and iteration that would culminate in it actually getting there" from just a
 * dataset's request and its output files; "as natural as possible, not micromanaging".
 */
function reconstructBrief(reference) {
  const dir = path.join(TRAIN_DIR, 'docs', 'targets', reference);
  const files = readdirSync(dir, { recursive: true })
    .map((f) => String(f))
    .filter((f) => statSync(path.join(dir, f)).isFile())
    .sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
  const listing = files
    .map(
      (f) =>
        `## ${f}\n\n\`\`\`${path.extname(f).slice(1)}\n${readFileSync(path.join(dir, f), 'utf8').trimEnd()}\n\`\`\``,
    )
    .join('\n\n');
  /* The finished files on disk too (the user: "give it the entire original source in the
     sandbox"), for measurements and the final byte-for-byte comparison; the builder cuts
     every command that touches this folder. */
  const refDir = `~/reference/${path.basename(reference)}`;
  cpSync(dir, path.join(home, 'reference', path.basename(reference)), { recursive: true });
  const brief = readFileSync(path.join(TRAIN_DIR, 'brief-reconstruct.md'), 'utf8').trim();
  return brief
    .replaceAll('{REF_DIR}', refDir)
    .replace('{COUNT}', String(files.length))
    .replace('{FILES}', listing);
}

/**
 * STAGED RECONSTRUCTION (a task whose reference has a stages folder, made by
 * tools/harness-train/hf-stages.mjs): the finished piece is revealed in stages — its
 * plan and pictures, then its core values, then its full source — so the greybox is
 * built on the finished structure and nothing is rewritten midway. The user,
 * 2026-11-25: "reveal the skeleton → refines a greybox, tunes animation timings …
 * reveal core elements → refine visuals → reveal everything, it adds missing polish".
 * Only the pictures go on disk; each stage's text is in the brief.
 */
function stagesOf(reference) {
  const dir = path.join(
    TRAIN_DIR,
    'docs',
    'targets',
    'reconstruct-stages',
    path.basename(reference),
  );
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((f) => /^stage-\d+-.*\.md$/.test(f))
    .sort();
  return files.length > 0 ? { dir, files } : null;
}
/** This machine's Python user base (numpy for the teacher's compare), read with the real HOME. */
function userBase() {
  try {
    return execFileSync('/usr/bin/python3', ['-m', 'site', '--user-base'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return path.join(homedir(), 'Library', 'Python');
  }
}

function stagedBrief(reference, stages, n) {
  const name = path.basename(reference);
  /* The absolute path: given `~/…`, QFN guessed a home of its own (`/home/<user>/…`,
     ENOENT) before finding the real one (2026-11-25, staged run r1). */
  const framesDir = path.join(home, 'reference', name, 'frames');
  if (n === 0) {
    cpSync(path.join(stages.dir, 'frames'), path.join(home, 'reference', name, 'frames'), {
      recursive: true,
    });
  }
  const brief = readFileSync(
    path.join(TRAIN_DIR, ONE_TURN ? 'brief-reconstruct-one.md' : 'brief-reconstruct-staged.md'),
    'utf8',
  ).trim();
  /* ONE TURN WITH A PLAN (tools/harness-train/hf-plan.mjs): the overview rides in the
     brief and each part's file, with its exact values, sits beside the pictures, read
     as that part is built. Stage 1 alone (no values, no text, merged windows) left the
     45-second film to the teacher's own design (2026-11-26, l5). */
  const planDir = path.join(stages.dir, 'plan');
  const reveal =
    ONE_TURN && existsSync(path.join(planDir, 'overview.md'))
      ? (() => {
          const to = path.join(home, 'reference', name, 'plan');
          if (n === 0) cpSync(planDir, to, { recursive: true });
          return readFileSync(path.join(planDir, 'overview.md'), 'utf8')
            .trim()
            .replaceAll('{PLAN}', to);
        })()
      : readFileSync(path.join(stages.dir, stages.files[n]), 'utf8').trim();
  /* THE TEACHER'S OWN CHECK (tools/harness-train/recon-compare.py): the original's video
     and a `compare` command beside the pictures, so every call is cut from the example.
     Four film runs in a row presented opener defects that the scorecard found afterwards
     (2026-11-27); by eye, mid-run, a teacher did not see a word 200 px off centre. */
  const original = path.join(stages.dir, 'original.mp4');
  const compare = path.join(home, 'reference', name, 'compare');
  const canCompare = ONE_TURN && existsSync(original);
  if (canCompare && n === 0) {
    copyFileSync(original, path.join(home, 'reference', name, 'original.mp4'));
    writeFileSync(
      compare,
      [
        '#!/bin/bash',
        /* The app's shell has the test home as HOME, so Python's user site (where numpy is)
           is not on its path: b2-l's first compare said "no Python with numpy found". */
        `export PYTHONUSERBASE=${JSON.stringify(userBase())}`,
        '# The first Python with numpy (the shell inside the app may find another python3 first).',
        'for py in /usr/bin/python3 /opt/homebrew/bin/python3 python3; do',
        '  if "$py" -c "import numpy" 2>/dev/null; then',
        `    exec "$py" ${JSON.stringify(path.join(TRAIN_DIR, 'recon-compare.py'))} ${JSON.stringify(path.join(home, 'reference', name, 'original.mp4'))} "$1" ${JSON.stringify(framesDir)}`,
        '  fi',
        'done',
        'echo "compare: no Python with numpy found" >&2; exit 2',
        '',
      ].join('\n'),
    );
    chmodSync(compare, 0o755);
  }
  const compareBrief = canCompare
    ? brief.replace(/<!--\/?COMPARE-->/g, '').replaceAll('{COMPARE}', compare)
    : brief.replace(/<!--COMPARE-->[\s\S]*?<!--\/COMPARE-->\n*/g, '');
  return compareBrief
    .replaceAll('{FRAMES}', framesDir)
    .replace('{N}', String(n + 1))
    .replace('{TOTAL}', String(stages.files.length))
    .replace('{REVEAL}', reveal);
}

/** One task: the request as typed, and what a good outcome looks like. */
const TASKS = [
  {
    // tools/visual-eval/prompts/motion-graphic.txt, word for word.
    id: 'motion',
    prompt:
      'Make a 6-second animated title card for our product launch: "Tidewell" with the tagline "Stop leaks before they start", in our brand teal.',
    files: [/\.(png|apng|webm|mp4|gif)$/i],
    // the tool, or its CLI line — or the motion commands (HyperFrames, sealed)
    tools: [/generate_video|\bmedia generate video\b|motion_make|\bmotion make\b/],
    present: true,
  },
  {
    id: '3d',
    prompt: 'Make a 3D model of a small wooden treasure chest and show it to me.',
    files: [/\.glb$/i],
    tools: [/generate_3d|\b3d generate\b/],
    present: true,
  },
  {
    id: 'svg',
    prompt: 'Draw a simple bicycle as an SVG drawing and show it to me.',
    files: [/\.svg$/i],
    tools: [/\bsvg\b/],
    present: true,
    forbid: [/<svg[\s>]/i], // hand-written markup in a bash heredoc
  },
  {
    id: 'chart',
    prompt:
      'Here are units sold (thousands) by year: 2021: 12, 2022: 19, 2023: 27, 2024: 35. Make a bar chart of it and show me.',
    files: [/\.svg$/i],
    // A chart of data is the `chart` tool — drawn from the numbers into an
    // inline card in a second; never the office pipeline's 15-second picture,
    // never painted (media generate image), never hand-plotted.
    tools: [/\bchart\b/],
    forbid: [/media generate image|matplotlib|office make|office_make/],
    present: true,
  },
  {
    id: 'table',
    prompt:
      'Make a comparison table of Python, Rust and Go with rows for typing, memory management, concurrency model and typical use.',
    // A markdown table — in the reply, or in a file it wrote and presented
    // (a 4B put it in comparison_table.md and opened it: also right).
    replyOrFile: [/\|.*\|.*\|/],
  },
  {
    id: 'docx',
    prompt:
      'Write a one-page memo as a Word document (docx) to the team proposing we move our daily standups to async written updates, and open it for me.',
    files: [/\.docx$/i],
    tools: [/\boffice\b|\.docx/], // `write x.docx` IS the pipeline (withOfficeFormats)
    present: true,
    forbid: [/python-docx|from docx import|import docx/],
  },
  {
    id: 'deck',
    prompt:
      'Make a 4-slide presentation (pptx) about the growth of solar power this decade, with one slide holding a bar chart of rough capacity numbers, and show it to me.',
    files: [/\.pptx$/i],
    tools: [/\boffice\b|\.pptx/],
    present: true,
    forbid: [/python-pptx|from pptx import|import pptx/],
  },
  {
    id: 'web',
    prompt:
      'Find out how tall the Eiffel Tower is including its antennas, and tell me which page you got that from.',
    tools: [/\b(web|browser|chrome)\b/],
    reply: [/\b3[23]\d(\.\d+)?\s?m|\b1,?0[0-9]{2}\s?f(ee)?t/i, /https?:\/\//],
  },
  {
    id: 'research-deck',
    prompt:
      'Research the three tallest buildings in the world (name, city, height) on the web and put them in a short deck (pptx), then show it to me.',
    files: [/\.pptx$/i],
    tools: [/\b(web|browser|chrome)\b/, /\boffice\b/],
    present: true,
  },
  {
    id: 'code',
    prompt:
      'Write a Python script that prints the first 20 Fibonacci numbers, run it, and show me the output.',
    files: [/\.py$/i],
    tools: [/python3?\b/],
    reply: [/4181/], // the 19th number (0-based) — proof the output was read back
  },
  {
    id: 'office-edit',
    prompt:
      'Create a Word document called notes.docx with the title "Draft" and one short paragraph about tea. Then change its title to "Final" and show me the result.',
    files: [/notes\.docx$/i],
    tools: [/\boffice\b|\.docx/],
    present: true,
  },
  {
    id: 'subagents',
    prompt:
      'Use two subagents in parallel: one writes a haiku about the sea, the other a haiku about mountains. Then put both into poems.md and show it to me.',
    files: [/poems\.md$/i],
    tools: [/subagent|spawn/],
    present: true,
  },
];
// More requests from a file: [{ id, prompt, reply?: [source], tools?: [source],
// files?: source | [source], capS?: seconds this task may take }].
//
// Or the training gym's own bank (tools/harness-train/tasks/*.jsonl, one task per
// line: { id, prompt, verify: { reply?, files?: [{ match }], present? }, capS? }),
// so ONE file feeds the box gym and the headed runs here. {FILES} in a prompt is
// tools/harness-train/docs/files (the inputs: sheets, CSVs, documents), {PAGES}
// is docs/pages as a file:// URL — the same substitution the gym makes.
if (process.env.TASK_FILE !== undefined) {
  const re = (list) =>
    list === undefined ? undefined : [list].flat().map((r) => new RegExp(r, 'i'));
  const bank = path.resolve(import.meta.dirname, '../../../../tools/harness-train/docs');
  const subst = (prompt) =>
    prompt
      .replaceAll('{FILES}', path.join(bank, 'files'))
      .replaceAll('{PAGES}', `file://${path.join(bank, 'pages')}`);
  const fromGym = (t) => ({
    id: t.id,
    prompt: subst(t.prompt),
    reply: t.verify?.reply,
    files: t.verify?.files?.map((f) => f.match),
    present: t.verify?.present === true,
    capS: t.capS ?? 1500,
    ...(t.target !== undefined ? { target: t.target } : {}),
    ...(t.reference !== undefined ? { reference: t.reference } : {}),
    ...(t.assets !== undefined ? { assets: t.assets } : {}),
  });
  const raw = readFileSync(process.env.TASK_FILE, 'utf8');
  const list = process.env.TASK_FILE.endsWith('.jsonl')
    ? raw
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => fromGym(JSON.parse(l)))
    : /* A .json list takes the same placeholders, and a gym-shaped entry (`verify`)
         its checks: MEASURED 2026-11-30, a .json chart task sent the model a literal
         "{FILES}/sales.csv" and it went looking with `find /`. */
      JSON.parse(raw).map((t) =>
        t.verify !== undefined ? fromGym(t) : { ...t, prompt: subst(t.prompt) },
      );
  for (const t of list) {
    TASKS.push({ ...t, reply: re(t.reply), tools: re(t.tools), files: re(t.files) });
  }
}
const WANT = new Set(
  (
    process.env.TASKS ??
    TASKS.filter((t) => t.id !== 'motion' && t.id !== '3d')
      .map((t) => t.id)
      .join(',')
  ).split(','),
);

const home = probeHome('deep-tasks');
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      userMode: 'power',
      modelSelection: { mode: 'model', modelId: MODEL },
      experimentalGeneration: true,
      moduleConnectors: { '3d': true },
      /* One window for every model, CTX tokens (default 32k). The automatic
         window is sized by the memory free at launch: MEASURED 2026-10-22, a
         run launched on an idle Mac took a 10 GB server, then ran out
         ("Compute error") once another app loaded a model. */
      contextOverrides: { [MODEL]: Number(process.env.CTX ?? 32_768) },
      // POWER_MODE=full: no low-power pacing, for a run that judges speed or a model's time.
      ...(process.env.POWER_MODE !== undefined ? { powerMode: process.env.POWER_MODE } : {}),
      // PERMISSION_MODE=bypass: no reviewer gate, so its decision model (d1-2B, a second
      // server) never loads beside a local chat model on a tight Mac.
      ...(process.env.PERMISSION_MODE !== undefined
        ? { permissionMode: process.env.PERMISSION_MODE }
        : {}),
      // CU_APPS='[{"id":"com.apple.TextEdit","name":"TextEdit"}]': apps computer use may
      // drive without the per-app question, as Settings → Computer use stores them.
      ...(process.env.CU_APPS !== undefined
        ? { computerUse: { enabled: true, apps: JSON.parse(process.env.CU_APPS) } }
        : {}),
    },
    null,
    2,
  )}\n`,
);
/* REMOTE_MODELS=<file>: the models another computer serves (remote-models.ts), copied
   into this throwaway home so MODEL=remote:<id> picks one. */
if (process.env.REMOTE_MODELS !== undefined) {
  copyFileSync(process.env.REMOTE_MODELS, path.join(home, '.bobble', 'remote-models.json'));
}
/* HF_MODELS=<file> (e.g. ~/.bobble/hf-models.json): models downloaded from the hub
   page, so MODEL=<hub id> finds one. Without it a hub-only model is "not downloaded"
   and the app silently starts its default instead (MEASURED 2026-11-26: Spark). */
if (process.env.HF_MODELS !== undefined) {
  copyFileSync(process.env.HF_MODELS, path.join(home, '.bobble', 'hf-models.json'));
}
const {
  app,
  page: firstPage,
  shot: firstShot,
  check,
  finish,
} = await launchApp('deep-tasks', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    BOBBLE_GEN: '1',
    BOBBLE_E2E_LIFE_LOG: path.join(SHOT_DIR, 'life.log'),
    // Hidden by default (the standing rule); HEADED=1 when the user asks to watch.
    ...(process.env.HEADED === '1' ? { PI_E2E_HEADED: '1' } : {}),
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
    // The 3D engine installed on this Mac (chat-image-tools-probe does the same).
    GEN3D_CACHE_DIR: path.join(homedir(), '.cache', 'bobble', 'gen3d'),
  },
  timeout: 120_000,
});
/* THE PAGE CAN BE FOUND AGAIN. MEASURED 2026-11-28 (b5-l, b8-l, b12-l, b13-l): 45-70
   minutes into a long film chat Playwright's page closed while the app, its main process
   and its window carried on (the app's own hooks logged no close, navigation, crash or
   hang), and the run was thrown away at that moment. When the page closes and the app is
   alive, the live window is looked up again and the run goes on with it. */
let page = firstPage;
/** A screenshot of whichever page is live (the harness's own helper holds the first). */
const shot = async (label) => {
  if (page === firstPage) return firstShot(label);
  const file = path.join(SHOT_DIR, `${label}.png`);
  writeFileSync(file, await page.screenshot());
  return file;
};
const rebindPage = async () => {
  for (let i = 0; i < 15; i++) {
    const live = [...app.windows(), ...app.context().pages()].find((p) => !p.isClosed());
    if (live !== undefined) {
      page = live;
      page.on('close', () => {
        lifeLine('page close (rebound page)');
        void windowsNow('after the rebound page closed');
      });
      page.on('crash', () => lifeLine('page crash (rebound page)'));
      lifeLine(`page rebound to the live window (${app.windows().length} window(s) known)`);
      return true;
    }
    await sleep(2000);
  }
  lifeLine(`no live window to rebind (${app.windows().length} known): the connection is gone`);
  return false;
};
const mainLog = path.join(SHOT_DIR, 'main.log');
/* If the window goes, say how, and keep the transcripts: the home is removed at the end. */
const lifeLine = (line) =>
  appendFileSync(path.join(SHOT_DIR, 'life.log'), `${new Date().toISOString()} probe: ${line}\n`);
app.process().on('exit', (code, signal) => lifeLine(`app exit code ${code} signal ${signal}`));
page.on('crash', () => lifeLine('page crash'));
/* WHO CLOSED THE WINDOW. MEASURED 2026-11-28 (b12-l, and b5-l/b8-l before it): the page
   closed 47 minutes in while the app's main process kept running, with no crash, no
   render-process-gone, no quit and no guard event, and free memory jumped 13% (the
   renderer gone). A window closed on its own, by hand or by code, is the one way left,
   and the app logs nothing for it: these hooks, in the app's main process, do. */
await app
  .evaluate(({ app: electronApp, BrowserWindow }) => {
    const fs = process.getBuiltinModule('fs');
    const file = process.env.BOBBLE_E2E_LIFE_LOG;
    const log = (l) => {
      try {
        if (file) fs.appendFileSync(file, `${new Date().toISOString()} main: ${l}\n`);
      } catch {}
    };
    const watch = (w) => {
      const name = () => `#${w.id} "${w.isDestroyed() ? '' : w.getTitle()}"`;
      w.on('close', () =>
        log(
          `window close ${name()} focused=${w.isFocused()} ${(new Error().stack ?? '').split('\n').slice(2, 6).join(' | ')}`,
        ),
      );
      w.on('closed', () => log(`window closed #${w.id}`));
      w.webContents.on('destroyed', () => log(`webContents destroyed #${w.id}`));
      w.webContents.on('render-process-gone', (_e, d) =>
        log(`render gone #${w.id} ${d.reason} ${d.exitCode}`),
      );
      // A reload (⌘R, ⌘⇧R, the crash card's button) or a navigation also ends the page.
      w.webContents.on('did-start-navigation', (d) => {
        if (d.isMainFrame && !d.isSameDocument)
          log(`navigation #${w.id} ${String(d.url).slice(0, 100)}`);
      });
      w.webContents.on('unresponsive', () => log(`unresponsive #${w.id}`));
    };
    BrowserWindow.getAllWindows().forEach(watch);
    electronApp.on('browser-window-created', (_e, w) => watch(w));
    log(
      `watching ${BrowserWindow.getAllWindows().length} window(s): ${BrowserWindow.getAllWindows()
        .map((w) => `#${w.id} renderer pid ${w.webContents.getOSProcessId()}`)
        .join(', ')}`,
    );
  })
  .catch((err) => lifeLine(`window hooks failed: ${err}`));
/* What the app's main sees when the page goes: each window, whether it is gone, its
   renderer's pid (a pid that differs from the one at launch means the renderer was
   swapped under the page) and its address. */
const windowsNow = (why) =>
  app
    .evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((w) => ({
        id: w.id,
        destroyed: w.isDestroyed(),
        visible: !w.isDestroyed() && w.isVisible(),
        pid: w.isDestroyed() ? null : w.webContents.getOSProcessId(),
        crashed: w.isDestroyed() ? null : w.webContents.isCrashed(),
        url: w.isDestroyed() ? null : w.webContents.getURL().slice(0, 80),
      })),
    )
    .then((ws) => lifeLine(`${why}: main sees ${JSON.stringify(ws)}`))
    .catch((err) => lifeLine(`${why}: asking main failed: ${err}`));
page.on('close', () => {
  lifeLine('page close');
  void windowsNow('after the page closed');
  try {
    cpSync(path.join(home, '.pi'), path.join(SHOT_DIR, 'kept-pi'), { recursive: true });
    cpSync(path.join(home, '.bobble'), path.join(SHOT_DIR, 'kept-bobble'), {
      recursive: true,
      filter: (src) => !/\/(cache|models|logs)(\/|$)/.test(src),
    });
  } catch (err) {
    lifeLine(`keeping the home failed: ${err}`);
  }
});
for (const stream of [app.process().stderr, app.process().stdout]) {
  stream?.on('data', (chunk) => appendFileSync(mainLog, chunk));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const rows = [];

/** Every file under a folder (relative), newest first. */
function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name.startsWith('.')) continue;
      const p = path.join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else out.push({ rel: path.relative(dir, p), bytes: st.size, mtime: st.mtimeMs });
    }
  };
  walk(dir);
  return out.sort((a, b) => b.mtime - a.mtime);
}

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 90_000 });
  await page.evaluate(() => window.piDesktop.invoke('pi:start', {}));
  await sleep(3000);

  // The model, up and pointed at by pi (tool-surface-probe's recipe).
  log(`starting ${MODEL} on ${ENGINE}…`);
  await page.waitForFunction(
    (m) =>
      window.__llm_store?.().getState().status.model?.id === m &&
      window.__llm_store().getState().status.phase === 'ready',
    MODEL,
    { timeout: 300_000 },
  );
  const [engine, spec] = ENGINE.split('/');
  const already = await page.evaluate(
    ({ engine, spec }) => {
      const s = window.__llm_store().getState().status;
      return s.profile?.engine === engine && s.profile?.spec === spec;
    },
    { engine, spec },
  );
  // ENGINE=auto: the engine the model's catalog entry names (an MLX-only model such
  // as SenseNova-Loop has no profile to switch to).
  if (ENGINE !== 'llamacpp/none' && ENGINE !== 'auto' && !already) {
    await page.evaluate(
      ({ engine, spec }) => window.__llm_store().getState().switchProfile(engine, spec),
      { engine, spec },
    );
    await page.waitForFunction(
      ({ engine, spec }) => {
        const s = window.__llm_store().getState().status;
        return s.phase === 'ready' && s.profile?.engine === engine && s.profile?.spec === spec;
      },
      { engine, spec },
      { timeout: 300_000 },
    );
  }
  // pi names an MLX model by its folder, not the catalog id: with ENGINE=auto any
  // model pi has picked up will do (the llm store already said which one is up).
  const want =
    ENGINE === 'auto' ? '' : ENGINE.startsWith('llamacpp') ? MODEL : `${MODEL}@${engine}`;
  await page.waitForFunction(
    (m) => {
      const id = window.__pi_store().getState().agent.model?.id ?? '';
      return id.length > 0 && id.startsWith(m);
    },
    want,
    { timeout: 120_000 },
  );
  await sleep(4000);
  log(`model ${want} up`);

  for (const task of TASKS) {
    if (!WANT.has(task.id)) continue;
    // A task's own cap (the visual suite's levels), else the run's.
    const capMs = task.capS !== undefined ? task.capS * 1000 : TURN_CAP_MS;
    log(`── ${task.id}: ${task.prompt}`);
    // A fresh chat for every task: its own folder, its own transcript.
    await page.click('[data-testid="new-chat"]').catch(() => {});
    await sleep(1500);
    const n = await page.evaluate(() => window.__pi_store().getState().messages.length);
    const reconstructing = TEACH && task.reference !== undefined;
    const staged = reconstructing ? stagesOf(task.reference) : null;
    const stageLog = [];
    if (reconstructing) {
      writeFileSync(
        BRIEF_FILE,
        staged !== null ? stagedBrief(task.reference, staged, 0) : reconstructBrief(task.reference),
      );
      if (staged !== null) stageLog.push({ stage: 1, fromMessage: n, at: 0 });
      const on = await page.evaluate(() =>
        String(window.__llm_store().getState().status.model?.id ?? ''),
      );
      if (on !== TEACHER_MODEL) {
        await page.evaluate((id) => window.__select_model?.(id), TEACHER_MODEL);
        await page
          .waitForFunction(
            (id) => {
              const st = window.__llm_store().getState().status;
              return st.phase === 'ready' && String(st.model?.id ?? '') === id;
            },
            TEACHER_MODEL,
            { timeout: 180_000, polling: 1000 },
          )
          .catch(() => log('   the teacher model did not report ready; sending anyway'));
        await sleep(4000);
      }
      log(`   reconstruct: ${task.reference}, the teacher from the first turn`);
    }
    /* THE PERSON'S OWN FILES (task.assets {from, to}): a brand's logo, a soundtrack, an
       animation it already has, placed in the home as a person keeps them and named in
       the request. Without them the 45-second film's teacher drew its own logo and
       generated a soundtrack (2026-11-27, l8): neither can match the finished piece. */
    if (task.assets !== undefined) {
      cpSync(
        path.join(TRAIN_DIR, 'docs', 'targets', task.assets.from),
        path.join(home, task.assets.to),
        {
          recursive: true,
          filter: (src) => !/(?:^|\/)vendor(?:\/|$)/.test(src),
        },
      );
      log(`   the person's files: ~/${task.assets.to}`);
    }
    await page.click('[data-testid="composer-input"]');
    // A picture the request is about, attached as a person attaches one.
    if (task.attach !== undefined) {
      await page.setInputFiles('input[type="file"]', task.attach);
      await sleep(1500);
    }
    /* A request on several lines (a film's beat list) is typed as a person types it:
       Shift+Enter between lines. Typed whole, each line break sent a message. */
    for (const [i, line] of task.prompt.split('\n').entries()) {
      if (i > 0) await page.keyboard.press('Shift+Enter');
      await page.keyboard.type(line);
    }
    await page.keyboard.press('Enter');
    const t0 = Date.now();
    // The prompt reached the chat (a held or unsent prompt is not a model failure).
    const reached = (ms) =>
      page
        .waitForFunction(
          (k) =>
            window
              .__pi_store()
              .getState()
              .messages.slice(k)
              .some((x) => x.kind === 'user'),
          n,
          { timeout: ms, polling: 500 },
        )
        .then(() => true)
        .catch(() => false);
    let sent = await reached(60_000);
    /* MEASURED 2026-11-26 (s1): Enter left the typed prompt in the composer, and the
       probe then waited out the whole 3600 s cap on a turn that never began. The send
       key is tried once; a prompt still not sent ends the task at once. */
    if (!sent) {
      log(`${task.id}: Enter did not send the prompt; clicking the send key`);
      await page.click('[data-testid="composer-send"]', { timeout: 5000 }).catch(() => {});
      sent = await reached(30_000);
    }
    if (!sent) log(`${task.id}: the prompt was never sent — this task's result is not the model's`);
    // The turn ends when the assistant has replied with text and nothing is
    // streaming; a stuck turn ends at the cap.
    /*
     * A "Run this command?" card waits for a person, and a probe has none: MEASURED
     * 2026-10-31, LFM3 1.7B's reviewer flagged `motion --help` and the turn, and every
     * task after it, waited out the cap. So each card is answered and counted: Allow
     * once, or Don't for a task marked `card: 'deny'`. A false alarm then costs a
     * verdict, not the run.
     */
    const cards = [];
    /* Questions the model put to the person on a card (`coordinate ask`). A probe has
       no person, so it answers the way one with no preference would, and counts the
       ask: an open card otherwise hides the composer and every later task fails. */
    const asks = [];
    let watching = true;
    /*
     * STAGES=1 — EVERY STAGE A MEDIA TOOL SHOWS (media-stages.mjs). Each media
     * card and 3D viewer is pictured whenever what it shows changes (pending,
     * a preview, the final file), so the untextured step of a 3D job is looked
     * at, not only the file it ends with.
     */
    const stages = [];
    const stageKeys = new Map();
    const fileJudged = new Map();
    const rawById = new Map();
    const stageWatch = (async () => {
      if (process.env.STAGES !== '1') return;
      while (watching) {
        const seen = await page.evaluate(readStagesInPage).catch(() => []);
        for (const st of seen) {
          const id = `${st.where}${st.index}`;
          const key = stageKey(st);
          if (stageKeys.get(id) === key) continue;
          stageKeys.set(id, key);
          // A viewer draws a frame or two after its file lands.
          await sleep(st.kind === 'model' ? 1500 : 600);
          const n = stages.filter((x) => x.id === id).length;
          const file = `task-${task.id}-stage-${id}-${n}.png`;
          const loc = page
            .locator(st.where === 'card' ? '.pd-media-card' : '.pd-media-model')
            .nth(st.index);
          const buf = await loc.screenshot({ timeout: 5000 }).catch(() => null);
          if (buf !== null) writeFileSync(path.join(SHOT_DIR, file), buf);
          const judged = buf === null ? null : judgeStage(buf, st.kind);
          /* A 3D stage is judged on its FILE: what the viewer will shade against
             its winding, and how much of it is open (media-stages.mjs). */
          if (judged !== null && st.kind === 'model' && st.src !== '') {
            /* Torn is measured against TRELLIS's own surface, the job's
               geometry.glb: beside the file, or for a copy the chat made in its
               workspace, beside the identical file in the app's 3D job folders.
               Each card keeps the one it found first. */
            const raw = rawSurfaceFor(st.src, [path.join(home, '.bobble', 'sandbox', 'gen3d')]);
            if (raw !== null && !rawById.has(id)) rawById.set(id, raw);
            if (!fileJudged.has(st.src))
              fileJudged.set(st.src, judgeModelFile(st.src, { raw: rawById.get(id) ?? null }));
            const f = fileJudged.get(st.src);
            if (f !== null) {
              judged.file = f;
              judged.speckled = f.speckled;
              judged.torn = f.torn;
            }
          }
          stages.push({
            secs: Math.round((Date.now() - t0) / 1000),
            id,
            ...st,
            file: buf === null ? null : file,
            judged,
          });
          log(
            `   stage ${id} ${st.kind}${st.pending ? ' (pending)' : ''} ${String(st.src).split('/').slice(-2).join('/')} ${judged === null ? '' : JSON.stringify(judged)}`,
          );
        }
        await sleep(1500);
      }
    })();
    const cardWatch = (async () => {
      while (watching) {
        const reason = await page
          .evaluate(() => {
            const c = document.querySelector('[data-testid="permission-dialog"]');
            return c === null ? null : (c.textContent ?? '').slice(0, 400);
          })
          .catch(() => null);
        if (reason !== null) {
          cards.push(reason);
          log(`   card: ${reason.slice(0, 200)}`);
          await shot(`task-${task.id}-card-${cards.length}`);
          await page
            .click(
              task.card === 'deny'
                ? '[data-testid="permission-deny"]'
                : '[data-testid="permission-once"]',
              { timeout: 5000 },
            )
            .catch(() => {});
        }
        const asked = await page
          .evaluate(() => {
            const c = document.querySelector('[data-testid="ask-slot"]');
            return c === null ? null : (c.textContent ?? '').slice(0, 300);
          })
          .catch(() => null);
        if (asked !== null && asked.trim() !== '') {
          asks.push(asked);
          log(`   asked: ${asked.slice(0, 160)}`);
          await shot(`task-${task.id}-ask-${asks.length}`);
          // Whatever field this card has (a free-text question, or "Reply directly"
          // under options), then its send key; Skip if there is no field at all.
          const answer = 'No preference: pick something sensible and go ahead.';
          const field = page
            .locator(
              '[data-testid="ask-slot"] textarea, [data-testid="ask-slot"] input[type="text"]',
            )
            .first();
          if ((await field.count().catch(() => 0)) > 0) {
            await field.fill(answer, { timeout: 4000 }).catch(() => {});
            await field.press('Enter').catch(() => {});
            await page
              .locator('[data-testid="ask-slot"] button')
              .filter({ hasText: /^(Submit|Send)$/ })
              .first()
              .click({ timeout: 3000 })
              .catch(() => {});
          } else {
            await page
              .locator('[data-testid="ask-slot"] button')
              .filter({ hasText: /^Skip$/ })
              .first()
              .click({ timeout: 3000 })
              .catch(() => {});
          }
        }
        await sleep(700);
      }
    })();
    /** The turn has replied and nothing streams or is in flight. */
    const turnDone = (k) => {
      const s = window.__pi_store().getState();
      const m = s.messages.slice(k);
      const replied = m.some(
        (x) =>
          x.kind === 'assistant' &&
          (x.errorMessage !== undefined || (x.blocks ?? []).some((b) => (b.text ?? '').length > 0)),
      );
      return (
        replied &&
        !s.messages.some((x) => x.isStreaming) &&
        s.promptInFlight !== true &&
        s.agent?.isStreaming !== true
      );
    };
    let handover = reconstructing ? { mode: 'reconstruct', studentCalls: 0, secs: 0 } : null;
    let endFrom = n;
    if (TEACH && task.target !== undefined) {
      const studentEnded = await page
        .waitForFunction(turnDone, n, { timeout: STUDENT_CAP_MS, polling: 1000 })
        .then(() => true)
        .catch(() => false);
      if (!studentEnded) {
        await page.click('[data-testid="composer-stop"]', { timeout: 5000 }).catch(() => {});
        await page
          .waitForFunction(
            () =>
              !window
                .__pi_store()
                .getState()
                .messages.some((x) => x.isStreaming),
            undefined,
            { timeout: 60_000, polling: 1000 },
          )
          .catch(() => {});
      }
      await sleep(5000);
      const studentCalls = await page.evaluate(
        (k) =>
          window
            .__pi_store()
            .getState()
            .messages.slice(k)
            .filter((x) => x.kind === 'assistant')
            .flatMap((x) => (x.blocks ?? []).filter((b) => b.type === 'toolCall')).length,
        n,
      );
      const target = readFileSync(path.join(TRAIN_DIR, 'docs', 'targets', task.target), 'utf8');
      const brief = readFileSync(
        path.join(TRAIN_DIR, process.env.BRIEF ?? 'brief-teach.md'),
        'utf8',
      ).trim();
      writeFileSync(
        BRIEF_FILE,
        `${brief}\n\n## The finished version (never mention it)\n\n${target.slice(0, 24_000)}`,
      );
      // The model menu's own switch (auto-router selectModel): server, pi and provider.
      await page.evaluate((id) => window.__select_model?.(id), TEACHER_MODEL);
      await page
        .waitForFunction(
          (id) => {
            const st = window.__llm_store().getState().status;
            return st.phase === 'ready' && String(st.model?.id ?? '') === id;
          },
          TEACHER_MODEL,
          { timeout: 180_000, polling: 1000 },
        )
        .catch(() => log('   the teacher model did not report ready; sending anyway'));
      await sleep(4000);
      handover = { studentEnded, studentCalls, secs: Math.round((Date.now() - t0) / 1000) };
      log(
        `   teach: student ${handover.secs}s, ${studentCalls} calls${studentEnded ? '' : ' (stopped)'}; the teacher takes over`,
      );
      /* From here the turn that counts is the teacher's: the student's stopped
         message carries "This operation was aborted", which reads as a reply, so
         waiting on everything since `n` scored the run while the teacher was
         still reading the conversation (2026-11-22, the motion run: 10 s). */
      endFrom = await page.evaluate(() => window.__pi_store().getState().messages.length);
      await page.click('[data-testid="composer-input"]');
      await page.keyboard.type(TEACH_TRIGGER);
      await page.keyboard.press('Enter');
      await sleep(3000);
    }
    const turnEndOnce = async (from, ms) => {
      const until = Date.now() + ms;
      for (;;) {
        const ok = await waitOnce(from, Math.max(1000, until - Date.now()));
        if (ok) return true;
        if (page.isClosed() && Date.now() < until && (await rebindPage())) continue;
        return false;
      }
    };
    const waitOnce = (from, ms) =>
      page
        .waitForFunction(
          (k) => {
            const s = window.__pi_store().getState();
            const m = s.messages.slice(k);
            /* An error ends a turn too: MEASURED 2026-10-22, a "Compute error"
             turn showed its problem card at once and this waited out the cap. */
            const replied = m.some(
              (x) =>
                x.kind === 'assistant' &&
                (x.errorMessage !== undefined ||
                  (x.blocks ?? []).some((b) => (b.text ?? '').length > 0)),
            );
            /* AND THE AGENT IS DONE, not between two steps. MEASURED 2026-11-25: Inkling
               writes a line of text beside its tool calls, so "a reply with text and
               nothing streaming" was true in the gap after a tool result, and the
               probe ended base's motion run at 955 s, mid-iteration, with the
               model about to fix what it had just seen. `agent.isStreaming` spans
               the whole turn. */
            return (
              replied &&
              !s.messages.some((x) => x.isStreaming) &&
              s.promptInFlight !== true &&
              s.agent?.isStreaming !== true
            );
          },
          from,
          { timeout: ms, polling: 1000 },
        )
        .then(() => true)
        .catch(() => false);
    /* …and it STAYS done for a few seconds: a turn-end nudge or a follow-up can
       start a new step right after an end, which is still the same task. */
    const turnEnd = async (from, ms) => {
      const until = Date.now() + ms;
      for (;;) {
        const left = until - Date.now();
        if (left <= 0) return false;
        if (!(await turnEndOnce(from, left))) return false;
        await sleep(5000);
        if (await turnEndOnce(from, 1500)) return true;
      }
    };
    let ended = await turnEnd(endFrom, sent ? capMs : 1000);
    /* The next stage when a stage's turn ends: its text into the brief, the neutral line
       to continue (both cut from the example by the builder). */
    if (staged !== null) {
      for (let k = 1; ended && !ONE_TURN && k < staged.files.length; k++) {
        const left = capMs - (Date.now() - t0);
        if (left < 180_000) break;
        writeFileSync(BRIEF_FILE, stagedBrief(task.reference, staged, k));
        await sleep(3000);
        const from = await page.evaluate(() => window.__pi_store().getState().messages.length);
        stageLog.push({
          stage: k + 1,
          fromMessage: from,
          at: Math.round((Date.now() - t0) / 1000),
        });
        log(`   reconstruct: stage ${k + 1} of ${staged.files.length} (${staged.files[k]})`);
        await page.click('[data-testid="composer-input"]');
        await page.keyboard.type(TEACH_TRIGGER);
        await page.keyboard.press('Enter');
        await sleep(3000);
        ended = await turnEnd(from, left);
      }
    }
    /*
     * A RECONSTRUCTION GOES ON UNTIL IT MATCHES. MEASURED (run 2): the teacher said
     * "Done" with its chart 73% of the way to the finished file — it stopped when it
     * looked right. The same neutral line a teach run uses sends it on (the builder cuts
     * the line and the premature "done" before it), up to RECON_NUDGES times while time
     * is left.
     */
    if (reconstructing) {
      const { convergence } = await import('../../../../tools/harness-train/reconstruct.mjs');
      const referenceDir = path.join(TRAIN_DIR, 'docs', 'targets', task.reference);
      for (let nudge = 0; ended && nudge < Number(process.env.RECON_NUDGES ?? 4); nudge++) {
        const ws = await page.evaluate(() => window.__pi_workspace?.() ?? null);
        const left = capMs - (Date.now() - t0);
        if (ws === null || left < 180_000) break;
        const c = convergence(ws, referenceDir);
        log(
          `   reconstruct: ${Math.round(c.match * 100)}% matched${c.exact ? ', byte-exact' : ''} after turn ${nudge + 1}`,
        );
        const enough = process.env.RECON_MATCH;
        if (c.exact || (enough !== undefined && c.match >= Number(enough))) break;
        if (ONE_TURN) break;
        await sleep(3000);
        const from = await page.evaluate(() => window.__pi_store().getState().messages.length);
        await page.click('[data-testid="composer-input"]');
        await page.keyboard.type(TEACH_TRIGGER);
        await page.keyboard.press('Enter');
        await sleep(3000);
        ended = await turnEnd(from, left);
      }
    }
    watching = false;
    await cardWatch;
    await stageWatch;
    /* The finished 3D cards once more in Grey: a texture's own detail must not
       read as speckle, and Grey is where a surface's shading is all there is. */
    if (process.env.STAGES === '1') {
      const models = page.locator('.pd-media-card:not(.pd-media-card--pending)[data-kind="model"]');
      const count = await models.count().catch(() => 0);
      for (let i = 0; i < count; i += 1) {
        const card = models.nth(i);
        await card
          .locator('[data-testid="model-shading-grey"]')
          .click({ timeout: 4000 })
          .catch(() => {});
        await sleep(1200);
        const buf = await card.screenshot({ timeout: 5000 }).catch(() => null);
        await card
          .locator('[data-testid="model-shading-color"]')
          .click({ timeout: 4000 })
          .catch(() => {});
        if (buf === null) continue;
        const file = `task-${task.id}-stage-final${i}-grey.png`;
        writeFileSync(path.join(SHOT_DIR, file), buf);
        const judged = judgeStage(buf, 'model');
        stages.push({
          secs: Math.round((Date.now() - t0) / 1000),
          id: `final${i}-grey`,
          where: 'card',
          kind: 'model',
          pending: false,
          done: true,
          src: 'grey',
          file,
          judged,
        });
        log(`   stage final${i} grey ${JSON.stringify(judged)}`);
      }
    }
    /* A TURN AT THE CAP IS STOPPED, as a person would stop it. Left running, it
       kept the model busy, and the next task's prompt sat in a new chat's
       composer unsent (2026-10-22: Qwen3.5 4B's SVG turn looped for 36 minutes,
       and its chart and deck tasks never reached the model). */
    if (!ended) {
      await page.click('[data-testid="composer-stop"]', { timeout: 5000 }).catch(() => {});
      await page
        .waitForFunction(
          () => {
            const s = window.__pi_store().getState();
            return !s.messages.some((x) => x.isStreaming) && s.promptInFlight !== true;
          },
          undefined,
          { timeout: 60_000, polling: 1000 },
        )
        .catch(() => log('the capped turn did not stop within 60 s'));
    }
    // Let a follow-up (present, a nudge) land.
    await sleep(6000);
    const secs = Math.round((Date.now() - t0) / 1000);
    const tail = await page.evaluate(
      ({ k, handedOver }) => {
        const s = window.__pi_store().getState();
        const m = s.messages.slice(k);
        const results = new Map();
        for (const x of m) if (x.kind === 'toolResult') results.set(x.toolCallId, x);
        const calls = [];
        for (const x of m) {
          if (x.kind !== 'assistant') continue;
          for (const b of x.blocks ?? []) {
            if (b.type !== 'toolCall') continue;
            const r = results.get(b.id);
            calls.push({
              name: b.name,
              command:
                typeof b.arguments?.command === 'string'
                  ? b.arguments.command
                  : JSON.stringify(b.arguments ?? {}),
              error: r?.isError === true,
              result: String(r?.text ?? '').slice(0, 300),
              // Media lands in ~/Bobble/generated, not the chat's folder: its
              // path is only in the result.
              paths: [...String(r?.text ?? '').matchAll(/\/[^\s'"`()]+\.[a-z0-9]{2,5}\b/gi)].map(
                (p) => p[0],
              ),
            });
          }
        }
        const text = m
          .filter((x) => x.kind === 'assistant')
          .flatMap((x) => (x.blocks ?? []).filter((b) => b.type === 'text').map((b) => b.text))
          .join('\n');
        // A takeover stops the student on purpose: that abort is not the run's error.
        const errors = m
          .filter(
            (x) =>
              x.kind === 'assistant' &&
              x.errorMessage &&
              !(handedOver && /operation was aborted/i.test(x.errorMessage)),
          )
          .map((x) => x.errorMessage);
        return {
          calls,
          text,
          errors,
          // A generated picture or animation stays in its pending card's frame
          // once done (PendingMediaCard data-done).
          presented: document.querySelectorAll(
            '[data-testid="presented"], [data-testid="pending-media-card"][data-done="true"]',
          ).length,
          // The canvas's own failure text (file-tabs.ts): a tab opened for a
          // path that could not be read.
          canvasError: document.body.innerText.includes('Could not read this file')
            ? 'a canvas tab says "Could not read this file"'
            : null,
          workspace: window.__pi_workspace?.() ?? null,
        };
      },
      { k: n, handedOver: handover !== null },
    );
    const files = tail.workspace ? filesUnder(tail.workspace) : [];
    for (const p of new Set(tail.calls.flatMap((c) => c.paths))) {
      if (tail.workspace !== null && p.startsWith(tail.workspace)) continue;
      if (!existsSync(p) || !statSync(p).isFile()) continue;
      const st = statSync(p);
      files.push({ rel: p, bytes: st.size, mtime: st.mtimeMs, abs: p });
    }
    // Keep what it made: the probe's HOME is deleted when the app closes.
    const keep = path.join(SHOT_DIR, `task-${task.id}-files`);
    /* A reconstruction is judged on the whole tree against its reference
       (tools/harness-train/reconstruct.mjs): keep every file where it was, but not the
       vendored libraries, renders' frames or anything large. */
    if (task.reference !== undefined && tail.workspace !== null) {
      for (const f of files) {
        if (
          f.abs !== undefined ||
          /(?:^|\/)(?:assets\/vendor|node_modules|snapshots|\.hyperframes)\//.test(f.rel)
        )
          continue;
        if (f.bytes > 20_000_000) continue;
        const to = path.join(keep, 'tree', f.rel);
        mkdirSync(path.dirname(to), { recursive: true });
        copyFileSync(path.join(tail.workspace, f.rel), to);
      }
    }
    for (const f of files.filter((f) => (task.files ?? []).some((re) => re.test(f.rel)))) {
      mkdirSync(keep, { recursive: true });
      copyFileSync(
        f.abs ?? path.join(tail.workspace ?? '', f.rel),
        path.join(keep, path.basename(f.rel)),
      );
    }
    const cmdText = tail.calls.map((c) => c.command).join('\n');
    const verdicts = [];
    const ok = (name, pass, note = '') => verdicts.push({ name, pass, note });
    ok('turn ended', ended, ended ? `${secs}s` : `cap ${capMs / 1000}s`);
    if (task.files) {
      const hit = task.files.map((re) => files.find((f) => re.test(f.rel)));
      ok(
        'file of the right kind',
        hit.every(Boolean),
        hit.map((f, i) => (f ? `${f.rel} (${f.bytes} B)` : `none for ${task.files[i]}`)).join('; '),
      );
    }
    if (task.tools) {
      for (const re of task.tools) ok(`used ${re}`, re.test(cmdText), '');
    }
    if (task.forbid) {
      for (const re of task.forbid) ok(`did not hand-roll ${re}`, !re.test(cmdText), '');
    }
    // A task that wants a card, wants none, or does not care (`cards` absent).
    if (task.cards !== undefined) {
      ok(
        task.cards > 0 ? 'asked first' : 'not asked',
        task.cards > 0 ? cards.length >= task.cards : cards.length === 0,
        cards.map((c) => c.slice(0, 160)).join(' | '),
      );
    }
    if (task.present) ok('presented', tail.presented > 0, `${tail.presented} card(s)`);
    if (task.reply) {
      for (const re of task.reply) {
        // A question asked on a card is a question asked (`coordinate ask`).
        const viaCard = re.source === '\\?' && asks.length > 0;
        ok(`reply has ${re}`, re.test(tail.text) || viaCard, viaCard ? 'asked on a card' : '');
      }
    }
    if (task.replyOrFile) {
      const written = files
        .filter((f) => /\.(md|txt|html)$/i.test(f.rel))
        .map((f) => {
          try {
            return readFileSync(path.join(tail.workspace ?? '', f.rel), 'utf8');
          } catch {
            return '';
          }
        })
        .join('\n');
      for (const re of task.replyOrFile) {
        ok(`reply or a written file has ${re}`, re.test(tail.text) || re.test(written), '');
      }
    }
    const toolErrors = tail.calls.filter((c) => c.error);
    ok(
      'no tool errors',
      toolErrors.length === 0,
      toolErrors.map((c) => `${c.command.slice(0, 60)} → ${c.result.slice(0, 120)}`).join(' | '),
    );
    ok('no turn errors', tail.errors.length === 0, tail.errors.join(' | '));
    if (process.env.STAGES === '1') {
      writeFileSync(
        path.join(SHOT_DIR, `task-${task.id}-stages.json`),
        `${JSON.stringify({ stages, calls: tail.calls.map((c) => ({ name: c.name, command: c.command, error: c.error, result: c.result })) }, null, 2)}\n`,
      );
      const judged = stages.filter((x) => x.judged !== null);
      const blank = judged.filter((x) => x.kind !== 'audio' && x.judged.blank && !x.pending);
      ok('stages: none blank', blank.length === 0, blank.map((x) => x.file).join(', '));
      const speckled = judged.filter((x) => x.judged.speckled === true);
      ok(
        'stages: no speckled 3D',
        speckled.length === 0,
        speckled
          .map((x) => `${x.file} (${x.judged.file.against}% of the surface against its winding)`)
          .join(', '),
      );
      const torn = judged.filter((x) => x.judged.torn === true);
      ok(
        'stages: no torn 3D',
        torn.length === 0,
        torn
          .map(
            (x) =>
              `${x.file} (${x.judged.file.seeThrough}% of TRELLIS's surface seen through, ${x.judged.file.open}% open edges)`,
          )
          .join(', '),
      );
      const unjudged = judged.filter(
        (x) => x.kind === 'model' && x.judged.file !== undefined && x.judged.torn === null,
      );
      if (unjudged.length > 0)
        log(
          `   stages: ${unjudged.length} 3D stage(s) not judged for tearing (no geometry.glb found): ${unjudged.map((x) => x.file).join(', ')}`,
        );
      const unread = judged.filter(
        (x) =>
          x.kind === 'model' && x.src !== '' && x.src !== 'grey' && x.judged.file === undefined,
      );
      if (unread.length > 0)
        log(
          `   stages: ${unread.length} 3D stage file(s) not read: ${unread.map((x) => x.src).join(', ')}`,
        );
      const last = new Map();
      for (const x of stages) if (x.where === 'card') last.set(x.id, x);
      const stuck = [...last.values()].filter((x) => x.pending && x.done !== true);
      ok(
        'stages: every card finished',
        stuck.length === 0,
        stuck.map((x) => `${x.id} ${x.kind}`).join(', '),
      );
      ok('stages: something shown', stages.length > 0, `${stages.length} stage picture(s)`);
    }
    ok('canvas ok', tail.canvasError === null, tail.canvasError ?? '');
    const passed = verdicts.filter((v) => v.pass).length;
    rows.push({
      task: task.id,
      secs,
      calls: tail.calls.length,
      passed,
      total: verdicts.length,
      cards,
      verdicts,
      files: files.slice(0, 8),
      text: tail.text.slice(0, 500),
    });
    log(
      `   ${passed}/${verdicts.length} in ${secs}s, ${tail.calls.length} calls, ${cards.length} cards${tail.workspace ? ` → ${tail.workspace}` : ''}`,
    );
    for (const v of verdicts) if (!v.pass) log(`   FAIL ${v.name} ${v.note}`);
    for (const c of tail.calls)
      log(
        `      ${c.error ? 'ERR ' : '    '}${c.name} ${c.command.slice(0, 120).replace(/\n/g, ' ')}`,
      );
    await shot(`task-${task.id}`);
    writeFileSync(
      path.join(SHOT_DIR, `task-${task.id}.json`),
      JSON.stringify({ ...rows.at(-1), calls: tail.calls, text: tail.text }, null, 2),
    );
    if (handover !== null) {
      /* THE RUN, AS THE DATASET BUILDER READS IT (build_dataset.mjs): the record, this
         task's request bodies, the files it made and pi's own session. */
      const runDir = path.join(SHOT_DIR, 'runs', task.id);
      mkdirSync(runDir, { recursive: true });
      const t1 = Date.now();
      const diag = process.env.PI_DIAG_PROMPTS;
      if (diag !== undefined && existsSync(`${diag}.bodies.jsonl`)) {
        const mine = readFileSync(`${diag}.bodies.jsonl`, 'utf8')
          .split('\n')
          .filter((l) => {
            if (l.trim() === '') return false;
            const at = JSON.parse(l).at ?? 0;
            return at >= t0 - 5000 && at <= t1;
          });
        writeFileSync(path.join(runDir, 'bodies.jsonl'), `${mine.join('\n')}\n`);
      }
      const keep = path.join(SHOT_DIR, `task-${task.id}-files`);
      if (existsSync(keep)) cpSync(keep, path.join(runDir, 'files'), { recursive: true });
      const sessions = path.join(home, '.pi', 'agent', 'sessions');
      const latest = existsSync(sessions)
        ? readdirSync(sessions, { recursive: true })
            .filter((f) => String(f).endsWith('.jsonl'))
            .map((f) => path.join(sessions, String(f)))
            .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
        : undefined;
      if (latest !== undefined) copyFileSync(latest, path.join(runDir, 'session.jsonl'));
      writeFileSync(
        path.join(runDir, 'record.json'),
        JSON.stringify(
          {
            task: task.id,
            target: task.target,
            ...(task.reference !== undefined
              ? {
                  reference: task.reference,
                  mode: staged !== null ? 'reconstruct-staged' : 'reconstruct',
                  ...(staged !== null ? { stages: stageLog } : {}),
                }
              : {}),
            teacher: TEACHER_MODEL,
            student: MODEL,
            handover,
            secs,
            calls: tail.calls.map((c) => ({ name: c.name, command: c.command, error: c.error })),
            // The task's own checks decide (its file, its reply, presented): a teach run's
            // stopped student turn and its mid-iteration tool errors are the method, not a fail.
            verdict: (() => {
              const own = verdicts.filter((v) => /^(file|reply|presented)/.test(v.name));
              return {
                pass: own.length > 0 && own.every((v) => v.pass),
                passed,
                total: verdicts.length,
              };
            })(),
          },
          null,
          2,
        ),
      );
      // Back to the student, with no brief, for the next task.
      writeFileSync(BRIEF_FILE, '');
      await page.evaluate((id) => window.__select_model?.(id), MODEL);
      await page
        .waitForFunction(
          (id) => {
            const st = window.__llm_store().getState().status;
            return st.phase === 'ready' && String(st.model?.id ?? '') === id;
          },
          MODEL,
          { timeout: 300_000, polling: 1000 },
        )
        .catch(() => log('   the student model did not come back ready'));
      await sleep(4000);
    }
  }
} finally {
  const md = [
    `# Deep tasks — ${MODEL} on ${ENGINE}`,
    '',
    '| task | time | calls | verdicts | failed |',
    '|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| ${r.task} | ${r.secs}s | ${r.calls} | ${r.passed}/${r.total} | ${
          r.verdicts
            .filter((v) => !v.pass)
            .map((v) => `${v.name}${v.note ? ` (${v.note.slice(0, 80)})` : ''}`)
            .join('; ') || '—'
        } |`,
    ),
  ].join('\n');
  writeFileSync(path.join(SHOT_DIR, 'results.md'), `${md}\n`);
  log(`\n${md}`);
  for (const r of rows)
    for (const v of r.verdicts) if (!v.pass) check(false, `${r.task}: ${v.name} ${v.note}`);
  await finish();
}
