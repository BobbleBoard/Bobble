/**
 * RECONSTRUCTION RUNS → TRAINING EXAMPLES, AND WHETHER A RUN GOT THERE.
 *
 * The user (2026-11-22): from a dataset's request and its finished output files, have the
 * teacher (Flash-Next, in the Bobble harness) produce "plausible CoT and drafts and
 * iteration that would culminate in it actually getting there" — greybox, build each piece,
 * look, fix — "until it ends by getting to the exact output that we have as reference".
 * The finished files ride in a brief that is stripped (brief-reconstruct.md); the teacher
 * may think about them openly inside <aside>…</aside>, which is cut from the example.
 *
 *   node tools/harness-train/reconstruct.mjs <runDir>   # a report for one run
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Thinking with its asides cut out (an unclosed one runs to the end). */
export function stripAsides(text) {
  return text
    .replace(/<aside>[\s\S]*?(?:<\/aside>|$)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** How much of the thinking was aside, by characters (0 when there was none). */
export function asideShare(thinkings) {
  let all = 0;
  let aside = 0;
  for (const t of thinkings) {
    all += t.length;
    aside += t.length - stripAsides(t).length;
  }
  return all === 0 ? 0 : aside / all;
}

/** Lines that carry content, whitespace-normalised (layout differences are not content). */
export function contentLines(text) {
  return (
    text
      .split('\n')
      .map((l) => l.trim().replace(/\s+/g, ' '))
      .filter((l) => l.length > 0)
      // A library's address differs by where it is vendored, not by what the page is.
      .map((l) => l.replace(/src="[^"]*gsap@[\d.]+\/dist\/gsap\.min\.js"/, 'src="gsap"'))
  );
}

/** Shared lines over the larger side, as multisets: 1 is the same text. */
export function lineMatch(a, b) {
  const la = contentLines(a);
  const lb = contentLines(b);
  if (la.length === 0 && lb.length === 0) return 1;
  const pool = new Map();
  for (const l of lb) pool.set(l, (pool.get(l) ?? 0) + 1);
  let shared = 0;
  for (const l of la) {
    const n = pool.get(l) ?? 0;
    if (n > 0) {
      shared++;
      pool.set(l, n - 1);
    }
  }
  return shared / Math.max(la.length, lb.length);
}

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true })
    .map((f) => String(f))
    .filter((f) => statSync(path.join(dir, f)).isFile());
}

/**
 * Did the run end at the reference? Each reference file against the made file of the
 * same name (else the most similar text file). `exact` when every file matches line for
 * line after whitespace; `match` the worst file's score.
 */
export function convergence(madeDir, referenceDir) {
  const made = existsSync(madeDir)
    ? filesUnder(madeDir).filter((f) => /\.(html?|css|js|json|svg|md|txt|py|ts)$/i.test(f))
    : [];
  const files = filesUnder(referenceDir).map((ref) => {
    const want = readFileSync(path.join(referenceDir, ref), 'utf8');
    const same = made.filter((f) => path.basename(f) === path.basename(ref));
    const pool = same.length > 0 ? same : made;
    let best = { file: null, match: 0 };
    for (const f of pool) {
      const m = lineMatch(want, readFileSync(path.join(madeDir, f), 'utf8'));
      if (m > best.match) best = { file: f, match: m };
    }
    return { reference: ref, ...best };
  });
  const match = Math.min(...files.map((f) => f.match));
  return { files, match, exact: files.every((f) => f.match === 1) };
}

/**
 * The most of the reference any single step put on disk at once — a paste reads as one
 * write that adds most of a file. Steps are the trajectory's write/edit calls and bash
 * heredocs; a step's share is the reference lines its new text holds that the work did not
 * hold before, over the reference's lines.
 */
export function largestStep(messages, referenceDir) {
  const ref = filesUnder(referenceDir).flatMap((f) =>
    contentLines(readFileSync(path.join(referenceDir, f), 'utf8')),
  );
  const refSet = new Set(ref);
  const seen = new Set();
  let largest = 0;
  for (const m of messages) {
    if (m.role !== 'assistant' || !Array.isArray(m.tool_calls)) continue;
    for (const c of m.tool_calls) {
      const a = c.function?.arguments ?? {};
      const text =
        c.function?.name === 'write'
          ? (a.content ?? '')
          : c.function?.name === 'edit'
            ? (a.edits ?? []).map((e) => e.newText ?? '').join('\n') + (a.newText ?? '')
            : /<<-?\s*['"]?\w+['"]?/.test(a.command ?? '')
              ? (a.command ?? '')
              : '';
      if (text === '') continue;
      let added = 0;
      for (const l of new Set(contentLines(text))) {
        if (refSet.has(l) && !seen.has(l)) {
          added++;
          seen.add(l);
        }
      }
      largest = Math.max(largest, ref.length === 0 ? 0 : added / ref.length);
    }
  }
  return largest;
}

/** A one-run report: did it converge, did it paste, how much was aside. */
export function report(runDir) {
  const rec = JSON.parse(readFileSync(path.join(runDir, 'record.json'), 'utf8'));
  const referenceDir = path.join(HERE, 'docs', 'targets', rec.reference);
  const conv = convergence(path.join(runDir, 'files'), referenceDir);
  const session = path.join(runDir, 'session.jsonl');
  const thinkings = [];
  const messages = [];
  if (existsSync(session)) {
    for (const line of readFileSync(session, 'utf8').split('\n')) {
      if (line.trim() === '') continue;
      const m = JSON.parse(line).message;
      if (m?.role !== 'assistant') continue;
      for (const b of m.content ?? []) if (b.type === 'thinking') thinkings.push(b.thinking ?? '');
      const calls = (m.content ?? [])
        .filter((b) => b.type === 'toolCall')
        .map((b) => ({ function: { name: b.name, arguments: b.arguments ?? {} } }));
      messages.push({ role: 'assistant', tool_calls: calls });
    }
  }
  return {
    task: rec.task,
    secs: rec.secs,
    calls: rec.calls?.length ?? 0,
    converged: conv,
    largestStep: +largestStep(messages, referenceDir).toFixed(2),
    asideShare: +asideShare(thinkings).toFixed(2),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const dir of process.argv.slice(2)) console.log(JSON.stringify(report(dir), null, 2));
}
