/**
 * A stall line names what main was doing (d57 item 4: a stall a second after focus,
 * cause unknown because the line said only how long).
 */
import type { IpcMain } from 'electron';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { on: vi.fn(), off: vi.fn(), getAppMetrics: () => [] },
  BrowserWindow: { getFocusedWindow: () => null },
}));

const { lastPrimeInfo, noteMainWork, notePrime, slowestHandler, timeInvokeHandlers, workDuring } =
  await import('./stall-log');

/** Hold the thread, as a heavy synchronous handler does. */
function spin(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    /* busy */
  }
}

describe('what main was doing', () => {
  it('times an invoke handler: what it held before its first await, and in all', async () => {
    const handlers = new Map<string, (...a: unknown[]) => unknown>();
    const ipc = {
      handle: (channel: string, fn: (...a: unknown[]) => unknown) => handlers.set(channel, fn),
    } as unknown as IpcMain;
    timeInvokeHandlers(ipc);
    ipc.handle('pi:prefill', async () => {
      spin(30);
      await new Promise((r) => setTimeout(r, 5));
      return 'done';
    });
    ipc.handle('quick', () => 'fast');
    const from = Date.now();
    await expect(handlers.get('pi:prefill')?.({}, {})).resolves.toBe('done');
    await expect(handlers.get('quick')?.({})).resolves.toBe('fast');
    const seen = workDuring(from, Date.now()).work as { what: string; blockMs: number }[];
    const prime = seen.find((w) => w.what === 'ipc pi:prefill');
    expect(prime?.blockMs).toBeGreaterThanOrEqual(25);
    // A handler that held main for nothing is not noted.
    expect(seen.some((w) => w.what === 'ipc quick')).toBe(false);
  });

  it('lists the slowest work in a stall window first, with what it said about itself', () => {
    const now = Date.now();
    noteMainWork({ what: 'pi line big', at: now - 900, blockMs: 120, info: { mb: 40 } });
    noteMainWork({ what: 'pi:prefill build', at: now - 700, blockMs: 640, info: { pictures: 31 } });
    noteMainWork({ what: 'long ago', at: now - 30_000, blockMs: 900 });
    const out = workDuring(now - 1000, now).work as { what: string }[];
    expect(out.map((w) => w.what).slice(0, 2)).toEqual(['pi:prefill build', 'pi line big']);
    expect(out[0]).toMatchObject({ pictures: 31, blockMs: 640, startedMsBeforeEnd: 700 });
    expect(out.some((w) => w.what === 'long ago')).toBe(false);
  });

  it('names the slowest handler of the last 2 s, however short', async () => {
    const handlers = new Map<string, (...a: unknown[]) => unknown>();
    const ipc = {
      handle: (channel: string, fn: (...a: unknown[]) => unknown) => handlers.set(channel, fn),
    } as unknown as IpcMain;
    timeInvokeHandlers(ipc);
    // Longer than the 30 ms prime of the first test, which is still in the window.
    ipc.handle('fs:list-sessions', () => {
      spin(45);
      return [];
    });
    ipc.handle('app:ping', () => 'pong');
    await handlers.get('app:ping')?.({});
    await handlers.get('fs:list-sessions')?.({});
    const slowest = slowestHandler();
    expect(slowest?.what).toBe('fs:list-sessions');
    expect(slowest?.blockMs).toBeGreaterThanOrEqual(40);
    // Out of the window: nothing.
    expect(slowestHandler(Date.now() + 10_000)).toBeNull();
  });

  it("keeps the last prime's size, with how long ago it went", () => {
    notePrime({ messages: 630, pictures: 59, mb: 86.3, blockMs: 40 });
    const info = lastPrimeInfo(Date.now() + 1500);
    expect(info).toMatchObject({ messages: 630, pictures: 59, mb: 86.3 });
    expect(info?.agoMs).toBeGreaterThanOrEqual(1500);
  });
});
