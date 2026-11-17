/**
 * Re-check saved gym runs with the task bank's CURRENT checks — the reply and the
 * copied files are on disk, so a fixed check never needs the model again.
 *
 *   RUNS=deliverables/harness-train/baseline-full node tools/harness-train/reverify.mjs
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyRun } from './verify.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TASKS = process.env.TASKS ?? path.join(HERE, 'tasks', 'pilot.jsonl');
const tasks = new Map(
  readFileSync(TASKS, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l))
    .map((t) => [t.id, t]),
);

export function summarise(records) {
  const byFamily = {};
  const bySplit = {};
  for (const r of records) {
    for (const [key, bucket] of [
      [r.family, byFamily],
      [r.split, bySplit],
    ]) {
      const f = (bucket[key] ??= { runs: 0, pass: 0, secs: 0, calls: 0 });
      f.runs++;
      f.pass += r.verdict.pass ? 1 : 0;
      f.secs += r.secs;
      f.calls += r.calls.length;
    }
  }
  const fin = (o) =>
    Object.fromEntries(
      Object.entries(o).map(([k, v]) => [
        k,
        {
          runs: v.runs,
          pass: v.pass,
          passRate: +(v.pass / v.runs).toFixed(2),
          meanSecs: Math.round(v.secs / v.runs),
          meanCalls: +(v.calls / v.runs).toFixed(1),
        },
      ]),
    );
  const pass = records.filter((r) => r.verdict.pass).length;
  return {
    runs: records.length,
    pass,
    passRate: +(pass / Math.max(1, records.length)).toFixed(3),
    meanSecs: Math.round(records.reduce((a, r) => a + r.secs, 0) / Math.max(1, records.length)),
    meanCalls: +(
      records.reduce((a, r) => a + r.calls.length, 0) / Math.max(1, records.length)
    ).toFixed(2),
    bySplit: fin(bySplit),
    byFamily: fin(byFamily),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const root of (process.env.RUNS ?? '').split(',').filter(Boolean)) {
    const dir = path.join(root, 'runs');
    const records = [];
    let changed = 0;
    for (const id of readdirSync(dir)) {
      const file = path.join(dir, id, 'record.json');
      if (!existsSync(file)) continue;
      const r = JSON.parse(readFileSync(file, 'utf8'));
      const t = tasks.get(r.task);
      if (t === undefined) continue;
      const files = path.join(dir, id, 'files');
      const v = verifyRun(t.verify, {
        text: r.text,
        calls: r.calls,
        workspace: existsSync(files) ? files : null,
      });
      if (v.pass !== r.verdict.pass) changed++;
      records.push({ ...r, split: t.split, verdict: v });
    }
    const s = summarise(records);
    writeFileSync(path.join(root, 'summary-reverified.json'), JSON.stringify(s, null, 2));
    console.log(root, `${changed} verdict(s) changed`);
    console.log(JSON.stringify(s, null, 1));
  }
}
