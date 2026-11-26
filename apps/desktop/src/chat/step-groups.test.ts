import { describe, expect, it } from 'vitest';
import type { ActivityBlock } from './activity-mapping';
import { chainGroups, parseHarnessSteps } from './step-groups';

const call = (id: string): ActivityBlock =>
  ({ type: 'toolCall', id, name: 'bash', arguments: {} }) as unknown as ActivityBlock;
const thought = (t = 'hm'): ActivityBlock => ({ type: 'thinking', thinking: t }) as ActivityBlock;
const step = (id: string, calls: string[], doing = `Doing ${id}`) => ({
  id,
  doing,
  done: `Did ${id}`,
  calls,
});

describe('chainGroups', () => {
  it('nothing named: the flat list', () => {
    expect(chainGroups([thought(), call('c1')], [])).toBe(undefined);
    expect(chainGroups([call('c1')], [step('x', ['other'])])).toBe(undefined);
  });

  it('a thought joins the step of the call after it; a trailing thought the step before', () => {
    const blocks = [thought(), call('c1'), call('c2'), thought(), call('c3'), thought()];
    const g = chainGroups(blocks, [step('c1', ['c1', 'c2']), step('c3', ['c3'])]);
    expect(g?.map((x) => [x.id, x.indices])).toEqual([
      ['c1', [0, 1, 2]],
      ['c3', [3, 4, 5]],
    ]);
  });

  it('calls not named yet stay with the step before them', () => {
    const blocks = [call('c1'), thought(), call('c2'), call('c3')];
    const g = chainGroups(blocks, [step('c1', ['c1'])]);
    expect(g?.map((x) => [x.id, x.indices])).toEqual([['c1', [0, 1, 2, 3]]]);
  });

  it('calls before any named step stay loose', () => {
    const blocks = [call('c0'), thought(), call('c1')];
    const g = chainGroups(blocks, [step('c1', ['c1'])]);
    expect(g?.map((x) => [x.id, x.indices])).toEqual([['c1', [1, 2]]]);
  });

  it('a step continued from an earlier chain keeps its names here', () => {
    const blocks = [call('c4'), call('c5')];
    const g = chainGroups(blocks, [
      step('c1', ['c1', 'c2', 'c4'], 'Solving problem 8'),
      step('c5', ['c5']),
    ]);
    expect(g?.map((x) => [x.id, x.doing, x.indices])).toEqual([
      ['c1', 'Solving problem 8', [0]],
      ['c5', 'Doing c5', [1]],
    ]);
  });
});

describe('parseHarnessSteps', () => {
  it('keeps well-formed steps and drops the rest', () => {
    expect(parseHarnessSteps(undefined)).toEqual([]);
    expect(parseHarnessSteps('nope')).toEqual([]);
    expect(
      parseHarnessSteps(JSON.stringify([step('a', ['a']), { id: 1 }, { id: 'b', doing: 'x' }])),
    ).toEqual([step('a', ['a'])]);
  });
});
