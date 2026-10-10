import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  authErrorText,
  base64url,
  buildAuthUrl,
  exchangeCode,
  GoogleAuthError,
  makePkce,
  parseClientJson,
  refreshAccessToken,
  revokeToken,
} from './oauth.js';
import { enableApisUrl, missingServices, SCOPE, scopesFor } from './scopes.js';
import { fakeGoogle } from './test-fetch.js';

const CLIENT = { clientId: 'fake-client.apps.googleusercontent.com', clientSecret: 'fake-secret' };

describe('PKCE and the consent URL', () => {
  it('the challenge is the S256 of the verifier', () => {
    const { verifier, challenge } = makePkce();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(base64url(createHash('sha256').update(verifier).digest()));
  });
  it('asks for offline access with PKCE, state and the loopback redirect', () => {
    const url = new URL(
      buildAuthUrl({
        clientId: CLIENT.clientId,
        redirectUri: 'http://127.0.0.1:53123',
        scopes: scopesFor(['mail'], 'read'),
        state: 'st4te',
        challenge: 'ch4llenge',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const q = url.searchParams;
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('code_challenge')).toBe('ch4llenge');
    expect(q.get('state')).toBe('st4te');
    expect(q.get('access_type')).toBe('offline');
    expect(q.get('redirect_uri')).toBe('http://127.0.0.1:53123');
    expect(q.get('scope')).toBe(`openid ${SCOPE.email} ${SCOPE.gmailRead}`);
  });
});

describe('the client JSON the person brings', () => {
  it('reads a Desktop app ("installed") client', () => {
    const r = parseClientJson(
      JSON.stringify({
        installed: { client_id: CLIENT.clientId, client_secret: 'x', project_id: 'demo-project' },
      }),
    );
    expect(r).toEqual({
      ok: true,
      client: { clientId: CLIENT.clientId, clientSecret: 'x' },
      projectId: 'demo-project',
    });
  });
  it('refuses a Web client in words, saying what to make instead', () => {
    const r = parseClientJson(
      JSON.stringify({ web: { client_id: CLIENT.clientId, client_secret: 'x' } }),
    );
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Web application key.*Desktop app/);
  });
  it('refuses something that is not a client file', () => {
    expect(parseClientJson('not json').ok).toBe(false);
    expect(parseClientJson('{"installed":{"client_id":"nope"}}').ok).toBe(false);
  });
});

describe('exchange, refresh, revoke', () => {
  it('sends the PKCE verifier with the code and reads the granted scopes', async () => {
    const { fetch, seen } = fakeGoogle([
      {
        method: 'POST',
        match: /oauth2\.googleapis\.com\/token$/,
        reply: () => ({
          json: {
            access_token: 'fake-access',
            refresh_token: 'fake-refresh',
            expires_in: 3599,
            scope: `openid ${SCOPE.gmailRead}`,
          },
        }),
      },
    ]);
    const t = await exchangeCode(
      fetch,
      { ...CLIENT, code: 'c0de', verifier: 'v3rifier', redirectUri: 'http://127.0.0.1:1' },
      () => 1000,
    );
    expect(t).toEqual({
      accessToken: 'fake-access',
      refreshToken: 'fake-refresh',
      expiresAt: 1000 + 3599_000,
      scopes: ['openid', SCOPE.gmailRead],
    });
    const body = new URLSearchParams(seen[0]?.body ?? '');
    expect(body.get('code_verifier')).toBe('v3rifier');
    expect(body.get('grant_type')).toBe('authorization_code');
  });
  it('a dead refresh token is invalid_grant, said as "sign in again"', async () => {
    const { fetch } = fakeGoogle([
      {
        method: 'POST',
        match: /token$/,
        reply: () => ({
          status: 400,
          json: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' },
        }),
      },
    ]);
    const err = await refreshAccessToken(fetch, { ...CLIENT, refreshToken: 'old' }).catch((e) => e);
    expect(err).toBeInstanceOf(GoogleAuthError);
    expect((err as GoogleAuthError).code).toBe('invalid_grant');
    expect(authErrorText(err)).toMatch(/signed Bobble out\. Sign in again/);
  });
  it('revoke is best effort', async () => {
    const { fetch } = fakeGoogle([
      { method: 'POST', match: /revoke$/, reply: () => ({ json: {} }) },
    ]);
    expect(await revokeToken(fetch, 't')).toBe(true);
    const broken = async () => {
      throw new Error('offline');
    };
    expect(await revokeToken(broken, 't')).toBe(false);
  });
});

describe('scopes', () => {
  it('read-only asks for read scopes; read-write adds compose and drive.file, never all of Drive', () => {
    expect(scopesFor(['mail', 'drive'], 'read')).toEqual([
      'openid',
      SCOPE.email,
      SCOPE.gmailRead,
      SCOPE.driveRead,
    ]);
    const rw = scopesFor(['mail', 'drive'], 'read-write');
    expect(rw).toContain(SCOPE.gmailCompose);
    expect(rw).toContain(SCOPE.driveFile);
    expect(rw).not.toContain(SCOPE.drive);
    expect(rw).not.toContain(SCOPE.gmailModify);
  });
  it('finds a service Google did not grant, honouring broad scopes', () => {
    expect(missingServices([SCOPE.gmailRead], ['mail', 'calendar'], 'read')).toEqual(['calendar']);
    expect(missingServices([SCOPE.calendar], ['calendar'], 'read-write')).toEqual([]);
  });
  it('one link turns on every API the services need', () => {
    expect(enableApisUrl(['mail', 'contacts'])).toBe(
      'https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com,people.googleapis.com',
    );
  });
});
