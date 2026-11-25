/**
 * THE WINDOW'S OWN FREEZES, WRITTEN DOWN (electron/diagnostics/stall-log.ts has why).
 *
 * A long task of 400 ms or more — a click that would wait that long — goes to the
 * stall log with whether the window was visible and where it was (the route, not
 * what was on it). At most one line a second, so a bad minute cannot flood the file.
 */
const LONG_MS = 400;

export function watchLongTasks(): void {
  if (typeof PerformanceObserver === 'undefined') return;
  let lastSent = 0;
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration < LONG_MS) continue;
        const now = Date.now();
        if (now - lastSent < 1000) continue;
        lastSent = now;
        void window.piDesktop
          ?.invoke('app:note-stall', {
            ms: e.duration,
            visible: document.visibilityState === 'visible',
            route: window.location.hash || 'app',
          })
          .catch(() => undefined);
      }
    }).observe({ type: 'longtask', buffered: false });
  } catch {
    /* no long-task timing here: nothing to watch */
  }
}
