/**
 * WHERE A CHAT AUTO-COMPACTS, as plain numbers — no pi import, so the renderer can
 * read the same rule the harness enforces (the composer's context popover: "nk until
 * auto-compact"). The gate itself is compaction-gate.ts.
 *
 * pi's own trigger sits at the window less 16,384; the gate holds every automatic
 * compaction until the context is within {@link compactionReserve} of the window. That
 * reserve is never more than 16,384, so the gate's line is always the later one, and
 * it is the line a chat actually compacts at.
 */

/** Headroom for the turn about to happen — the corp roles' reserve (compaction-settings.ts). */
export function compactionReserve(window: number): number {
  return Math.min(16384, Math.max(2048, Math.round(window / 8)));
}

/** The context size a chat auto-compacts above; 0 when the window is unknown. */
export function autoCompactAt(window: number): number {
  return window > 0 ? window - compactionReserve(window) : 0;
}
