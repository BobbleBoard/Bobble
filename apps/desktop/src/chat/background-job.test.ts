import { describe, expect, it } from 'vitest';
import { backgroundCallCommand, backgroundedJob } from './background-job';

describe('a result that says its command became a background job', () => {
  it('gives the job and what it printed before', () => {
    const text =
      'VITE v5 ready in 340 ms\n  Local: http://localhost:5173/\n\n' +
      'It is a server: a process it started is listening on port 5173 and it went quiet, ' +
      'so it is now background job 3, still running (all of its output goes to .logs/npm-3.log). ' +
      'Carry on with your work; it will not hold you up.';
    expect(backgroundedJob(text)).toEqual({
      id: 3,
      printed: 'VITE v5 ready in 340 ms\n  Local: http://localhost:5173/',
    });
  });

  it('nothing printed is an empty string', () => {
    expect(
      backgroundedJob(
        'The person moved it to the background, so it is now background job 1, still running.',
      ),
    ).toEqual({ id: 1, printed: '' });
  });

  it('any other result is null', () => {
    expect(backgroundedJob('hello\n')).toBeNull();
    expect(backgroundedJob(undefined)).toBeNull();
  });

  it('the button sends the call to the harness', () => {
    expect(backgroundCallCommand('toolu_1')).toBe('/harness job background toolu_1');
  });
});
