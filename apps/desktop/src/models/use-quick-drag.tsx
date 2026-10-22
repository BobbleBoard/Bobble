/**
 * DRAGGING MODELS INTO AND OUT OF THE QUICK MENU (the preset editor).
 *
 * Pointer events, not the HTML5 drag API, for three reasons that each decided
 * it on its own:
 *   - the ghost is OURS: a chip drawn in the page, following the pointer, the
 *     same shape as what it will become — not the browser's translucent
 *     snapshot of whatever row it started from;
 *   - "drag it off" needs to know where the drop landed even when it landed on
 *     nothing, which the HTML5 API reports as the same `dropEffect: none` as a
 *     cancelled drag; here Escape cancels and a release anywhere else is "off";
 *   - it is the same path for a mouse, a trackpad and a probe's mouse moves.
 *
 * A drag only starts after the pointer travels 4px, so a press on a row is
 * still a click. The click that follows a real drag is swallowed. Drop targets
 * are found by `data-qe-drop` under the pointer ("preset:<id>" or "pinned").
 * Under prefers-reduced-motion the ghost appears and leaves without motion
 * (preset-editor.css).
 */
import { type JSX, type PointerEvent, type ReactNode, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dropTargetOf, type QuickDragSource, type QuickDropTarget } from '../chat/quick-menu';
import { OrgAvatar } from '../settings/brand-icons';

/** What is being dragged, and what its ghost shows. */
export interface QuickDragItem {
  readonly source: QuickDragSource;
  readonly name: string;
  readonly org: string;
}

export interface QuickDrag {
  /** The item in the air, or null. */
  readonly active: QuickDragItem | null;
  /** The drop target under the pointer (`preset:<id>` / `pinned`), or null. */
  readonly over: string | null;
  /** onPointerDown for anything that can be dragged. */
  readonly begin: (item: QuickDragItem) => (e: PointerEvent<HTMLElement>) => void;
  /** The ghost, portalled to the body; render it once. */
  readonly ghost: ReactNode;
}

/** The pixels a press must travel before it is a drag rather than a click. */
const THRESHOLD = 4;
/** How near the scroll area's edge a held model starts scrolling it, and how fast at most. */
const EDGE = 56;
const MAX_STEP = 22;

/** The nearest ancestor that scrolls vertically. */
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  for (let n = el.parentElement; n !== null; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

export function useQuickDrag(
  onDrop: (source: QuickDragSource, target: QuickDropTarget) => void,
): QuickDrag {
  const [active, setActive] = useState<QuickDragItem | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const pos = useRef({ x: 0, y: 0 });
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  /* Moved by style, not by state: a re-render per pointer move is a frame budget
     spent on nothing. Only the target under the pointer is state. */
  const place = useCallback((): void => {
    const g = ghostRef.current;
    if (g !== null)
      g.style.transform = `translate(${pos.current.x + 14}px, ${pos.current.y + 10}px)`;
  }, []);

  const begin = useCallback(
    (item: QuickDragItem) =>
      (e: PointerEvent<HTMLElement>): void => {
        if (e.button !== 0 || e.ctrlKey || e.metaKey) return;
        // A control inside a draggable (the minus badge) stays a control.
        if ((e.target as HTMLElement).closest('[data-no-drag]') !== null) return;
        const sx = e.clientX;
        const sy = e.clientY;
        let started = false;
        let overKey: string | null = null;
        /*
         * EDGE SCROLL. The presets sit at the top of the page and the chat models
         * under them, so a model far down the list has to be carried up past the
         * fold. Holding it near the top or bottom edge of the page's scroll area
         * scrolls it, faster the closer to the edge — the Finder's rule.
         */
        const scroller = scrollParentOf(e.currentTarget);
        let raf = 0;

        const retarget = (): void => {
          const under = document.elementFromPoint(pos.current.x, pos.current.y);
          const key =
            under?.closest<HTMLElement>('[data-qe-drop]')?.getAttribute('data-qe-drop') ?? null;
          if (key !== overKey) {
            overKey = key;
            setOver(key);
          }
        };
        const edgeScroll = (): void => {
          if (scroller !== null) {
            const r = scroller.getBoundingClientRect();
            const y = pos.current.y;
            const dy =
              y < r.top + EDGE
                ? -Math.min(MAX_STEP, Math.ceil((r.top + EDGE - y) / 3))
                : y > r.bottom - EDGE
                  ? Math.min(MAX_STEP, Math.ceil((y - (r.bottom - EDGE)) / 3))
                  : 0;
            if (dy !== 0) {
              scroller.scrollTop += dy;
              retarget();
            }
          }
          raf = window.requestAnimationFrame(edgeScroll);
        };

        const move = (ev: globalThis.PointerEvent): void => {
          if (!started) {
            if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < THRESHOLD) return;
            started = true;
            document.body.dataset.qeDragging = 'true';
            window.getSelection()?.removeAllRanges();
            pos.current = { x: ev.clientX, y: ev.clientY };
            setActive(item);
            raf = window.requestAnimationFrame(edgeScroll);
          }
          pos.current = { x: ev.clientX, y: ev.clientY };
          place();
          retarget();
        };
        const swallow = (ev: MouseEvent): void => {
          ev.stopPropagation();
          ev.preventDefault();
        };
        const finish = (commit: boolean): void => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', cancel);
          window.removeEventListener('keydown', key, true);
          window.removeEventListener('dragstart', noNative, true);
          window.cancelAnimationFrame(raf);
          if (!started) return;
          delete document.body.dataset.qeDragging;
          setActive(null);
          setOver(null);
          // The click a release makes after a drag is not a click on anything.
          window.addEventListener('click', swallow, { capture: true, once: true });
          window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
          if (commit) dropRef.current(item.source, dropTargetOf(overKey));
        };
        /* The avatar inside a row is an <img>, which the browser drags natively
           — and a native drag cancels the pointer stream (pointercancel), so
           ours never started. MEASURED: the first probe's drag ended with no
           ghost. The browser's own drag is refused while ours is pending. */
        const noNative = (ev: DragEvent): void => ev.preventDefault();
        const up = (): void => finish(true);
        const cancel = (): void => finish(false);
        const key = (ev: KeyboardEvent): void => {
          if (ev.key !== 'Escape' || !started) return;
          ev.preventDefault();
          ev.stopPropagation();
          finish(false);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
        window.addEventListener('keydown', key, true);
        window.addEventListener('dragstart', noNative, true);
      },
    [place],
  );

  const ghost: JSX.Element | null =
    active === null
      ? null
      : createPortal(
          <div
            ref={(el) => {
              ghostRef.current = el;
              place();
            }}
            className="pd-qe-ghost"
            data-testid="preset-drag-ghost"
            aria-hidden="true"
          >
            <OrgAvatar org={active.org} size={18} />
            <span className="pd-qe-ghost-name">{active.name}</span>
          </div>,
          document.body,
        );

  return { active, over, begin, ghost };
}
