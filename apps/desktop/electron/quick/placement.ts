/**
 * WHERE THE QUICK PANEL APPEARS, AND HOW BIG ITS WINDOW IS.
 *
 * On the display under the pointer — the one the person is looking at, which on
 * a two-display desk is not necessarily the main one — horizontally centred,
 * NEAR THE BOTTOM (the user, 2026-10-11: "putting the input bar at the bottom
 * of the screen now rather than centered like spotlight, this is actually how
 * oai/anthropic have done it … chat appears up like in the regular app"). The
 * field's foot is the anchor; the answer grows UP from it, as a chat does.
 *
 * THE WINDOW NEVER RESIZES TO ITS CONTENT (review 2026-10-09). It used to hug
 * the field and grow, animated, as a thread arrived; an opaque window resized by
 * macOS paints the new area white before the page fills it, so opening ⌘K or an
 * answer flashed the whole panel white. Now the window is transparent and as
 * big as the panel can get (the field, the card under it at its tallest, and a
 * margin for the shadow the page draws); everything that grows or fades is CSS
 * inside it, and the empty part lets clicks through to the app behind. Only
 * "bigger" (⌘E) changes the frame, instantly, behind a transparent margin.
 * The same shape as lcoutodemos/clui-cc's overlay.
 *
 * Pure: no electron. main.ts-side code hands in the work area.
 */
import type { Rect } from './region-math';

/** Compact and expanded share one frame; large is for reading a long answer. */
export type PanelSize = 'compact' | 'expanded' | 'large';

/** The visible panel at its widest and tallest: the field plus the card under it. */
export const PANEL_CONTENT: Readonly<
  Record<'normal' | 'large', { width: number; height: number }>
> = {
  normal: { width: 680, height: 580 },
  large: { width: 960, height: 780 },
};

/**
 * The transparent margin around the visible panel, where its shadow draws (the
 * page's own shadow: a transparent window's macOS shadow would be the frame's).
 * The bottom is deepest because the shadow falls downward.
 */
export const PANEL_INSET = { top: 12, side: 40, bottom: 64 } as const;

function frameFor(content: { width: number; height: number }): { width: number; height: number } {
  return {
    width: content.width + PANEL_INSET.side * 2,
    height: content.height + PANEL_INSET.top + PANEL_INSET.bottom,
  };
}

/** The window's frame for each size. */
export const PANEL_SIZES: Readonly<Record<PanelSize, { width: number; height: number }>> = {
  compact: frameFor(PANEL_CONTENT.normal),
  expanded: frameFor(PANEL_CONTENT.normal),
  large: frameFor(PANEL_CONTENT.large),
};

/** How far above the work area's bottom the field's foot sits: a tenth of it, 56–140pt. */
export function bottomGap(workArea: Rect): number {
  return Math.round(Math.min(140, Math.max(56, workArea.height * 0.1)));
}
/** The visible panel never comes closer to a work-area edge than this. */
const MARGIN = 16;

/** The shortest the frame is cut to before it moves down instead (the field and a useful card). */
const MIN_FRAME_HEIGHT = 360;

/**
 * The frame's size on a work area, its BOTTOM at `bottom`: the visible panel
 * kept MARGIN inside it. A frame that would run off the top is CUT, not moved —
 * the field stays where it is and the answer's tallest is shorter — down to
 * MIN_FRAME_HEIGHT, below which clampFrame moves it.
 */
function fitFrame(
  workArea: Rect,
  size: PanelSize,
  bottom: number,
): { width: number; height: number } {
  const want = PANEL_SIZES[size];
  const roomW = workArea.width - MARGIN * 2 + PANEL_INSET.side * 2;
  const roomH = bottom - (workArea.y + MARGIN - PANEL_INSET.top);
  return {
    width: Math.max(320, Math.min(want.width, roomW)),
    height: Math.max(Math.min(MIN_FRAME_HEIGHT, want.height), Math.min(want.height, roomH)),
  };
}

/** Keep the visible panel (the frame minus its inset) MARGIN inside the work area. */
function clampFrame(frame: Rect, workArea: Rect): Rect {
  const minX = workArea.x + MARGIN - PANEL_INSET.side;
  const maxX = workArea.x + workArea.width - MARGIN + PANEL_INSET.side - frame.width;
  const minY = workArea.y + MARGIN - PANEL_INSET.top;
  const maxY = workArea.y + workArea.height - MARGIN + PANEL_INSET.bottom - frame.height;
  return {
    ...frame,
    x: Math.round(Math.max(minX, Math.min(frame.x, maxX))),
    y: Math.round(Math.max(minY, Math.min(frame.y, maxY))),
  };
}

/** The panel's frame for a size on a display's work area. */
export function panelBounds(workArea: Rect, size: PanelSize): Rect {
  const bottom = workArea.y + workArea.height - bottomGap(workArea) + PANEL_INSET.bottom;
  const { width, height } = fitFrame(workArea, size, bottom);
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  return clampFrame({ x, y: bottom - height, width, height }, workArea);
}

/**
 * The frame for a new size, keeping the panel where the person left it.
 *
 * Its BOTTOM and horizontal centre stay put — the field does not move (a
 * dragged, pinned panel is exactly where they want it, and the page keeps the
 * panel centred in the frame, so it widens evenly to both sides); near the
 * top the frame is cut shorter, and only a panel with no room left above it
 * is moved down.
 */
export function resizeInPlace(current: Rect, size: PanelSize, workArea: Rect): Rect {
  const bottom = current.y + current.height;
  const { width, height } = fitFrame(workArea, size, bottom);
  const cx = current.x + current.width / 2;
  return clampFrame({ x: Math.round(cx - width / 2), y: bottom - height, width, height }, workArea);
}
