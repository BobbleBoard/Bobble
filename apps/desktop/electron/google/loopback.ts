/**
 * THE ONE-USE LOOPBACK THAT CATCHES GOOGLE'S REDIRECT.
 *
 * Google refuses sign-in inside an embedded browser, so the person signs in in
 * their own browser and Google redirects to `http://127.0.0.1:<port>/?code=…
 * &state=…`. This listens on 127.0.0.1 only (never on the network), on a port
 * the OS picks, for ONE answer: the right `state` (anything else is refused,
 * so another page cannot hand Bobble a code), or Google's `error` (the person
 * pressed Cancel). It closes after that answer, or after five minutes.
 *
 * The page the browser shows afterwards says, in words, what happened and that
 * the tab can be closed. Pure Node `http`; tested with a simulated redirect.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface LoopbackHandle {
  readonly redirectUri: string;
  /** Resolves with the code, or rejects with a sentence. */
  readonly result: Promise<{ code: string }>;
  close(): void;
}

const page = (title: string, line: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title>` +
  '<body style="font:16px -apple-system,system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 16px;color:#222">' +
  `<h1 style="font-weight:600;font-size:22px">${title}</h1><p>${line}</p></body>`;

export class SignInCancelled extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignInCancelled';
  }
}

export function startLoopback(state: string, timeoutMs = 5 * 60_000): Promise<LoopbackHandle> {
  return new Promise((resolveHandle, rejectHandle) => {
    let settle: { ok: (v: { code: string }) => void; fail: (e: Error) => void } | null = null;
    const result = new Promise<{ code: string }>((ok, fail) => {
      settle = { ok, fail };
    });
    // A caller that has given up must not see an unhandled rejection.
    result.catch(() => {});
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn();
      setImmediate(() => server.close());
    };

    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/') {
        res.writeHead(404).end();
        return;
      }
      const error = url.searchParams.get('error');
      const gotState = url.searchParams.get('state');
      const code = url.searchParams.get('code');
      if (gotState !== state) {
        // Not ours: refuse, and keep waiting for the real redirect.
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          page(
            'That sign-in was refused',
            'This link did not come from the sign-in Bobble started. Start again from Bobble.',
          ),
        );
        return;
      }
      if (error !== null) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          page(
            'Not signed in',
            'Google was told no, so nothing was connected. You can close this tab and go back to Bobble.',
          ),
        );
        finish(() =>
          settle?.fail(
            new SignInCancelled(
              error === 'access_denied'
                ? 'Sign-in was cancelled on Google’s page, so nothing was connected.'
                : `Google stopped the sign-in (${error}).`,
            ),
          ),
        );
        return;
      }
      if (code === null || code === '') {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          page('No answer from Google', 'Google sent no sign-in code. Start again from Bobble.'),
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        page(
          'Signed in',
          'Bobble has your Google sign-in. You can close this tab and go back to Bobble.',
        ),
      );
      finish(() => settle?.ok({ code }));
    });

    const timer = setTimeout(() => {
      finish(() =>
        settle?.fail(
          new SignInCancelled(
            'The sign-in waited five minutes with no answer from Google. Start it again.',
          ),
        ),
      );
    }, timeoutMs);

    server.on('error', (e) => {
      clearTimeout(timer);
      rejectHandle(e);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolveHandle({
        redirectUri: `http://127.0.0.1:${port}`,
        result,
        close: () => finish(() => settle?.fail(new SignInCancelled('Sign-in was cancelled.'))),
      });
    });
  });
}
