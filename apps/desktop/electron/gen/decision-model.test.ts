/**
 * The decision model around a heavy job: parked at the job's door, not brought
 * back by the reviewer's questions while the job runs, and back once after.
 *
 * MEASURED 2026-11-29 (the Inkling run): stopped at each picture's door and up
 * again seconds later on the next command's review — eight starts in an hour,
 * two of them while a picture was held for memory.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({
  up: false,
  starts: 0,
  stops: 0,
}));

vi.mock('node:fs', async (orig) => ({
  ...(await orig<typeof import('node:fs')>()),
  existsSync: () => true,
}));
vi.mock('@bobble/inference', () => ({
  D1_2B: {},
  ensureEngineFor: async () => ({ serverPath: '/bin/false' }),
  getCatalogModel: () => ({ files: [{ name: 'd1.gguf' }] }),
  modelDir: () => '/models/d1-2b',
}));
vi.mock('../inference/llm-main', () => ({
  chatEngineHoldsGpu: () => false,
  onChatEngineHoldsGpu: () => {},
}));
vi.mock('./idle-server', () => ({
  IdleServer: class {
    running(): boolean {
      return server.up;
    }
    async root(): Promise<string> {
      if (!server.up) {
        server.up = true;
        server.starts += 1;
      }
      return 'http://127.0.0.1:1';
    }
    async stop(): Promise<void> {
      if (server.up) server.stops += 1;
      server.up = false;
    }
  },
}));

import {
  askDecisionModel,
  DECISION_BACK_AFTER_MS,
  DECISION_BACK_LATEST_MS,
  DECISION_HELD,
  decisionModelBackWhen,
  decisionModelParked,
  parkDecisionModel,
  parkDecisionModelWhile,
  warmDecisionModel,
} from './decision-model';

let jobBusy = false;
let machineCalm = true;
parkDecisionModelWhile(() => jobBusy);
decisionModelBackWhen(() => machineCalm);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ answers: { danger: {} } }))),
  );
  server.up = false;
  server.starts = 0;
  server.stops = 0;
});
afterEach(async () => {
  jobBusy = false;
  machineCalm = true;
  await vi.advanceTimersByTimeAsync(DECISION_BACK_AFTER_MS + 2_000);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the decision model around a heavy job', () => {
  it('stays parked through the job’s questions and comes back once, after it', async () => {
    await warmDecisionModel();
    expect(server.starts).toBe(1);

    jobBusy = true;
    await parkDecisionModel();
    expect(server.up).toBe(false);
    expect(decisionModelParked()).toBe(true);

    // The reviewer asks on every command the model runs meanwhile.
    for (let i = 0; i < 5; i += 1) {
      expect(await askDecisionModel('{}', {})).toEqual({
        ready: false,
        held: true,
        why: DECISION_HELD,
      });
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(server.starts).toBe(1);

    // The job ends: not back at once (a 3D chain is a picture, then the stage)…
    jobBusy = false;
    await vi.advanceTimersByTimeAsync(DECISION_BACK_AFTER_MS / 2);
    expect(server.starts).toBe(1);
    // …and back once it has stayed gone.
    await vi.advanceTimersByTimeAsync(DECISION_BACK_AFTER_MS);
    expect(decisionModelParked()).toBe(false);
    expect(server.starts).toBe(2);
    expect((await askDecisionModel('{}', {})).ready).toBe(true);
    expect(server.starts).toBe(2);
  });

  it('stays parked across the gap between a picture and its 3D stage', async () => {
    await warmDecisionModel();
    jobBusy = true;
    await parkDecisionModel();
    await vi.advanceTimersByTimeAsync(60_000);
    jobBusy = false; // the picture is done…
    await vi.advanceTimersByTimeAsync(2_000);
    jobBusy = true; // …the 3D stage is at the door
    await parkDecisionModel();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(server.starts).toBe(1);
    jobBusy = false;
    await vi.advanceTimersByTimeAsync(DECISION_BACK_AFTER_MS + 2_000);
    expect(server.starts).toBe(2);
  });

  it('waits for a calm machine after the job, but not for good', async () => {
    await warmDecisionModel();
    jobBusy = true;
    await parkDecisionModel();
    // The job ends into a machine still on hold (the chat model back, the
    // engine's warm worker not yet gone).
    machineCalm = false;
    jobBusy = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.starts).toBe(1);
    machineCalm = true;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(server.starts).toBe(2);

    // On hold for good (a big chat model): back at the latest line anyway.
    jobBusy = true;
    await parkDecisionModel();
    machineCalm = false;
    jobBusy = false;
    await vi.advanceTimersByTimeAsync(DECISION_BACK_LATEST_MS - 5_000);
    expect(server.starts).toBe(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.starts).toBe(3);
  });

  it('does not come back after the job if no one had it up or asked for it', async () => {
    jobBusy = true;
    await parkDecisionModel();
    jobBusy = false;
    await vi.advanceTimersByTimeAsync(DECISION_BACK_AFTER_MS + 2_000);
    expect(decisionModelParked()).toBe(false);
    expect(server.starts).toBe(0);
  });
});
