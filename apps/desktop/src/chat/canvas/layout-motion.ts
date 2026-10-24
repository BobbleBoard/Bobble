/**
 * IS A COLUMN SLIDING? The CSS transitions that move the window's layout — the
 * canvas rail, the overview and the sidebar sliding open or shut — tracked so a
 * native view can tell a slide from a drag or a window resize.
 *
 * A native view paints above the DOM and moves only when an IPC lands, so
 * following a slide frame by frame shows the page jumping a frame behind its
 * border. Under a slide it is held down beneath its still and raised once, at
 * the end (NativeSurfaces #holdUntilSettled). A drag or a window resize is the
 * user's own hand, and the page follows it live, as it always has.
 */

/** Longhand names, as `TransitionEvent.propertyName` reports them. */
const LAYOUT_PROPS = new Set([
  'width',
  'height',
  'min-width',
  'max-width',
  'flex-basis',
  'flex-grow',
  'left',
  'right',
  'margin-left',
  'margin-right',
  'transform',
  'translate',
]);

/** A transition whose end never arrives stops counting after this. */
const STALE_MS = 1200;

export interface LayoutMotion {
  /** A layout transition is running on a column somewhere in the window. */
  moving: () => boolean;
  dispose: () => void;
}

export function trackLayoutMotion(doc: Document): LayoutMotion {
  const running = new Map<Element, { props: Set<string>; at: number }>();
  const onRun = (e: Event): void => {
    const { propertyName } = e as TransitionEvent;
    const el = e.target;
    if (!LAYOUT_PROPS.has(propertyName) || !(el instanceof Element) || !isColumn(el)) return;
    const entry = running.get(el) ?? { props: new Set<string>(), at: 0 };
    entry.props.add(propertyName);
    entry.at = Date.now();
    running.set(el, entry);
  };
  const onEnd = (e: Event): void => {
    const el = e.target;
    const entry = el instanceof Element ? running.get(el) : undefined;
    if (entry === undefined) return;
    entry.props.delete((e as TransitionEvent).propertyName);
    if (entry.props.size === 0) running.delete(el as Element);
  };
  doc.addEventListener('transitionrun', onRun, true);
  doc.addEventListener('transitionend', onEnd, true);
  doc.addEventListener('transitioncancel', onEnd, true);
  return {
    moving: () => {
      const now = Date.now();
      for (const [el, entry] of running) {
        if (!el.isConnected || now - entry.at > STALE_MS) running.delete(el);
      }
      return running.size > 0;
    },
    dispose: () => {
      doc.removeEventListener('transitionrun', onRun, true);
      doc.removeEventListener('transitionend', onEnd, true);
      doc.removeEventListener('transitioncancel', onEnd, true);
      running.clear();
    },
  };
}

/**
 * A column, not a control: at least half the window tall. A progress bar or a
 * chip that grows on hover changes its width too, and must not hold the page.
 */
function isColumn(el: Element): boolean {
  const tall = el.ownerDocument.defaultView?.innerHeight ?? 0;
  return el.getBoundingClientRect().height >= tall / 2;
}
