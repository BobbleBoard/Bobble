/**
 * The app's own mark, and the mark as a loader.
 *
 * The app icon is the planet (L1, 2026-11-28): a planet's lit limb drawn as
 * rounded squares whose size and ink follow the light. The mark is that planet
 * seen whole, in the theme's mark ink (`--pd-bobble-mark-ink`: white on dark,
 * black on light) with no tile behind it — the window is the ground. The loader
 * is the same planet with its light going round, never resting (the user:
 * "don't have it completely stop, just change speed but always having the
 * rotary motion").
 *
 * Both are drawn by @bobble/ui's PlanetLoader (planet-model.ts holds the
 * geometry, the optical sizes and the clock, and its tests).
 */
import { PlanetLoader } from '@bobble/ui';

export function BobbleMark({ size = 20 }: { size?: number }) {
  return (
    <span style={{ display: 'block', color: 'var(--pd-bobble-mark-ink)' }}>
      <PlanetLoader size={size} still label="Bobble" />
    </span>
  );
}

/** The mark, working: the planet with its light going round. */
export function BobbleTileLoader({
  size = 44,
  label = 'Working',
}: {
  size?: number;
  /** Announced to screen readers. The card's own caption says the rest. */
  label?: string;
}) {
  return (
    <span style={{ display: 'block', color: 'var(--pd-bobble-mark-ink)' }}>
      <PlanetLoader size={size} label={label} testId="bobble-tile-loader" />
    </span>
  );
}
