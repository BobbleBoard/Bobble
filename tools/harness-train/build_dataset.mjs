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
const scrub = (s) =>
  typeof s === 'string' ? s.replace(HOME_PATH, '/Users/user').replace(ACCOUNT, 'user') : s;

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
function conversation(runDir) {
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
  const out = [];
  for (const m of messages) {
    if (m.role === 'system') {
      const full = textOf(m.content).split(`\n\n${BRIEF_MARK}`)[0];
      out.push({ role: 'system', content: compactPrompt(full) });
    } else if (m.role === 'assistant') {
      const a = { role: 'assistant', content: scrub(textOf(m.content)) };
      if (typeof m.reasoning_content === 'string' && m.reasoning_content !== '')
        a.reasoning_content = scrub(m.reasoning_content);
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
  return { messages: STRIP_HELP ? withoutHelp(out) : out, tools: last.tools };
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

const runs = [];
for (const root of RUNS) {
  const dir = path.join(root, 'runs');
  for (const id of readdirSync(dir)) {
    const recFile = path.join(dir, id, 'record.json');
    if (!existsSync(recFile)) continue;
    const r = JSON.parse(readFileSync(recFile, 'utf8'));
    if (!r.verdict?.pass || split.get(r.task) !== SPLIT) continue;
    runs.push({ ...r, dir: path.join(dir, id) });
  }
}
const byTask = new Map();
for (const r of runs) byTask.set(r.task, [...(byTask.get(r.task) ?? []), r]);

const lines = [];
const stats = { tasks: 0, samples: 0, calls: 0, skipped: 0, byFamily: {} };
for (const [task, rs] of byTask) {
  rs.sort((a, b) => a.calls.length - b.calls.length || a.secs - b.secs);
  const best = rs[0].calls.length;
  let kept = 0;
  for (const r of rs) {
    if (kept >= PER_TASK || r.calls.length > best + 1) break;
    const conv = conversation(r.dir);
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
      meta: { task, family: r.family, run: r.id, calls: r.calls.length, secs: r.secs },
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
