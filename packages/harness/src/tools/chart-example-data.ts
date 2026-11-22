/**
 * THE HELP'S EXAMPLE IS NOT THE USER'S DATA.
 *
 * MEASURED 2026-11-22 (minimal-prompt trial, Spark-X2.6 4B, headed): asked "Make
 * me a chart." with no numbers anywhere, the model ran `chart --help` and then
 * charted the help's own example — "Units Sold by Year", 2021–2024, 12, 19, 15,
 * 22 — and told the person units sold peaked in 2024. The harness-train pilot
 * saw the same request end in invented data. A made-up chart presented as an
 * answer is worse than a question.
 *
 * Answered where it happens (memory `pi-desktop-moment-of-action`): the call
 * that copies the example is refused with what to do instead. Only the exact
 * example: a person who really does chart 12, 19, 15, 22 over those years
 * would be unlucky, and is told how to go ahead.
 */
import type { ChartSpec } from '@bobble/charts';

const EXAMPLE_LABELS = ['2021', '2022', '2023', '2024'];
const EXAMPLE_VALUES = [12, 19, 15, 22];

export function isHelpExampleChart(spec: ChartSpec): boolean {
  if (spec.series.length !== 1) return false;
  const pts = spec.series[0]?.points ?? [];
  if (pts.length !== EXAMPLE_VALUES.length) return false;
  return pts.every((p, i) => p.label.trim() === EXAMPLE_LABELS[i] && p.value === EXAMPLE_VALUES[i]);
}

export const HELP_EXAMPLE_REFUSAL =
  'chart: those are the example numbers from `chart --help`, not data from the user. ' +
  'Chart numbers the user gave or that this conversation produced. If there are none, ask ' +
  'them what to chart (`coordinate ask`), and say so in your reply rather than inventing data. ' +
  '(If these really are their numbers, add --note with where they came from.)';
