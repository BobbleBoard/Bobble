/**
 * THE STEP LABELLER: which assistant steps are trained, and which are only context.
 *
 * The user, 2026-11-17: "never train mistakes being made, train only error correction …
 * mistakes are only trained to be prefilled never decoded, fixing mistakes is always
 * trained to be decoded." Every assistant step in a sample gets `train: true | false`
 * (train_sft.py masks the false ones), decided by measurements the model never saw:
 *
 *   - a step whose tool call FAILED (an edit whose old text is not there, a command that
 *     errored, a write refused) is a mistake: context only. The step that redoes it right
 *     is trained.
 *   - a step that made the deliverable MEASURABLY WORSE (`see` finds more problems or
 *     generated-look tells, a script error appears, the test-drive stops passing) is a
 *     mistake. The step that brings it back is trained.
 *   - every other step — a rough first version, a measured improvement that is still not
 *     perfect, a measurement, a test-drive, the report — is trained.
 *   - a sample that ends claiming the work is done while the last measurement still finds
 *     problems is an early submission: the whole sample is held back (`keep: false`).
 *
 * The deliverable's versions are rebuilt by replaying the steps' writes and edits on a
 * scratch copy; a step whose effect cannot be replayed (a script that writes the file)
 * leaves the version unknown, and its label rests on its tool result alone.
 *
 *   IN=design.jsonl OUT=design.labelled.jsonl [TASKS=tasks/design.jsonl] node label_steps.mjs
 *
 * Needs the `see` service (synth/look-batch.ts) and Playwright, as recheck.mjs does
 * (on the box: PLAYWRIGHT_BROWSERS_PATH=/data/bobble-train/gym/pw).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

/** A tool result that says the call did not do what it was asked. */
export const FAILED =
  /^(?:error|Error:)|\bcommand not found\b|\bNo such file or directory\b|\bcould not find\b.*\b(?:text|match)|\bold ?text\b.*\bnot (?:found|present)|\bexited with code [1-9]\d*|\bTraceback \(most recent call last\)|\bSyntaxError\b|\bis not allowed\b|\brefused\b/im;

/** A reply that says the work is finished. */
export const CLAIMS_DONE =
  /\b(?:done|finished|complete[d]?|ready|here(?:'s| is) (?:the|your)|i(?:'ve| have) (?:made|built|created|written)|opened it|showing it)\b/i;

const DELIVERABLE = /\.(?:html?|svg)$/i;

/** The deliverable files a step writes, as { path, content } or { path, edits } (null content = unknown). */
export function effectsOf(call) {
  const name = call.function?.name;
  const args = call.function?.arguments ?? {};
  if (name === 'write' && typeof args.path === 'string')
    return [{ path: args.path, content: args.content ?? '' }];
  if (name === 'edit' && typeof args.path === 'string')
    return [{ path: args.path, edits: args.edits ?? [] }];
  if (name === 'bash' && typeof args.command === 'string') {
    const out = [];
    // cat > file <<'EOF' … EOF  (the common hand-written write)
    const re = /cat\s*>\s*([^\s<]+)\s*<<-?\s*['"]?(\w+)['"]?\n([\s\S]*?)\n\2(?:\n|$)/g;
    let m = re.exec(args.command);
    while (m !== null) {
      out.push({ path: m[1], content: `${m[3]}\n` });
      m = re.exec(args.command);
    }
    // Anything else that names a deliverable as an output we cannot replay.
    if (out.length === 0) {
      const w =
        /(?:>|tee\s+|open\(['"]|\.write_text\(|writeFileSync\(['"])\s*['"]?([^\s'"()]+\.(?:html?|svg))/i.exec(
          args.command,
        );
      if (w !== null) out.push({ path: w[1], content: null });
    }
    return out;
  }
  return [];
}

/** Apply one write/edit to the scratch file system; false when an edit's old text is absent. */
export function apply(fs, effect) {
  const key = path.basename(effect.path);
  if ('content' in effect) {
    fs.set(key, effect.content);
    return true;
  }
  let text = fs.get(key);
  if (text === undefined || text === null) return false;
  for (const e of effect.edits) {
    const from = e.oldText ?? e.old_text ?? e.old ?? '';
    const to = e.newText ?? e.new_text ?? e.new ?? '';
    if (from === '' || !text.includes(from)) return false;
    text = text.replace(from, to);
  }
  fs.set(key, text);
  return true;
}

/** One number for "how wrong is it": lower is better. */
export function badness(lookText, driveOk) {
  if (typeof lookText !== 'string') return null;
  const problems = Number(/Problems \((\d+)\)/.exec(lookText)?.[1] ?? 0);
  const tells = Number(/Looks generated \((\d+)\)/.exec(lookText)?.[1] ?? 0);
  const scriptErrors = lookText
    .split('\n')
    .filter((l) => /(?:console|script) error|Uncaught|SyntaxError/i.test(l)).length;
  return problems * 2 + tells + scriptErrors * 4 + (driveOk === false ? 6 : 0);
}

/**
 * Label one sample. `measure(name, content)` returns the `see` text for a version, or null.
 * Returns { messages (with train flags), keep, reasons }.
 */
export async function labelSample(sample, measure) {
  const messages = sample.messages.map((m) => ({ ...m }));
  const results = new Map(
    messages.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, String(m.content ?? '')]),
  );
  const fs = new Map();
  const reasons = [];
  let current = null; // the deliverable's current badness
  let lastFile = null;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'assistant') continue;
    m.train = true;
    let failed = false;
    let changed = null;
    for (const call of m.tool_calls ?? []) {
      const result = results.get(call.id) ?? '';
      if (FAILED.test(result.slice(0, 600))) failed = true;
      for (const effect of effectsOf(call)) {
        if (!DELIVERABLE.test(effect.path)) continue;
        lastFile = path.basename(effect.path);
        if (effect.content === null) {
          fs.set(lastFile, null); // a script wrote it: version unknown from here on
          continue;
        }
        if (!apply(fs, effect)) failed = true;
        else changed = lastFile;
      }
    }
    if (failed) {
      m.train = false;
      reasons.push({ step: i, why: 'its tool call failed' });
      continue;
    }
    if (changed !== null && fs.get(changed) !== null) {
      const text = await measure(changed, fs.get(changed));
      const now = badness(text, undefined);
      if (now !== null && current !== null && now > current) {
        m.train = false;
        reasons.push({ step: i, why: `made it worse (${current} → ${now})` });
      }
      if (now !== null) current = now;
    }
  }
  // The last reply: claiming done while the last measurement still finds problems.
  const last = [...messages].reverse().find((m) => m.role === 'assistant');
  let keep = true;
  if (
    last !== undefined &&
    CLAIMS_DONE.test(String(last.content ?? '')) &&
    current !== null &&
    current > 0
  ) {
    keep = false;
    reasons.push({
      step: messages.indexOf(last),
      why: `claims done with badness ${current} left (early submission)`,
    });
  }
  return { messages, keep, reasons, finalBadness: current, deliverable: lastFile };
}

function lookService() {
  const pnpm = path.join(REPO, 'node_modules', '.pnpm');
  const pw = readdirSync(pnpm)
    .filter((d) => d.startsWith('playwright-core@'))
    .sort()
    .at(-1);
  const look = spawn(
    path.join(pnpm, 'node_modules', '.bin', 'jiti'),
    [path.join(HERE, 'synth', 'look-batch.ts')],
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
  const scratch = path.join(tmpdir(), `label-steps-${process.pid}`);
  mkdirSync(scratch, { recursive: true });
  let n = 0;
  const measure = (name, content) =>
    new Promise((resolve) => {
      const file = path.join(scratch, `${n++}-${name}`);
      writeFileSync(file, content);
      waiting.push((line) => {
        try {
          const r = JSON.parse(line);
          if (r.error) {
            console.error(`the look itself failed: ${String(r.error).slice(0, 200)}`);
            process.exit(2); // a tooling fault must never read as the model's
          }
          resolve(r.text ?? null);
        } catch {
          resolve(null);
        }
      });
      look.stdin.write(`${JSON.stringify({ path: file, name })}\n`);
    });
  const close = () => {
    look.stdin.end();
    rmSync(scratch, { recursive: true, force: true });
  };
  return { measure, close };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const IN = process.env.IN;
  const OUT = process.env.OUT;
  if (!IN || !OUT) {
    console.error('set IN and OUT');
    process.exit(2);
  }
  const samples = readFileSync(IN, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l));
  const { measure, close } = lookService();
  const stats = { samples: 0, kept: 0, steps: 0, masked: 0, why: {} };
  const out = [];
  for (const s of samples) {
    const r = await labelSample(s, measure);
    stats.samples++;
    const steps = r.messages.filter((m) => m.role === 'assistant');
    stats.steps += steps.length;
    stats.masked += steps.filter((m) => m.train === false).length;
    for (const x of r.reasons) {
      const k = x.why.replace(/\(.*\)/, '').trim();
      stats.why[k] = (stats.why[k] ?? 0) + 1;
    }
    if (!r.keep) continue;
    stats.kept++;
    out.push(
      JSON.stringify({
        ...s,
        messages: r.messages,
        meta: { ...(s.meta ?? {}), labels: r.reasons, finalBadness: r.finalBadness },
      }),
    );
  }
  close();
  writeFileSync(OUT, out.length ? `${out.join('\n')}\n` : '');
  console.log(JSON.stringify(stats, null, 2));
}
