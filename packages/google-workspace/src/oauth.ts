/**
 * GOOGLE SIGN-IN, THE PARTS THAT ARE NOT ELECTRON: PKCE, the consent URL, the
 * code exchange, refresh, revoke, who signed in, and reading the client JSON
 * the person downloads from Google Cloud.
 *
 * THE KEY IS THE PERSON'S OWN. A Bobble-owned client would need Google's
 * verification plus a yearly security assessment for the Gmail and Drive read
 * scopes (the plan's open question 1, answered "bring your own for v1"). So
 * the person makes a "Desktop app" OAuth client in their own Google Cloud
 * project, downloads its JSON, and drops it on Bobble's setup sheet. A Desktop
 * ("installed") client is what Google allows a loopback redirect for; a Web
 * client is refused in words, with what to make instead.
 *
 * The flow (run by Electron main, electron/google/google-main.ts): PKCE S256
 * plus a random `state`, `access_type=offline` for a refresh token,
 * `prompt=consent` so a second sign-in gets one too, and a redirect to
 * `http://127.0.0.1:<random port>`. `fetch` is injected everywhere, so the
 * whole of this unit-tests against recorded-shape answers.
 */
import { createHash, randomBytes } from 'node:crypto';

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** base64url without padding. */
export function base64url(bytes: Buffer): string {
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A PKCE pair: the verifier (43–128 chars) and its S256 challenge. */
export function makePkce(random: (n: number) => Buffer = randomBytes): {
  verifier: string;
  challenge: string;
} {
  const verifier = base64url(random(48));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

export function makeState(random: (n: number) => Buffer = randomBytes): string {
  return base64url(random(24));
}

export interface AuthUrlInput {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly scopes: readonly string[];
  readonly state: string;
  readonly challenge: string;
  /** Pre-select an account on Google's chooser (a re-sign-in). */
  readonly loginHint?: string;
}

export function buildAuthUrl(input: AuthUrlInput): string {
  const q = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: input.scopes.join(' '),
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent',
  });
  if (input.loginHint !== undefined) q.set('login_hint', input.loginHint);
  return `${AUTH_URL}?${q.toString()}`;
}

export interface OAuthClient {
  readonly clientId: string;
  readonly clientSecret: string;
}

export type ClientJsonResult =
  | { readonly ok: true; readonly client: OAuthClient; readonly projectId?: string }
  | { readonly ok: false; readonly error: string };

/**
 * Read the JSON Google Cloud hands out for an OAuth client. Only a Desktop
 * ("installed") client works here; anything else is refused in words.
 */
export function parseClientJson(text: string): ClientJsonResult {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error:
        'That is not the file Google gives you for a sign-in key. In Google Cloud, open Clients, ' +
        'press the download button on your Desktop app client, and drop that .json here.',
    };
  }
  const o = (doc ?? {}) as Record<string, unknown>;
  if (o.web !== undefined) {
    return {
      ok: false,
      error:
        'This is a Web application key. Bobble needs a Desktop app key: in Google Cloud, Clients → ' +
        'Create client → Application type "Desktop app", then download that one.',
    };
  }
  const installed = o.installed as Record<string, unknown> | undefined;
  if (installed === undefined || typeof installed !== 'object') {
    return {
      ok: false,
      error:
        'This file has no Desktop app key in it. In Google Cloud, Clients → Create client → ' +
        '"Desktop app", then download its JSON.',
    };
  }
  const clientId = typeof installed.client_id === 'string' ? installed.client_id.trim() : '';
  const clientSecret =
    typeof installed.client_secret === 'string' ? installed.client_secret.trim() : '';
  if (!clientId.endsWith('.apps.googleusercontent.com') || clientSecret === '') {
    return {
      ok: false,
      error:
        'This key is missing its client id or secret. Download the JSON again from Google Cloud.',
    };
  }
  const projectId = typeof installed.project_id === 'string' ? installed.project_id : undefined;
  return projectId === undefined
    ? { ok: true, client: { clientId, clientSecret } }
    : { ok: true, client: { clientId, clientSecret }, projectId };
}

export interface TokenSet {
  readonly accessToken: string;
  /** Epoch ms. */
  readonly expiresAt: number;
  readonly refreshToken?: string;
  /** What Google actually granted (the person can untick boxes). */
  readonly scopes: readonly string[];
}

/** Google's token error, kept so the caller can say it in words. */
export class GoogleAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleAuthError';
  }
}

async function tokenRequest(
  fetchFn: FetchLike,
  body: Record<string, string>,
  now: () => number,
): Promise<TokenSet> {
  let res: Response;
  try {
    res = await fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
    });
  } catch (error) {
    throw new GoogleAuthError('offline', `Google could not be reached (${String(error)}).`);
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof json.access_token !== 'string') {
    const code = typeof json.error === 'string' ? json.error : `http_${res.status}`;
    const detail = typeof json.error_description === 'string' ? json.error_description : code;
    throw new GoogleAuthError(code, detail);
  }
  const expiresIn = typeof json.expires_in === 'number' ? json.expires_in : 3600;
  const scope = typeof json.scope === 'string' ? json.scope.split(/\s+/).filter(Boolean) : [];
  return {
    accessToken: json.access_token,
    expiresAt: now() + expiresIn * 1000,
    ...(typeof json.refresh_token === 'string' ? { refreshToken: json.refresh_token } : {}),
    scopes: scope,
  };
}

/** Trade the redirect's code (and the PKCE verifier) for tokens. */
export function exchangeCode(
  fetchFn: FetchLike,
  input: OAuthClient & { code: string; verifier: string; redirectUri: string },
  now: () => number = Date.now,
): Promise<TokenSet> {
  return tokenRequest(
    fetchFn,
    {
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: input.redirectUri,
      client_id: input.clientId,
      client_secret: input.clientSecret,
    },
    now,
  );
}

/** A fresh access token from the refresh token. */
export function refreshAccessToken(
  fetchFn: FetchLike,
  input: OAuthClient & { refreshToken: string },
  now: () => number = Date.now,
): Promise<TokenSet> {
  return tokenRequest(
    fetchFn,
    {
      grant_type: 'refresh_token',
      refresh_token: input.refreshToken,
      client_id: input.clientId,
      client_secret: input.clientSecret,
    },
    now,
  );
}

/** Tell Google to forget the grant. Best effort: a failure here never blocks signing out. */
export async function revokeToken(fetchFn: FetchLike, token: string): Promise<boolean> {
  try {
    const res = await fetchFn(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The signed-in account's email (for "Connected as …"). */
export async function fetchAccountEmail(fetchFn: FetchLike, accessToken: string): Promise<string> {
  const res = await fetchFn(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return typeof json.email === 'string' ? json.email : '';
}

/** What a token error means to the person, and what to do. */
export function authErrorText(error: unknown): string {
  if (error instanceof GoogleAuthError) {
    if (error.code === 'invalid_grant') {
      return 'Google signed Bobble out. Sign in again in Settings → Extensions → Google Workspace.';
    }
    if (error.code === 'invalid_client' || error.code === 'unauthorized_client') {
      return 'Google does not accept this sign-in key any more (it may have been deleted in Google Cloud). Add a Desktop app key again in Settings → Extensions → Google Workspace.';
    }
    if (error.code === 'offline')
      return 'Google commands need the internet, and this Mac is offline.';
    return `Google refused the sign-in: ${error.message}`;
  }
  return `Google sign-in failed: ${error instanceof Error ? error.message : String(error)}`;
}
