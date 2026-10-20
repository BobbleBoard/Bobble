import { describe, expect, it } from 'vitest';
import { trayProgress } from './tray-progress';

describe('the tray button ring', () => {
  it('fills with the downloads’ combined progress', () => {
    expect(trayProgress([{ fraction: 0.2 }, { fraction: 0.6 }], [])).toEqual({
      kind: 'fraction',
      value: 0.4,
    });
  });
  it('turns when something runs that cannot say how far', () => {
    expect(trayProgress([{ fraction: null }], [])).toEqual({ kind: 'busy' });
    expect(trayProgress([], [{ state: 'running' }])).toEqual({ kind: 'busy' });
  });
  it('is just the bell when nothing is moving', () => {
    expect(trayProgress([], [{ state: 'done' }, { state: 'failed' }])).toEqual({ kind: 'none' });
  });
  it('clamps a fraction out of range', () => {
    expect(trayProgress([{ fraction: 1.4 }], [])).toEqual({ kind: 'fraction', value: 1 });
  });
});
