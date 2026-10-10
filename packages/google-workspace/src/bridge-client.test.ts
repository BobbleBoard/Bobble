import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeTokenSource, type GoogleBridge, socketBridge } from './bridge-client.js';

let server: Server | null = null;
afterEach(() => {
  server?.close();
  server = null;
});

/** A stand-in for main's bridge on a socket in a temp folder. */
function fakeMain(
  token: string,
  answer: (req: Record<string, unknown>) => object,
): Promise<string> {
  const sock = path.join(mkdtempSync(path.join(tmpdir(), 'pd-gbr-')), 'g.sock');
  server = createServer((c) => {
    let buf = '';
    c.setEncoding('utf8');
    c.on('data', (d: string) => {
      buf += d;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      const req = JSON.parse(buf.slice(0, nl)) as Record<string, unknown>;
      const res =
        req.token === token
          ? { id: req.id, ...answer(req) }
          : { id: req.id, ok: false, error: 'unauthorized' };
      c.write(`${JSON.stringify(res)}\n`);
    });
  });
  return new Promise((resolve) => server?.listen(sock, () => resolve(sock)));
}

describe('the Google bridge, extension side', () => {
  it('asks main over the socket with the token, and reads its answer', async () => {
    const sock = await fakeMain('s3cret', (req) => ({
      ok: true,
      result: {
        method: req.method,
        force: (req.params as { force?: boolean } | undefined)?.force ?? false,
      },
    }));
    const bridge = socketBridge(sock, 's3cret');
    expect(await bridge.call('token', { force: true })).toEqual({ method: 'token', force: true });
    await expect(socketBridge(sock, 'wrong').call('status')).rejects.toThrow('unauthorized');
  });

  it('says in words when main cannot be reached', async () => {
    await expect(socketBridge('/nowhere/g.sock', 't').call('status')).rejects.toThrow(
      /cannot reach Bobble/,
    );
  });

  it('caches the access token until a minute before it expires; force asks again', async () => {
    let now = 0;
    const asked: unknown[] = [];
    const bridge: GoogleBridge = {
      async call(_m, params) {
        asked.push(params);
        return { accessToken: `tok${asked.length}`, expiresAt: now + 3_600_000 };
      },
    };
    const src = new BridgeTokenSource(bridge, () => now);
    expect(await src.token()).toBe('tok1');
    now = 3_000_000;
    expect(await src.token()).toBe('tok1');
    now = 3_550_000;
    expect(await src.token()).toBe('tok2');
    expect(await src.token(true)).toBe('tok3');
    expect(asked).toEqual([undefined, undefined, { force: true }]);
  });
});
