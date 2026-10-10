/**
 * The extension's side of the Google bridge (see ./bridge-protocol.ts): ask
 * main for an access token or the connector's status. One short connection per
 * request — tokens are cached here until a minute before they expire, so a
 * busy turn makes one request an hour, not one per call.
 */
import { createConnection } from 'node:net';
import type {
  GoogleBridgeMethod,
  GoogleBridgeResponse,
  GoogleStatusResult,
  GoogleTokenResult,
} from './bridge-protocol.js';
import { GoogleRequestError, type TokenSource } from './http.js';

export interface GoogleBridge {
  call(method: GoogleBridgeMethod, params?: { force?: boolean }): Promise<unknown>;
}

let nextId = 1;

/** A bridge over the socket main published. */
export function socketBridge(socketPath: string, token: string, timeoutMs = 120_000): GoogleBridge {
  return {
    call(method, params) {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        const sock = createConnection(socketPath);
        let buffer = '';
        const timer = setTimeout(() => {
          sock.destroy();
          reject(
            new GoogleRequestError(
              'Bobble did not answer for the Google sign-in in time. Try again.',
            ),
          );
        }, timeoutMs);
        sock.setEncoding('utf8');
        sock.on('connect', () => {
          sock.write(`${JSON.stringify({ id, token, method, ...(params ? { params } : {}) })}\n`);
        });
        sock.on('data', (chunk: string) => {
          buffer += chunk;
          const nl = buffer.indexOf('\n');
          if (nl < 0) return;
          clearTimeout(timer);
          sock.end();
          let res: GoogleBridgeResponse;
          try {
            res = JSON.parse(buffer.slice(0, nl)) as GoogleBridgeResponse;
          } catch {
            reject(
              new GoogleRequestError(
                'Bobble answered the Google sign-in in a shape this build cannot read.',
              ),
            );
            return;
          }
          if (res.ok) resolve(res.result);
          else reject(new GoogleRequestError(res.error ?? 'Google sign-in failed.'));
        });
        sock.on('error', () => {
          clearTimeout(timer);
          reject(
            new GoogleRequestError(
              'This chat cannot reach Bobble for the Google sign-in. Quit and reopen Bobble, then try again.',
            ),
          );
        });
      });
    },
  };
}

/** Access tokens from the bridge, cached in memory until a minute before they expire. */
export class BridgeTokenSource implements TokenSource {
  private cached: GoogleTokenResult | null = null;

  constructor(
    private readonly bridge: GoogleBridge,
    private readonly now: () => number = Date.now,
  ) {}

  async token(force = false): Promise<string> {
    if (!force && this.cached !== null && this.cached.expiresAt - 60_000 > this.now()) {
      return this.cached.accessToken;
    }
    const r = (await this.bridge.call(
      'token',
      force ? { force: true } : undefined,
    )) as GoogleTokenResult;
    if (typeof r?.accessToken !== 'string' || r.accessToken === '') {
      throw new GoogleRequestError('Bobble could not get a Google sign-in for this chat.');
    }
    this.cached = r;
    return r.accessToken;
  }
}

export async function bridgeStatus(bridge: GoogleBridge): Promise<GoogleStatusResult> {
  return (await bridge.call('status')) as GoogleStatusResult;
}
