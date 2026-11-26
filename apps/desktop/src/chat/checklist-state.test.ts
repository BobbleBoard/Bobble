import { describe, expect, it } from 'vitest';
import { planProgress } from './checklist-state';

const item = (id: string, status: 'pending' | 'in_progress' | 'done', roadmap?: boolean) => ({
  id,
  text: id,
  status,
  ...(roadmap === true ? { roadmap } : {}),
});

describe('planProgress: "Step N of M"', () => {
  it('names the step in progress', () => {
    expect(
      planProgress([item('a', 'done'), item('b', 'in_progress'), item('c', 'pending')])?.words,
    ).toBe('Step 2 of 3');
  });
  it('with nothing in progress, the first step not yet done', () => {
    expect(planProgress([item('a', 'done'), item('b', 'pending')])?.words).toBe('Step 2 of 2');
    expect(planProgress([item('a', 'pending'), item('b', 'pending')])?.words).toBe('Step 1 of 2');
  });
  it('all done', () => {
    expect(planProgress([item('a', 'done'), item('b', 'done')])?.words).toBe('2 of 2 done');
  });
  it('roadmap items are not counted', () => {
    expect(
      planProgress([item('a', 'in_progress'), item('b', 'pending'), item('later', 'pending', true)])
        ?.words,
    ).toBe('Step 1 of 2');
  });
  it('no plan, no words', () => {
    expect(planProgress(null)).toBe(null);
    expect(planProgress([])).toBe(null);
  });
});
