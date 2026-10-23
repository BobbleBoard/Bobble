/**
 * A FINISHED REPLY'S SPEED, read off pi's stderr in main.
 *
 * pi's llama.cpp provider prints `[pi-tps] tok=… ms=… done=…` while a reply
 * streams (provider-llamacpp live-tps.ts); the renderer draws its live readout
 * from those lines. The inference worker's own source — the server's timing
 * line on its stderr — never arrives for the app's streamed requests
 * (MEASURED 2026-10-23: status metrics null for every reply, on both llama.cpp
 * builds), so the low-power floor had nothing to read. The finished line is
 * handed to whoever registered (llm-main: the worker records it).
 *
 * No electron here, so pi-sessions can call it in its tests.
 */
// Only the line parser: main never loads pi (crash-dialog lessons).
import { parseLiveTpsLine } from '@bobble/provider-llamacpp/live-tps';

let sink: ((tps: number) => void) | null = null;

/** Who hears a finished reply's tok/s (llm-main, once its worker is up). */
export function onReplyTps(fn: (tps: number) => void): void {
  sink = fn;
}

/** Every finished `[pi-tps]` line in `text`, as tok/s, to the sink. */
export function noteReplyTpsLines(text: string): void {
  if (sink === null || !text.includes('[pi-tps]')) return;
  for (const line of text.split('\n')) {
    const parsed = parseLiveTpsLine(line);
    // A reply too short to time says nothing about the model's speed.
    if (parsed === null || !parsed.done || parsed.ms < 300 || parsed.tokens < 8) continue;
    sink((parsed.tokens / parsed.ms) * 1000);
  }
}
