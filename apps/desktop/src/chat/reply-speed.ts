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
