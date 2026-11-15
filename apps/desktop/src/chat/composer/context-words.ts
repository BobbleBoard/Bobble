/**
 * THE CONTEXT RING'S WORDS. The user (2026-11-14): "too many words too much complexity
 * and spacing in the context area, hover can just show no visual just some text
 * saying n/nk context n%", and on click the same text over a coloured bar, a Compact
 * button, and "nk until autocompact".
 *
 * Pure, so the hover and the click can never spell the same reading two ways.
 */
import { autoCompactAt } from '@bobble/harness/compaction-reserve';
import { formatTokens } from '../overview/context-breakdown';

/** "6.1k/16.4k context · 37%", or "Context · 37%" when the window is not known. */
export function contextLine(usedTokens: number, window: number, percent: number): string {
  const pct = `${Math.round(percent)}%`;
  if (!(window > 0)) return `Context · ${pct}`;
  return `${formatTokens(usedTokens)}/${formatTokens(window)} context · ${pct}`;
}

/** "8.2k until auto-compact"; null when the window or the count is not known. */
export function untilAutoCompact(usedTokens: number, window: number): string | null {
  const at = autoCompactAt(window);
  if (!(at > 0) || !(usedTokens > 0)) return null;
  const left = at - usedTokens;
  return left > 0 ? `${formatTokens(left)} until auto-compact` : 'Auto-compacts next turn';
}
