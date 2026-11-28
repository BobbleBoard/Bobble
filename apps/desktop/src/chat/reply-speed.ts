/**
 * HOW FAST THIS REPLY WAS WRITTEN — its own tokens over its own decode time.
 *
 * The footer showed `status.metrics.avgTps` under every reply: one number for
 * the SERVER, whatever it last averaged, the same under every message of the
 * chat — and after a paced or idle stretch, "~0 tok/s" under a reply that had
 * plainly streamed (the user, 2026-10-25: "tok/s unreliable").
 *
 * A turn is several assistant messages — one per step — with tool runs and
 * prompt reads between them. Their decode windows (first token → end, stamped
 * live; see AssistantMsg) are summed, and so are their output tokens, so the
 * waits between steps never count as writing. A reply read back from disk has
 * no windows and gets no figure: a rate nobody measured is not shown. Pure.
 */
import type { ChatMsg } from '@bobble/engine';

/** Below this much writing a rate is noise (a few tokens in a few ms). */
const MIN_DECODE_MS = 400;
const MIN_TOKENS = 8;

export function replyTokensPerSecond(group: readonly ChatMsg[]): number | undefined {
  let tokens = 0;
  let ms = 0;
  for (const m of group) {
    if (m.kind !== 'assistant') continue;
    const out = m.usage?.output;
    if (m.firstTokenAt === undefined || m.endedAt === undefined || out === undefined) continue;
    const span = m.endedAt - m.firstTokenAt;
    if (!(span > 0) || !(out > 0)) continue;
    tokens += out;
    ms += span;
  }
  if (ms < MIN_DECODE_MS || tokens < MIN_TOKENS) return undefined;
  return tokens / (ms / 1000);
}

/**
 * WHAT A REPLY COST, for the message bar's info button (D50, the user
 * 2026-11-27): "avg prefill speed, decode, time per turn avg, total time,
 * tokens, compacts (only if >0)".
 *
 * A reply is several model calls (steps). Each step's request starts when what
 * it was waiting on arrived — the person's message for the first, the last tool
 * result of the step before for the rest (or that step's end, if it called
 * nothing) — and it reads its prompt until its first token (PREFILL), then
 * writes until it ends (DECODE). Prefill counts the tokens the server actually
 * read (`usage.input`; what came from its cache is `cacheRead`). A figure
 * nobody measured (a transcript read back from disk) is left out. Pure.
 */
export interface ReplyStats {
  /** Prompt tokens read per second, over the steps that read any. */
  prefillTps?: number;
  /** Tokens written per second (the bar's old figure). */
  decodeTps?: number;
  /** Model calls in this reply, and their mean time (request to end). */
  steps: number;
  stepMsAvg?: number;
  /** From the person's message to the reply's end. */
  totalMs?: number;
  /** Tokens read fresh, read from cache, and written. */
  inTokens: number;
  cachedTokens: number;
  outTokens: number;
  /** Compactions that finished while it was being written. */
  compactions: number;
}

export function replyStats(
  group: readonly ChatMsg[],
  opts: {
    /** When the message this reply answers was sent. */
    startAt?: number;
    /** When a tool call's result arrived. */
    resultAt?: (callId: string) => number | undefined;
    compactedAt?: readonly number[];
  } = {},
): ReplyStats {
  const steps = group.filter((m) => m.kind === 'assistant');
  let prevEnd: number | undefined;
  let prevCalls: string[] = [];
  let preTokens = 0;
  let preMs = 0;
  let stepMs = 0;
  let timed = 0;
  let inTokens = 0;
  let cachedTokens = 0;
  let outTokens = 0;
  let firstStart: number | undefined;
  let lastEnd: number | undefined;
  steps.forEach((m, i) => {
    if (m.kind !== 'assistant') return;
    const results = prevCalls
      .map((id) => opts.resultAt?.(id))
      .filter((t): t is number => t !== undefined);
    const start = i === 0 ? opts.startAt : results.length > 0 ? Math.max(...results) : prevEnd;
    if (i === 0) firstStart = start;
    const u = m.usage;
    if (u !== undefined) {
      inTokens += u.input;
      cachedTokens += u.cacheRead;
      outTokens += u.output;
    }
    if (start !== undefined && m.firstTokenAt !== undefined && u !== undefined && u.input > 0) {
      const ms = m.firstTokenAt - start;
      if (ms > 0) {
        preMs += ms;
        preTokens += u.input;
      }
    }
    if (start !== undefined && m.endedAt !== undefined && m.endedAt > start) {
      stepMs += m.endedAt - start;
      timed++;
    }
    if (m.endedAt !== undefined) lastEnd = m.endedAt;
    prevEnd = m.endedAt ?? prevEnd;
    prevCalls = m.blocks.flatMap((b) => (b.type === 'toolCall' ? [b.id] : []));
  });
  const decodeTps = replyTokensPerSecond(group);
  const begin = opts.startAt ?? firstStart;
  const totalMs =
    begin !== undefined && lastEnd !== undefined && lastEnd > begin ? lastEnd - begin : undefined;
  const end = lastEnd;
  const compactions =
    begin !== undefined && end !== undefined
      ? (opts.compactedAt ?? []).filter((t) => t >= begin && t <= end).length
      : 0;
  return {
    ...(preMs >= 50 && preTokens >= 16 ? { prefillTps: preTokens / (preMs / 1000) } : {}),
    ...(decodeTps !== undefined ? { decodeTps } : {}),
    steps: steps.length,
    ...(timed > 0 ? { stepMsAvg: stepMs / timed } : {}),
    ...(totalMs !== undefined ? { totalMs } : {}),
    inTokens,
    cachedTokens,
    outTokens,
    compactions,
  };
}

const seconds = (ms: number): string =>
  ms < 10_000
    ? `${(ms / 1000).toFixed(1)} s`
    : ms < 120_000
      ? `${Math.round(ms / 1000)} s`
      : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
const count = (n: number): string =>
  n < 1000 ? String(n) : n < 10_000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n / 1000)}k`;

/** The info card's rows, in words; a row with nothing measured is left out. */
export function replyStatRows(st: ReplyStats): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  if (st.prefillTps !== undefined)
    rows.push({ label: 'Prefill', value: `${Math.round(st.prefillTps)} tok/s` });
  if (st.decodeTps !== undefined)
    rows.push({ label: 'Decode', value: `${Math.round(st.decodeTps)} tok/s` });
  if (st.stepMsAvg !== undefined && st.steps > 1) {
    rows.push({ label: 'Per step', value: `${seconds(st.stepMsAvg)} avg · ${st.steps} steps` });
  }
  if (st.totalMs !== undefined) rows.push({ label: 'Total', value: seconds(st.totalMs) });
  if (st.inTokens + st.cachedTokens + st.outTokens > 0) {
    const read = st.inTokens + st.cachedTokens;
    rows.push({
      label: 'Tokens',
      value:
        `${count(read)} in` +
        (st.cachedTokens > 0 ? ` (${count(st.cachedTokens)} cached)` : '') +
        ` · ${count(st.outTokens)} out`,
    });
  }
  if (st.compactions > 0) {
    rows.push({
      label: 'Compacted',
      value: st.compactions === 1 ? 'once' : `${st.compactions} times`,
    });
  }
  return rows;
}
