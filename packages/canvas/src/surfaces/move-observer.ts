/**
 * `observeMove` — call `onMove` when an element MOVES on screen, which a
 * ResizeObserver never reports: it watches the box's size, not its place.
 *
 * The user (2026-10-23): "opening the canvas and then attempting to show the
 * overview rail at the same time causes crazy flickering now". The overview
 * docks to the right of the canvas, so its slide pushes the canvas sideways at
 * a constant width; the native page placed over the canvas's slot heard
 * nothing and stayed where the last resize had put it, half over the overview.
 *
 * An IntersectionObserver whose root margin is shrunk to the element's own rect
 * sees it at a ratio of 1. Any move drops the ratio, and the observer is rebuilt
 * around the new rect (floating-ui's `autoUpdate` technique). An element that is
 * partly clipped is watched at the ratio it starts at.
 */
export function observeMove(element: Element, onMove: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  let io: IntersectionObserver | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => {
    clearTimeout(retry);
    io?.disconnect();
    io = undefined;
  };
  const watch = (threshold: number, report: boolean): void => {
    stop();
    const rect = element.getBoundingClientRect();
    if (report) onMove();
    if (rect.width === 0 || rect.height === 0) return;
    const root = document.documentElement;
    const inset = [
      rect.top,
      root.clientWidth - rect.right,
      root.clientHeight - rect.bottom,
      rect.left,
    ];
    const rootMargin = inset.map((v) => `${-Math.floor(v)}px`).join(' ');
    let first = true;
    io = new IntersectionObserver(
      (entries) => {
        const ratio = entries[0]?.intersectionRatio ?? 0;
        if (ratio !== threshold) {
          if (!first) {
            watch(1, true);
            return;
          }
          // Clipped out entirely: try again later rather than spin.
          if (ratio === 0) retry = setTimeout(() => watch(1e-7, true), 1000);
          else watch(ratio, true);
          return;
        }
        // Under load the ratio can read 1 for a box that has already moved.
        if (!first && !sameRect(rect, element.getBoundingClientRect())) {
          watch(1, true);
          return;
        }
        first = false;
      },
      { rootMargin, threshold: Math.max(0, Math.min(1, threshold)) || 1 },
    );
    io.observe(element);
  };
  watch(1, false);
  return stop;
}

function sameRect(a: DOMRect, b: DOMRect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
