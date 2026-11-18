import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { blindWindowFor, withPatientBody } from './patient-fetch';

describe('blindWindowFor', () => {
  it("gives a slow model the reply's whole budget, plus a quarter", () => {
    // SenseNova-Loop 9B: 16K tokens at 15 tok/s is ~18 min of a held-back write.
    expect(blindWindowFor(16_000, 15, 600_000)).toBeCloseTo((16_000 / 15) * 1250, -2);
  });
  it('never goes under the policy window, and caps at 90 minutes', () => {
    expect(blindWindowFor(2_000, 60, 600_000)).toBe(600_000);
    expect(blindWindowFor(200_000, 5, 600_000)).toBe(90 * 60_000);
  });
  it('takes an unmeasured model at 8 tok/s and leaves an unknown budget alone', () => {
    expect(blindWindowFor(8_000, undefined, 600_000)).toBe(1_250_000);
    expect(blindWindowFor(undefined, 15, 600_000)).toBe(600_000);
  });
});

describe('withPatientBody', () => {
  it('sends the request through a dispatcher of its own and still streams the body', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200);
      res.write('a');
      setTimeout(() => res.end('b'), 200);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    let sawDispatcher = false;
    const f = withPatientBody(((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      sawDispatcher = (init as { dispatcher?: unknown } | undefined)?.dispatcher !== undefined;
      return fetch(input, init);
    }) as typeof fetch);
    const res = await f(`http://127.0.0.1:${port}/`);
    expect(await res.text()).toBe('ab');
    expect(sawDispatcher).toBe(true);
    server.close();
  });
});
