/**
 * LOOP REPAIR: catch a model going round a few commands, and take the loop out of
 * what it reads before the next request.
 *
 * MEASURED (Inkling-2-Mini, a motion graphic, 2026-11-25): with every new result
 * blanked by an overflow trim (since fixed), it ran `motion render --help` 30 times,
 * `ls renders/` 20, a render 18 and `motion look` 16, a rotation of three or four
 * commands. Each result carried "you have now run this exact command N times" and
 * each step answered with the same sentence, "present the result with `coordinate
 * present`", then ran one of the same commands again. The per-command notice never
 * broke it: the cycle was across commands, and thirty copies of the loop stayed in
 * the context, which is what holds a small model in it.
 *
 * So this works on the conversation itself, before each model call (pi's `context`
 * hook): it finds the trailing run of calls drawn from the same two or three
 * commands, keeps the FIRST call of each with its real result, drops the repeats,
 * and adds one note that lists what each command returned, says the tools work,
 * and names the step the model kept announcing. Only what the model reads changes;
 * the session and the chat keep every step. A loop that survives repairs gets a
 * plain instruction to stop and give its answer.
 *
 * Pure and structural (message shapes, no pi imports) so it unit-tests in Node.
 */

import { harnessTag } from '../state.js';

/** A message as pi's `context` hook hands it over (structural). */
export interface LoopMessage {
  readonly role?: string;
  readonly content?: unknown;
  readonly toolCallId?: string;
  readonly [k: string]: unknown;
}

interface CallInfo {
  /** Index of the assistant message that made the call. */
  readonly msg: number;
  readonly id: string;
  readonly name: string;
  readonly args: unknown;
  /** The command, collapsed: digits folded, so `--at 24.5` and `--at 26.5` match. */
  readonly sig: string;
  /** The result as it is (whitespace collapsed), with the harness's repeat notice removed. */
  readonly res: string;
  /** The result as the model read it, notice removed. */
  readonly resultText: string;
}

/** How many trailing calls are looked at. */
export const LOOP_WINDOW = 12;
/** A window this full of at most this many distinct commands is a loop. */
export const LOOP_MIN_CALLS = 9;
export const LOOP_MAX_DISTINCT = 3;
/** The same visible sentence this many steps running is a loop by itself. */
export const ECHO_STEPS = 3;
/** Looped calls after which the note stops suggesting and says to finish. */
export const STOP_AFTER_CALLS = 36;

/** The tool-level repeat notice (tools/repeat-notice.ts) and similar bracketed lead-ins. */
const NOTICE_RE = /^\s*\[(?:you have now run|`?[\w ]+`? has now (?:run|answered))[^\]]*\]\s*/i;

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .map((c) =>
            c && typeof c === 'object' && (c as { type?: string }).type === 'text'
              ? String((c as { text?: unknown }).text ?? '')
              : '',
          )
          .join('\n')
      : '';

const fold = (s: string): string =>
  s
    .replace(/\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim();

function commandOf(name: string, args: unknown): string {
  if (args && typeof args === 'object') {
    const a = args as Record<string, unknown>;
    if (typeof a.command === 'string') return a.command;
    if (typeof a.path === 'string') return `${name} ${a.path}`;
  }
  return `${name} ${JSON.stringify(args ?? {})}`;
}

/** The visible words of an assistant message. */
function saidIn(m: LoopMessage): string {
  if (!Array.isArray(m.content)) return '';
  return m.content
    .map((c) =>
      c && typeof c === 'object' && (c as { type?: string }).type === 'text'
        ? String((c as { text?: unknown }).text ?? '')
        : '',
    )
    .join(' ')
    .trim();
}

/** Calls of the current turn (after the last user message), with their results. */
function turnCalls(messages: readonly LoopMessage[]): { calls: CallInfo[]; turnStart: number } {
  let turnStart = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'user') {
      turnStart = i + 1;
      break;
    }
  }
  const results = new Map<string, string>();
  for (let i = turnStart; i < messages.length; i++) {
    const m = messages[i];
    if (m?.role === 'toolResult' && typeof m.toolCallId === 'string') {
      results.set(m.toolCallId, textOf(m.content).replace(NOTICE_RE, ''));
    }
  }
  const calls: CallInfo[] = [];
  for (let i = turnStart; i < messages.length; i++) {
    const m = messages[i];
    if (m?.role !== 'assistant' || !Array.isArray(m.content)) continue;
    for (const c of m.content as {
      type?: string;
      id?: string;
      name?: string;
      arguments?: unknown;
    }[]) {
      if (c?.type !== 'toolCall' || typeof c.id !== 'string' || !results.has(c.id)) continue;
      const name = String(c.name ?? '');
      const resultText = results.get(c.id) ?? '';
      calls.push({
        msg: i,
        id: c.id,
        name,
        args: c.arguments,
        sig: `${name}: ${fold(commandOf(name, c.arguments))}`,
        // Results compared as they are: reading frame 4 and then frame 5 folds to the
        // same command but not the same answer (MEASURED: folded results read a model
        // checking its own frames as a loop and rewound it, 2026-11-25).
        res: resultText.replace(/\s+/g, ' ').trim(),
        resultText,
      });
    }
  }
  return { calls, turnStart };
}

export interface LoopFinding {
  /** Index of the first assistant message of the loop. */
  readonly from: number;
  /** The looped calls, oldest first. */
  readonly calls: readonly CallInfo[];
  /** How many times each looped command ran in the whole turn (by its folded form). */
  readonly ranInTurn: ReadonlyMap<string, number>;
  /** The repeated sentence, when the steps kept saying one. */
  readonly echo?: string;
}

/** The trailing loop of the current turn, or null. */
export function findLoop(messages: readonly LoopMessage[]): LoopFinding | null {
  const { calls, turnStart } = turnCalls(messages);

  // The same visible sentence, ECHO_STEPS assistant messages running.
  const said: { i: number; s: string }[] = [];
  for (let i = turnStart; i < messages.length; i++) {
    const m = messages[i];
    if (m?.role === 'assistant') said.push({ i, s: fold(saidIn(m)) });
  }
  let echo: string | undefined;
  let echoFrom: number | undefined;
  const lastSaid = said.at(-1)?.s ?? '';
  if (lastSaid.length >= 20) {
    let k = said.length - 1;
    while (k >= 0 && said[k]?.s === lastSaid) k--;
    if (said.length - 1 - k >= ECHO_STEPS) {
      echo = saidIn(messages[said[k + 1]?.i ?? 0] ?? {});
      echoFrom = said[k + 1]?.i;
    }
  }

  const window = calls.slice(-LOOP_WINDOW);
  const sigs = new Set(window.map((c) => c.sig));
  const pairs = new Set(window.map((c) => `${c.sig}\u0000${c.res}`));
  const cycling =
    window.length >= LOOP_MIN_CALLS &&
    sigs.size <= LOOP_MAX_DISTINCT &&
    pairs.size <= LOOP_MAX_DISTINCT + 1;

  if (!cycling && echo === undefined) return null;

  // The loop: the trailing calls drawn from the window's commands (or the echo's steps).
  let start = calls.length;
  if (cycling) {
    while (start > 0 && sigs.has(calls[start - 1]?.sig ?? '')) start--;
  } else {
    start = calls.findIndex((c) => c.msg >= (echoFrom ?? messages.length));
    if (start < 0) return null;
  }
  const looped = calls.slice(start);
  if (looped.length === 0) return null;
  const from = Math.min(looped[0]?.msg ?? messages.length, echoFrom ?? Number.POSITIVE_INFINITY);
  const ranInTurn = new Map<string, number>();
  for (const c of calls) {
    if (looped.some((l) => l.sig === c.sig)) ranInTurn.set(c.sig, (ranInTurn.get(c.sig) ?? 0) + 1);
  }
  return { from, calls: looped, ranInTurn, ...(echo !== undefined ? { echo } : {}) };
}

/** Commands named in backticks in what the model kept saying, that it never ran. */
function announcedNotRun(echo: string | undefined, calls: readonly CallInfo[]): string[] {
  if (echo === undefined) return [];
  const named = [...echo.matchAll(/`([^`]{2,80})`/g)].map((m) => (m[1] ?? '').trim());
  const ran = calls.map((c) => commandOf(c.name, c.args));
  return [...new Set(named)].filter((n) => !ran.some((r) => r.includes(n)));
}

/** The note that stands where the loop was. */
export function loopNote(finding: LoopFinding): string {
  // Counted over the whole turn: a loop caught by its repeated sentence may hold only
  // the last few calls, while each command had run many times (MEASURED: the replay
  // of 2026-11-25 said "(1×)" for commands run a dozen times).
  const groups = new Map<string, { cmd: string; n: number; result: string }>();
  for (const c of finding.calls) {
    if (!groups.has(c.sig))
      groups.set(c.sig, {
        cmd: commandOf(c.name, c.args),
        n: finding.ranInTurn.get(c.sig) ?? 1,
        result: c.resultText,
      });
  }
  const total = [...groups.values()].reduce((sum, g) => sum + g.n, 0);
  const lines = [...groups.values()].map((g) => {
    const r = g.result.trim().replace(/\s+/g, ' ');
    return `- \`${g.cmd.slice(0, 120)}\` (${g.n}×) → ${r.length > 0 ? r.slice(0, 300) : '(no output: it ran and printed nothing)'}`;
  });
  const said = announcedNotRun(finding.echo, finding.calls);
  const stop = total >= STOP_AFTER_CALLS;
  return [
    `This turn you have run the same ${groups.size} command${groups.size === 1 ? '' : 's'} ${total} times in all, and they keep giving the same answers:`,
    ...lines,
    'These results are real and current, and the tools are working. Running them again will not change them, so the repeats have been taken out of this conversation.',
    ...(said.length > 0
      ? [
          `You said you would run ${said.map((s) => `\`${s}\``).join(' / ')} and did not: run it now, with what the results above give you.`,
        ]
      : []),
    stop
      ? 'Stop running commands now. Write your final answer: say plainly what is done, where it is, and what is not done.'
      : 'Take the next step that uses these results, a different one; or, if the work is done, give your final answer.',
  ].join('\n');
}

export interface LoopRepair {
  readonly messages: LoopMessage[];
  readonly finding: LoopFinding;
}

/**
 * The messages with the trailing loop collapsed: everything before it as it was,
 * then the first call of each looped command with its result (the repeat notice
 * removed), then the note. Null when there is no loop.
 */
export function repairLoop(messages: readonly LoopMessage[]): LoopRepair | null {
  const finding = findLoop(messages);
  if (finding === null) return null;
  const out: LoopMessage[] = messages.slice(0, finding.from);
  const seen = new Set<string>();
  const byId = new Map<string, LoopMessage>();
  for (let i = finding.from; i < messages.length; i++) {
    const m = messages[i];
    if (m?.role === 'toolResult' && typeof m.toolCallId === 'string') byId.set(m.toolCallId, m);
  }
  for (const c of finding.calls) {
    if (seen.has(c.sig)) continue;
    seen.add(c.sig);
    const original = messages[c.msg] ?? {};
    const call = (original.content as { type?: string; id?: string }[]).find((b) => b?.id === c.id);
    out.push({ ...original, content: call !== undefined ? [call] : [] });
    const result = byId.get(c.id);
    if (result !== undefined)
      out.push({ ...result, content: [{ type: 'text', text: c.resultText }] });
  }
  // The last message's time, not now: the note must read the same on every request
  // until the loop moves, or it would cost a re-read of itself each time.
  const at = messages.at(-1)?.timestamp;
  out.push({
    role: 'user',
    content: [{ type: 'text', text: harnessTag(loopNote(finding)) }],
    timestamp: at ?? 0,
  });
  return { messages: out, finding };
}

/** Rewinds a turn gets before the loop is collapsed with a note instead. */
export const MAX_REWINDS = 2;
/** The temperature of the one request after a rewind. */
export const REWIND_TEMPERATURE = 1.3;

/**
 * THE FIRST ANSWER TO A LOOP IS TO REWIND (the user, 2026-11-25: "cut back to the
 * start of the loop, run a few tokens on higher temp and then let it go"). The model
 * reads the conversation as it was just before the loop began, its next request runs
 * once at {@link REWIND_TEMPERATURE}, and the looped steps stay out of what it reads
 * from then on. The prefix up to the loop is unchanged, so the server's cache of it
 * is reused. Only when a turn has rewound {@link MAX_REWINDS} times does the loop get
 * collapsed with a note instead ({@link repairLoop}), which past
 * {@link STOP_AFTER_CALLS} tells it to stop and answer. The session and the chat
 * keep every step; only what the model reads changes.
 *
 * Stateful (the steps it cut, the turn's rewinds), so one per conversation.
 */
export class LoopRewinder {
  #excluded = new Set<number>();
  #turn: number | undefined;
  #rewinds = 0;
  /** Set by a rewind; the next request takes it (and clears it). */
  bump = false;

  apply(messages: readonly LoopMessage[]): {
    readonly messages: LoopMessage[];
    readonly action: 'none' | 'filtered' | 'rewind' | 'repair';
    readonly finding?: LoopFinding;
  } {
    let lastUser: number | undefined;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') {
        lastUser =
          typeof messages[i]?.timestamp === 'number' ? (messages[i]?.timestamp as number) : i;
        break;
      }
    }
    if (lastUser !== this.#turn) {
      this.#turn = lastUser;
      this.#rewinds = 0;
    }
    const kept = messages.filter(
      (m) => !(typeof m.timestamp === 'number' && this.#excluded.has(m.timestamp)),
    );
    const finding = findLoop(kept);
    if (finding === null) {
      return { messages: kept, action: kept.length === messages.length ? 'none' : 'filtered' };
    }
    if (this.#rewinds < MAX_REWINDS) {
      for (const m of kept.slice(finding.from)) {
        if (typeof m.timestamp === 'number') this.#excluded.add(m.timestamp);
      }
      this.#rewinds += 1;
      this.bump = true;
      return { messages: kept.slice(0, finding.from), action: 'rewind', finding };
    }
    const repaired = repairLoop(kept);
    return repaired === null
      ? { messages: kept, action: 'filtered' }
      : { messages: repaired.messages, action: 'repair', finding };
  }
}
