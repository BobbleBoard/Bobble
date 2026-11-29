/** The generations agents started, with what each made (Background tasks). */
import { describe, expect, it } from 'vitest';
import { applyGen3dUpdate, applyGenJob, noteRun, runsDuring } from './background-gen';

const seed = noteRun(
  {},
  { jobId: 'j1', engine: 'gen3d', owner: '/s/a.jsonl', at: 100, what: '3d' },
);

describe('background generation runs', () => {
  it('a 3D update moves its run on and keeps every file, once', () => {
    let runs = applyGen3dUpdate(
      seed,
      {
        jobId: 'j1',
        message: 'Geometry done — texturing…',
        overallPercent: 55,
        artifact: { kind: 'model-glb', path: '/w/geo.glb', label: 'Untextured geometry' },
        done: false,
      },
      200,
    );
    runs = applyGen3dUpdate(
      runs,
      {
        jobId: 'j1',
        message: 'Geometry done — texturing…',
        overallPercent: 70,
        artifact: { kind: 'model-glb', path: '/w/geo.glb', label: 'Untextured geometry' },
        done: false,
      },
      300,
    );
    expect(runs.j1).toMatchObject({ percent: 70, stage: 'Geometry done — texturing…' });
    expect(runs.j1?.artifacts).toHaveLength(1);
    runs = applyGen3dUpdate(
      runs,
      {
        jobId: 'j1',
        message: 'Done',
        overallPercent: 100,
        artifact: { kind: 'model-glb', path: '/w/tex.glb', label: 'Textured model' },
        done: true,
      },
      400,
    );
    expect(runs.j1).toMatchObject({ status: 'done', endedAt: 400 });
    expect(runs.j1?.artifacts.map((a) => a.path)).toEqual(['/w/geo.glb', '/w/tex.glb']);
  });

  it("a 3D update for a job nobody announced is a studio's, and is not kept", () => {
    const runs = applyGen3dUpdate(
      seed,
      { jobId: 'studio', message: 'x', overallPercent: 10, done: false },
      200,
    );
    expect(runs.studio).toBeUndefined();
  });

  it('a failed 3D job says so', () => {
    const runs = applyGen3dUpdate(
      seed,
      { jobId: 'j1', message: '', overallPercent: 10, done: true, error: 'out of memory' },
      200,
    );
    expect(runs.j1).toMatchObject({ status: 'error', error: 'out of memory' });
  });

  it('a picture job counts its steps and keeps its outputs', () => {
    const job = {
      id: 'pi:gen-g1',
      jobId: 'g1',
      modality: 'image' as const,
      prompt: 'a fox',
      step: 3,
      total: 12,
      outputs: [],
      status: 'generating' as const,
      startedAt: 0,
    };
    let runs = applyGenJob({}, job, '/s/a.jsonl', 500);
    expect(runs.g1).toMatchObject({ what: 'image', percent: 25, status: 'running' });
    runs = applyGenJob(
      runs,
      { ...job, outputs: ['/w/fox.png'], status: 'done' },
      '/s/a.jsonl',
      900,
    );
    expect(runs.g1).toMatchObject({ status: 'done', endedAt: 900 });
    expect(runs.g1?.artifacts).toEqual([{ path: '/w/fox.png', kind: 'image' }]);
  });

  it('an announce after the first event keeps what the event said', () => {
    const job = {
      id: 'pi:gen-g2',
      jobId: 'g2',
      modality: 'audio' as const,
      outputs: [],
      status: 'generating' as const,
      startedAt: 0,
    };
    const runs = noteRun(applyGenJob({}, job, null, 10), {
      jobId: 'g2',
      engine: 'gen',
      owner: '/s/a.jsonl',
      at: 20,
    });
    expect(runs.g2).toMatchObject({ what: 'audio', owner: '/s/a.jsonl', at: 10 });
  });

  it('runsDuring takes the runs heard of while a job ran, oldest first', () => {
    let runs = noteRun({}, { jobId: 'a', engine: 'gen3d', owner: '/s/a.jsonl', at: 5000 });
    runs = noteRun(runs, { jobId: 'b', engine: 'gen3d', owner: '/s/a.jsonl', at: 2000 });
    runs = noteRun(runs, { jobId: 'late', engine: 'gen3d', owner: '/s/a.jsonl', at: 99_000 });
    expect(
      runsDuring(runs, { startedAt: 1500, endedAt: 9000 }, '/s/a.jsonl').map((r) => r.jobId),
    ).toEqual(['b', 'a']);
  });
});
