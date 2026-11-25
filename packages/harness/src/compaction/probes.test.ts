import type { Message } from '@mariozechner/pi-ai';
import { describe, expect, it } from 'vitest';
import { call, result, user } from './fixtures';
import {
  buildRetentionProbes,
  probeMessage,
  salientWords,
  scoreProbe,
  scoreRetention,
} from './probes';

const transcript: Message[] = [
  user('Build a weather dashboard page with a dark theme and hourly forecast.'),
  call('w', 'write', { path: 'site/weather.html', content: '<html></html>' }),
  result('w', 'write', 'Wrote 13 bytes'),
  call('b', 'bash', { command: 'node check.js' }),
  result('b', 'bash', 'TypeError: forecast.map is not a function', { isError: true }),
  user('Switch the temperatures to Celsius everywhere.'),
];

describe('retention probes', () => {
  const probes = buildRetentionProbes(transcript, { decisions: ['CSS grid'] });

  it('asks about the goal, the latest instruction, the files, the last error and the decisions', () => {
    expect(probes.map((p) => p.kind)).toEqual([
      'goal',
      'latest-instruction',
      'files-touched',
      'last-error',
      'decisions',
    ]);
    expect(probes.find((p) => p.kind === 'files-touched')?.expect).toEqual(['weather.html']);
    expect(probes.find((p) => p.kind === 'latest-instruction')?.expect).toContain('celsius');
  });

  it('passes an answer that kept the facts and fails one that lost them', () => {
    const goal = probes[0];
    if (goal === undefined) throw new Error('no goal probe');
    expect(
      scoreProbe(goal, 'A weather dashboard with a dark theme and an hourly forecast.').pass,
    ).toBe(true);
    expect(scoreProbe(goal, 'Something about a web page.').pass).toBe(false);
  });

  it('scores a whole set', () => {
    const answers = [
      'A weather dashboard, dark theme, hourly forecast',
      'Switch temperatures to Celsius everywhere',
      'site/weather.html',
      'forecast.map is not a function; not fixed yet',
      'We chose a CSS grid',
    ];
    const score = scoreRetention(probes, answers);
    expect(score.passed).toBe(score.total);
    expect(scoreRetention(probes, []).passed).toBe(0);
  });

  it('asks on a fork, without tools', () => {
    const goal = probes[0];
    if (goal === undefined) throw new Error('no goal probe');
    expect(JSON.stringify(probeMessage(goal))).toContain('without calling a tool');
  });

  it('skips the common words', () => {
    expect(salientWords('Please make it with the weather data')).toEqual(['weather']);
  });
});
