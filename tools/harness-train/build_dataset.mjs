/**
 * Teacher runs → the student's training conversations.
 *
 * For every TRAIN task, the passing runs are ranked by how directly they did it
 * (fewest tool calls, then fewest seconds) and the best are kept (PER_TASK, and
 * only those within one call of the best). Each is rebuilt from what the model
 * actually saw — the last chat request of the run, every turn byte-for-byte —
 * with two changes:
 *   - the system prompt becomes the SHORT runtime prompt (the harness's own
 *     compactPrompt, imported from the same file), and the cheat sheet is gone,
 *     so what the cheat sheet made the teacher do moves into the weights;
 *   - the gym's throwaway home path becomes a plain `/Users/user`.
 * The chat-naming request that rides on the same conversation is dropped.
 *
 *   RUNS=deliverables/harness-train/teacher-k4 OUT=…/data.jsonl node tools/harness-train/build_dataset.mjs
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compactPrompt } from '../../packages/harness/src/prompt/compact-prompt.ts';
import { cleanThought, report as reconstructReport, stripAsides } from './reconstruct.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNS = (process.env.RUNS ?? '').split(',').filter(Boolean);
const TASKS = process.env.TASKS ?? path.join(HERE, 'tasks', 'pilot.jsonl');
const OUT = process.env.OUT ?? 'data.jsonl';
const PER_TASK = Number(process.env.PER_TASK ?? 2);
const SPLIT = process.env.SPLIT ?? 'train';
const STRIP_HELP = process.env.STRIP_HELP === '1';
/** Families whose samples are repeated (FAMILY_WEIGHT=office:2,code:2). */
const WEIGHTS = Object.fromEntries(
  (process.env.FAMILY_WEIGHT ?? '')
    .split(',')
    .filter(Boolean)
    .map((p) => p.split(':'))
    .map(([f, w]) => [f, Number(w)]),
);
const BRIEF_MARK = '# Before you start';
/* The max-effort brief (brief-max.md) is cut the same way. */
const BRIEF_MARKS = [
  BRIEF_MARK,
  '# How to work (max effort)',
  '# How you work on things you make',
  '# Taking over (teacher)',
  '# This request, finished',
];
/* A teach run (boxgym MODE=teach): the line that handed the turn to the teacher. */
const TEACH_TRIGGER = 'Keep going until it is really right.';
/* The reconstruction guard's refusal (packages/harness/src/tools/reconstruct-guard.ts). */
const RECONSTRUCT_TOO_MUCH = 'Not run: that is too much at once.';
/* The finished copy a reconstruction keeps in its sandbox (deep-tasks-probe reconstructBrief). */
const REFERENCE_PATH = /(?:~|\$HOME|\/)\/?reference\//;
/*
 * WORDS THAT GIVE THE TEACHER AWAY. Its brief carries the finished version and
 * says never to mention it; a step that does anyway would teach the student to
 * talk about a reference it never has. Such a sample is dropped, not edited.
 */
/* "the brief" only as an instruction source ("the brief says"): no teacher note calls itself
   the brief, and "meets the brief" is the user's request (2026-11-22, the first headed teach
   sample was dropped for exactly that). */
export const LEAK =
  /\b(?:the target|target (?:design|page|image|svg|version)|the reference|reference (?:design|page|image|version)|the finished version|the example (?:page|design)|this note|the brief (?:says|said|tells|told|asks|mentions|notes|wants)|the instructions)\b/i;
/*
 * THE MAC'S COMMAND LIST. The box gym (boxgym/run.mjs) runs where some commands
 * cannot load (mac, chrome, blender, godot, 3d, media, motion, svg, diagram), so a
 * sample's list is set to what the app on the Mac shows — the prompt the tuned
 * model will actually get.
 */
const MAC_COMMANDS =
  process.env.MAC_COMMANDS ??
  'browser, mac, chrome, web, media, motion, svg, diagram, chart, math, office, 3d, blender, godot, coordinate, machine, see';
/** design selection: wasted steps first, then measured gains (SELECT=design). */
const SELECT = process.env.SELECT ?? 'fewest';
const MAX_IDLE = Number(process.env.MAX_IDLE ?? 3);
const NAMING = /^Before continuing, respond with ONLY a JSON object naming this conversation/;

const split = new Map(
  readFileSync(TASKS, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l))
    .map((t) => [t.id, t.split]),
);

const HOME_PATH = /(?:\/private)?\/var\/folders\/[^\s"'`]*?\/pd-home-gym-\d+-[A-Za-z0-9]+/g;
/** This Mac's account name (an `ls -l` owner column, a path) never reaches the data. */
const ACCOUNT = new RegExp(
  `\\b${userInfo().username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
  'g',
);
/* The box gym's paths, mapped to the Mac's: a run's home (…/w/<slot>-<id>) is
   ~/ (/Users/user); an older run's workspace (…/ws/<task>/k0-3) is the chat's own
   folder, ~/Bobble/<chat>, and its working-folder name in the prompt is the chat's. */
const BOX_HOME = /\/tmp\/bobble-gym[\w-]*\/w\/[^/\s"'`]+/g;
const BOX_WS = /\/tmp\/bobble-gym[\w-]*\/ws\/[^/\s"'`]+\/k\d+-\d+/g;
const BOX_FOLDER = /Working folder: `k\d+-\d+`/g;
function chatSlug(prompt) {
  const s = String(prompt ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length <= 30) return s;
  const cut = s.slice(0, 30);
  return cut.includes('-') ? cut.slice(0, cut.lastIndexOf('-')) : cut;
}
let RUN_SLUG = 'chat';
const scrub = (s) =>
  typeof s === 'string'
    ? s
        .replace(HOME_PATH, '/Users/user')
        .replace(BOX_HOME, '/Users/user')
        .replace(BOX_WS, `/Users/user/Bobble/${RUN_SLUG}`)
        .replace(BOX_FOLDER, `Working folder: \`${RUN_SLUG}\``)
        .replace(ACCOUNT, 'user')
    : s;

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (p.type === 'text' ? p.text : '')).join('');
  return '';
}

/** The run's last assistant message from pi's session, in the request format. */
function finalFromSession(file) {
  if (!existsSync(file)) return null;
  let last = null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"assistant"')) continue;
    try {
      const m = JSON.parse(line).message;
      if (m?.role === 'assistant') last = m;
    } catch {
      /* a partial line */
    }
  }
  if (last === null || !Array.isArray(last.content)) return null;
  if (last.content.some((b) => b.type === 'toolCall')) return null; // it ended mid-work
  const text = last.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  const thinking = last.content
    .filter((b) => b.type === 'thinking')
    .map((b) => b.thinking)
    .join('');
  if (text.trim() === '') return null;
  return {
    role: 'assistant',
    content: text,
    ...(thinking !== '' ? { reasoning_content: thinking } : {}),
  };
}

/** The run's conversation as the chat model saw it, or null when it cannot be rebuilt. */
function conversation(runDir, mode) {
  const file = path.join(runDir, 'bodies.jsonl');
  if (!existsSync(file)) return null;
  const chat = readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l).body)
    .filter((b) => Array.isArray(b.tools) && b.tools.some((t) => t.function?.name === 'bash'))
    .filter((b) => (b.messages ?? []).some((m) => m.role === 'system'));
  if (chat.length === 0) return null;
  const last = chat.reduce((a, b) => (b.messages.length >= a.messages.length ? b : a));
  let messages = [...last.messages];
  // The naming question rides on the finished chat: drop it, keep the reply before it.
  if (
    messages.length > 0 &&
    messages.at(-1).role === 'user' &&
    NAMING.test(textOf(messages.at(-1).content))
  ) {
    messages = messages.slice(0, -1);
  }
  if (messages.at(-1)?.role !== 'assistant') {
    // No naming request rode on it: the final reply is only in pi's own session.
    const final = finalFromSession(path.join(runDir, 'session.jsonl'));
    if (final === null) return null;
    messages.push(final);
  }
  /*
   * A TEACH RUN READS AS ONE TURN: the trigger line goes, and so does the student's
   * premature "done" just before it (a reply with no tool call — the early submission
   * the teacher then corrects). What the teacher said after it is checked for leaks.
   */
  /* A reconstruction may be sent on more than once ("keep going" until it matches, the
     probe's loop): every trigger goes, each with the premature "done" before it. */
  for (let pass = 0; pass < 20; pass++) {
    const trigger = messages.findIndex(
      // startsWith: the app appends its <canvas_state> note to a user message.
      (m) => m.role === 'user' && textOf(m.content).trim().startsWith(TEACH_TRIGGER),
    );
    if (trigger <= 0) break;
    const before = messages[trigger - 1];
    const doneClaim =
      before.role === 'assistant' &&
      !(Array.isArray(before.tool_calls) && before.tool_calls.length > 0);
    const after = messages.slice(trigger + 1);
    // A teach run's teacher must not leak after the trigger (a reconstruction's thinking
    // is cleaned below instead).
    const leaks =
      mode !== 'reconstruct' &&
      after.some(
        (m) =>
          m.role === 'assistant' && LEAK.test(`${textOf(m.content)} ${m.reasoning_content ?? ''}`),
      );
    if (leaks) return null;
    messages = [...messages.slice(0, doneClaim ? trigger - 1 : trigger), ...after];
  }
  /*
   * A RECONSTRUCTION is the teacher's from the first turn (reconstruct.mjs): every reply
   * is checked for leaks once its asides are cut — the one place it may think about the
   * finished files — and a run that leaks anywhere else is dropped.
   */
  /* What it says to the person must never name the finished files: such a run is
     dropped. Its thinking is cleaned instead (cleanThought), sentence by sentence. */
  if (
    mode === 'reconstruct' &&
    messages.some((m) => m.role === 'assistant' && LEAK.test(stripAsides(textOf(m.content))))
  ) {
    return null;
  }
  if (mode === 'reconstruct') {
    messages = messages.map((m) => {
      if (m.role !== 'assistant' || typeof m.reasoning_content !== 'string') return m;
      const thought = cleanThought(m.reasoning_content, LEAK);
      if (thought === null) stats.thoughtsDropped = (stats.thoughtsDropped ?? 0) + 1;
      const { reasoning_content: _drop, ...rest } = m;
      return thought === null ? rest : { ...rest, reasoning_content: thought };
    });
  }
  /* A step the reconstruction guard refused (packages/harness/src/tools/reconstruct-guard.ts:
     too much of the finished project at once) never happened, as far as the example goes:
     its call and result go, and a reply left with nothing goes with its thinking. */
  if (mode === 'reconstruct') {
    /* …and so does every command that opened the finished copy in the sandbox
       (brief-reconstruct.md: `~/reference/<project>`), with its result. */
    const argsOf = (c) =>
      typeof c.function?.arguments === 'string'
        ? c.function.arguments
        : JSON.stringify(c.function?.arguments ?? {});
    const refused = new Set([
      ...messages
        .filter((m) => m.role === 'tool' && textOf(m.content).startsWith(RECONSTRUCT_TOO_MUCH))
        .map((m) => m.tool_call_id),
      ...messages
        .filter((m) => m.role === 'assistant' && Array.isArray(m.tool_calls))
        .flatMap((m) => m.tool_calls)
        .filter((c) => REFERENCE_PATH.test(argsOf(c)))
        .map((c) => c.id),
    ]);
    if (refused.size > 0) {
      messages = messages
        .filter((m) => !(m.role === 'tool' && refused.has(m.tool_call_id)))
        .map((m) =>
          m.role === 'assistant' && Array.isArray(m.tool_calls)
            ? { ...m, tool_calls: m.tool_calls.filter((c) => !refused.has(c.id)) }
            : m,
        )
        .filter(
          (m) =>
            !(
              m.role === 'assistant' &&
              (m.tool_calls?.length ?? 0) === 0 &&
              stripAsides(textOf(m.content)).trim() === '' &&
              m !== messages.at(-1)
            ),
        );
    }
  }
  const out = [];
  for (const m of messages) {
    if (m.role === 'system') {
      let full = textOf(m.content);
      for (const mark of BRIEF_MARKS) full = full.split(`\n\n${mark}`)[0];
      // Already a short prompt — the compact one (PROMPT=compact runs) or the app's
      // minimal one (its default since 2026-11-22, "You are Bobble, …"): keep it, with
      // the Mac's list. compactPrompt of a minimal prompt finds no command lines and
      // returned an empty system message (the first headed teach sample).
      const short =
        /^Commands \(run with bash\):/m.test(full) || /^You are Bobble, /.test(full)
          ? full
          : compactPrompt(full);
      out.push({
        role: 'system',
        content: scrub(
          short.replace(
            /^Commands \(run with bash\): .*$/m,
            `Commands (run with bash): ${MAC_COMMANDS}.`,
          ),
        ),
      });
    } else if (m.role === 'assistant') {
      const a = { role: 'assistant', content: scrub(stripAsides(textOf(m.content))) };
      // <aside>…</aside>: where a reconstruction's teacher thought about the finished files.
      const thought =
        typeof m.reasoning_content === 'string' ? stripAsides(m.reasoning_content) : '';
      if (thought !== '') a.reasoning_content = scrub(thought);
      if (Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
        a.tool_calls = m.tool_calls.map((c) => ({
          id: c.id,
          type: 'function',
          function: {
            name: c.function.name,
            arguments: JSON.parse(
              scrub(
                typeof c.function.arguments === 'string'
                  ? c.function.arguments
                  : JSON.stringify(c.function.arguments),
              ),
            ),
          },
        }));
      }
      out.push(a);
    } else if (m.role === 'tool') {
      out.push({
        role: 'tool',
        content: scrub(textOf(m.content)),
        tool_call_id: m.tool_call_id,
        name: m.name,
      });
    } else {
      out.push({ role: m.role, content: scrub(textOf(m.content)) });
    }
  }
  /* The tools as the CHAT's own requests sent them. The longest body is often the
     naming request riding on the finished chat, which (until 2026-11-22) carried
     the long descriptions while the turn sent the short ones. */
  const turnTools = [...chat].reverse().find((b) => b !== last && b.messages.length > 2)?.tools;
  return { messages: STRIP_HELP ? withoutHelp(out) : out, tools: turnTools ?? last.tools };
}

/**
 * `<command> --help` calls taken out, with their output: the student should know
 * the commands (the teacher kept asking for help despite its cheat sheet — 19 of
 * the pilot's 25 office samples — and the first student learned to ask too). A
 * help call is removed only from a turn whose other calls (if any) are kept; a turn
 * left with no call and no words is dropped. Its tool result goes with it.
 */
function withoutHelp(messages) {
  const helpIds = new Set();
  const out = [];
  for (const m of messages) {
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      const keep = m.tool_calls.filter((c) => {
        const cmd =
          typeof c.function.arguments?.command === 'string' ? c.function.arguments.command : '';
        const isHelp =
          /(^|\s)--help\b/.test(cmd) || /^\s*[a-z0-9-]+( [a-z0-9-]+)? status\s*$/.test(cmd);
        if (isHelp) helpIds.add(c.id);
        return !isHelp;
      });
      if (keep.length === 0 && (m.content ?? '').trim() === '') continue;
      const next = { ...m };
      if (keep.length > 0) next.tool_calls = keep;
      else delete next.tool_calls;
      out.push(next);
    } else if (m.role === 'tool' && helpIds.has(m.tool_call_id)) {
    } else out.push(m);
  }
  return out;
}

/**
 * HOW MUCH OF THE TARGET IS IN THE WORK, VERBATIM: the share of the target's 40-character
 * slices (whitespace collapsed) that appear in the final file. A teacher told to rebuild
 * a drawing step by step can still paste it: MEASURED 2026-11-21, the Kimi-K3 pilot run
 * ended 73% similar to its target after ONE whole-file write. Words never named it, so the
 * LEAK filter could not see it.
 */
export function copiedShare(final, target, width = 40) {
  const norm = (s) => s.replace(/\s+/g, ' ');
  const f = norm(final);
  const t = norm(target);
  if (t.length < width) return 0;
  let hit = 0;
  let total = 0;
  for (let i = 0; i + width <= t.length; i += width) {
    total++;
    if (f.includes(t.slice(i, i + width))) hit++;
  }
  return total === 0 ? 0 : hit / total;
}
/** A teach run whose final work is more of a copy than this is dropped. */
const COPY_MAX = Number(process.env.COPY_MAX ?? 0.2);
/** A reconstruction must match its reference this well, and no step may add more of it at once. */
const CONVERGE_MIN = Number(process.env.CONVERGE_MIN ?? 0.9);
const STEP_MAX = Number(process.env.STEP_MAX ?? 0.5);
const TARGETS_DIR = path.join(HERE, 'docs', 'targets');

const runs = [];
for (const root of RUNS) {
  const dir = path.join(root, 'runs');
  for (const id of readdirSync(dir)) {
    const recFile = path.join(dir, id, 'record.json');
    if (!existsSync(recFile)) continue;
    const r = JSON.parse(readFileSync(recFile, 'utf8'));
    if (!r.verdict?.pass || split.get(r.task) !== SPLIT) continue;
    /* A RECONSTRUCTION must END at its reference, reached in steps (reconstruct.mjs) —
       the opposite of a teach run's copy rule below. */
    if (r.mode === 'reconstruct') {
      const rep = reconstructReport(path.join(dir, id));
      console.error(
        `${id}: matches its reference ${(rep.converged.match * 100).toFixed(0)}%, largest step ${(rep.largestStep * 100).toFixed(0)}%, aside ${(rep.asideShare * 100).toFixed(0)}%`,
      );
      if (rep.converged.match < CONVERGE_MIN || rep.largestStep > STEP_MAX) continue;
      runs.push({ ...r, dir: path.join(dir, id), reconstruct: rep });
      continue;
    }
    if (typeof r.target === 'string') {
      const target = path.join(TARGETS_DIR, r.target);
      const filesDir = path.join(dir, id, 'files');
      const made = existsSync(filesDir)
        ? readdirSync(filesDir).filter((f) => path.extname(f) === path.extname(r.target))
        : [];
      const share = Math.max(
        0,
        ...made.map((f) =>
          copiedShare(readFileSync(path.join(filesDir, f), 'utf8'), readFileSync(target, 'utf8')),
        ),
      );
      console.error(`${id}: ${(share * 100).toFixed(0)}% of the target verbatim`);
      if (share > COPY_MAX) continue; // the teacher pasted the target: not a rebuild
    }
    runs.push({ ...r, dir: path.join(dir, id) });
  }
}
const byTask = new Map();
for (const r of runs) byTask.set(r.task, [...(byTask.get(r.task) ?? []), r]);

/**
 * A step that neither changes the deliverable nor measures it: the user (2026-11-17)
 * — "it is actively very bad for it to be working without improving the deliverable
 * at all for much time". write/edit change it; `see`, `coordinate present` and the
 * other commands measure or ship it; re-reading a file, grep, wc, echo, ls, a print
 * from python do neither.
 */
export function idleSteps(calls) {
  let idle = 0;
  for (const c of calls) {
    if (c.name === 'write' || c.name === 'edit') continue;
    if (c.name === 'read') {
      idle++;
      continue;
    }
    const cmd = (c.command ?? '').trim();
    if (/^(see|coordinate|chart|math|diagram|office inspect|web|browser)\b/.test(cmd)) continue;
    if (/^(python3?|node)\b[^\n]*\.(py|js|mjs)\b/.test(cmd) && !/-c\s/.test(cmd)) continue; // running the thing
    idle++;
  }
  return idle;
}

/** How many times a measurement came back better than the one before it. */
function gains(runDir) {
  const f = path.join(runDir, 'session.jsonl');
  if (!existsSync(f)) return 0;
  const counts = [];
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    if (!line.includes('Problems')) continue;
    try {
      const m = JSON.parse(line).message;
      if (m?.role !== 'toolResult') continue;
      const t = (m.content ?? []).map((c) => c.text ?? '').join('\n');
      const k = /Problems \((\d+)\)/.exec(t);
      if (/Problems/.test(t)) counts.push(k ? Number(k[1]) : 0);
    } catch {
      /* partial */
    }
  }
  let g = 0;
  for (let i = 1; i < counts.length; i++) if (counts[i] < counts[i - 1]) g++;
  return g;
}

const lines = [];
const stats = { tasks: 0, samples: 0, calls: 0, skipped: 0, byFamily: {} };
for (const [task, rs] of byTask) {
  if (SELECT === 'design') {
    for (const r of rs) {
      r.idle = idleSteps(r.calls);
      r.gains = gains(r.dir);
    }
    rs.sort((a, b) => a.idle - b.idle || b.gains - a.gains || a.secs - b.secs);
  } else {
    rs.sort((a, b) => a.calls.length - b.calls.length || a.secs - b.secs);
  }
  const best = rs[0].calls.length;
  let kept = 0;
  for (const r of rs) {
    if (kept >= PER_TASK) break;
    if (SELECT === 'design' ? r.idle > MAX_IDLE : r.calls.length > best + 1) break;
    RUN_SLUG = chatSlug(r.prompt);
    const conv = conversation(r.dir, r.mode);
    if (conv === null) {
      stats.skipped++;
      continue;
    }
    const raw = JSON.stringify(conv);
    if (/\/Users\/(?!user\b)[^/\s"]+/.test(raw)) {
      stats.skipped++; // a real home path slipped through: never into the data
      continue;
    }
    const line = JSON.stringify({
      ...conv,
      meta: {
        task,
        family: r.family,
        run: r.id,
        calls: r.calls.length,
        secs: r.secs,
        ...(r.idle !== undefined ? { idle: r.idle, gains: r.gains } : {}),
        ...(r.reconstruct !== undefined
          ? {
              reconstruct: {
                match: r.reconstruct.converged.match,
                largestStep: r.reconstruct.largestStep,
                asideShare: r.reconstruct.asideShare,
              },
            }
          : {}),
      },
    });
    for (let w = 0; w < (WEIGHTS[r.family] ?? 1); w++) lines.push(line);
    kept++;
    stats.samples++;
    stats.calls += r.calls.length;
    stats.byFamily[r.family] = (stats.byFamily[r.family] ?? 0) + 1;
  }
  if (kept > 0) stats.tasks++;
}
writeFileSync(OUT, `${lines.join('\n')}\n`);
console.log(
  JSON.stringify(
    { ...stats, meanCalls: +(stats.calls / Math.max(1, stats.samples)).toFixed(2) },
    null,
    2,
  ),
);
