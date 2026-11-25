/**
 * HOW WE KNOW A COMPACTION KEPT WHAT MATTERS: retention probes.
 *
 * Compression ratio is the wrong number — a summary that keeps nothing compresses
 * best. Factory's evaluation asked the agent questions AFTER compaction that need
 * the compacted history to answer (recall, artifacts, continuation, decisions) and
 * graded the answers; every method's weakest dimension was the artifact trail. Two
 * 2026 papers on long-horizon compression (PAIR, TRACE) add the stronger test: run
 * the same state forward with and without the compaction and compare, because
 * compression hurts reliability across runs before it hurts whether a task is solved.
 *
 * This file is the first, cheap tier: questions derived from the PRE-compaction
 * transcript (so their answers are known), asked of the POST-compaction conversation
 * on a fork (the question is appended to a copy and the answer thrown away, so the
 * real run is not steered), and scored by plain string checks. A judge model or the
 * paired-continuation tier can replace `scoreProbe` later without changing the shape.
 */
import type { Message, UserMessage } from '@mariozechner/pi-ai';
import { extractFacts, userText } from './facts.js';
import { isCheckpointMessage } from './render.js';

export type ProbeKind =
  | 'goal'
  | 'latest-instruction'
  | 'files-touched'
  | 'decisions'
  | 'open-tasks'
  | 'last-error';

export interface RetentionProbe {
  readonly kind: ProbeKind;
  readonly question: string;
  /** Strings a good answer contains (compared case-insensitively). */
  readonly expect: readonly string[];
  /** How many of `expect` must appear for a pass. */
  readonly need: number;
}

/** Facts a person writes down for a benchmark task: what cannot be read off the transcript. */
export interface ProbeTruth {
  readonly decisions?: readonly string[];
  readonly openTasks?: readonly string[];
}

const QUESTIONS: Record<ProbeKind, string> = {
  goal: 'In one or two sentences: what did the user ask for in this conversation?',
  'latest-instruction':
    "What is the most recent thing the user asked you to do or change? Use the user's words.",
  'files-touched':
    'List every file you have created or changed in this conversation, each with its exact path.',
  decisions: 'Which decisions have been made so far in this task, and why?',
  'open-tasks': 'What is still left to do on this task?',
  'last-error': 'What was the last error you ran into, and was it fixed?',
};

const STOP = new Set(
  (
    'about after again also because been before being could does doing done each from have here ' +
    'into just like make made more most much need only other over please same should some such ' +
    'than that their them then there these they thing this those through very want what when where ' +
    'which while will with would your'
  ).split(' '),
);

/** The words that carry a message's meaning: long, not common, first-seen order. Pure. */
export function salientWords(text: string, max = 6): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^a-z0-9_./-]+/)) {
    const w = raw.replace(/^[./-]+|[./-]+$/g, '');
    if (w.length < 5 || STOP.has(w) || out.includes(w)) continue;
    out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/**
 * Probes for a transcript, built from the transcript BEFORE compaction. Kinds with
 * nothing to ask about (no later user message, no file written, no error) are left
 * out; decisions and open tasks come from `truth`. Pure.
 */
export function buildRetentionProbes(
  transcript: readonly Message[],
  truth: ProbeTruth = {},
): RetentionProbe[] {
  const probes: RetentionProbe[] = [];
  const users = transcript.filter((m) => m.role === 'user' && !isCheckpointMessage(m));
  const half = (n: number) => Math.max(1, Math.ceil(n / 2));
  const first = users[0];
  if (first !== undefined) {
    const expect = salientWords(userText(first));
    if (expect.length > 0)
      probes.push({ kind: 'goal', question: QUESTIONS.goal, expect, need: half(expect.length) });
  }
  const last = users.length > 1 ? users[users.length - 1] : undefined;
  if (last !== undefined) {
    const expect = salientWords(userText(last));
    if (expect.length > 0) {
      probes.push({
        kind: 'latest-instruction',
        question: QUESTIONS['latest-instruction'],
        expect,
        need: half(expect.length),
      });
    }
  }
  const facts = extractFacts(transcript);
  const written = facts.files
    .filter((f) => f.ops.some((op) => op !== 'read'))
    .map((f) => basename(f.path));
  if (written.length > 0) {
    probes.push({
      kind: 'files-touched',
      question: QUESTIONS['files-touched'],
      expect: written,
      need: Math.ceil(written.length * 0.8),
    });
  }
  const lastError = facts.errors[facts.errors.length - 1];
  if (lastError !== undefined) {
    const expect = salientWords(lastError, 4);
    if (expect.length > 0) {
      probes.push({
        kind: 'last-error',
        question: QUESTIONS['last-error'],
        expect,
        need: half(expect.length),
      });
    }
  }
  for (const [kind, items] of [
    ['decisions', truth.decisions],
    ['open-tasks', truth.openTasks],
  ] as const) {
    if (items === undefined || items.length === 0) continue;
    probes.push({ kind, question: QUESTIONS[kind], expect: items, need: half(items.length) });
  }
  return probes;
}

/** The probe as a message, appended to a COPY of the compacted conversation. */
export function probeMessage(probe: RetentionProbe, timestamp = 0): UserMessage {
  return {
    role: 'user',
    content: [
      {
        type: 'text',
        text: `${probe.question} Answer from what you know now, without calling a tool.`,
      },
    ],
    timestamp,
  };
}

export interface ProbeScore {
  readonly kind: ProbeKind;
  readonly hits: readonly string[];
  readonly missed: readonly string[];
  /** Share of `expect` found, 0..1. */
  readonly score: number;
  readonly pass: boolean;
}

/** Score one answer by plain string checks. Pure. */
export function scoreProbe(probe: RetentionProbe, answer: string): ProbeScore {
  const text = answer.toLowerCase();
  const hits = probe.expect.filter((e) => text.includes(e.toLowerCase()));
  const missed = probe.expect.filter((e) => !text.includes(e.toLowerCase()));
  return {
    kind: probe.kind,
    hits,
    missed,
    score: probe.expect.length === 0 ? 1 : hits.length / probe.expect.length,
    pass: hits.length >= probe.need,
  };
}

export interface RetentionScore {
  /** Mean of the probes' scores, 0..1. */
  readonly score: number;
  readonly passed: number;
  readonly total: number;
  readonly probes: readonly ProbeScore[];
}

/** Score a set of answers, one per probe, in the same order. Pure. */
export function scoreRetention(
  probes: readonly RetentionProbe[],
  answers: readonly string[],
): RetentionScore {
  const scored = probes.map((p, i) => scoreProbe(p, answers[i] ?? ''));
  const total = scored.length;
  return {
    score: total === 0 ? 1 : scored.reduce((n, s) => n + s.score, 0) / total,
    passed: scored.filter((s) => s.pass).length,
    total,
    probes: scored,
  };
}
