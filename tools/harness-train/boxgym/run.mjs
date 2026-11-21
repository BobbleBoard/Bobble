/**
 * THE BOX GYM: the real harness, headless, on the Linux training box.
 *
 * The Mac gym (../gym.mjs) runs the whole Electron app hidden, five at once, and
 * it costs the Mac its CPU, memory and battery. The user (2026-11-17): "you can't
 * use this machine right now for running anything heavy but you may use the linux
 * box". pi itself is plain Node, and every CLI command runs inside pi through the
 * tool bus, so this runs pi in RPC mode with the app's own extensions (the list
 * in apps/desktop/electron/pi/extension-dirs.ts), one throwaway home and one
 * workspace per task, against the box's llama-server — the same prompt, the same
 * tools, the same guards, without the window. What needs the app window (the
 * canvas, the built-in browser, generation) answers as it does when the bridge is
 * missing; `present` is recorded from the call, which is what the checks read.
 *
 *   node tools/harness-train/boxgym/run.mjs   (env: TASKS, OUT, K, PARALLEL,
 *        BASE_URL, PROMPT=compact, MODE=base|teacher|teach, TURN_CAP_S, ONLY, SPLIT)
 *
 * MODE=teach — a student draft, then a teacher that sees the target takes over
 * (MAX-EFFORT.md, "From prompt + output datasets to trajectories"). The student
 * (MODEL at BASE_URL) works the request until its turn ends or STUDENT_CAP_S;
 * then the run's brief becomes brief-teach.md plus the task's `target` (a file
 * under docs/targets/), pi switches to the teacher (TEACHER_MODEL at TEACHER_URL,
 * key in TEACHER_KEY_FILE) and one fixed line continues the turn. The builder
 * (build_dataset.mjs) drops that line, the student's premature "done" before it
 * and the brief, so the sample reads as one turn: a real draft, then real fixes.
 *
 * Per run it keeps what the Mac gym keeps: record.json (reply, calls, verdict),
 * session.jsonl, bodies.jsonl (every request, for the dataset builder) and the
 * workspace's files.
 */
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesUnder, verifyRun } from '../verify.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const TASKS = process.env.TASKS ?? path.join(HERE, '..', 'tasks', 'pilot.jsonl');
const OUT = path.resolve(process.env.OUT ?? path.join(REPO, '..', 'runs', `box-${Date.now()}`));
const K = Number(process.env.K ?? 1);
const PARALLEL = Number(process.env.PARALLEL ?? 6);
const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:8080/v1';
const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const CTX = Number(process.env.CTX ?? 32_768);
const CAP_MS = Number(process.env.TURN_CAP_S ?? 300) * 1000;
const MODE = process.env.MODE ?? 'base';
const TEACHER_URL = process.env.TEACHER_URL ?? '';
const TEACHER_MODEL = process.env.TEACHER_MODEL ?? 'teacher';
const TEACHER_KEY = process.env.TEACHER_KEY_FILE
  ? readFileSync(process.env.TEACHER_KEY_FILE, 'utf8').trim()
  : 'none';
const TEACHER_CTX = Number(process.env.TEACHER_CTX ?? 65_536);
const STUDENT_CAP_MS = Number(process.env.STUDENT_CAP_S ?? 600) * 1000;
/** The one line that hands the turn to the teacher; build_dataset.mjs drops it. */
export const TEACH_TRIGGER = 'Keep going until it is really right.';
const TARGETS_DIR = path.join(HERE, '..', 'docs', 'targets');
const SCRATCH = process.env.SCRATCH ?? '/tmp/bobble-gym';
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
const SPLIT = process.env.SPLIT ?? null;
const PI_CLI = path.join(
  REPO,
  'apps/desktop/node_modules/@mariozechner/pi-coding-agent/dist/cli.js',
);
const EXTENSIONS = (
  process.env.EXTENSIONS ??
  'provider-llamacpp,harness,web-tools,browser-use,mac-connectors,google-workspace,mcp-lite,gen-tools'
)
  .split(',')
  .map((d) => path.join(REPO, 'packages', d, 'src', 'index.ts'))
  .filter((p) => existsSync(p));
const BRIEF =
  MODE === 'teacher'
    ? readFileSync(path.join(HERE, '..', process.env.BRIEF ?? 'brief.md'), 'utf8').trim()
    : MODE === 'teach'
      ? readFileSync(path.join(HERE, '..', process.env.BRIEF ?? 'brief-teach.md'), 'utf8').trim()
      : '';
const FILES_DIR = path.join(SCRATCH, 'files');
const PAGES_DIR = path.join(HERE, '..', 'docs', 'pages');

mkdirSync(path.join(OUT, 'runs'), { recursive: true });
const SAMPLING_FILE = path.join(OUT, 'sampling.json');
writeFileSync(
  SAMPLING_FILE,
  `${JSON.stringify({ temperature: 0.8, topP: 0.9, topK: 50, minP: 0, repetitionPenalty: 1, presencePenalty: 0 })}\n`,
);
/*
 * THE GYM'S OWN LAST LOOK. A design task passes only if the finished file has no
 * problems a person would see — measured here, by the same `look` the model has,
 * on the file it presented (or the newest page/drawing it wrote).
 */
let lookProc = null;
const lookQueue = [];
function finalLook(file, shot) {
  if (LOOK_PW === null) return Promise.resolve(null);
  if (lookProc === null) {
    const jiti = path.join(REPO, 'node_modules', '.pnpm', 'node_modules', '.bin', 'jiti');
    lookProc = spawn(jiti, [path.join(HERE, '..', 'synth', 'look-batch.ts')], {
      cwd: REPO,
      env: { ...process.env, BOBBLE_LOOK_PLAYWRIGHT: LOOK_PW },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let buf = '';
    lookProc.stdout.on('data', (c) => {
      buf += c.toString();
      let i = buf.indexOf('\n');
      while (i >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        i = buf.indexOf('\n');
        lookQueue.shift()?.(line);
      }
    });
  }
  return new Promise((resolve) => {
    lookQueue.push((line) => {
      try {
        const r = JSON.parse(line);
        if (r.error) return resolve(null);
        const m = /Problems \((\d+)\)/.exec(r.text);
        resolve({ problems: m ? Number(m[1]) : 0, text: r.text });
      } catch {
        resolve(null);
      }
    });
    lookProc.stdin.write(
      `${JSON.stringify({ path: file, name: path.basename(file), ...(shot ? { shot } : {}) })}\n`,
    );
  });
}

const LOOK_PW = (() => {
  const base = path.join(REPO, 'node_modules', '.pnpm');
  if (!existsSync(base)) return null;
  const pick = readdirSync(base)
    .filter((d) => d.startsWith('playwright-core@'))
    .sort()
    .at(-1);
  return pick === undefined ? null : path.join(base, pick, 'node_modules', 'playwright-core');
})();
const log = (...a) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${a.join(' ')}`;
  console.log(line);
  appendFileSync(path.join(OUT, 'gym.log'), `${line}\n`);
};

// The documents the tasks name live at a neutral path (no user path in the data).
if (existsSync(path.join(HERE, '..', 'docs', 'files'))) {
  mkdirSync(FILES_DIR, { recursive: true });
  cpSync(path.join(HERE, '..', 'docs', 'files'), FILES_DIR, { recursive: true });
}

const tasks = readFileSync(TASKS, 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l))
  .filter((t) => SPLIT === null || t.split === SPLIT)
  .filter((t) => ONLY === null || ONLY.has(t.id) || ONLY.has(t.family));
const jobs = tasks.flatMap((task) => Array.from({ length: K }, (_, k) => ({ task, k })));
log(
  `${jobs.length} runs (${tasks.length} tasks × K=${K}), ${PARALLEL} at once, ${MODE}, prompt ${process.env.PROMPT ?? 'full'}, ${BASE_URL}`,
);

function writeHome(home) {
  mkdirSync(path.join(home, '.pi', 'agent', 'sessions'), { recursive: true });
  mkdirSync(path.join(home, '.bobble'), { recursive: true });
  writeFileSync(
    path.join(home, '.pi', 'agent', 'models.json'),
    `${JSON.stringify(
      {
        providers: {
          llamacpp: {
            baseUrl: BASE_URL,
            api: 'llamacpp-stream',
            apiKey: 'none',
            compat: {
              supportsDeveloperRole: false,
              supportsReasoningEffort: false,
              supportsUsageInStreaming: false,
            },
            models: [
              {
                id: MODEL,
                name: 'Spark-X2.6 4B',
                input: ['text'],
                contextWindow: CTX,
                maxTokens: CTX - 4096,
              },
            ],
          },
          // The teacher goes through the same provider, so its requests are logged
          // with the student's (bodies.jsonl) and the builder sees one conversation.
          ...(MODE === 'teach'
            ? {
                teacher: {
                  baseUrl: TEACHER_URL,
                  api: 'llamacpp-stream',
                  apiKey: TEACHER_KEY,
                  compat: {
                    supportsDeveloperRole: false,
                    supportsReasoningEffort: false,
                    supportsUsageInStreaming: false,
                  },
                  models: [
                    {
                      id: TEACHER_MODEL,
                      name: 'Teacher',
                      input: ['text'],
                      contextWindow: TEACHER_CTX,
                      maxTokens: 16_384,
                    },
                  ],
                },
              }
            : {}),
        },
      },
      null,
      2,
    )}\n`,
  );
}

/**
 * The chat's folder name, as the app makes it from the first message
 * (`put-together-a-short-report-as`): the data must look like the Mac's, where the
 * chat lives in ~/Bobble/<this>.
 */
export function chatSlug(prompt) {
  const s = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length <= 30) return s;
  const cut = s.slice(0, 30);
  return cut.includes('-') ? cut.slice(0, cut.lastIndexOf('-')) : cut;
}

/** One task, one pi. Resolves with the run's record. */
async function runOne({ task, k }, slot) {
  const id = `${task.id}-k${k}`;
  const runDir = path.join(OUT, 'runs', id);
  // A home per run, the chat's folder inside it where the app puts it: ~/Bobble/<chat>.
  const home = path.join(SCRATCH, 'w', `${slot}-${id}`);
  const work = path.join(home, 'Bobble', chatSlug(task.prompt));
  rmSync(home, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  mkdirSync(runDir, { recursive: true });
  writeHome(home);
  const briefFile = path.join(home, 'brief.md');
  // A teach run starts with no brief: the student's draft is its own.
  writeFileSync(briefFile, MODE === 'teacher' ? `${BRIEF}\n\n${task.hint ?? ''}`.trim() : '');
  const promptsLog = path.join(runDir, 'prompts.log');
  const sessionFile = path.join(runDir, 'session.jsonl');
  const prompt = task.prompt
    .replaceAll('{FILES}', FILES_DIR)
    .replaceAll('{PAGES}', `file://${PAGES_DIR}`);

  const args = [PI_CLI, '--mode', 'rpc', '--session', sessionFile, '--no-extensions'];
  for (const e of EXTENSIONS) args.push('-e', e);
  args.push('--provider', 'llamacpp', '--model', MODEL);
  const child = spawn(process.execPath, args, {
    cwd: work,
    env: {
      ...process.env,
      HOME: home,
      FORCE_COLOR: '0',
      NO_COLOR: '1',
      PI_DIAG_PROMPTS: promptsLog,
      PI_DIAG_PROMPTS_FULL: '1',
      BOBBLE_TRAIN_BRIEF_FILE: briefFile,
      BOBBLE_UTILITY_BASE_URL: BASE_URL,
      BOBBLE_UTILITY_MODEL: MODEL,
      // What the app's pi-main gives every chat (apps/desktop/electron/pi/pi-main.ts).
      BOBBLE_TOOL_CLI: process.env.BOBBLE_TOOL_CLI ?? '1',
      BOBBLE_FS_FENCE: '1',
      BOBBLE_WORKSPACE_ROOT: work,
      BOBBLE_GEN_MEDIA: '0',
      // Spark-X2.6 has no vision; the app says so the same way.
      BOBBLE_VISION: '0',
      // The app's own sampling (provider-llamacpp/advanced-hook.ts: its defaults).
      PI_ADV_SAMPLING_FILE: SAMPLING_FILE,
      // No window: `present` is recorded and answered in the app's words.
      BOBBLE_PRESENT_RECORD: path.join(runDir, 'presented.jsonl'),
      // `look` renders with Chromium through Playwright here.
      ...(LOOK_PW !== null ? { BOBBLE_LOOK_PLAYWRIGHT: LOOK_PW } : {}),
      ...(process.env.PROMPT === 'compact' ? { BOBBLE_PROMPT: 'compact' } : {}),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const stderr = [];
  child.stderr.on('data', (c) => stderr.push(c));
  const calls = [];
  const texts = [];
  const errors = [];
  let ended = false;
  let buf = '';
  let lastEndAt = 0;
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString();
    let i = buf.indexOf('\n');
    while (i >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      i = buf.indexOf('\n');
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.type === 'message_end' && ev.message?.role === 'assistant') {
        for (const b of ev.message.content ?? []) {
          if (b.type === 'text' && b.text) texts.push(b.text);
          if (b.type === 'toolCall') {
            calls.push({
              name: b.name,
              command:
                typeof b.arguments?.command === 'string'
                  ? b.arguments.command
                  : JSON.stringify(b.arguments ?? {}),
            });
          }
        }
        if (ev.message.errorMessage) errors.push(ev.message.errorMessage);
      }
      if (ev.type === 'agent_end') lastEndAt = Date.now();
    }
  });
  const t0 = Date.now();
  child.stdin.write(`${JSON.stringify({ type: 'prompt', message: prompt })}\n`);
  /** Wait until the agent has ended and stayed ended, or the cap; true when it ended. */
  const settle = async (capMs) => {
    const start = Date.now();
    while (Date.now() - start < capMs) {
      await new Promise((r) => setTimeout(r, 1000));
      if (lastEndAt > start && Date.now() - lastEndAt > 4000) return true;
      if (child.exitCode !== null) return false;
    }
    return false;
  };
  let handover = null;
  if (MODE === 'teach') {
    // The student's own draft, until its turn ends (or it runs out of time).
    const studentEnded = await settle(STUDENT_CAP_MS);
    if (!studentEnded) {
      child.stdin.write(`${JSON.stringify({ type: 'abort' })}\n`);
      await new Promise((r) => setTimeout(r, 2000));
    }
    const target = readFileSync(path.join(TARGETS_DIR, task.target), 'utf8');
    writeFileSync(
      briefFile,
      `${BRIEF}\n\n## The finished version (never mention it)\n\n${target.slice(0, 24_000)}`,
    );
    child.stdin.write(
      `${JSON.stringify({ type: 'set_model', provider: 'teacher', modelId: TEACHER_MODEL })}\n`,
    );
    await new Promise((r) => setTimeout(r, 1500));
    handover = { atCall: calls.length, studentEnded, secs: Math.round((Date.now() - t0) / 1000) };
    log(`teach ${id}: student ${handover.secs}s, ${calls.length} calls; the teacher takes over`);
    child.stdin.write(`${JSON.stringify({ type: 'prompt', message: TEACH_TRIGGER })}\n`);
  }
  // Done once the agent has ended and stayed ended (a harness nudge can start another run).
  ended = await settle(Math.max(0, CAP_MS - (Date.now() - t0)));
  const secs = Math.round((Date.now() - t0) / 1000);
  if (!ended) {
    child.stdin.write(`${JSON.stringify({ type: 'abort' })}\n`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  const text = texts.join('\n');
  // The file it showed the user, else the newest page or drawing it made.
  let shownFile = null;
  const presented = path.join(runDir, 'presented.jsonl');
  if (existsSync(presented)) {
    const last = readFileSync(presented, 'utf8').trim().split('\n').at(-1);
    try {
      shownFile = JSON.parse(last).path;
    } catch {
      /* none */
    }
  }
  if (shownFile === null || !/\.(html?|svg)$/i.test(shownFile)) {
    const made = filesUnder(work)
      .filter((f) => /\.(html?|svg)$/i.test(f.rel))
      .sort((a, b) => statSync(b.abs).mtimeMs - statSync(a.abs).mtimeMs);
    shownFile = made[0]?.abs ?? null;
  }
  const last =
    shownFile !== null && existsSync(shownFile)
      ? await finalLook(
          shownFile,
          process.env.SHOTS === '1' ? path.join(runDir, 'final.png') : undefined,
        )
      : null;
  const verdict = verifyRun(task.verify, { text, calls, workspace: work, finalLook: last });
  if (existsSync(`${promptsLog}.bodies.jsonl`)) {
    cpSync(`${promptsLog}.bodies.jsonl`, path.join(runDir, 'bodies.jsonl'));
  }
  for (const f of filesUnder(work)) {
    if (f.bytes > 20 << 20) continue;
    const dst = path.join(runDir, 'files', f.rel);
    mkdirSync(path.dirname(dst), { recursive: true });
    cpSync(f.abs, dst);
  }
  if (stderr.length > 0) writeFileSync(path.join(runDir, 'pi.stderr'), Buffer.concat(stderr));
  const record = {
    id,
    task: task.id,
    family: task.family,
    k,
    mode: MODE,
    prompt,
    ...(handover !== null ? { handover, target: task.target } : {}),
    ended,
    secs,
    calls,
    text,
    errors,
    workspace: work,
    finalLook: last,
    verdict,
  };
  writeFileSync(path.join(runDir, 'record.json'), JSON.stringify(record, null, 2));
  rmSync(home, { recursive: true, force: true });
  log(
    `${verdict.pass ? 'PASS' : 'FAIL'} ${id} ${secs}s ${calls.length} calls${verdict.pass ? '' : ` — ${verdict.reasons.join('; ').slice(0, 160)}`}`,
  );
  return record;
}

const queue = [...jobs];
const results = [];
await Promise.all(
  Array.from({ length: PARALLEL }, async (_, slot) => {
    for (;;) {
      const job = queue.shift();
      if (job === undefined) return;
      try {
        results.push(await runOne(job, slot));
      } catch (e) {
        log(`LOST ${job.task.id}-k${job.k}: ${e?.message ?? e}`);
      }
    }
  }),
);
const pass = results.filter((r) => r.verdict.pass).length;
log(`done: ${pass}/${results.length} pass`);
writeFileSync(
  path.join(OUT, 'summary.json'),
  JSON.stringify(
    {
      runs: results.length,
      pass,
      meanSecs: Math.round(results.reduce((a, r) => a + r.secs, 0) / Math.max(1, results.length)),
      meanCalls: +(
        results.reduce((a, r) => a + r.calls.length, 0) / Math.max(1, results.length)
      ).toFixed(2),
    },
    null,
    2,
  ),
);
lookProc?.stdin.end();
// Keep the scratch tidy between runs; the workspaces were copied out.
for (const d of readdirSync(SCRATCH)) {
  if (d.startsWith('home-')) rmSync(path.join(SCRATCH, d), { recursive: true, force: true });
}
void statSync;
