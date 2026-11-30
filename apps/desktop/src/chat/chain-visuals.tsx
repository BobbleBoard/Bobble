/**
 * THE PICTURES A CHAIN WORKED WITH — small, beside the chain, and big on request.
 *
 * The user (2026-10-08): "if there's an image/visuals of some sort worked with in
 * the thought/tool chain put on the right side of the chat area but vertically
 * in line with the tool chain a little preview of the image, hovering it shows
 * it a bit bigger and clicking on it shows it, if there's multiple, clicking on
 * it shows it with the others on the left and right" — and "in expanded tools
 * nothing should render at full size right there". Then, the same day: "hover
 * should show a larger version like shown in the image [the Claude app's
 * preview card] … the image to the left and right on the left and right greyed
 * out and cut off, just a sliver so you can click on it (hover, slight
 * highlight, click, scrolls to it as if you clicked the relevant arrow button)".
 *
 *  - `ChainThumbs` sits at the right end of the chain's summary row: up to four
 *    previews, the rest as "+N". `ChainRowThumbs` is what an expanded row shows
 *    for the pictures its call made: small previews, never the full card.
 *  - Hovering either opens `HoverPreview`: the picture large in a floating card
 *    under the thumbnail, right edges aligned, flipped above when there is no
 *    room below.
 *  - A click opens `ImageLightbox` (mounted once, App): a track with the picture
 *    in the middle and its neighbours peeking in at the window's edges, greyed
 *    and cut off. A sliver lifts under the pointer and, clicked, slides to the
 *    middle — the same move as ‹ › and the arrow keys. Esc or a click on the
 *    dim closes it.
 *  - The lightbox steps through EVERY picture of the chat, in the order the
 *    thread shows them, not only the chain it was opened from (the user,
 *    2026-11-26, D34: "the left and right arrow buttons on the bottom when
 *    expanding images should allow for flipping through the entire session's
 *    images, not isolated to a specific set of what happened just in that
 *    block"). Each chain's thumbnails register its pictures with their place on
 *    the page (`sessionPictures`); opening one starts there in the whole run.
 */
import { IconChevronLeft, IconChevronRight, IconClose } from '@bobble/ui';
import {
  type FocusEvent,
  type JSX,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { pdFileUrl } from './canvas/file-preview';

export interface ChainVisual {
  /** Absolute path of the picture. */
  readonly path: string;
  /** Its file name, for the caption and the alt text. */
  readonly name: string;
  /** The picture itself when the tool result carried it (a `read`): drawn from this,
   * not the file, so it always shows what the model saw (ToolResultMsg.images). */
  readonly src?: string;
}

/** Where to draw a visual from: the picture the result carried, else the file. */
export function visualSrc(v: ChainVisual): string {
  return v.src ?? pdFileUrl(v.path);
}

/**
 * One picture's identity: its path, and which version of it when the step carried the
 * picture itself. MEASURED 2026-11-25 (the user, D9): a model re-rendered `shot.png`
 * four times; keyed by path, the four were one entry, so the row's thumbnail showed
 * the version that step saw and the lightbox opened another (an early blank render).
 */
export function visualKey(v: ChainVisual): string {
  return v.src === undefined ? v.path : `${v.path}#${v.src.length}:${v.src.slice(-48)}`;
}

/** Files a chain can show as a picture. */
export const VISUAL_EXT = /\.(png|jpe?g|gif|webp|svg|avif|heic)$/i;

interface LightboxState {
  readonly items: readonly ChainVisual[];
  readonly index: number;
  readonly open: (items: readonly ChainVisual[], index: number) => void;
  readonly close: () => void;
  /** One picture along. Stops at either end: the track does not wrap. */
  readonly step: (by: 1 | -1) => void;
  /** How far a swipe in progress has carried the pictures, in px (negative: toward the next). */
  readonly drag: number;
  /** A swipe is under the fingers: the pictures follow it with no transition. */
  readonly dragging: boolean;
  readonly drift: (px: number) => void;
  /**
   * The swipe is over: one picture along (or back where it was), the drag gone and
   * the slide's transition back on, in ONE update — so the pictures slide from where
   * the fingers left them to their new places, never jumping first.
   */
  readonly settle: (by: 1 | -1 | 0) => void;
}

export const useLightboxStore = create<LightboxState>((set, get) => ({
  items: [],
  index: 0,
  drag: 0,
  dragging: false,
  open: (items, index) =>
    set({
      items,
      index: Math.max(0, Math.min(index, items.length - 1)),
      drag: 0,
      dragging: false,
    }),
  close: () => set({ items: [], index: 0, drag: 0, dragging: false }),
  step: (by) => {
    const { items, index } = get();
    const next = index + by;
    if (next < 0 || next >= items.length) return;
    set({ index: next });
  },
  drift: (px) => set({ drag: px, dragging: true }),
  settle: (by) => {
    const { items, index } = get();
    const next = index + by;
    set({
      index: next < 0 || next >= items.length ? index : next,
      drag: 0,
      dragging: false,
    });
  },
}));

// ── The chat's pictures, in thread order (D34) ───────────────────────────────

/** Each chain's pictures, by the chain's list, with the element that shows them. */
const chains = new Map<
  readonly ChainVisual[],
  { readonly el: HTMLElement; readonly items: readonly ChainVisual[] }
>();

/** Keep a chain's pictures on the register while its thumbnails are on the page. */
function useRegisterChain(
  chain: readonly ChainVisual[],
  items: readonly ChainVisual[],
): (el: HTMLElement | null) => void {
  const elRef = useRef<HTMLElement | null>(null);
  const itemsKey = items.map(visualKey).join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-registered when the chain's list or its pictures change.
  useEffect(() => {
    const el = elRef.current;
    if (el === null) return;
    chains.set(chain, { el, items });
    return () => {
      if (chains.get(chain)?.el === el) chains.delete(chain);
    };
  }, [chain, itemsKey]);
  return useCallback((el: HTMLElement | null) => {
    elRef.current = el;
  }, []);
}

/**
 * Every picture of the chat in the order the page shows them, and where `v` of
 * `chain` sits in it. The same picture in two chains is two places in the run,
 * so stepping never jumps back to an earlier one.
 */
export function sessionPictures(
  chain: readonly ChainVisual[],
  v: ChainVisual,
): { items: readonly ChainVisual[]; index: number } | null {
  const shown = [...chains.entries()]
    .filter(([, c]) => c.el.isConnected)
    .sort(([, a], [, b]) =>
      a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
  const items: ChainVisual[] = [];
  let index = -1;
  for (const [list, c] of shown) {
    if (list === chain && index === -1) {
      const at = c.items.findIndex((x) => visualKey(x) === visualKey(v));
      if (at !== -1) index = items.length + at;
    }
    items.push(...c.items);
  }
  return index === -1 ? null : { items, index };
}

/** Open the lightbox on `v`: in the whole chat when its chain is on the register. */
function openPicture(
  open: LightboxState['open'],
  chain: readonly ChainVisual[],
  local: readonly ChainVisual[],
  v: ChainVisual,
): void {
  const all = sessionPictures(chain, v);
  if (all !== null) open(all.items, all.index);
  else
    open(
      local,
      Math.max(
        0,
        local.findIndex((x) => visualKey(x) === visualKey(v)),
      ),
    );
}

// ── Hover preview ─────────────────────────────────────────────────────────────

interface Hovered {
  readonly visual: ChainVisual;
  /** The thumbnail's box, in window coordinates. */
  readonly anchor: DOMRect;
  /** The picture's own size, read off the thumbnail's loaded image. */
  readonly natural: { readonly w: number; readonly h: number } | null;
  /** The thumbnail itself, so a scroll can read where it is now. */
  readonly el: HTMLElement;
  /** Opened from the keyboard: there is no pointer to stay under. */
  readonly byFocus: boolean;
}

/** Where the pointer last was, in window coordinates (null before it moved). */
let pointer: { x: number; y: number } | null = null;

interface HoverState {
  readonly hovered: Hovered | null;
  readonly show: (h: Hovered) => void;
  readonly hide: () => void;
}

const useHoverStore = create<HoverState>((set) => ({
  hovered: null,
  show: (hovered) => set({ hovered }),
  hide: () => set({ hovered: null }),
}));

/** How long the pointer rests on a thumbnail before the preview opens. */
const HOVER_IN_MS = 140;
/** How long a preview outlives the pointer leaving, so the next thumbnail can take it over. */
const HOVER_OUT_MS = 90;
/** The pending close, shared: leaving one thumbnail and entering the next is one gesture. */
let closing = 0;

/**
 * Pointer and focus handlers for one thumbnail. Moving from one thumbnail to
 * the next swaps the preview at once (no second wait); leaving closes it.
 */
function useHoverHandlers(visual: ChainVisual) {
  const timer = useRef(0);
  const show = useHoverStore((s) => s.show);
  const hide = useHoverStore((s) => s.hide);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const enter = useCallback(
    (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
      const el = e.currentTarget;
      const img = el.querySelector('img');
      const natural =
        img !== null && img.naturalWidth > 0 ? { w: img.naturalWidth, h: img.naturalHeight } : null;
      const byFocus = e.type === 'focus';
      if (!byFocus) pointer = { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY };
      const open = () => show({ visual, anchor: el.getBoundingClientRect(), natural, el, byFocus });
      window.clearTimeout(timer.current);
      window.clearTimeout(closing);
      if (useHoverStore.getState().hovered !== null) open();
      else timer.current = window.setTimeout(open, HOVER_IN_MS);
    },
    [show, visual],
  );
  const leave = useCallback(() => {
    window.clearTimeout(timer.current);
    window.clearTimeout(closing);
    closing = window.setTimeout(hide, HOVER_OUT_MS);
  }, [hide]);
  const leaveNow = useCallback(() => {
    window.clearTimeout(timer.current);
    window.clearTimeout(closing);
    hide();
  }, [hide]);
  return {
    onMouseEnter: enter,
    onMouseLeave: leave,
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (e.currentTarget.matches(':focus-visible')) enter(e);
    },
    onBlur: leave,
    leave: leaveNow,
  };
}

/** The biggest a hover preview gets: 60% of the old 520×380 (the user, 2026-11-22). */
const PREVIEW_MAX = { w: 312, h: 228 };
const EDGE = 12;
const GAP = 8;

/** The hovered thumbnail's picture, large, in a card beside it. Mount once (App). */
export function HoverPreview(): JSX.Element | null {
  const hovered = useHoverStore((s) => s.hovered);
  const open = hovered !== null;
  const lightboxOpen = useLightboxStore((s) => s.items.length > 0);
  /*
   * A SCROLL IS NOT A REASON TO CLOSE. The card is placed from the thumbnail's box, and
   * this closed it on every scroll anywhere — while a reply streams something always
   * scrolls (a command's output, the thinking text, the thread following the bottom),
   * so the card shut 250 ms after opening under a still pointer and never came back
   * (the user, 2026-11-29: "flickering or not doing it at times"). Now a scroll is
   * read for what it did to THIS thumbnail: nothing (keep the card), moved it while
   * still under the pointer (move the card with it), or took it away (close).
   */
  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
    };
    const onScroll = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const { hovered: h, show, hide } = useHoverStore.getState();
        if (h === null) return;
        if (!h.el.isConnected) return hide();
        const r = h.el.getBoundingClientRect();
        if (r.top === h.anchor.top && r.left === h.anchor.left) return;
        const p = pointer;
        const under =
          p !== null && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
        if (h.byFocus || under) show({ ...h, anchor: r });
        else hide();
      });
    };
    window.addEventListener('pointermove', onMove, { capture: true, passive: true });
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);
  if (hovered === null || lightboxOpen) return null;
  const { visual, anchor, natural } = hovered;
  const aspect = natural === null ? 4 / 3 : natural.w / natural.h;
  const maxW = Math.min(PREVIEW_MAX.w, window.innerWidth - EDGE * 2);
  let w = maxW;
  let h = w / aspect;
  if (h > PREVIEW_MAX.h) {
    h = PREVIEW_MAX.h;
    w = h * aspect;
  }
  // Never larger than the picture itself.
  if (natural !== null && natural.w < w) {
    w = natural.w;
    h = natural.h;
  }
  const left = Math.max(EDGE, Math.min(anchor.right - w, window.innerWidth - EDGE - w));
  const below = anchor.bottom + GAP;
  const top = below + h <= window.innerHeight - EDGE ? below : Math.max(EDGE, anchor.top - GAP - h);
  return createPortal(
    <div
      className="pd-chain-preview"
      data-testid="chain-hover-preview"
      data-side={top === below ? 'below' : 'above'}
      style={{ left, top, width: w, height: h }}
      aria-hidden="true"
    >
      <img src={visualSrc(visual)} alt="" draggable={false} />
    </div>,
    document.body,
  );
}

// ── Thumbnails ────────────────────────────────────────────────────────────────

const MAX_THUMBS = 4;
/** The lightbox's open and close moves, in ms (kept in step with global.css). */
const LIGHTBOX_OPEN_MS = 260;
const LIGHTBOX_CLOSE_MS = 180;

function Thumb({
  visual,
  className,
  onOpen,
  onError,
}: {
  visual: ChainVisual;
  className: string;
  onOpen: () => void;
  onError?: () => void;
}): JSX.Element {
  const { leave, ...hover } = useHoverHandlers(visual);
  return (
    <button
      type="button"
      className={`${className} pd-focusable`}
      data-testid={className === 'pd-chain-thumb' ? 'chain-thumb' : 'chain-row-thumb'}
      aria-label={`Show ${visual.name}`}
      title={visual.name}
      {...hover}
      onClick={() => {
        leave();
        onOpen();
      }}
    >
      <img
        src={visualSrc(visual)}
        alt={visual.name}
        draggable={false}
        {...(onError !== undefined ? { onError } : {})}
      />
    </button>
  );
}

/** The chain's pictures, small, at the right of its summary row. */
export function ChainThumbs({ items: all }: { items: readonly ChainVisual[] }): JSX.Element | null {
  const open = useLightboxStore((s) => s.open);
  // A picture that will not load (moved, deleted) is left out, not drawn broken.
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const items = all.filter((v) => !failed.has(visualKey(v)));
  const register = useRegisterChain(all, items);
  if (items.length === 0) return null;
  const shown = items.slice(0, MAX_THUMBS);
  const more = items.length - shown.length;
  return (
    <div ref={register} className="pd-chain-thumbs" data-testid="chain-thumbs">
      {shown.map((v) => (
        <Thumb
          key={visualKey(v)}
          visual={v}
          className="pd-chain-thumb"
          onOpen={() => openPicture(open, all, items, v)}
          onError={() => setFailed((f) => new Set(f).add(visualKey(v)))}
        />
      ))}
      {more > 0 ? (
        <button
          type="button"
          className="pd-chain-thumb pd-chain-thumb--more pd-focusable"
          aria-label={`Show all ${items.length} pictures`}
          onClick={() => {
            const first = items[MAX_THUMBS];
            if (first !== undefined) openPicture(open, all, items, first);
          }}
        >
          +{more}
        </button>
      ) : null}
    </div>
  );
}

/** What an expanded row shows for the pictures its call made — small, never full size. */
export function ChainRowThumbs({
  items,
  all,
}: {
  items: readonly ChainVisual[];
  /** Every picture of the chain: where this row's pictures sit in the chat's run (D34). */
  all: readonly ChainVisual[];
}): JSX.Element | null {
  const open = useLightboxStore((s) => s.open);
  if (items.length === 0) return null;
  return (
    <div className="pd-chain-row-thumbs" data-testid="chain-row-thumbs">
      {items.map((v) => (
        <Thumb
          key={visualKey(v)}
          visual={v}
          className="pd-chain-row-thumb"
          onOpen={() => {
            const inChain = all.some((a) => visualKey(a) === visualKey(v));
            openPicture(open, all, inChain ? all : items, v);
          }}
        />
      ))}
    </div>
  );
}

// ── Lightbox ──────────────────────────────────────────────────────────────────

/** How much of a neighbour shows at the window's edge. */
const SLIVER = 64;
/** Room kept between the picture and a sliver. */
const SLIVER_GAP = 28;
/** Height kept for the close button above and the foot below. */
const CHROME_H = 140;

interface Size {
  readonly w: number;
  readonly h: number;
}

/** A picture fitted into the stage, never enlarged past its own size. */
function fitSize(natural: Size | undefined, maxW: number, maxH: number): Size {
  const n = natural ?? { w: maxH, h: maxH };
  const scale = Math.min(1, maxW / n.w, maxH / n.h);
  return { w: n.w * scale, h: n.h * scale };
}

/**
 * Where a picture's centre sits, from the window's centre, for its place along
 * the track: the current one in the middle, each neighbour pushed out until
 * only a sliver of it is left on screen, the rest beyond the edge.
 */
function slotX(slot: number, size: Size, vw: number): number {
  if (slot === 0) return 0;
  const side = Math.sign(slot);
  if (Math.abs(slot) === 1) return side * (vw / 2 - SLIVER + size.w / 2);
  return side * (vw / 2 + size.w / 2 + 40);
}

function useViewport(): Size {
  const [vp, setVp] = useState<Size>(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return vp;
}

/** How long the scrolling must rest for a swipe to be over and settle. */
const SWIPE_QUIET_MS = 140;
/** How far the strip gives at either end, where there is no picture to go to. */
const EDGE_GIVE = 56;
/** A swipe faster than this (px per ms) is a flick: it goes on to the neighbour. */
const FLICK_SPEED = 1;

/** The picture large, the chain's others peeking in at the edges. Mount once (App). */
export function ImageLightbox(): JSX.Element | null {
  const items = useLightboxStore((s) => s.items);
  const index = useLightboxStore((s) => s.index);
  const close = useLightboxStore((s) => s.close);
  const step = useLightboxStore((s) => s.step);
  const drag = useLightboxStore((s) => s.drag);
  const dragging = useLightboxStore((s) => s.dragging);
  const openNow = items.length > 0;
  const vp = useViewport();
  const closeRef = useRef<() => void>(close);
  const [sizes, setSizes] = useState<Readonly<Record<string, Size>>>({});

  useEffect(() => {
    if (!openNow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [openNow, close, step]);

  /*
   * A SIDEWAYS SWIPE CARRIES THE PICTURES, THEN SNAPS TO THE NEAREST (the user,
   * 2026-11-29: "hscroll support on image viewer", then "not snap, partial swipe
   * movement with snap (swipe) to nearest"). Two fingers across the trackpad (or a
   * sideways wheel) move the whole strip with them, the next picture coming in at
   * the edge. When the scrolling has been quiet for SWIPE_QUIET_MS (the fingers up
   * and the trackpad's momentum spent) the strip settles on the nearest picture:
   * past half the way to the neighbour it goes there, short of it it springs back —
   * and a flick (faster than FLICK_SPEED, a little way along) goes on, as a photo
   * viewer does, so a quick swipe need not travel half a picture. At either end there
   * is no neighbour: the strip gives a little and springs back. Up and down is left
   * alone.
   */
  const reachRef = useRef<(dir: 1 | -1) => number | null>(() => null);
  useEffect(() => {
    if (!openNow) return;
    const { drift, settle } = useLightboxStore.getState();
    let raw = 0;
    let shown = 0;
    let active = false;
    let quiet = 0;
    /** When the last event came, and the fastest the fingers went (px per ms). */
    let lastAt = 0;
    let peak = 0;
    const release = () => {
      active = false;
      const dir: 1 | -1 = shown < 0 ? 1 : -1;
      const reach = reachRef.current(dir);
      const far = reach !== null && Math.abs(shown) > reach / 2;
      const flick = reach !== null && peak > FLICK_SPEED && Math.abs(shown) > reach * 0.15;
      raw = 0;
      shown = 0;
      peak = 0;
      settle(far || flick ? dir : 0);
    };
    const onWheel = (e: WheelEvent) => {
      if (!active && Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      const now = performance.now();
      if (active) peak = Math.max(peak, Math.abs(e.deltaX) / Math.max(4, now - lastAt));
      lastAt = now;
      active = true;
      window.clearTimeout(quiet);
      quiet = window.setTimeout(release, SWIPE_QUIET_MS);
      raw -= e.deltaX;
      const dir: 1 | -1 = raw < 0 ? 1 : -1;
      const reach = reachRef.current(dir);
      shown =
        reach === null
          ? Math.sign(raw) * Math.min(EDGE_GIVE, Math.abs(raw) * 0.3)
          : Math.sign(raw) * Math.min(reach, Math.abs(raw));
      drift(shown);
    };
    window.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => {
      window.removeEventListener('wheel', onWheel, true);
      window.clearTimeout(quiet);
    };
  }, [openNow]);

  /*
   * OPEN AND CLOSE ARE MOVES, NOT CUTS (the user, 2026-11-25, D7: "simple size up/fade
   * in w/ bg smooth darken, not instant"). Opening plays once: the backdrop darkens and
   * the picture grows into place (`data-state="entering"`; on the picture inside its
   * slide, so a step's slide is untouched). Closing plays it backwards, then unmounts.
   */
  const [phase, setPhase] = useState<'entering' | 'open' | 'closing'>('entering');
  useEffect(() => {
    if (!openNow) return;
    setPhase('entering');
    const t = window.setTimeout(() => setPhase('open'), LIGHTBOX_OPEN_MS);
    return () => window.clearTimeout(t);
  }, [openNow]);
  const requestClose = (): void => {
    if (phase === 'closing') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      close();
      return;
    }
    setPhase('closing');
    window.setTimeout(() => {
      close();
      setPhase('entering');
    }, LIGHTBOX_CLOSE_MS);
  };

  closeRef.current = requestClose;

  const current = items[index];
  if (!openNow || current === undefined) return null;
  // The stage: the window less the slivers either side and the chrome.
  const maxW = Math.max(160, vp.w - 2 * (SLIVER + SLIVER_GAP));
  const maxH = Math.max(160, vp.h - CHROME_H);
  const onLoad = (path: string) => (e: { currentTarget: HTMLImageElement }) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w > 0 && sizes[path]?.w !== w) setSizes((s) => ({ ...s, [path]: { w, h } }));
  };
  // How far the strip travels to bring the neighbour on `dir`'s side to the middle.
  reachRef.current = (dir) => {
    const n = items[index + dir];
    if (n === undefined) return null;
    return Math.abs(slotX(dir, fitSize(sizes[visualKey(n)], maxW, maxH), vp.w));
  };
  // The current picture and two either side: enough for a step to slide in.
  const shown = items
    .map((v, i) => ({ v, slot: i - index }))
    .filter(({ slot }) => Math.abs(slot) <= 2);

  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc is handled on the window
    <div
      className="pd-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={current.name}
      data-testid="lightbox"
      data-state={phase}
      onClick={(e) => {
        /* Anywhere but the picture or a button closes it: the dark around it, the
           strip under it with its name (the user, 2026-11-25, D7: "clicking below
           open images should close them as well"). */
        const t = e.target as HTMLElement;
        if (t.closest('button') !== null || t.closest('.pd-lightbox-current') !== null) return;
        requestClose();
      }}
    >
      <button
        type="button"
        className="pd-lightbox-close pd-focusable"
        aria-label="Close"
        data-testid="lightbox-close"
        onClick={requestClose}
      >
        <IconClose size={18} />
      </button>
      <div
        className="pd-lightbox-track"
        data-dim="true"
        data-dragging={dragging ? 'true' : undefined}
      >
        {shown.map(({ v, slot }) => {
          const size = fitSize(sizes[visualKey(v)], maxW, maxH);
          const x = slotX(slot, size, vp.w) + drag;
          const style = {
            width: size.w,
            height: size.h,
            transform: `translate(-50%, -50%) translateX(${x}px)`,
          };
          const near = Math.abs(slot) === 1;
          // One element in every slot, so a step slides the same node across
          // rather than swapping it for another; a neighbour within reach gets
          // a button laid over it.
          return (
            <div
              key={visualKey(v)}
              className={`pd-lightbox-slide${slot === 0 ? ' pd-lightbox-current' : ' pd-lightbox-peek'}`}
              data-slot={slot}
              data-testid={slot === 0 ? 'lightbox-current' : undefined}
              aria-hidden={slot !== 0 && !near ? true : undefined}
              style={style}
            >
              <img
                className={slot === 0 ? 'pd-lightbox-img' : undefined}
                src={visualSrc(v)}
                alt={slot === 0 ? v.name : ''}
                data-testid={slot === 0 ? 'lightbox-img' : undefined}
                draggable={false}
                onLoad={onLoad(visualKey(v))}
              />
              {near ? (
                <button
                  type="button"
                  className="pd-lightbox-peek-hit"
                  data-testid={slot < 0 ? 'lightbox-peek-prev' : 'lightbox-peek-next'}
                  aria-label={`${slot < 0 ? 'Previous' : 'Next'} picture: ${v.name}`}
                  onClick={() => step(slot < 0 ? -1 : 1)}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="pd-lightbox-foot">
        <span className="pd-lightbox-name">{current.name}</span>
        {items.length > 1 ? (
          <div className="pd-lightbox-nav">
            <button
              type="button"
              className="pd-lightbox-step pd-focusable"
              aria-label="Previous picture"
              data-testid="lightbox-prev"
              disabled={index === 0}
              onClick={() => step(-1)}
            >
              <IconChevronLeft size={18} />
            </button>
            <span className="pd-lightbox-count" data-testid="lightbox-count">
              {index + 1} of {items.length}
            </span>
            <button
              type="button"
              className="pd-lightbox-step pd-focusable"
              aria-label="Next picture"
              data-testid="lightbox-next"
              disabled={index === items.length - 1}
              onClick={() => step(1)}
            >
              <IconChevronRight size={18} />
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
