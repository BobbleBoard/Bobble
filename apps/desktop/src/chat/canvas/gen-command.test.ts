/**
 * Which background commands are our generations (the user, 2026-11-29: "background
 * tasks can't show first party tools we have like 3d gen … as generic terminal
 * tools"), and what their rows say.
 */
import type { JobStatusItem } from '@bobble/harness/tools/job-names';
import { describe, expect, it } from 'vitest';
import type { BgGenRun } from '../../state/background-gen';
import { genCommandOf, genTitle, savedPaths } from './gen-command';
import { buildBackgroundTasks, genJobToTask, runOutputs } from './subagent-routing';

describe('genCommandOf', () => {
  it('reads a 3D generation and its prompt', () => {
    expect(genCommandOf('3d generate --prompt="a low-poly tank"')).toMatchObject({
      what: '3d',
      verb: 'generate',
      prompt: 'a low-poly tank',
      several: false,
    });
  });

  it('reads it inside an ordinary line', () => {
    expect(genCommandOf('cd assets && 3d generate --prompt "a jeep" 2>&1 | tail -5')).toMatchObject(
      { what: '3d', prompt: 'a jeep' },
    );
  });

  it('reads a loop as several, without taking the loop variable for a prompt', () => {
    const g = genCommandOf('for p in tank jeep plane; do 3d generate --prompt="$p"; done');
    expect(g).toMatchObject({ what: '3d', several: true });
    expect(g?.prompt).toBeUndefined();
  });

  it('reads the media family', () => {
    expect(genCommandOf('media generate image --prompt="a red fox"')).toMatchObject({
      what: 'image',
      verb: 'generate',
      prompt: 'a red fox',
    });
    expect(genCommandOf('media generate speech --text="hello"')).toMatchObject({
      what: 'audio',
      sub: 'speech',
    });
    expect(genCommandOf('media generate video --prompt=waves')).toMatchObject({ what: 'video' });
  });

  it('reads a 3D refine and its op', () => {
    expect(genCommandOf('3d refine --op=rig --model_path=fox.glb')).toMatchObject({
      what: '3d',
      verb: 'refine',
      sub: 'rig',
    });
  });

  it('leaves every other command alone', () => {
    expect(genCommandOf('npm run dev')).toBeNull();
    expect(genCommandOf('python make_3d.py')).toBeNull();
    expect(genCommandOf('echo "3d generate"')).toBeNull();
    expect(genCommandOf(undefined)).toBeNull();
  });
});

describe('genTitle', () => {
  const g3 = { what: '3d' as const, verb: 'generate' as const, several: false };
  it('says what it is doing, then what it did', () => {
    expect(genTitle(g3, true, 0)).toBe('Making a 3D model');
    expect(genTitle(g3, false, 1)).toBe('Made a 3D model');
    expect(genTitle({ ...g3, several: true }, true, 2)).toBe('Making 3D models');
    expect(genTitle({ ...g3, several: true }, false, 3)).toBe('Made 3 3D models');
    expect(genTitle({ what: 'image', verb: 'generate', several: false }, true, 0)).toBe(
      'Making a picture',
    );
    expect(genTitle({ what: '3d', verb: 'refine', sub: 'texture', several: false }, true, 0)).toBe(
      'Texturing a 3D model',
    );
  });
});

describe('savedPaths', () => {
  it('reads the files a generation said it saved, once each, in order', () => {
    const out =
      'pd-file:///a.glb\nGenerated 3D model saved at /w/tank.glb\nRefer to it as "tank.glb"\n' +
      'Generated 3D model saved at /w/jeep.glb\nGenerated 3D model saved at /w/tank.glb\n';
    expect(savedPaths(out)).toEqual(['/w/tank.glb', '/w/jeep.glb']);
    expect(savedPaths('')).toEqual([]);
  });
});

const run = (over: Partial<BgGenRun> & Pick<BgGenRun, 'jobId'>): BgGenRun => ({
  engine: 'gen3d',
  what: '3d',
  owner: '/s/chat.jsonl',
  at: 2000,
  artifacts: [],
  status: 'running',
  ...over,
});

describe('a generation job as a row', () => {
  const job = (over: Partial<JobStatusItem> = {}): JobStatusItem => ({
    id: 7,
    callId: 'c7',
    state: 'running',
    command: 'for p in tank jeep; do 3d generate --prompt="$p"; done',
    startedAt: 1000,
    cwd: '/Users/someone/w',
    tail: '',
    ...over,
  });

  it('a 3D run shows its newest model, the viewer-sized copy when there is one', () => {
    expect(
      runOutputs(
        run({
          jobId: 'a',
          artifacts: [
            { path: '/w/in.png', kind: 'image' },
            { path: '/w/geo.glb', kind: 'model', previewPath: '/w/geo-view.glb' },
          ],
        }),
      ),
    ).toEqual([{ path: '/w/geo-view.glb', kind: 'model', name: 'geo.glb', live: true }]);
    expect(
      runOutputs(
        run({ jobId: 'p', prompt: 'a tank', artifacts: [{ path: '/w/t.glb', kind: 'model' }] }),
      )[0]?.prompt,
    ).toBe('a tank');
    // Before a mesh, the picture it builds from.
    expect(
      runOutputs(run({ jobId: 'b', artifacts: [{ path: '/w/in.png', kind: 'image' }] })),
    ).toMatchObject([{ kind: 'image', live: true }]);
  });

  it("carries the live run's stage and percentage, and every model so far in order", () => {
    const t = genJobToTask(job(), genCommandOf(job().command) as never, [
      run({
        jobId: 'a',
        at: 1500,
        status: 'done',
        artifacts: [{ path: '/w/tank.glb', kind: 'model' }],
      }),
      run({ jobId: 'b', at: 9000, percent: 42, stage: 'Shaping the geometry…' }),
    ]);
    expect(t).toMatchObject({
      kind: 'generation',
      label: 'Making 3D models',
      gen: { what: '3d', percent: 42, stage: 'Shaping the geometry…' },
    });
    expect(t.gen?.outputs.map((o) => o.path)).toEqual(['/w/tank.glb']);
  });

  it('falls back to the files its output named when the engine runs are not known', () => {
    const t = genJobToTask(
      job({ state: 'done', endedAt: 5000, tail: 'Generated 3D model saved at /w/tank.glb\n' }),
      genCommandOf('3d generate --prompt=tank') as never,
      [],
    );
    expect(t.gen?.outputs).toEqual([{ path: '/w/tank.glb', kind: 'model', name: 'tank.glb' }]);
    expect(t.label).toBe('Made a 3D model');
  });

  it('joins only the runs of this chat made while the job ran', () => {
    const tasks = buildBackgroundTasks(JSON.stringify({ jobs: [job()] }), undefined, {
      clock: new Map(),
      now: 10_000,
      cleared: new Set(),
      canStopSubagent: () => false,
      owner: '/s/chat.jsonl',
      genRuns: {
        early: run({
          jobId: 'early',
          at: -9000,
          artifacts: [{ path: '/w/old.glb', kind: 'model' }],
        }),
        other: run({
          jobId: 'other',
          at: 3000,
          owner: '/s/another.jsonl',
          artifacts: [{ path: '/w/theirs.glb', kind: 'model' }],
        }),
        mine: run({ jobId: 'mine', at: 3000, artifacts: [{ path: '/w/mine.glb', kind: 'model' }] }),
      },
    });
    expect(tasks[0]?.kind).toBe('generation');
    expect(tasks[0]?.gen?.outputs.map((o) => o.name)).toEqual(['mine.glb']);
  });

  it('an ordinary command stays a command', () => {
    const tasks = buildBackgroundTasks(
      JSON.stringify({ jobs: [job({ command: 'npm run dev' })] }),
      undefined,
      { clock: new Map(), now: 0, cleared: new Set(), canStopSubagent: () => false },
    );
    expect(tasks[0]?.kind).toBe('command');
  });
});
