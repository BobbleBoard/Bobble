/**
 * Conditions side by side: pass rate, tool calls, wall time, the first request's
 * prompt (what the system prompt costs) and everything prefilled, per split and
 * per family — with every run re-checked by the bank's current checks.
 *
 *   node tools/harness-train/compare.mjs "A=deliverables/…/baseline-full" "B=…/control-compact" "C=…/tuned-compact"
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

function usage(sessionFile) {
  if (!existsSync(sessionFile)) return { first: null, prefill: null, requests: 0 };
  const us = [];
  for (const line of readFileSync(sessionFile, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    try {
      const m = JSON.parse(line).message;
      if (m?.role === 'assistant' && m.usage)
        us.push({ input: m.usage.input ?? 0, output: m.usage.output ?? 0 });
    } catch {
      /* partial */
    }
  }
  let prev = 0;
  let fresh = 0;
  for (const u of us) {
    fresh += Math.max(0, u.input - prev);
    prev = u.input + u.output;
  }
  return { first: us[0]?.input ?? null, prefill: fresh, requests: us.length };
}

function load(dir) {
  const out = [];
  for (const id of readdirSync(path.join(dir, 'runs'))) {
    const runDir = path.join(dir, 'runs', id);
    const recFile = path.join(runDir, 'record.json');
    if (!existsSync(recFile)) continue;
    const r = JSON.parse(readFileSync(recFile, 'utf8'));
    const t = tasks.get(r.task);
    if (t === undefined) continue;
    const files = path.join(runDir, 'files');
    const v = verifyRun(t.verify, {
      text: r.text,
      calls: r.calls,
      workspace: existsSync(files) ? files : null,
    });
    out.push({ ...r, split: t.split, pass: v.pass, ...usage(path.join(runDir, 'session.jsonl')) });
  }
  return out;
}

const mean = (xs) => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length);
function row(rs) {
  const firsts = rs.map((r) => r.first).filter((x) => x !== null);
  const pre = rs.map((r) => r.prefill).filter((x) => x !== null);
  return {
    runs: rs.length,
    pass: `${rs.filter((r) => r.pass).length}/${rs.length}`,
    passRate: rs.length ? +(rs.filter((r) => r.pass).length / rs.length).toFixed(2) : null,
    calls: +(mean(rs.map((r) => r.calls.length)) ?? 0).toFixed(2),
    secs: Math.round(mean(rs.map((r) => r.secs)) ?? 0),
    firstPrompt: Math.round(mean(firsts) ?? 0),
    prefill: Math.round(mean(pre) ?? 0),
  };
}

const conds = process.argv.slice(2).map((a) => {
  const [label, dir] = a.includes('=') ? a.split('=') : [path.basename(a), a];
  return { label, dir, runs: load(dir) };
});
const report = {};
for (const c of conds) {
  report[c.label] = {
    dir: c.dir,
    all: row(c.runs),
    train: row(c.runs.filter((r) => r.split === 'train')),
    eval: row(c.runs.filter((r) => r.split === 'eval')),
    byFamily: Object.fromEntries(
      [...new Set(c.runs.map((r) => r.family))]
        .sort()
        .map((f) => [f, row(c.runs.filter((r) => r.family === f))]),
    ),
  };
}
const lines = [
  '| Condition | Split | Pass | Calls | Seconds | First prompt (tokens) | Prefilled per task |',
  '|---|---|---|---|---|---|---|',
];
for (const [label, r] of Object.entries(report)) {
  for (const s of ['eval', 'train', 'all']) {
    const x = r[s];
    if (x.runs === 0) continue;
    lines.push(
      `| ${label} | ${s} | ${x.pass} (${Math.round(x.passRate * 100)}%) | ${x.calls} | ${x.secs} | ${x.firstPrompt.toLocaleString('en-US')} | ${x.prefill.toLocaleString('en-US')} |`,
    );
  }
}
const fams = [...new Set(Object.values(report).flatMap((r) => Object.keys(r.byFamily)))].sort();
lines.push(
  '',
  `| Family | ${Object.keys(report).join(' | ')} |`,
  `|---|${Object.keys(report)
    .map(() => '---')
    .join('|')}|`,
);
for (const f of fams) {
  lines.push(
    `| ${f} | ${Object.values(report)
      .map((r) =>
        r.byFamily[f]
          ? `${r.byFamily[f].pass}, ${r.byFamily[f].calls} calls, ${r.byFamily[f].secs}s`
          : '—',
      )
      .join(' | ')} |`,
  );
}
const md = lines.join('\n');
console.log(md);
if (process.env.OUT) {
  writeFileSync(process.env.OUT, `${md}\n`);
  writeFileSync(process.env.OUT.replace(/\.md$/, '.json'), JSON.stringify(report, null, 2));
}
