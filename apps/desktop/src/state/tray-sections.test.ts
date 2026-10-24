import { describe, expect, it } from 'vitest';
import type { TrayNotice } from './download-tray';
import type { TrayTask } from './task-tray';
import { FOLD_AFTER, traySections } from './tray-sections';
import type { TransferRow } from './tray-transfers';

const task = (key: string, state: TrayTask['state']): TrayTask => ({
  key,
  place: { kind: 'chat', sessionFile: `/s/${key}` },
  title: key,
  state,
  startedAt: 0,
});
const transfer = (key: string, section: TransferRow['section']): TransferRow =>
  ({ key, section, title: key, amount: '', fraction: null }) as TransferRow;
const notice = (key: string, kind: TrayNotice['kind']): TrayNotice =>
  ({ key, name: key, kind }) as TrayNotice;

describe('traySections — the bell’s heads', () => {
  it('what needs you first, then what went wrong, tasks, downloads, loads', () => {
    const s = traySections({
      rows: [
        task('done', 'done'),
        task('ask', 'needs-input'),
        task('run', 'running'),
        task('fail', 'failed'),
      ],
      transfers: [transfer('load', 'loading'), transfer('dl', 'downloads')],
      notices: [notice('got', 'finished'), notice('refused', 'failed')],
    });
    expect(s.map((x) => x.id)).toEqual(['needs-input', 'alerts', 'tasks', 'downloads', 'loading']);
    expect(s.map((x) => x.title)).toEqual([
      'Needs your input',
      'Alerts',
      'Tasks',
      'Downloads',
      'Loading',
    ]);
    expect(s.find((x) => x.id === 'alerts')?.tasks.map((t) => t.key)).toEqual(['fail']);
    // A refused download stays with the downloads.
    expect(s.find((x) => x.id === 'downloads')?.notices.map((n) => n.key)).toEqual([
      'got',
      'refused',
    ]);
    expect(s.find((x) => x.id === 'tasks')?.tasks.map((t) => t.key)).toEqual(['done', 'run']);
  });

  it('an empty section has no head', () => {
    const s = traySections({ rows: [], transfers: [transfer('dl', 'downloads')], notices: [] });
    expect(s.map((x) => x.id)).toEqual(['downloads']);
  });

  it(`only a section with more than ${FOLD_AFTER} rows gets the arrow`, () => {
    const many = Array.from({ length: FOLD_AFTER + 1 }, (_, i) => transfer(`dl${i}`, 'downloads'));
    const s = traySections({
      rows: [task('a', 'running')],
      transfers: many,
      notices: [],
    });
    expect(s.find((x) => x.id === 'downloads')).toMatchObject({
      count: FOLD_AFTER + 1,
      foldable: true,
    });
    expect(s.find((x) => x.id === 'tasks')).toMatchObject({ count: 1, foldable: false });
  });
});
