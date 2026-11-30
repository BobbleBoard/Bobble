/**
 * The guard's HANDS — what a verdict does to the runs registered with it.
 *
 * The verdicts themselves are pinned in packages/inference (guardian.test.ts);
 * this exercises the wiring in main: a `pause` stops every registered tree in
 * place, the calm verdict after it lets them go, a `shed` ends them (through
 * their own cancel, then the signal) and, with nothing of ours to end, parks
 * the chat model rather than letting the Mac hit the wall. With the guard
 * switched off, nothing is touched.
 */
import { totalmem } from 'node:os';
import { describe, expect, it, vi } from 'vitest';

// A machine we control: the sampler is a queue of readings.
const readings: {
  memoryFree?: number;
  memoryAvailable?: number;
  memoryFreeNow?: number;
  memory?: 'normal' | 'warn' | 'critical';
  swapIoPerSec?: number;
}[] = [];
vi.mock('@bobble/inference', async (importOriginal) => {
  const real = await importOriginal<typeof import('@bobble/inference')>();
  return {
    ...real,
    samplePressure: async () => ({
      sources: ['test'],
      ...(readings.shift() ?? { memoryFree: 0.7 }),
    }),
  };
});

import { defaultReserveGB } from '@bobble/inference';
import { guardRun, LOAD_GRACE_MS, pausables, startGuardian } from './guardian-main';

describe('the memory guard in main', () => {
  it('pauses, resumes, and terminates the runs registered with it', async () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    const announced: string[] = [];
    let guard = true;
    const parked: string[] = [];
    const g = startGuardian({
      queue: () => null,
      mode: () => 'auto',
      reserveGB: () => undefined,
      guardEnabled: () => guard,
      parkChatModel: async (why) => {
        parked.push(why);
      },
      announce: (e) =>
        announced.push(
          `${e.verdict}${e.paused ? `+paused:${e.paused.join('/')}` : ''}${e.resumed ? `+resumed:${e.resumed.join('/')}` : ''}`,
        ),
      log: () => {},
    });
    // The start-up reading (calm) has to land before the scripted ones.
    await new Promise((r) => setTimeout(r, 20));
    const cancel = vi.fn();
    const off = guardRun({
      id: 'gen3d:1',
      label: 'the 3D texture',
      kind: 'gen3d',
      pid: () => process.pid,
      cancel,
    });
    try {
      // 12% free: the pause line.
      readings.push({ memoryFree: 0.12 });
      expect(await g.refresh()).toBe('pause');
      expect(kill).toHaveBeenCalledWith(process.pid, 'SIGSTOP');
      expect(pausables.paused()).toBe(true);
      expect(announced.at(-1)).toBe('pause+paused:the 3D texture');
      // Nothing is admitted while a pause stands.
      expect(g.admit(1).ok).toBe(false);

      // Three readings OFF the pause line — still "warn", still a hold at the
      // door — and the run is let go: its own memory is what keeps the kernel
      // at warn, so waiting for calm was a pause that never lifted (MEASURED
      // 2026-09-16: CubePart in ps state T for five minutes).
      readings.push(
        { memoryFree: 0.4, memory: 'warn' },
        { memoryFree: 0.4, memory: 'warn' },
        { memoryFree: 0.4, memory: 'warn' },
      );
      expect(await g.refresh()).toBe('pause');
      expect(kill).not.toHaveBeenCalledWith(process.pid, 'SIGCONT');
      await g.refresh();
      expect(await g.refresh()).toBe('hold');
      expect(kill).toHaveBeenCalledWith(process.pid, 'SIGCONT');
      expect(announced.at(-1)).toBe('hold+resumed:the 3D texture');
      expect(pausables.paused()).toBe(false);
      expect(g.admit().ok).toBe(false); // unknown sizes wait at the door under a hold
      kill.mockClear();

      // A dip pauses it again; calm readings resume it.
      readings.push({ memoryFree: 0.12 });
      expect(await g.refresh()).toBe('pause');
      readings.push({ memoryFree: 0.7 }, { memoryFree: 0.7 }, { memoryFree: 0.7 });
      await g.refresh();
      await g.refresh();
      expect(await g.refresh()).toBe('calm');
      expect(kill).toHaveBeenCalledWith(process.pid, 'SIGCONT');
      expect(announced.at(-1)).toBe('calm+resumed:the 3D texture');

      // A pause, then the wall: the run is ended through its own cancel, and
      // the pause does not outlive it — a run registered afterwards runs.
      readings.push({ memoryFree: 0.12 });
      expect(await g.refresh()).toBe('pause');
      readings.push({ memoryFree: 0.5, memory: 'critical', memoryFreeNow: 0.01 });
      expect(await g.refresh()).toBe('shed');
      await new Promise((r) => setTimeout(r, 600));
      expect(cancel).toHaveBeenCalledWith(
        expect.stringMatching(/Stopped to keep your Mac responsive/),
      );
      expect(pausables.paused()).toBe(false);
      kill.mockClear();
      const offLater = guardRun({
        id: 'gen3d:2',
        label: 'the part split',
        kind: 'gen3d',
        pid: () => process.pid,
      });
      expect(kill).not.toHaveBeenCalledWith(process.pid, 'SIGSTOP');
      offLater();
    } finally {
      off();
    }

    // At the wall with nothing of ours running: the chat model is parked.
    readings.push(
      { memoryFree: 0.5 },
      { memoryFree: 0.5 },
      { memoryFree: 0.5 },
      { memoryFree: 0.5 },
      { memoryFree: 0.5 },
    );
    for (let i = 0; i < 5; i += 1) await g.refresh();
    readings.push({ memory: 'critical' });
    expect(await g.refresh()).toBe('shed');
    await new Promise((r) => setTimeout(r, 500));
    expect(parked.length).toBe(1);

    // Switched off: a pause-grade reading pauses nothing.
    guard = false;
    kill.mockClear();
    const off2 = guardRun({
      id: 'gen:2',
      label: 'the picture',
      kind: 'gen',
      pid: () => process.pid,
    });
    readings.push(
      { memoryFree: 0.7 },
      { memoryFree: 0.7 },
      { memoryFree: 0.7 },
      { memoryFree: 0.7 },
      { memoryFree: 0.7 },
    );
    for (let i = 0; i < 5; i += 1) await g.refresh();
    readings.push({ memoryFree: 0.12 });
    expect(await g.refresh()).toBe('pause');
    expect(kill).not.toHaveBeenCalledWith(process.pid, 'SIGSTOP');
    off2();
    g.stop();
    kill.mockRestore();
  });

  it('brings back the chat model it parked once the machine is calm (MEASURED: Qwen 3.8 27B, parked for good)', async () => {
    let parks = 0;
    let resumes = 0;
    let generating = false;
    const g = startGuardian({
      queue: () =>
        ({
          running: () => generating,
          queued: () => 0,
          shedRunning: () => [],
          reconsider: () => {},
        }) as never,
      mode: () => 'auto',
      reserveGB: () => undefined,
      parkChatModel: async () => {
        parks += 1;
        return { ok: true };
      },
      resumeChatModel: async () => {
        resumes += 1;
      },
      announce: () => {},
      log: () => {},
    });
    await new Promise((r) => setTimeout(r, 20));
    const toTheWall = async () => {
      readings.push(
        { memoryFree: 0.5 },
        { memoryFree: 0.5 },
        { memoryFree: 0.5 },
        { memoryFree: 0.5 },
      );
      for (let i = 0; i < 4; i += 1) await g.refresh();
      readings.push({ memory: 'critical' });
      expect(await g.refresh()).toBe('shed');
      await new Promise((r) => setTimeout(r, 500));
    };
    const toCalm = async () => {
      let v = await g.refresh();
      for (let i = 0; i < 12 && v !== 'calm'; i += 1) {
        readings.push({ memoryFree: 0.8 });
        v = await g.refresh();
      }
      return v;
    };
    await toTheWall();
    expect(parks).toBe(1);
    expect(resumes).toBe(0);
    expect(await toCalm()).toBe('calm');
    expect(resumes).toBe(1);
    // Never while a generation runs: what it made room for is still using it.
    await toTheWall();
    generating = true;
    expect(await toCalm()).toBe('calm');
    expect(resumes).toBe(1);
    generating = false;
    readings.push({ memoryFree: 0.8 });
    await g.refresh();
    expect(resumes).toBe(2);
    g.stop();
  });
});

describe('a chat in use is not parked for full memory alone', () => {
  it('keeps the model while the user is active, parks it for the system’s critical pressure', async () => {
    let parks = 0;
    let inUse = true;
    const lines: string[] = [];
    const g = startGuardian({
      queue: () => null,
      mode: () => 'auto',
      reserveGB: () => undefined,
      parkChatModel: async () => {
        parks += 1;
        return { ok: true };
      },
      chatInUse: () => inUse,
      announce: () => {},
      log: (l) => lines.push(l),
    });
    await new Promise((r) => setTimeout(r, 20));
    readings.push({ memoryFree: 0.02 });
    expect(await g.refresh()).toBe('shed');
    await new Promise((r) => setTimeout(r, 500));
    expect(parks).toBe(0);
    expect(lines.some((l) => l.startsWith('KEEP the chat model'))).toBe(true);

    // The system itself says critical: the machine comes first.
    readings.push({ memory: 'critical' });
    expect(await g.refresh()).toBe('shed');
    await new Promise((r) => setTimeout(r, 500));
    expect(parks).toBe(1);

    // Nobody using it: full memory parks it as before.
    inUse = false;
    for (let i = 0; i < 12; i += 1) {
      readings.push({ memoryFree: 0.8 });
      await g.refresh();
    }
    readings.push({ memoryFree: 0.02 });
    expect(await g.refresh()).toBe('shed');
    await new Promise((r) => setTimeout(r, 500));
    expect(parks).toBe(2);
    g.stop();
  });
});

describe('a freshly loaded chat model is not parked for swapping alone', () => {
  it('keeps it through the load grace, parks it for critical pressure, and after the grace', async () => {
    let parks = 0;
    let readyFor: number | undefined = 1_000;
    const lines: string[] = [];
    const g = startGuardian({
      queue: () => null,
      mode: () => 'auto',
      reserveGB: () => undefined,
      parkChatModel: async () => {
        parks += 1;
        return { ok: true };
      },
      chatInUse: () => true,
      chatReadyForMs: () => readyFor,
      announce: () => {},
      log: (l) => lines.push(l),
    });
    await new Promise((r) => setTimeout(r, 20));
    // Its own load: the swap reading the 27B makes beside Blender.
    readings.push({ memoryFree: 0.09, swapIoPerSec: 18_000 });
    await g.refresh();
    await new Promise((r) => setTimeout(r, 500));
    expect(parks).toBe(0);
    expect(lines.some((l) => /KEEP the chat model \(loaded 1s ago/.test(l))).toBe(true);

    // The system's own critical verdict outranks the grace.
    readings.push({ memory: 'critical' });
    await g.refresh();
    await new Promise((r) => setTimeout(r, 500));
    expect(parks).toBe(1);

    // Past the grace, a real thrash parks it as before.
    readyFor = LOAD_GRACE_MS + 1;
    for (let i = 0; i < 12; i += 1) {
      readings.push({ memoryFree: 0.8 });
      await g.refresh();
    }
    readings.push({ memoryFree: 0.09, swapIoPerSec: 18_000 });
    await g.refresh();
    await new Promise((r) => setTimeout(r, 500));
    expect(parks).toBe(2);
    g.stop();
  });
});

describe('a chat alone is not paused', () => {
  it('leaves the pi child running when nothing heavy is, and pauses it beside a heavy run', async () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    const g = startGuardian({
      queue: () => null,
      mode: () => 'auto',
      reserveGB: () => undefined,
      announce: () => {},
      log: () => {},
    });
    await new Promise((r) => setTimeout(r, 20));
    const offChat = guardRun({
      id: 'pi:1',
      label: 'the chat',
      kind: 'agent',
      light: true,
      neverTerminate: true,
      pid: () => 4242,
    });
    try {
      readings.push({ memoryFree: 0.13 });
      await g.refresh();
      expect(kill).not.toHaveBeenCalledWith(4242, 'SIGSTOP');

      const offHeavy = guardRun({
        id: 'gen3d:2',
        label: 'the 3D model',
        kind: 'gen3d',
        pid: () => 4343,
        cancel: () => {},
      });
      readings.push({ memoryFree: 0.13 });
      await g.refresh();
      expect(kill).toHaveBeenCalledWith(4343, 'SIGSTOP');
      expect(kill).toHaveBeenCalledWith(4242, 'SIGSTOP');
      offHeavy();
    } finally {
      offChat();
      pausables.resumeAll();
      kill.mockRestore();
      g.stop();
    }
  });
});

describe('admission waits out a chat model on its way in', () => {
  it('starts nothing heavy while a chat model loads or settles, then admits on the reading', async () => {
    let loading: { settling?: boolean } | null = null;
    const g = startGuardian({
      queue: () => null,
      mode: () => 'auto',
      reserveGB: () => undefined,
      chatLoading: () => loading,
      announce: () => {},
      log: () => {},
    });
    await new Promise((r) => setTimeout(r, 20));
    try {
      readings.push({ memoryFree: 0.9 });
      await g.refresh();
      expect(g.admit(2, { measuredPeak: true }).ok).toBe(true);

      // Loading: nothing heavy, known size or not.
      loading = {};
      const during = g.admit(2, { measuredPeak: true });
      expect(during.ok).toBe(false);
      expect(during.never).toBeUndefined();
      expect(during.reason).toMatch(/chat model is loading/);
      expect(g.admit().ok).toBe(false);

      // Landed, still settling (MLX pages its weights in after "ready").
      loading = { settling: true };
      expect(g.admit(2, { measuredPeak: true }).reason).toMatch(/just loaded/);

      // Settled: admitted on the reading, which now holds the model.
      loading = null;
      expect(g.admit(2, { measuredPeak: true }).ok).toBe(true);
      // A job that could never fit is still refused at once, load or not.
      loading = {};
      expect(g.admit(totalmem() / 1024 ** 3 + 1, { measuredPeak: true }).never).toBe(true);
    } finally {
      g.stop();
    }
  });
});

describe('admission reads what can be allocated', () => {
  const start = async (reserveGB?: number) => {
    const g = startGuardian({
      queue: () => null,
      mode: () => 'auto',
      reserveGB: () => reserveGB,
      announce: () => {},
      log: () => {},
    });
    await new Promise((r) => setTimeout(r, 20));
    return g;
  };
  const total = totalmem() / 1024 ** 3;
  /** A picture: Qwen-Image 2.1 Turbo at 1024², 7 GB → 9.05 GB with headroom. */
  const PICTURE_GB = 7;

  it('holds a picture beside the idle 9B and runs one on a busy Mac with no chat model', async () => {
    const g = await start();
    try {
      // MEASURED 2026-11-29: the 9B resident and idle — level 0.80, available 8.2 GB.
      readings.push({ memoryFree: 0.8, memoryAvailable: 8.2 / total });
      await g.refresh();
      const beside = g.admit(PICTURE_GB);
      expect(beside.ok).toBe(false); // 9.05 > 8.2
      expect(beside.reason).toMatch(/needs about 9\.0 GB and only 8\.2 GB is available$/);
      // Busy Mac, nothing to park: 11.8 GB available (MEASURED before the app
      // started) — no derived reserve on available, so it runs.
      readings.push({ memoryFree: 0.8, memoryAvailable: 11.8 / total });
      await g.refresh();
      expect(g.admit(PICTURE_GB).ok).toBe(true); // 9.05 <= 11.8
    } finally {
      g.stop();
    }
  });

  it('keeps a reserve the person set, and the level with its reserve where available is unknown', async () => {
    const g = await start(4);
    try {
      readings.push({ memoryFree: 0.8, memoryAvailable: 11.8 / total });
      await g.refresh();
      // Their 4 GB stays: 9.05 + 4 > 11.8.
      expect(g.admit(PICTURE_GB).ok).toBe(false);
    } finally {
      g.stop();
    }
    const h = await start();
    try {
      // No `memoryAvailable` (a platform that cannot say): the level and the
      // derived reserve (4 GB on 24) as before — 9.05 + reserve must be free.
      const need = PICTURE_GB * 1.15 + 1 + defaultReserveGB(total);
      readings.push({ memoryFree: (need - 0.5) / total });
      await h.refresh();
      expect(h.admit(PICTURE_GB).ok).toBe(false);
      readings.push({ memoryFree: (need + 0.5) / total });
      await h.refresh();
      expect(h.admit(PICTURE_GB).ok).toBe(true);
    } finally {
      h.stop();
    }
  });

  it('waits a measured peak that would land on the pause line, and says the numbers it admits on', async () => {
    const g = await start();
    try {
      // Plenty available, but the level the guardian pauses by would end up
      // under its 25% line at the job's peak.
      const peak = 0.35 * total;
      readings.push({ memoryFree: 0.5, memoryAvailable: 0.4 });
      await g.refresh();
      const beside = g.admit(peak, { measuredPeak: true });
      expect(beside.ok).toBe(false);
      expect(beside.reason).toMatch(/would leave about 15% of memory free while it runs/);
      readings.push({ memoryFree: 0.75, memoryAvailable: 0.6 });
      await g.refresh();
      const parked = g.admit(peak, { measuredPeak: true });
      expect(parked.ok).toBe(true);
      expect(parked.reason).toMatch(/75% free now, about 40% at its peak$/);
      // A picture keeps its own rule (headroom on available), not this line.
      readings.push({ memoryFree: 0.5, memoryAvailable: 0.6 });
      await g.refresh();
      expect(g.admit(PICTURE_GB).ok).toBe(true);
    } finally {
      g.stop();
    }
  });

  it('admits a measured peak on available as well (the 3D chain)', async () => {
    const g = await start();
    try {
      readings.push({ memoryFree: 0.8, memoryAvailable: 0.31 });
      await g.refresh();
      expect(g.admit(0.31 * total + 1, { measuredPeak: true }).ok).toBe(false);
      expect(g.admit(0.31 * total - 1, { measuredPeak: true }).ok).toBe(true);
    } finally {
      g.stop();
    }
  });
});
