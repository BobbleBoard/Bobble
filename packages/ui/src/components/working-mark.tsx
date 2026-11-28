/**
 * THE MARK, WORKING — the app's planet as the live row's loader.
 *
 * The user (2026-10-25), on the working/thinking row: "on the left we need to
 * have some small loading animation … creatively using" the app icon. The icon
 * is now the planet (L1, 2026-11-28), so this is the planet with its light going
 * round — at text size and in the text's own ink, so it reads on both themes and
 * belongs to the line it sits in. It never rests, only slows as it passes the
 * mark's own pose (planet-model.ts `orbitTheta`).
 *
 * Under `prefers-reduced-motion` it is the still mark: the timer beside it is
 * already the thing that moves.
 */
import { PlanetLoader } from './planet-loader.tsx';

export interface WorkingMarkProps {
  /** Rendered size in CSS px. */
  size?: number;
  className?: string;
}

export function WorkingMark({ size = 12, className }: WorkingMarkProps) {
  return (
    <PlanetLoader
      size={size}
      className={className === undefined ? 'pd-working-mark' : `pd-working-mark ${className}`}
      testId="working-mark"
    />
  );
}
