/**
 * THE ONE WAY A COMMAND TALKS TO GOOGLE.
 *
 * `fetch` and the token source are injected, so every API module tests against
 * recorded-shape answers and a fake token. A 401 asks the token source for a
 * fresh token ONCE and retries; every other failure becomes a
 * {@link GoogleRequestError} whose message is the sentence the model reads
 * (./errors.ts) — never a stack, never a raw status line.
 *
 * A probe can point every `https://*.googleapis.com` call at a fake Google
 * (`apiBase`, from PI_GOOGLE_API_BASE — honoured only under PI_DESKTOP_E2E=1,
 * see ./index.ts): the call goes to `<apiBase>/<host><path>`.
 */
import { apiErrorText, networkErrorText } from './errors.js';
import type { FetchLike } from './oauth.js';
import type { GoogleService } from './tool-names.js';

/** Hands out an access token; `force` means the last one was refused. */
export interface TokenSource {
  token(force?: boolean): Promise<string>;
}

/** A failure already said in words. */
export class GoogleRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GoogleRequestError';
  }
}

export interface RequestOptions {
  readonly query?: Readonly<Record<string, string | number | boolean | undefined>>;
  readonly json?: unknown;
  readonly body?: BodyInit;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}

export interface GoogleClientOptions {
  readonly fetch: FetchLike;
  readonly tokens: TokenSource;
  readonly apiBase?: string;
}

export class GoogleClient {
  constructor(private readonly opts: GoogleClientOptions) {}

  /** The URL actually fetched (rewritten onto a fake Google under a probe). */
  resolve(url: string, query?: RequestOptions['query']): string {
    const u = new URL(url);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined) u.searchParams.set(k, String(v));
    }
    const base = this.opts.apiBase;
    if (base === undefined || base === '' || !/\.googleapis\.com$/.test(u.hostname)) {
      return u.toString();
    }
    return `${base.replace(/\/+$/, '')}/${u.hostname}${u.pathname}${u.search}`;
  }

  /** A request whose answer is JSON. */
  async json<T>(
    service: GoogleService,
    method: string,
    url: string,
    opts: RequestOptions = {},
  ): Promise<T> {
    const res = await this.raw(service, method, url, opts);
    if (res.status === 204) return {} as T;
    try {
      return (await res.json()) as T;
    } catch {
      throw new GoogleRequestError('Google answered with something that is not JSON.');
    }
  }

  /** A request whose answer is read by the caller (text, bytes). Never a failed status. */
  async raw(
    service: GoogleService,
    method: string,
    url: string,
    opts: RequestOptions = {},
  ): Promise<Response> {
    const target = this.resolve(url, opts.query);
    const send = async (force: boolean): Promise<Response> => {
      const token = await this.opts.tokens.token(force);
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        ...(opts.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...opts.headers,
      };
      try {
        return await this.opts.fetch(target, {
          method,
          headers,
          ...(opts.json !== undefined
            ? { body: JSON.stringify(opts.json) }
            : opts.body !== undefined
              ? { body: opts.body }
              : {}),
          ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
        });
      } catch (error) {
        if ((error as Error)?.name === 'AbortError') throw error;
        throw new GoogleRequestError(networkErrorText(error));
      }
    };
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    if (!res.ok) {
      const body = await res.json().catch(() => undefined);
      throw new GoogleRequestError(apiErrorText(res.status, body, service), res.status);
    }
    return res;
  }
}

/** The id inside a Google link (Docs, Sheets, Slides, Drive file/folder), or the text as given. */
export function googleId(idOrUrl: string): string {
  const t = idOrUrl.trim();
  const m =
    t.match(/\/d\/([A-Za-z0-9_-]{10,})/) ??
    t.match(/[?&]id=([A-Za-z0-9_-]{10,})/) ??
    t.match(/\/folders\/([A-Za-z0-9_-]{10,})/);
  return m?.[1] ?? t;
}
