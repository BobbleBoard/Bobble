import type { ActivityStepData } from '@bobble/ui';
import { describe, expect, it } from 'vitest';
import { kindGroups } from './step-groups';

const step = (kind: string, id: string, status: 'done' | 'running' = 'done'): ActivityStepData =>
  ({ kind, id, label: kind, status }) as unknown as ActivityStepData;

describe('Compact: runs of one kind in one row', () => {
  it('folds two or more calls of a kind; a call alone stays a row', () => {
    const g = kindGroups([
      step('bash', 'a'),
      step('bash', 'b'),
      step('read', 'c'),
      step('bash', 'd'),
    ]);
    expect(g).toHaveLength(1);
    expect(g?.[0]?.indices).toEqual([0, 1]);
    expect(g?.[0]?.done).toMatch(/^Ran 2 commands/);
  });
  it('a thought joins the run of the call it led to', () => {
    const g = kindGroups([
      step('read', 'a'),
      step('thinking', 't'),
      step('read', 'b'),
      step('read', 'c'),
    ]);
    expect(g?.[0]?.indices).toEqual([0, 1, 2, 3]);
    expect(g?.[0]?.done).toMatch(/^Read 3 files/);
  });
  it('says what is running while the run goes on', () => {
    const g = kindGroups([step('bash', 'a'), step('bash', 'b', 'running')]);
    expect(g?.[0]?.doing).toBe('bash');
  });
  it('nothing to fold: no groups', () => {
    expect(kindGroups([step('bash', 'a'), step('read', 'b')])).toBeUndefined();
  });
});
