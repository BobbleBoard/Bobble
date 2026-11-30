import { describe, expect, it } from 'vitest';
import { type AdmitVerdict, createGen3dAdmission } from './gen3d-admission';

/**
 * A door with a clock we move: every poll is one second, and the "machine"
 * is a script of what the guardian says on each look.
 */
function rig(opts: {
  verdicts: (() => AdmitVerdict)[];
  chatComingUp?: () => boolean;
  park?: () => Promise<{ ok: boolean; reason?: string }>;
  busyElsewhere?: () => boolean;
  letGo?: () => Promise<unknown>;
}) {
  let t = 0;
  const log: string[] = [];
  const waits: (string | null)[] = [];
  const parks: number[] = [];
  const resumes: number[] = [];
  const timers: { at: number; fn: () => void }[] = [];
  let look = 0;
  const logged: { message: string; extra?: Record<string, unknown> }[] = [];
  const admission = createGen3dAdmission({
    ...(opts.letGo !== undefined ? { letGo: opts.letGo } : {}),
    admit: () => {
      const v = opts.verdicts[Math.min(look, opts.verdicts.length - 1)] as () => AdmitVerdict;
      look += 1;
      return v();
    },
    refresh: async () => {},
    room: {
      park: async () => {
        parks.push(t);
        return opts.park ? opts.park() : { ok: true };
      },
      resume: async () => {
        resumes.push(t);
        return { ok: true };
      },
      ...(opts.busyElsewhere !== undefined ? { busyElsewhere: opts.busyElsewhere } : {}),
    },
    ...(opts.chatComingUp !== undefined ? { chatComingUp: opts.chatComingUp } : {}),
    onWait: (r) => waits.push(r),
    log: (m, extra) => {
      log.push(m);
      logged.push({ message: m, ...(extra !== undefined ? { extra } : {}) });
    },
    now: () => t,
    sleep: async (ms) => {
      t += ms;
      // Fire the room keeper's timers that came due.
      for (const timer of timers.splice(0).sort((a, b) => a.at - b.at)) {
        if (timer.at <= t) timer.fn();
        else timers.push(timer);
      }
      await new Promise((r) => setImmediate(r));
    },
    setTimeout: ((fn: () => void, ms: number) => {
      const timer = { at: t + ms, fn };
      timers.push(timer);
      return timer;
    }) as unknown as typeof globalThis.setTimeout,
    clearTimeout: ((h: unknown) => {
      const i = timers.indexOf(h as { at: number; fn: () => void });
      if (i >= 0) timers.splice(i, 1);
    }) as unknown as typeof globalThis.clearTimeout,
  });
  return { admission, log, logged, waits, parks, resumes, now: () => t };
}

const fitsNot = (): AdmitVerdict => ({ ok: false, reason: 'needs about 8.4 GB' });
const fits = (): AdmitVerdict => ({ ok: true });

describe('the 3D door', () => {
  it('lets the decision model go first, counted busy meanwhile, and logs what it admitted on', async () => {
    const order: string[] = [];
    let busyDuringLetGo: boolean | undefined;
    let admission: ReturnType<typeof rig>['admission'] | undefined;
    const r = rig({
      verdicts: [
        () => {
          order.push('look');
          return { ok: true, reason: '8.4 GB needed, 14.4 GB available' };
        },
      ],
      letGo: async () => {
        order.push('let go');
        busyDuringLetGo = admission?.busy();
      },
    });
    admission = r.admission;
    const a = await r.admission.admit(8.4, { measuredPeak: true });
    expect(a.ok).toBe(true);
    expect(order).toEqual(['let go', 'look']);
    expect(busyDuringLetGo).toBe(true);
    expect(r.logged).toContainEqual({
      message: 'admitted',
      extra: { footprintGB: 8.4, on: '8.4 GB needed, 14.4 GB available' },
    });
    if (a.ok) a.release();
    expect(r.admission.busy()).toBe(false);
  });

  it('is not left busy by a job that could never fit', async () => {
    const r = rig({ verdicts: [() => ({ ok: false, never: true, reason: 'too big' })] });
    const a = await r.admission.admit(30, { measuredPeak: true });
    expect(a.ok).toBe(false);
    expect(r.admission.busy()).toBe(false);
  });

  it('lets a job that fits straight in, and parks nothing', async () => {
    const r = rig({ verdicts: [fits] });
    const a = await r.admission.admit(8.4, { measuredPeak: true });
    expect(a.ok).toBe(true);
    expect(r.parks).toEqual([]);
    expect(r.admission.busy()).toBe(true);
    if (a.ok) a.release();
    expect(r.admission.busy()).toBe(false);
  });

  it('parks the chat model for a job that does not fit beside it, and brings it back after', async () => {
    let parked = false;
    const r = rig({
      verdicts: [() => (parked ? fits() : fitsNot())],
      park: async () => {
        parked = true;
        return { ok: true };
      },
    });
    const a = await r.admission.admit(8.4, { measuredPeak: true });
    expect(a.ok).toBe(true);
    expect(r.parks.length).toBe(1);
    expect(r.waits[0]).toBe('needs about 8.4 GB');
    expect(r.waits.at(-1)).toBeNull();
    // Running: the chat stays parked.
    expect(r.resumes).toEqual([]);
    if (a.ok) a.release();
    await new Promise((res) => setImmediate(res));
    expect(r.resumes.length).toBe(1);
  });

  it('waits out a chat model that is loading instead of refusing after twenty seconds', async () => {
    // The 27B loads for 45 s. The keeper is not asked to park it meanwhile;
    // once it has landed it is, and the job goes in.
    let parked = false;
    const r = rig({
      verdicts: [() => (parked ? fits() : fitsNot())],
      chatComingUp: () => r.now() < 45_000,
      park: async () => {
        parked = true;
        return { ok: true };
      },
    });
    const a = await r.admission.admit(8.4, { measuredPeak: true });
    expect(a.ok).toBe(true);
    expect(r.parks.length).toBe(1);
    expect(r.parks[0]).toBeGreaterThanOrEqual(45_000);
    expect(r.now()).toBeLessThan(60_000);
  });

  it('admits beside a chat model that fits once it has landed, parking nothing', async () => {
    const r = rig({
      verdicts: [() => (r.now() < 30_000 ? fitsNot() : fits())],
      chatComingUp: () => r.now() < 30_000,
    });
    const a = await r.admission.admit(8.4, { measuredPeak: true });
    expect(a.ok).toBe(true);
    expect(r.parks).toEqual([]);
  });

  it('refuses with the reason when room cannot be made in time', async () => {
    const r = rig({
      verdicts: [fitsNot],
      park: async () => ({ ok: false, reason: 'a request is in flight' }),
    });
    const a = await r.admission.admit(8.4, { measuredPeak: true });
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.reason).toBe('needs about 8.4 GB');
    expect(r.now()).toBeGreaterThanOrEqual(20_000);
    expect(r.now()).toBeLessThan(25_000);
    expect(r.admission.busy()).toBe(false);
    expect(r.waits.at(-1)).toBeNull();
  });

  it('refuses a job that could never fit at once', async () => {
    const r = rig({ verdicts: [() => ({ ok: false, never: true, reason: 'needs 30 GB' })] });
    const a = await r.admission.admit(30);
    expect(a).toEqual({ ok: false, reason: 'needs 30 GB', never: true });
    expect(r.parks).toEqual([]);
  });

  it('does not bring the chat back under a picture still running', async () => {
    let parked = false;
    let pictures = true;
    const r = rig({
      verdicts: [() => (parked ? fits() : fitsNot())],
      park: async () => {
        parked = true;
        return { ok: true };
      },
      busyElsewhere: () => pictures,
    });
    const a = await r.admission.admit(8.4, { measuredPeak: true });
    if (a.ok) a.release();
    await new Promise((res) => setImmediate(res));
    expect(r.resumes).toEqual([]);
    pictures = false;
  });
});
