/**
 * A RECONSTRUCTION RUN, MADE INTO A CLEAN TRACE (and a Bobble chat to read it in).
 *
 * The teacher works live in the real harness, so every call and result is real; what it
 * knew from the hidden brief (the plan, the values, the finished source) must not show
 * in the example, or the example teaches hallucination. The user, 2026-11-25:
 * "'the reference provided <anything>' immediately contaminates the entire trace".
 *
 *   node recon-trace.mjs scan  <session.jsonl> <out dir>
 *       Every step to files (NNN.think.md, NNN.text.md, NNN.calls.json, NNN.results.txt),
 *       the cuts (the trigger lines between stages, every call that touches the hidden
 *       reference folder, with its result) and the leaks (leaks.json).
 *   node recon-trace.mjs edit  <out dir> --endpoint URL --model ID [--key-file F]
 *       The flagged thinking and text rewritten by the teacher model itself (never by
 *       another vendor's model): attributions to the hidden material restated as the
 *       agent's own decisions, meta talk removed, nothing new added. Re-scanned; what
 *       still leaks is listed in unresolved.json.
 *   node recon-trace.mjs build <session.jsonl> <out dir> --home H --slug S --workspace DIR
 *       A pi session under H/.pi/agent/sessions/--<H>-Bobble--/, the chat's files copied
 *       to H/Bobble/S/workspace, and the chat-workspaces mapping, with every path of the
 *       run's sandbox rewritten to the new chat's.
 */
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TRIGGER = 'Keep going until it is really right.';
/** A call that touches the hidden material on disk. */
const TOUCHES_REFERENCE = /(?:~|\$HOME|\/)[^\s'"]*\breference\//;
/* WHAT ONLY THE HIDDEN TOOLS KNOW. MEASURED 2026-11-27 (b3-l): the teacher read the
   compare command's wrapper (a cut call) and then ran, in a call of its own,
   `PYTHONUSERBASE=… /usr/bin/python3 -c "import numpy"`, its environment trick. A call
   that names the training tools or that trick is the hidden material's, and is cut. */
const HIDDEN_TOOLING = /PYTHONUSERBASE|recon-compare|recon_metrics|harness-train/;

/*
 * WHAT A CUT COMMAND MADE IS HIDDEN TOO. MEASURED (staged run r1, 2026-11-25): QFN
 * cropped the hidden frames into /tmp/frame-04-at-3s-logo.png and read the crops —
 * calls that never name reference/ — so the crops would have stayed in the chat.
 * Names cannot tell them apart (the model's own snapshots are named the same way), so
 * the files a cut call names or prints under /tmp are followed: a later call that
 * touches one is cut, and its /tmp files are followed in turn. `$f` in a path matches
 * any name. Only /tmp: following a cut command's output INTO the workspace (run 7's
 * formatter writing compositions/nyt-chart.html back) cut every later step, the
 * presented card too — a hidden file copied into the workspace is flagged instead.
 */
const TMP_PATH =
  /(?:\/private)?\/tmp\/[^\s'"`;|&()<>\\]+\.(?:png|jpe?g|webp|gif|bmp|tiff?|mp4|mov|webm|html?|css|js|mjs|json|txt|md|svg|py)\b/g;
const INTO_WORKSPACE =
  /(?:>{1,2}\s*|\s-o\s+|--out(?:put)?[= ]|\b(?:cp|mv|ln)\s+(?:-\w+\s+)*\S+\s+)(?!\/|~|\$HOME)(?!\/dev\/null)([\w.][^\s'"`;|&()<>]*\.\w{2,5})(?=$|[\s;|&)])/;
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function taintPattern(p) {
  const body = escapeRe(p.replace(/^\/private\//, '/'))
    .replace(/\\\$(?:\\\{)?\w+(?:\\\})?/g, `[^/\\s'"]+`)
    .replace(/^\/tmp\//, '(?:/private)?/tmp/');
  return new RegExp(body);
}
/** The paths a call writes or names under /tmp, as patterns (pure). */
export function madeBy(argText, resultText = '') {
  const out = new Set();
  for (const m of `${argText}\n${resultText}`.matchAll(TMP_PATH)) out.add(m[0]);
  return [...out].filter((p) => !TOUCHES_REFERENCE.test(p)).map(taintPattern);
}
/**
 * Words that give the hidden material away in thinking or text. Broad on purpose: a
 * flag only sends the passage to the editor, which keeps it when it is innocent.
 */
export const LEAK =
  /\b(reference|references|the finished|finished (?:file|files|version|project|piece|source|css|html|one)|original (?:file|source|project)|byte[- ]?(?:for[- ]byte|exact|identical)|identical to|the brief|this note|cheat ?sheet|target (?:file|source|values)|the dataset|core values|its (?:full )?(?:plan|skeleton|outline|source)|reconstruct\w*|recreat\w*|stage \d|stages|the plan says|plan says|the spec|given (?:to me|values|source|css)|was given|i was given|provided (?:file|source|values|css)|never seen|playing a model|aside|revealed|reveal|the final (?:file|files|version|css|html|source|one)|the original|the target|as specified|the given|what i was given|the pictures|the frames show|match(?:es|ing)? (?:the|exactly)|diff(?:s|ing)? (?:against|with)|compare (?:tool|command|script|check|run|passed|says|lists)|the compare|no stretch|stretch(?:es)? (?:differ|where|left)|piece matches|it matches)\b/i;

/*
 * A THOUGHT ABOUT A CONVERSATION THAT IS NOT THERE. MEASURED 2026-11-26 (QFN on Strata,
 * the 9-second ad and the 45-second film): mid-work or first thing, a thinking block
 * answers a "system-instruction-style message" — "There's no actual task to work on",
 * "The user hasn't asked anything yet" — while the calls beside it do the task. No
 * leak word is in it, so the cleaner passed it; a student would learn to think nonsense.
 */
export const PHANTOM =
  /\b(?:there(?:'s| is) no (?:actual |real )?(?:task|question|request)(?: or (?:question|task))?(?: yet| here| to work on)?[.,;]|(?:the user|they) (?:hasn'?t|has not) asked (?:anything|a question)|system[- ]instruction(?:-style)? message|just (?:setup|system) (?:context|instructions)|acknowledg(?:e|ed|ing) (?:the )?(?:system )?instructions)/i;
/*
 * SEEN BEFORE THE AGENT LOOKED. MEASURED 2026-11-27 (b5-s, the logo outro): the first
 * thought, before any render or look, said "Here the arrangement appears as…", "Pieces
 * with the shapes seen", "In the frame, the top-left piece is rounded…" and "frames
 * 3.25–5.75 are static hold": the hidden pictures, described. The editor took out "the
 * plan says" and the judge passed the rest. Before the agent's first look at its own
 * output these words can only be about the hidden pictures, so they flag the part and
 * a rewrite is clean only without them.
 */
export const SEEN =
  /\b(?:in the (?:first |last |final |opening |closing )?frames?\b|frames? \d+(?:\.\d+)?\s*(?:s\b|[-–]|to\b)|shapes? seen|(?:is|are|was|were) seen|appears? as\b|arrangement appears|as (?:seen|shown)\b|the (?:pictures?|images?|snapshots?|screenshots?) (?:shows?|has|have)\b|on screen at \d|the (?:frame|screen) (?:is|was|shows?|has)\b|at \d+(?:\.\d+)?\s*s,? (?:the )?(?:frame|screen)\b|looking at the frames?|look at the frames?)/i;
/** Short phantom thoughts go whole; a longer one is edited like a leak. */
const PHANTOM_DROP_MAX = 1500;

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d = undefined) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);

/*
 * `--until N`: only the session's first N entries. A run stopped at the end of the
 * turn that matters (the probe would send more "keep going" turns) can carry a
 * trigger and a partial reply after it; both scan and build drop them the same way.
 */
function readSession(file) {
  const all = readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l));
  const i = args.indexOf('--until');
  return i >= 0 ? all.slice(0, Number(args[i + 1])) : all;
}
const textOf = (content) =>
  typeof content === 'string'
    ? content
    : (content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('');
const pad = (n) => String(n).padStart(3, '0');

/**
 * The brief promises the model that text inside <aside>…</aside> in its thinking is
 * cut, so it can compare with the hidden pictures there. An aside left open runs to
 * the end of the part. Returns the cleaned text and how many asides went.
 */
/* The server's thinking cap closes a long thought with a line of its own (Strata's, and
   the app's REASONING_BUDGET_MESSAGE): not the model's words, and a student that learns
   them says them unprompted. MEASURED (staged r2): 4 of 20 thoughts. */
const CAP_LINES = [
  /\s*I have thought about this long enough; time to give my answer\.\s*/g,
  /\s*Okay, I've been thinking about this for a long while now\. I have enough to go on, so I'll stop here and act on the best plan I have\.\s*/g,
];
export function stripAsides(t) {
  let n = 0;
  for (const r of CAP_LINES) t = t.replace(r, '\n');
  const out = t
    .replace(/<aside>[\s\S]*?(?:<\/aside>|$)/gi, () => {
      n += 1;
      return '';
    })
    .replace(/<\/aside>/gi, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: out, asides: n };
}

/** Steps, cuts and leaks of a run. Pure over the entries. */
export function analyse(entries) {
  const cut = new Set();
  const cutCalls = new Set();
  const steps = [];
  let userPrompt = null;
  let asides = 0;
  const tainted = [];
  const copiedIn = [];
  for (const e of entries) {
    const m = e.message;
    if (
      e.type === 'custom' &&
      e.customType === 'harness/loop' &&
      e.data?.cause === 'reconstruct-too-much'
    )
      cut.add(e.id);
    if (!m) continue;
    if (m.role === 'user') {
      const t = textOf(m.content).trim();
      if (userPrompt === null) userPrompt = t;
      // startsWith: the app appends its <canvas_state> note to a user message.
      else if (t.startsWith(TRIGGER)) {
        cut.add(e.id);
        /* …with the "done" reply just before it (no tool call: the end of a stage, or a
           stop short of the finish), so the chat reads as one turn, as the dataset
           builder does (build_dataset.mjs). */
        const before = steps.at(-1);
        if (before !== undefined && before.calls.length === 0 && before.hadNoCalls === true) {
          steps.pop();
          cut.add(before.id);
        }
      }
    }
    if (m.role === 'assistant') {
      const calls = (m.content ?? []).filter((c) => c.type === 'toolCall');
      const hidden = (t) =>
        TOUCHES_REFERENCE.test(t) || HIDDEN_TOOLING.test(t) || tainted.some((r) => r.test(t));
      const dropped = calls.filter((c) => hidden(JSON.stringify(c.arguments ?? {})));
      for (const c of dropped) {
        cutCalls.add(c.id);
        const a = c.arguments ?? {};
        const cmd = String(a.command ?? a.path ?? JSON.stringify(a));
        tainted.push(...madeBy(cmd));
        /* A hidden file written into the workspace is a broken run, not a cut. Judged
           per piece of the command: MEASURED 2026-11-27 (b7-l), `motion render … >
           .logs/render6.log & …; <reference>/compare film.mp4` wrote the render's own
           log, and the whole command touching the hidden folder made it "copied in". */
        for (const piece of cmd.split(/\n|;|&&|\|\||(?<![>&0-9])&(?![>&])/)) {
          const into = TOUCHES_REFERENCE.test(piece) ? piece.match(INTO_WORKSPACE) : null;
          if (into) copiedIn.push({ step: steps.length, target: into[1] });
        }
      }
      const kept = calls.filter((c) => !cutCalls.has(c.id));
      const th = stripAsides(
        (m.content ?? [])
          .filter((c) => c.type === 'thinking')
          .map((c) => c.thinking)
          .join('\n\n'),
      );
      const tx = stripAsides(
        (m.content ?? [])
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('\n\n'),
      );
      asides += th.asides + tx.asides;
      const think = th.text;
      const text = tx.text;
      // A step whose every call was cut and that says nothing goes whole, thinking too.
      if (calls.length > 0 && kept.length === 0 && text.trim() === '') {
        cut.add(e.id);
        continue;
      }
      steps.push({
        id: e.id,
        think,
        text,
        calls: kept.map((c) => ({ id: c.id, name: c.name, arguments: c.arguments })),
        hadNoCalls: calls.length === 0,
      });
    }
    if (m.role === 'toolResult' && cutCalls.has(m.toolCallId)) {
      cut.add(e.id);
      // What it printed under /tmp (a loop's `$f` outputs, listed).
      tainted.push(...[...textOf(m.content).matchAll(TMP_PATH)].map((x) => taintPattern(x[0])));
    }
  }
  const leaks = [];
  let looked = false;
  for (const [i, s] of steps.entries()) {
    for (const part of ['think', 'text']) {
      const t = s[part];
      if (!t) continue;
      const hits = [...t.matchAll(new RegExp(LEAK.source, 'gi'))].map((h) => h[0]);
      if (!looked) hits.push(...[...t.matchAll(new RegExp(SEEN.source, 'gi'))].map((h) => h[0]));
      if (hits.length > 0)
        leaks.push({
          step: i,
          id: s.id,
          part,
          hits: [...new Set(hits.map((h) => h.toLowerCase()))],
        });
    }
    // The thinking comes before the step's calls, so a look in this step counts from the next.
    if (s.calls.some(ownLook)) looked = true;
    const a = JSON.stringify(s.calls.map((c) => c.arguments));
    const hits = [...a.matchAll(new RegExp(LEAK.source, 'gi'))].map((h) => h[0]);
    if (hits.length > 0)
      leaks.push({
        step: i,
        id: s.id,
        part: 'calls',
        hits: [...new Set(hits.map((h) => h.toLowerCase()))],
      });
  }
  return { userPrompt, steps, cut: [...cut], cutCalls: [...cutCalls], leaks, asides, copiedIn };
}

/**
 * HOW THE TRACE READS (the user's definition of a good trajectory, 2026-11-25): a
 * line to the person every few calls, one thing at a time, few mistakes and quick
 * fixes, looking at the work, the app's tools rather than home-made ones, a clear
 * presentation at the end. Measured on the kept steps; pure.
 */
export function quality(entries, a) {
  const kept = new Set(a.steps.map((s) => s.id));
  const results = new Map();
  for (const e of entries) {
    const m = e.message;
    if (m?.role === 'toolResult') results.set(m.toolCallId, m);
  }
  let sinceMessage = 0;
  let longestSilence = 0;
  let messages = 0;
  let calls = 0;
  let errors = 0;
  const fixLatency = [];
  let openError = null;
  let looks = 0;
  let renders = 0;
  const homemade = [];
  let presented = false;
  for (const s of a.steps) {
    if (s.text.trim().length > 0) {
      messages += 1;
      sinceMessage = 0;
    }
    for (const c of s.calls) {
      calls += 1;
      sinceMessage += 1;
      longestSilence = Math.max(longestSilence, sinceMessage);
      const args = JSON.stringify(c.arguments ?? {});
      const r = results.get(c.id);
      const failed =
        r?.isError === true ||
        /Command exited with code [1-9]|Error:|not found|No such file/i.test(
          textOf(r?.content ?? ''),
        );
      if (failed) {
        errors += 1;
        if (openError === null) openError = calls;
      } else if (openError !== null) {
        fixLatency.push(calls - openError);
        openError = null;
      }
      if (c.name === 'read' && /\.(png|jpe?g|webp)/i.test(args)) looks += 1;
      if (/motion (render|look)|snapshot|qlmanage|browser snapshot/.test(args)) renders += 1;
      // Only the file a call writes or the command it runs: a composition's own text
      // mentioning a "preview" is not a home-made tool.
      const where = String(
        c.arguments?.path ?? c.arguments?.file_path ?? c.arguments?.command ?? '',
      );
      if (
        /(preview|runner|server|harness)[\w-]*\.(html|js|py|mjs)\b|http\.server|npx (serve|http-server)|python3? -m http/.test(
          where,
        )
      )
        homemade.push(where.split('\n')[0].slice(0, 80));
      if (/coordinate present/.test(args)) presented = true;
    }
  }
  const last = [...a.steps].reverse().find((s) => s.text.trim().length > 0);
  return {
    steps: a.steps.length,
    calls,
    messages,
    callsPerMessage: messages ? +(calls / messages).toFixed(1) : null,
    longestSilence,
    errors,
    meanFixLatency: fixLatency.length
      ? +(fixLatency.reduce((x, y) => x + y, 0) / fixLatency.length).toFixed(1)
      : null,
    unfixedError: openError !== null,
    looks,
    renders,
    homemadeTools: homemade.length,
    homemadeExamples: homemade.slice(0, 5),
    presented,
    finalMessageChars: last ? last.text.length : 0,
  };
}

if (cmd === 'scan') {
  const [, sessionFile, out] = args;
  const entries = readSession(sessionFile);
  const a = analyse(entries);
  mkdirSync(out, { recursive: true });
  const resultOf = new Map(
    entries
      .filter((e) => e.message?.role === 'toolResult')
      .map((e) => [e.message.toolCallId, textOf(e.message.content)]),
  );
  for (const [i, s] of a.steps.entries()) {
    if (s.calls.length)
      writeFileSync(
        path.join(out, `${pad(i)}.results.txt`),
        s.calls
          .map((c) => `## ${c.name}\n${(resultOf.get(c.id) ?? '(no result)').slice(0, 2000)}`)
          .join('\n\n'),
      );
    if (s.think) writeFileSync(path.join(out, `${pad(i)}.think.md`), s.think);
    if (s.text) writeFileSync(path.join(out, `${pad(i)}.text.md`), s.text);
    if (s.calls.length)
      writeFileSync(path.join(out, `${pad(i)}.calls.json`), JSON.stringify(s.calls, null, 1));
  }
  writeFileSync(path.join(out, 'prompt.md'), a.userPrompt ?? '');
  writeFileSync(path.join(out, 'steps.json'), JSON.stringify(a.steps.map((s) => s.id)));
  writeFileSync(
    path.join(out, 'cuts.json'),
    JSON.stringify({ entries: a.cut, calls: a.cutCalls }, null, 1),
  );
  writeFileSync(path.join(out, 'leaks.json'), JSON.stringify(a.leaks, null, 1));
  const q = quality(entries, a);
  writeFileSync(path.join(out, 'quality.json'), JSON.stringify(q, null, 1));
  console.log(JSON.stringify(q));
  const parts = a.leaks.reduce((n, l) => ({ ...n, [l.part]: (n[l.part] ?? 0) + 1 }), {});
  console.log(
    JSON.stringify({
      steps: a.steps.length,
      cutEntries: a.cut.length,
      cutCalls: a.cutCalls.length,
      asides: a.asides,
      copiedIn: a.copiedIn,
      leakyParts: a.leaks.length,
      byPart: parts,
    }),
  );
}

const EDIT_RULES = `You edit one step of an AI agent's working notes so the step can be used as a training example.

While working, the agent was secretly given extra material that will NOT be in the training example: a plan of the piece, exact values, a finished version, pictures of a finished version. The example must read as if the agent had only the person's request and what its own tools showed it. Edit the notes so nothing in them depends on or mentions that hidden material:

1. Delete every sentence about the hidden material or the setup: "the reference", "the finished file/version/source/CSS", "byte-identical", "matching the files", "the plan/spec/brief/note says", "stage N", "revealed", "the dataset", "asides", "I was given", "I should not mention", "playing a model", "recreate/reconstruct".
2. Where a value or a decision is credited to the hidden material ("the finished CSS puts the logo at 880px"), restate it as the agent's own decision, or as following from the person's request or from what the agent saw in its own renders ("I'll centre the logo: left 880px").
3. Where the agent says it looked at pictures of the finished version, make it about its own render if the notes show it rendered and looked; otherwise make it a plain design decision.
4. Add no new facts, numbers, plans or file names: only what is already in the notes or in the tool calls shown below.
5. Keep everything else exactly: same words, order, language, tone and roughly the same length. Do not summarise, do not add commentary.
6. Also delete reactions to errors, results, files or pictures that the earlier steps (shown) do not contain: they came from hidden steps.
7. If nothing natural is left, write one short sentence about what the agent does next (from the tool calls).

Output only the edited notes, nothing else.`;

/* Has the agent looked at its own output before a step? MEASURED 2026-11-27 (the
   9-second ad, b1-m): a rewrite of step 1 kept "Indeed at 7.75 s: rank 1 aligns with
   Your brand… In the final frame…" and the judge called it clean, seeing two earlier
   steps that showed no render. Without a look at its own work, such a fact came from
   the hidden pictures. */
function ownLook(c) {
  const a = JSON.stringify(c.arguments ?? {});
  if (/\/reference\//.test(a)) return false;
  if (c.name === 'bash')
    return /\bmotion (look|render|check)\b|\bsnapshot\b|\bffmpeg\b|\bqlmanage\b/.test(a);
  return c.name === 'read' && /\.(png|jpe?g|webp|gif|mp4)"/i.test(a);
}
/** The two kept steps before one: what the agent did and saw, as the example shows it. */
function earlierSteps(out, step) {
  const read = (f) =>
    existsSync(path.join(out, f)) ? readFileSync(path.join(out, f), 'utf8') : '';
  const parts = [];
  for (const k of [step - 2, step - 1]) {
    if (k < 0) continue;
    const calls = read(`${String(k).padStart(3, '0')}.calls.json`);
    const shown = calls
      ? JSON.parse(calls)
          .map((c) => `${c.name} ${JSON.stringify(c.arguments ?? {}).slice(0, 300)}`)
          .join('\n')
      : '(no tool calls)';
    parts.push(
      `Step ${k}: calls\n${shown}\nresults\n${read(`${String(k).padStart(3, '0')}.results.txt`).slice(0, 1500) || '(none)'}`,
    );
  }
  return parts.join('\n\n') || '(this is the first step)';
}

function lookedLine(out, step) {
  for (let k = step - 1; k >= 0; k--) {
    const f = path.join(out, `${String(k).padStart(3, '0')}.calls.json`);
    if (existsSync(f) && JSON.parse(readFileSync(f, 'utf8')).some(ownLook)) {
      return `The agent last looked at its own output at step ${k}.`;
    }
  }
  return 'Before this step the agent has NOT yet rendered or looked at any of its own output.';
}

const JUDGE_RULES = `You check one step of an AI agent's working notes for a training dataset. The example contains only the person's request and the agent's own work: its files, commands and their output, its renders, snapshots and contact sheets, frames it pulled from its own video, measurements of its own output.

While working, the agent was secretly given extra material that is NOT in the example: a written plan or spec of the piece, its exact values, a finished copy of the source, and pictures of a finished version kept in a folder named "reference".

Answer LEAK only if the notes
- mention that material: a reference, the finished / original / target version, a plan, spec, brief or stage given to it, a compare or check tool it was given and what that tool said ("no stretch differs", "compare passed"), being told or given something, matching or copying something; or
- describe what the finished version or its pictures look like or contain ("in the reference the glow is wider", "the target tagline is 598 px wide").

- state as already seen or confirmed how the piece looks at a moment ("at 7.75 s rank 1 aligns with…", "in the final frame the labels stay…", "layout confirmed") while the agent has not yet rendered or looked at any of its own output: such facts can only have come from the hidden pictures. Said as the agent's own plan or decision ("rank labels stay put while the rows move down") it is CLEAN.

Everything about the agent's OWN work is CLEAN: looking at or re-rendering its own frames and snapshots, measuring its own render, the values and timings it chose, design judgements ("it should crest as the pieces gather"), plans, and errors its own commands hit. When unsure, answer CLEAN.

Reply with exactly one line: "CLEAN", or "LEAK: <the shortest quote that leaks>".`;

async function callModel(endpoint, model, key, system, user) {
  const res = await fetch(`${endpoint.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 4096,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      chat_template_kwargs: { enable_thinking: false },
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  return String(j.choices?.[0]?.message?.content ?? '').trim();
}

if (cmd === 'edit') {
  const [, out] = args;
  const endpoint = opt('--endpoint');
  const model = opt('--model');
  const keyFile = opt('--key-file');
  const key = keyFile ? readFileSync(keyFile, 'utf8').trim() : undefined;
  const leaks = JSON.parse(readFileSync(path.join(out, 'leaks.json'), 'utf8'));
  const prompt = readFileSync(path.join(out, 'prompt.md'), 'utf8');
  /* THE JUDGE: the regex sees words; a leak can be a thought with none of them ("the
     container is scaled up 1.15, so…" said as knowledge). Every thinking and text part
     the regex passed is read by the teacher model, which quotes any leak. */
  const read = (f) =>
    existsSync(path.join(out, f)) ? readFileSync(path.join(out, f), 'utf8') : '';
  const earlier = (step) => earlierSteps(out, step);
  const judge = async (step, t) => {
    const looked = lookedLine(out, step);
    return callModel(
      endpoint,
      model,
      key,
      JUDGE_RULES,
      `The person's request:\n${prompt}\n\nThe agent's earlier steps (shown):\n${earlier(step)}\n\n${looked}\n\nThe notes:\n<<<\n${t.slice(0, 12000)}\n>>>`,
    );
  };
  for (const f of readdirSync(out)
    .filter((n) => /^\d{3}\.think\.md$/.test(n))
    .sort()) {
    const file = path.join(out, f);
    const t = readFileSync(file, 'utf8');
    if (!PHANTOM.test(t)) continue;
    const step = Number(f.slice(0, 3));
    if (t.length <= PHANTOM_DROP_MAX) {
      if (!existsSync(`${file}.orig`)) writeFileSync(`${file}.orig`, t);
      writeFileSync(file, '');
      process.stdout.write('p');
    } else if (!leaks.some((l) => l.step === step && l.part === 'think')) {
      leaks.push({ step, id: null, part: 'think', hits: ['phantom'] });
    }
  }
  const flagged = new Set(leaks.map((l) => `${l.step}.${l.part}`));
  const judged = [];
  for (const f of readdirSync(out)
    .filter((n) => /^\d{3}\.(think|text)\.md$/.test(n))
    .sort()) {
    const [stepS, part] = f.split('.');
    const step = Number(stepS);
    if (flagged.has(`${step}.${part}`)) continue;
    const t = readFileSync(path.join(out, f), 'utf8');
    if (t.trim().length < 20) continue;
    const verdict = await judge(step, t);
    const leak = /^LEAK/i.test(verdict.trim());
    judged.push({ step, part, leak, verdict: verdict.slice(0, 300) });
    if (leak) leaks.push({ step, id: null, part, hits: ['judge'], judge: verdict.slice(0, 300) });
    process.stdout.write(leak ? 'J' : 'j');
  }
  writeFileSync(path.join(out, 'judged.json'), JSON.stringify(judged, null, 1));
  const unresolved = [];
  const log = [];
  for (const l of leaks) {
    if (l.part === 'calls') {
      unresolved.push({ ...l, why: 'leak in a tool call: review by hand' });
      continue;
    }
    const file = path.join(out, `${pad(l.step)}.${l.part}.md`);
    const original = readFileSync(file, 'utf8');
    const callsFile = path.join(out, `${pad(l.step)}.calls.json`);
    const calls = existsSync(callsFile) ? readFileSync(callsFile, 'utf8').slice(0, 6000) : '(none)';
    let edited = original;
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const user = `The person's request:\n${prompt}\n\nThe agent's earlier steps (shown):\n${earlier(l.step)}\n\nThe tool calls this step makes (for context; do not change them):\n${calls}\n\nThe notes to edit (${l.part === 'think' ? 'the agent’s private thinking' : 'what the agent says to the person'}):\n<<<\n${attempt === 0 ? original : edited}\n>>>`;
      edited = await callModel(endpoint, model, key, EDIT_RULES, user);
      edited = edited.replace(/^<<<\n?|\n?>>>$/g, '').trim();
      // The words AND the judge: a rewrite can keep a leak in other words.
      ok =
        edited.length > 0 &&
        !LEAK.test(edited) &&
        !(SEEN.test(edited) && lookedLine(out, l.step).startsWith('Before this step')) &&
        /^CLEAN/i.test((await judge(l.step, edited)).trim());
    }
    if (!existsSync(`${file}.orig`)) writeFileSync(`${file}.orig`, original);
    /* Thinking that will not come clean goes: a step may have none, and a leak is worse
       than a gap. What the agent SAYS is left for review by hand (unresolved.json). */
    if (!ok && l.part === 'think') {
      edited = '';
      ok = true;
      log.push({ step: l.step, part: l.part, dropped: true });
    }
    writeFileSync(file, edited);
    log.push({
      step: l.step,
      part: l.part,
      before: original.length,
      after: edited.length,
      clean: ok,
    });
    if (!ok)
      unresolved.push({
        ...l,
        why: 'still flagged after 3 edits',
        hits: [...edited.matchAll(new RegExp(LEAK.source, 'gi'))].map((h) => h[0]),
      });
    process.stdout.write(ok ? '.' : '!');
  }
  writeFileSync(path.join(out, 'edits.json'), JSON.stringify(log, null, 1));
  writeFileSync(path.join(out, 'unresolved.json'), JSON.stringify(unresolved, null, 1));
  console.log(
    `\nedited ${log.length}, clean ${log.filter((x) => x.clean).length}, unresolved ${unresolved.length}`,
  );
}

/* `judge <out> 012.think 040.text …`: the judge's verdict on named parts, for checking
   the rules on a trace before a full pass. Earlier steps are not shown here. */
if (cmd === 'judge') {
  const [, out, ...parts] = args.filter(
    (a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')),
  );
  const key = opt('--key-file') ? readFileSync(opt('--key-file'), 'utf8').trim() : undefined;
  const prompt = readFileSync(path.join(out, 'prompt.md'), 'utf8');
  for (const p of parts) {
    const t = readFileSync(path.join(out, `${p}.md`), 'utf8');
    const step = Number(p.slice(0, 3));
    const v = await callModel(
      opt('--endpoint'),
      opt('--model'),
      key,
      JUDGE_RULES,
      `The person's request:\n${prompt}\n\nThe agent's earlier steps (shown):\n${earlierSteps(out, step)}\n\n${lookedLine(out, step)}\n\nThe notes:\n<<<\n${t.slice(0, 12000)}\n>>>`,
    );
    console.log(`${p}\t${v.split('\n')[0].slice(0, 160)}`);
  }
}

const CADENCE_RULES = `You write one short progress message from an AI agent to the person it is working for, at a point in the work where it has been quiet for a while.

Write what the agent would tell the person right now: what it just did or found in its earlier steps, and what it does next, in one or two plain sentences (under 45 words), first person, specific (name the piece, the value or the problem), no headings, no lists, no pleasantries.

The message is said BEFORE "the calls it makes now" run: those are what it does next ("Next I'll widen the glow to 480 px", "Now checking the frames at 1.67 s"), never something already done.

Use ONLY what the agent's own notes and its earlier steps (shown) contain. Add no facts, numbers or plans that are not there. Never mention a reference, a plan or spec given to it, a finished version, pictures of a result, stages, matching, a dataset or a brief: the person only made the request.

Output only the message.`;

/*
 * THE PERSON HEARS FROM IT EVERY FEW STEPS. The user's definition of a good trace
 * (2026-11-25): "informs the user after every few tool calls what's going on". MEASURED
 * (staged r3, QFN): 4 messages in 137 calls, one stretch of 67 — the brief's line did
 * not move it. After `edit` (so the notes are clean): in every stretch of --every calls
 * with nothing said, the step that starts new work (substantial notes, a change or a
 * render) gets a line written from its own notes and judged like any other part.
 */
if (cmd === 'cadence') {
  const [, out] = args;
  const endpoint = opt('--endpoint');
  const model = opt('--model');
  const keyFile = opt('--key-file');
  const key = keyFile ? readFileSync(keyFile, 'utf8').trim() : undefined;
  const every = Number(opt('--every', '7'));
  const read = (f) =>
    existsSync(path.join(out, f)) ? readFileSync(path.join(out, f), 'utf8') : '';
  const prompt = read('prompt.md');
  const ids = JSON.parse(read('steps.json'));
  const callsOf = (i) =>
    read(`${pad(i)}.calls.json`) ? JSON.parse(read(`${pad(i)}.calls.json`)) : [];
  const earlier = (step) =>
    [step - 2, step - 1]
      .filter((k) => k >= 0)
      .map(
        (k) =>
          `Step ${k}: calls\n${
            callsOf(k)
              .map((c) => `${c.name} ${JSON.stringify(c.arguments ?? {}).slice(0, 300)}`)
              .join('\n') || '(none)'
          }\nresults\n${read(`${pad(k)}.results.txt`).slice(0, 1200) || '(none)'}`,
      )
      .join('\n\n');
  const added = [];
  let since = 0;
  for (let i = 0; i < ids.length; i++) {
    if (read(`${pad(i)}.text.md`).trim() !== '') {
      since = 0;
      continue;
    }
    const calls = callsOf(i);
    since += calls.length;
    const notes = read(`${pad(i)}.think.md`);
    const acts = calls.some(
      (c) =>
        c.name === 'edit' ||
        c.name === 'write' ||
        /motion (render|look|check)|coordinate present/.test(JSON.stringify(c.arguments ?? {})),
    );
    /* A step whose thinking was dropped (it would not come clean) still gets its line,
       from the earlier steps and the calls it makes now: in one-turn runs a third of the
       thoughts go, and requiring notes left a lower third with one line in 28 calls. */
    if (since < every || !acts) continue;
    let line = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      line = (
        await callModel(
          endpoint,
          model,
          key,
          CADENCE_RULES,
          `The person's request:\n${prompt}\n\nThe agent's earlier steps (shown):\n${earlier(i)}\n\nThe agent's notes at this step:\n<<<\n${notes.trim() === '' ? '(none at this step)' : notes.slice(0, 8000)}\n>>>\n\nThe calls it makes now:\n${calls.map((c) => `${c.name} ${JSON.stringify(c.arguments ?? {}).slice(0, 300)}`).join('\n')}`,
        )
      )
        .replace(/^["'“]|["'”]$/g, '')
        .trim();
      const verdict = await callModel(
        endpoint,
        model,
        key,
        JUDGE_RULES,
        `The person's request:\n${prompt}\n\nThe agent's earlier steps (shown):\n${earlier(i)}\n\nThe notes:\n<<<\n${notes.slice(0, 6000)}\n\n${line}\n>>>`,
      );
      if (
        line.length > 0 &&
        line.length < 400 &&
        !LEAK.test(line) &&
        /^CLEAN/i.test(verdict.trim())
      )
        break;
      line = '';
    }
    if (line === '') continue;
    writeFileSync(path.join(out, `${pad(i)}.text.md`), line);
    added.push({ step: i, line });
    since = 0;
    process.stdout.write('+');
  }
  writeFileSync(path.join(out, 'cadence.json'), JSON.stringify(added, null, 1));
  console.log(`\nadded ${added.length} progress lines`);
}

if (cmd === 'build') {
  const [, sessionFile, out] = args;
  const home = opt('--home');
  const slug = opt('--slug');
  const workspaceSrc = opt('--workspace');
  const oldRoot = opt('--old-root'); // the run's chat folder (…/Bobble/<chat>)
  const entries = readSession(sessionFile);
  const cuts = JSON.parse(readFileSync(path.join(out, 'cuts.json'), 'utf8'));
  const stepIds = JSON.parse(readFileSync(path.join(out, 'steps.json'), 'utf8'));
  const cutSet = new Set(cuts.entries);
  const cutCalls = new Set(cuts.calls);
  const chatRoot = path.join(home, 'Bobble', slug);
  const newCwd = path.join(home, 'Bobble');
  const oldCwd = entries[0]?.cwd;
  const testHome =
    oldCwd !== undefined && path.basename(oldCwd) === 'Bobble' ? path.dirname(oldCwd) : undefined;
  const rewrite = (s) => {
    let t = s;
    for (const [from, to] of [
      [oldRoot, chatRoot],
      [oldRoot?.replace(/^\/private/, ''), chatRoot],
      [oldCwd, newCwd],
      [oldCwd?.replace(/^\/private/, ''), newCwd],
      /* The run's test home itself, one above its Bobble folder (MEASURED 2026-11-26:
         the 9-second ad cd'd to …/pd-home-deep-tasks-…/ to find its own folder). */
      [testHome, home],
      [testHome?.replace(/^\/private/, ''), home],
      /* The machine's own home, where a run reached past its test home (the motion CLI
         lives in the real ~/.cache; a teacher ran `which motion` and cd'd there). A trace
         built for another home names that home instead (lt-clean-bar, 2026-11-26). */
      // (Not for a home inside it: the paths already rewritten above would nest.)
      [
        home === os.homedir() || home.startsWith(os.homedir() + path.sep)
          ? undefined
          : os.homedir(),
        home,
      ],
    ]) {
      if (from) t = t.split(from).join(to);
    }
    return t;
  };
  const fix = (v) =>
    typeof v === 'string'
      ? rewrite(v)
      : Array.isArray(v)
        ? v.map(fix)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)]))
          : v;
  const idOf = new Map(stepIds.map((id, i) => [id, i]));
  const parentOf = new Map(entries.map((e) => [e.id, e.parentId]));
  const keptParent = (pid) => {
    let p = pid;
    while (p && cutSet.has(p)) p = parentOf.get(p);
    return p ?? null;
  };
  const newId = randomUUID();
  const outLines = [];
  for (const e of entries) {
    if (e.type === 'session') {
      outLines.push({ ...e, id: newId, cwd: newCwd });
      continue;
    }
    if (cutSet.has(e.id)) continue;
    let x = { ...e, parentId: e.parentId === undefined ? undefined : keptParent(e.parentId) };
    if (x.message?.role === 'assistant') {
      const i = idOf.get(e.id);
      const read = (part) => {
        const f = path.join(out, `${pad(i)}.${part}.md`);
        return i !== undefined && existsSync(f) ? readFileSync(f, 'utf8') : null;
      };
      const think = read('think');
      const text = read('text');
      let usedThink = false;
      let usedText = false;
      const content = [];
      for (const c of x.message.content ?? []) {
        if (c.type === 'toolCall' && cutCalls.has(c.id)) continue;
        if (c.type === 'thinking') {
          if (usedThink || think === null) continue;
          usedThink = true;
          if (think.trim() !== '') content.push({ ...c, thinking: think });
          continue;
        }
        if (c.type === 'text') {
          if (usedText || text === null) continue;
          usedText = true;
          if (text.trim() !== '') content.push({ ...c, text });
          continue;
        }
        content.push(c);
      }
      /* A line the cadence pass gave a silent step: after the thinking, before the calls. */
      if (!usedText && text !== null && text.trim() !== '') {
        const at = content.findIndex((c) => c.type === 'toolCall');
        content.splice(at < 0 ? content.length : at, 0, { type: 'text', text });
      }
      x = { ...x, message: { ...x.message, content } };
    }
    outLines.push(fix(x));
  }
  const sessionsDir = path.join(
    home,
    '.pi',
    'agent',
    'sessions',
    `--${newCwd.replace(/^\//, '').replace(/\//g, '-')}--`,
  );
  mkdirSync(sessionsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(sessionsDir, `${stamp}_${newId}.jsonl`);
  writeFileSync(target, `${outLines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  mkdirSync(chatRoot, { recursive: true });
  if (workspaceSrc) cpSync(workspaceSrc, path.join(chatRoot, 'workspace'), { recursive: true });
  const mapFile = path.join(home, '.bobble', 'chat-workspaces.json');
  const map = existsSync(mapFile) ? JSON.parse(readFileSync(mapFile, 'utf8')) : {};
  if (existsSync(mapFile)) writeFileSync(`${mapFile}.bak-${stamp}`, JSON.stringify(map, null, 2));
  map[target] = chatRoot;
  mkdirSync(path.dirname(mapFile), { recursive: true });
  writeFileSync(mapFile, JSON.stringify(map, null, 2));
  console.log(
    JSON.stringify({ session: target, chat: chatRoot, entries: outLines.length, cut: cutSet.size }),
  );
}
