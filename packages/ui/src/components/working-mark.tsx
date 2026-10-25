/**
 * THE MARK, WORKING — the app icon's three squares as the live row's loader.
 *
 * The user (2026-10-25), on the working/thinking row: "on the left we need to
 * have some small loading animation … creatively using those 3 little white
 * squares we have". This is the first of those: the sliding-tile puzzle the
 * generation card already plays (apps/desktop BobbleTileLoader), at text size
 * and in the text's own ink, so it reads on both themes and belongs to the line
 * it sits in rather than to the brand.
 *
 * The geometry is the icon's own 2x2 board with the top-left cell empty (the
 * same numbers as apps/desktop/src/chat/bobble-tiles.ts — this package cannot
 * import the app). One tile slides per beat into the hole beside it; twelve
 * beats bring every tile home, so the loop closes on the mark.
 *
 * Under `prefers-reduced-motion` the CSS drops the animation and the mark sits
 * still: the timer beside it is already the thing that moves.
 */

const SIZE = 12.5;
const RADIUS = 3.5;
/** The four cells, clockwise from the top left. */
const CELLS = [
  { x: 2.75, y: 2.75 },
  { x: 16.75, y: 2.75 },
  { x: 16.75, y: 16.75 },
  { x: 2.75, y: 16.75 },
] as const;
/** Each tile: the cell it starts in (index into CELLS) and its beat in the round. */
const TILES = [
  { from: 1, phase: 2 },
  { from: 3, phase: 0 },
  { from: 2, phase: 1 },
] as const;

export interface WorkingMarkProps {
  /** Rendered size in CSS px. */
  size?: number;
  className?: string;
}

export function WorkingMark({ size = 12, className }: WorkingMarkProps) {
  return (
    <svg
      className={className === undefined ? 'pd-working-mark' : `pd-working-mark ${className}`}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      data-testid="working-mark"
    >
      {TILES.map((tile) => {
        const home = CELLS[tile.from] as (typeof CELLS)[number];
        const vars: Record<string, string> = {};
        for (let i = 0; i < 4; i++) {
          const cell = CELLS[(tile.from + i) % 4] as (typeof CELLS)[number];
          // Deltas from where the tile is drawn, so the still frame IS the mark.
          vars[`--pd-wm-x${i}`] = `${cell.x - home.x}px`;
          vars[`--pd-wm-y${i}`] = `${cell.y - home.y}px`;
        }
        return (
          <rect
            key={tile.from}
            className="pd-working-mark-tile"
            x={home.x}
            y={home.y}
            width={SIZE}
            height={SIZE}
            rx={RADIUS}
            style={{ ...vars, animationDelay: `calc(var(--pd-wm-beat) * ${tile.phase})` }}
          />
        );
      })}
    </svg>
  );
}
