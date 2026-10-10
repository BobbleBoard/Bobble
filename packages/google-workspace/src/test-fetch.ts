/**
 * A FAKE GOOGLE for the tests: a router of (method, URL pattern) → recorded-
 * shape JSON, and a log of every request it saw. Nothing here reaches the
 * network; the ids, people and addresses are generic sample data.
 */
import type { FetchLike } from './oauth.js';

export interface SeenRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body?: string;
}

export interface Route {
  readonly method: string;
  readonly match: RegExp;
  readonly reply: (req: SeenRequest) => { status?: number; json?: unknown; text?: string };
}

export function fakeGoogle(routes: readonly Route[]): { fetch: FetchLike; seen: SeenRequest[] } {
  const seen: SeenRequest[] = [];
  const fetch: FetchLike = async (input, init) => {
    const req: SeenRequest = {
      method: init?.method ?? 'GET',
      url: input,
      headers: { ...((init?.headers ?? {}) as Record<string, string>) },
      ...(typeof init?.body === 'string'
        ? { body: init.body }
        : init?.body instanceof Buffer
          ? { body: init.body.toString('utf8') }
          : {}),
    };
    seen.push(req);
    const route = routes.find((r) => r.method === req.method && r.match.test(input));
    if (route === undefined) {
      return new Response(
        JSON.stringify({ error: { code: 404, message: `no fake for ${req.method} ${input}` } }),
        {
          status: 404,
          headers: { 'content-type': 'application/json' },
        },
      );
    }
    const out = route.reply(req);
    const status = out.status ?? 200;
    if (out.text !== undefined) return new Response(out.text, { status });
    return new Response(JSON.stringify(out.json ?? {}), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetch, seen };
}

/** base64url, as Gmail carries bodies. */
export const b64u = (s: string) =>
  Buffer.from(s, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
