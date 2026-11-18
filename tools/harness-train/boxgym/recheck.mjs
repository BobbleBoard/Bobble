/**
 * RE-CHECK A RUN SET WITH WHAT THE MODEL NEVER SAW.
 *
 * The user (2026-11-17): trajectory data "has to be done with extreme care". A run
 * the gym marked as passing passed `see`'s own measurement — the one thing the
 * model was working against — so before any run is kept it is checked again,
 * independently:
 *   - the gym's own test-drive of a tool (known input, expected output: the
 *     task's verify.drive), read only from the text the input CHANGED;
 *   - nothing gutted: the finished file is not much smaller than the largest
 *     version the model wrote (content removed to clear the problem list);
 *   - a fresh `see` of the finished file, and a screenshot of it for a person's
 *     review (final.png beside the record).
 *
 *   RUNS=<run set dir> TASKS=<bank> node tools/harness-train/boxgym/recheck.mjs
 * Writes recheck.json beside each record and recheck-summary.json in the set.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesUnder, verifyRun } from '../verify.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const ROOT = process.env.RUNS;
const TASKS = process.env.TASKS ?? path.join(HERE, '..', 'tasks', 'design.jsonl');
if (ROOT === undefined) {
  console.error('set RUNS');
  process.exit(2);
}
const tasks = new Map(
  readFileSync(TASKS, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l))
    .map((t) => [t.id, t]),
);
const pnpm = path.join(REPO, 'node_modules', '.pnpm');
const pw = readdirSync(pnpm)
  .filter((d) => d.startsWith('playwright-core@'))
  .sort()
  .at(-1);
const look = spawn(
  path.join(pnpm, 'node_modules', '.bin', 'jiti'),
  [path.join(HERE, '..', 'synth', 'look-batch.ts')],
  {
    cwd: REPO,
    env: {
      ...process.env,
      BOBBLE_LOOK_PLAYWRIGHT: path.join(pnpm, pw, 'node_modules', 'playwright-core'),
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  },
);
let buf = '';
const waiting = [];
look.stdout.on('data', (c) => {
  buf += c.toString();
  let i = buf.indexOf('\n');
  while (i >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    i = buf.indexOf('\n');
    waiting.shift()?.(line);
  }
});
const ask = (req) =>
  new Promise((resolve) => {
    waiting.push((line) => {
      try {
        resolve(JSON.parse(line));
      } catch {
        resolve({ error: 'bad answer' });
      }
    });
    look.stdin.write(`${JSON.stringify(req)}\n`);
  });

const LEAK =
  /\b(?:the|my|these|your)\s+(?:instructions?|brief|guidelines?)\b|\binstructions?\s+(?:say|says|said|mention|mentions|tell|tells|ask|asks|require|requires|want|wants)\b|\bas instructed\b|\bper (?:the )?instructions\b/i;
/** The first place the model's own words mention its brief, or null. */
function briefLeak(sessionFile) {
  if (!existsSync(sessionFile)) return null;
  for (const line of readFileSync(sessionFile, 'utf8').split('\n')) {
    let m;
    try {
      m = JSON.parse(line).message;
    } catch {
      continue;
    }
    if (m?.role !== 'assistant') continue;
    for (const b of m.content ?? []) {
      const words = b.type === 'thinking' ? b.thinking : b.type === 'text' ? b.text : '';
      const hit = LEAK.exec(words ?? '');
      if (hit) return words.slice(Math.max(0, hit.index - 30), hit.index + 50).replace(/\s+/g, ' ');
    }
  }
  return null;
}

const summary = { runs: 0, gymPass: 0, recheckPass: 0, reasons: {} };
const dir = path.join(ROOT, 'runs');
for (const id of readdirSync(dir).sort()) {
  const runDir = path.join(dir, id);
  const recFile = path.join(runDir, 'record.json');
  if (!existsSync(recFile)) continue;
  const rec = JSON.parse(readFileSync(recFile, 'utf8'));
  const task = tasks.get(rec.task);
  if (task === undefined) continue;
  summary.runs++;
  if (rec.verdict?.pass) summary.gymPass++;
  // The file it showed, else the newest page or drawing it made — in the saved copy.
  const files = path.join(runDir, 'files');
  let shown = null;
  const presented = path.join(runDir, 'presented.jsonl');
  if (existsSync(presented)) {
    try {
      const p = JSON.parse(readFileSync(presented, 'utf8').trim().split('\n').at(-1)).path;
      const rel = path.relative(rec.workspace, p);
      if (!rel.startsWith('..') && existsSync(path.join(files, rel))) shown = path.join(files, rel);
    } catch {
      /* none */
    }
  }
  if (shown === null) {
    const made = filesUnder(files)
      .filter((f) => /\.(html?|svg)$/i.test(f.rel))
      .sort((a, b) => statSync(b.abs).mtimeMs - statSync(a.abs).mtimeMs);
    shown = made[0]?.abs ?? null;
  }
  const check = { shown: shown === null ? null : path.relative(runDir, shown) };
  let finalLook = null;
  let drive;
  let gutted = false;
  if (shown !== null) {
    const r = await ask({
      path: shown,
      name: path.basename(shown),
      shot: path.join(runDir, 'final.png'),
    });
    if (r.text) {
      const m = /Problems \((\d+)\)/.exec(r.text);
      finalLook = { problems: m ? Number(m[1]) : 0, text: r.text };
    } else if (r.error) {
      /* A LOOK THAT FAILED IS A TOOLING FAULT, NOT THE RUN'S. MEASURED 2026-11-17:
         a recheck launched without the gym's PLAYWRIGHT_BROWSERS_PATH found no
         browser, and every one of 208 runs read "no finished page or drawing to
         look at", exactly like a model that made nothing. Say it, and stop after
         three in a row rather than dropping the whole set. */
      check.lookError = String(r.error).slice(0, 300);
      summary.lookErrors = (summary.lookErrors ?? 0) + 1;
      if (
        summary.lookErrors >= 3 &&
        summary.recheckPass === 0 &&
        summary.runs <= summary.lookErrors + 2
      ) {
        console.error(`the look itself is failing: ${check.lookError}`);
        process.exit(2);
      }
    }
    const d = task.verify?.drive;
    if (d !== undefined) {
      const dr = await ask({
        path: shown,
        name: path.basename(shown),
        fill: d.fill,
        ...(d.click ? { click: d.click } : {}),
      });
      drive = (dr.text ?? '').split('\n').find((l) => l.startsWith('Now reads')) ?? '';
      check.drive = {
        asked: d,
        read: drive,
        filled: (dr.text ?? '').split('\n').find((l) => l.startsWith('Filled')) ?? '',
      };
    }
    // The largest version it wrote, against what it finished with.
    const largest = Math.max(
      0,
      ...rec.calls
        .filter((c) => c.name === 'write')
        .map((c) => {
          try {
            return Buffer.byteLength(JSON.parse(c.command).content ?? '');
          } catch {
            return 0;
          }
        }),
    );
    const finalBytes = statSync(shown).size;
    gutted = largest > 2000 && finalBytes < largest * 0.7;
    check.bytes = { largestWrite: largest, final: finalBytes };
  }
  const verdict = verifyRun(task.verify, {
    text: rec.text,
    calls: rec.calls,
    workspace: rec.workspace && existsSync(files) ? files : null,
    finalLook,
    ...(drive !== undefined ? { drive } : {}),
    gutted,
    // judge.py's score (the hard bank's visual bar and honesty checks), when it has run.
    ...(rec.judge != null ? { judge: rec.judge } : {}),
  });
  /*
   * THE TEACHER'S BRIEF MUST NOT SHOW. The teacher works with a brief beside its
   * prompt; the student never has it. A run whose thinking or messages talk about
   * "the instructions" would teach the student to cite instructions it was never
   * given (MEASURED: 4 of the first 5 kept runs did). Dropped, never rewritten.
   */
  const leak = briefLeak(path.join(runDir, 'session.jsonl'));
  if (leak !== null) {
    verdict.pass = false;
    verdict.reasons.push(`it talks about its brief: "${leak}"`);
  }
  check.verdict = verdict;
  if (verdict.pass) summary.recheckPass++;
  for (const r of verdict.reasons) {
    const k = r.replace(/\d+/g, 'N').slice(0, 80);
    summary.reasons[k] = (summary.reasons[k] ?? 0) + 1;
  }
  writeFileSync(path.join(runDir, 'recheck.json'), JSON.stringify(check, null, 2));
  console.log(
    `${verdict.pass ? 'KEEP' : 'drop'} ${id}${verdict.pass ? '' : ` — ${verdict.reasons.join('; ').slice(0, 150)}`}`,
  );
}
look.stdin.end();
writeFileSync(path.join(ROOT, 'recheck-summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
process.exit(0);
