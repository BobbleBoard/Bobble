/**
 * SIGNING IN, AND HANDING OUT ACCESS TOKENS — the electron-free half of
 * google-main.ts, so the whole flow tests with a fake fetch, a fake keychain
 * and a simulated browser.
 *
 *   runSignIn:   the person's key → PKCE + state → the loopback → their
 *                browser → the code → tokens → who it is → sealed and stored.
 *   TokenMinter: an access token from the sealed refresh token, kept in
 *                memory for its hour; a dead grant is said in words.
 */

import { signedOutText } from '@pi-desktop/google-workspace/errors';
import {
  buildAuthUrl,
  exchangeCode,
  type FetchLike,
  fetchAccountEmail,
  GoogleAuthError,
  makePkce,
  makeState,
  refreshAccessToken,
} from '@pi-desktop/google-workspace/oauth';
import { missingServices, scopesFor } from '@pi-desktop/google-workspace/scopes';
import type { GoogleAccess, GoogleService } from '@pi-desktop/google-workspace/tool-names';
import type { GoogleStore } from './google-store';
import type { LoopbackHandle } from './loopback';

export interface SignInDeps {
  readonly fetch: FetchLike;
  readonly store: GoogleStore;
  /** Open the consent page in the person's own browser. */
  readonly open: (url: string) => Promise<void> | void;
  readonly startLoopback: (state: string) => Promise<LoopbackHandle>;
  readonly now?: () => number;
  /** The handle, for a Cancel from the sheet. */
  readonly onStarted?: (handle: LoopbackHandle) => void;
}

export interface SignInResult {
  readonly account: string;
  readonly missing: readonly GoogleService[];
}

export async function runSignIn(
  deps: SignInDeps,
  services: readonly GoogleService[],
  access: GoogleAccess,
  /** Services kept to reading: Google is asked only to read them. */
  readOnly: readonly GoogleService[] = [],
): Promise<SignInResult> {
  const client = await deps.store.client();
  if (client === null) throw new Error('Add your Google sign-in key first (step 4 above).');
  if (services.length === 0) throw new Error('Tick at least one Google service to sign in for.');
  const { verifier, challenge } = makePkce();
  const state = makeState();
  const handle = await deps.startLoopback(state);
  deps.onStarted?.(handle);
  const url = buildAuthUrl({
    clientId: client.clientId,
    redirectUri: handle.redirectUri,
    scopes: scopesFor(services, access, readOnly),
    state,
    challenge,
  });
  try {
    await deps.open(url);
  } catch (error) {
    handle.close();
    throw new Error(`Bobble could not open your browser for Google's sign-in (${String(error)}).`);
  }
  const { code } = await handle.result;
  const tokens = await exchangeCode(deps.fetch, {
    ...client,
    code,
    verifier,
    redirectUri: handle.redirectUri,
  });
  if (tokens.refreshToken === undefined) {
    throw new Error(
      'Google did not give Bobble a lasting sign-in. In your Google Account → Security → Third-party ' +
        'access, remove your Bobble key, then sign in again.',
    );
  }
  const account = await fetchAccountEmail(deps.fetch, tokens.accessToken);
  await deps.store.setAccount({
    email: account || 'your Google account',
    refreshToken: tokens.refreshToken,
    scopes: tokens.scopes,
    services,
    access,
    connectedAt: (deps.now ?? Date.now)(),
  });
  return { account, missing: missingServices(tokens.scopes, services, access, readOnly) };
}

/** Access tokens for the pi children, from the sealed refresh token. */
export class TokenMinter {
  private cached: { accessToken: string; expiresAt: number } | null = null;

  constructor(
    private readonly fetchFn: FetchLike,
    private readonly store: GoogleStore,
    private readonly now: () => number = Date.now,
  ) {}

  /** Forget the cached token (a new sign-in, a sign-out). */
  reset(): void {
    this.cached = null;
  }

  async token(force = false): Promise<{ accessToken: string; expiresAt: number }> {
    if (!force && this.cached !== null && this.cached.expiresAt - 60_000 > this.now()) {
      return this.cached;
    }
    const client = await this.store.client();
    const refreshToken = await this.store.refreshToken();
    if (client === null || refreshToken === null) {
      throw new Error(
        'Google Workspace is not signed in. The user signs in in Settings → Extensions → Google Workspace.',
      );
    }
    try {
      const t = await refreshAccessToken(this.fetchFn, { ...client, refreshToken }, this.now);
      this.cached = { accessToken: t.accessToken, expiresAt: t.expiresAt };
      return this.cached;
    } catch (error) {
      if (error instanceof GoogleAuthError && error.code === 'invalid_grant') {
        throw new Error(signedOutText(this.store.read().account?.connectedAt, this.now()));
      }
      if (error instanceof GoogleAuthError && error.code === 'offline') {
        throw new Error('Google commands need the internet, and this Mac is offline.');
      }
      throw new Error(error instanceof Error ? error.message : String(error));
    }
  }
}
