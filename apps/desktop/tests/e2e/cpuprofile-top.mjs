/**
 * The heaviest functions in a .cpuprofile (self and total time), and the
 * longest stretches without an idle sample — what blocked the thread.
 *
 *   node tests/e2e/cpuprofile-top.mjs <file.cpuprofile> [N]
 */
import { readFileSync } from 'node:fs';

const [file, nArg] = process.argv.slice(2);
const N = Number(nArg ?? 25);
const p = JSON.parse(readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const self = new Map();
const total = new Map();
const label = (n) =>
  `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`;
const dts = p.timeDeltas;
for (let i = 0; i < p.samples.length; i++) {
  const dt = (dts[i + 1] ?? 0) / 1000;
  const n = byId.get(p.samples[i]);
  const l = label(n);
  self.set(l, (self.get(l) ?? 0) + dt);
  const seen = new Set();
  for (let id = n.id; id !== undefined; id = parent.get(id)) {
    const k = label(byId.get(id));
    if (seen.has(k)) continue;
    seen.add(k);
    total.set(k, (total.get(k) ?? 0) + dt);
  }
}
const top = (m) =>
  [...m.entries()]
    .filter(([k]) => !/^\((root|program|idle|garbage collector)\)/.test(k))
    .sort((a, b) => b[1] - a[1])
    .slice(0, N);
console.log('SELF ms');
for (const [k, v] of top(self)) console.log(`  ${v.toFixed(0).padStart(6)}  ${k}`);
console.log('TOTAL ms');
for (const [k, v] of top(total)) console.log(`  ${v.toFixed(0).padStart(6)}  ${k}`);
// Busy stretches: consecutive non-idle samples.
let t = 0;
let runStart = null;
const runs = [];
for (let i = 0; i < p.samples.length; i++) {
  t += (dts[i] ?? 0) / 1000;
  const idle = byId.get(p.samples[i]).callFrame.functionName === '(idle)';
  if (!idle && runStart === null) runStart = t;
  if (idle && runStart !== null) {
    runs.push([runStart, t - runStart]);
    runStart = null;
  }
}
console.log('LONGEST BUSY STRETCHES (start ms from profile start, length ms)');
for (const [s, d] of runs.sort((a, b) => b[1] - a[1]).slice(0, 8))
  console.log(`  ${s.toFixed(0).padStart(6)}  ${d.toFixed(0)}`);
