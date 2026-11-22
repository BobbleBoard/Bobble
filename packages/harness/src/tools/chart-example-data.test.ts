import type { ChartSpec } from '@bobble/charts';
import { describe, expect, it } from 'vitest';
import { HELP_EXAMPLE_REFUSAL, isHelpExampleChart } from './chart-example-data.js';

const spec = (labels: string[], values: number[]): ChartSpec =>
  ({
    type: 'bar',
    title: 'x',
    series: [{ name: 'x', points: labels.map((label, i) => ({ label, value: values[i] ?? 0 })) }],
  }) as ChartSpec;

describe('isHelpExampleChart', () => {
  it('catches the help example copied as data (the measured "Make me a chart.")', () => {
    expect(isHelpExampleChart(spec(['2021', '2022', '2023', '2024'], [12, 19, 15, 22]))).toBe(true);
    expect(HELP_EXAMPLE_REFUSAL).toContain('coordinate ask');
  });
  it('lets real data through', () => {
    expect(isHelpExampleChart(spec(['2021', '2022', '2023', '2024'], [12, 19, 15, 23]))).toBe(
      false,
    );
    expect(isHelpExampleChart(spec(['Sleep', 'Work'], [8, 8]))).toBe(false);
  });
});
