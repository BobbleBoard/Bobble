import http from 'node:http';
import type { FetchLike } from '@pi-desktop/google-workspace/oauth';
import { SCOPE } from '@pi-desktop/google-workspace/scopes';
import { describe, expect, it } from 'vitest';
import { createSecretBox, type SafeStorageLike } from '../devices/secret-box';
import { isAllowedGoogleLink } from './google-contract';
import { runSignIn, TokenMinter } from './google-flow';
import { GoogleStore, type GoogleStoreIO, parseGoogleFile } from './google-store';
import { startLoopback } from './loopback';

/** A keychain stand-in: "encrypts" by reversing and tagging, so a test can see it was sealed. */
const fakeSafeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`sealed:${[...s].reverse().join('')}`),
  decryptString: (b) => [...b.toString().replace(/^sealed:/, '')].reverse().join(''),
};

function memoryStore() {
  const files = new Map<string, string>();
  const io: GoogleStoreIO = {
    read: (f) => files.get(f) ?? null,
    write: (f, t) => {
      files.set(f, t);
    },
    remove: (f) => {
      files.delete(f);
    },
  };
  return {
    store: new GoogleStore('/home/google.json', createSecretBox(fakeSafeStorage, 'darwin'), io),
    files,
  };
}

/** Follow the loopback redirect the way a browser would, after Google's page. */
function browserRedirect(
  url: string,
  query: Record<string, string>,
): Promise<{ status: number; body: string }> {
  const target = new URL(url);
  for (const [k, v] of Object.entries(query)) target.searchParams.set(k, v);
  return new Promise((resolve, reject) => {
    http
      .get(target, (res) => {
        let body = '';
        res.on('data', (d) => {
          body += d;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      })
      .on('error', reject);
  });
}

function fakeGoogleAuth(seen: { url: string; body?: string }[]): FetchLike {
  return async (input, init) => {
    seen.push({ url: input, ...(typeof init?.body === 'string' ? { body: init.body } : {}) });
    if (input.endsWith('/token')) {
      const form = new URLSearchParams(String(init?.body ?? ''));
      if (form.get('grant_type') === 'refresh_token') {
        return Response.json({ access_token: 'fresh-access', expires_in: 3600 });
      }
      return Response.json({
        access_token: 'first-access',
        refresh_token: 'fake-refresh-token',
        expires_in: 3600,
        scope: `openid ${SCOPE.email} ${SCOPE.gmailRead}`,
      });
    }
    if (input.includes('userinfo')) return Response.json({ email: 'you@example.com' });
    return new Response('{}', { status: 404 });
  };
}

describe('the store', () => {
  it('seals the client secret and the refresh token; the id stays readable', async () => {
    const { store, files } = memoryStore();
    await store.setClient('fake.apps.googleusercontent.com', 'fake-secret', 'demo');
    await store.setAccount({
      email: 'you@example.com',
      refreshToken: 'fake-refresh',
      scopes: [SCOPE.gmailRead],
      services: ['mail'],
      access: 'read',
      connectedAt: 5,
    });
    const raw = files.get('/home/google.json') ?? '';
    expect(raw).toContain('fake.apps.googleusercontent.com');
    expect(raw).not.toContain('fake-secret');
    expect(raw).not.toContain('fake-refresh');
    expect(await store.client()).toEqual({
      clientId: 'fake.apps.googleusercontent.com',
      clientSecret: 'fake-secret',
    });
    expect(await store.refreshToken()).toBe('fake-refresh');
    store.clearAccount();
    expect(store.read().account).toBeUndefined();
    expect(store.read().client?.clientId).toBe('fake.apps.googleusercontent.com');
  });
  it('a malformed file reads as nothing stored', () => {
    expect(parseGoogleFile('{nope')).toEqual({ v: 1 });
    expect(parseGoogleFile(JSON.stringify({ account: { email: 'x' } }))).toEqual({ v: 1 });
  });
});

describe('the loopback', () => {
  it('a redirect with the wrong state is refused, and the right one is still taken', async () => {
    const lb = await startLoopback('right-state', 10_000);
    expect(lb.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const wrong = await browserRedirect(lb.redirectUri, { state: 'forged', code: 'evil' });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toContain('That sign-in was refused');
    const right = await browserRedirect(lb.redirectUri, {
      state: 'right-state',
      code: 'good-code',
    });
    expect(right.body).toContain('You can close this tab');
    await expect(lb.result).resolves.toEqual({ code: 'good-code' });
  });
  it('Cancel on Google’s page is said in words', async () => {
    const lb = await startLoopback('s', 10_000);
    await browserRedirect(lb.redirectUri, { state: 's', error: 'access_denied' });
    await expect(lb.result).rejects.toThrow(/cancelled on Google’s page/);
  });
  it('gives up after its time', async () => {
    const lb = await startLoopback('s', 30);
    await expect(lb.result).rejects.toThrow(/no answer from Google/);
  });
});

describe('signing in end to end (simulated browser, fake Google)', () => {
  it('PKCE verifier sent, refresh token sealed, account and missing services reported', async () => {
    const { store, files } = memoryStore();
    await store.setClient('fake.apps.googleusercontent.com', 'fake-secret');
    const seen: { url: string; body?: string }[] = [];
    const opened: string[] = [];
    const result = await runSignIn(
      {
        fetch: fakeGoogleAuth(seen),
        store,
        startLoopback: (state) => startLoopback(state, 10_000),
        open: async (url) => {
          opened.push(url);
          const u = new URL(url);
          // The person approves on Google's page; Google redirects back.
          await browserRedirect(u.searchParams.get('redirect_uri') ?? '', {
            state: u.searchParams.get('state') ?? '',
            code: 'auth-code',
          });
        },
        now: () => 42,
      },
      ['mail', 'calendar'],
      'read',
    );
    expect(result).toEqual({ account: 'you@example.com', missing: ['calendar'] });
    const auth = new URL(opened[0] ?? '');
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
    const exchange = new URLSearchParams(seen.find((s) => s.url.endsWith('/token'))?.body ?? '');
    expect(exchange.get('code')).toBe('auth-code');
    expect((exchange.get('code_verifier') ?? '').length).toBeGreaterThanOrEqual(43);
    expect(files.get('/home/google.json')).not.toContain('fake-refresh-token');
    expect(store.read().account).toMatchObject({
      email: 'you@example.com',
      services: ['mail', 'calendar'],
      connectedAt: 42,
    });
  });

  it('with no key it says to add one; with nothing ticked it says to tick one', async () => {
    const { store } = memoryStore();
    const deps = { fetch: fakeGoogleAuth([]), store, startLoopback, open: () => {} };
    await expect(runSignIn(deps, ['mail'], 'read')).rejects.toThrow(/Add your Google sign-in key/);
    await store.setClient('fake.apps.googleusercontent.com', 'x');
    await expect(runSignIn(deps, [], 'read')).rejects.toThrow(/Tick at least one/);
  });
});

describe('access tokens for the chats', () => {
  it('minted from the sealed refresh token, then cached', async () => {
    const { store } = memoryStore();
    await store.setClient('fake.apps.googleusercontent.com', 'x');
    await store.setAccount({
      email: 'e',
      refreshToken: 'r',
      scopes: [],
      services: [],
      access: 'read',
      connectedAt: 0,
    });
    const seen: { url: string; body?: string }[] = [];
    const minter = new TokenMinter(fakeGoogleAuth(seen), store, () => 1_000);
    expect((await minter.token()).accessToken).toBe('fresh-access');
    await minter.token();
    expect(seen).toHaveLength(1);
    await minter.token(true);
    expect(seen).toHaveLength(2);
  });
  it('a revoked grant is "sign in again", with the Testing-mode hint a week in', async () => {
    const { store } = memoryStore();
    await store.setClient('fake.apps.googleusercontent.com', 'x');
    await store.setAccount({
      email: 'e',
      refreshToken: 'r',
      scopes: [],
      services: [],
      access: 'read',
      connectedAt: 0,
    });
    const dead: FetchLike = async () => Response.json({ error: 'invalid_grant' }, { status: 400 });
    await expect(new TokenMinter(dead, store, () => 7 * 86_400_000).token()).rejects.toThrow(
      /Testing mode.*Publish app/,
    );
  });
  it('only Google Cloud pages may be opened from the sheet', () => {
    expect(isAllowedGoogleLink('https://console.cloud.google.com/apis/credentials')).toBe(true);
    expect(isAllowedGoogleLink('https://evil.example.com/console.cloud.google.com')).toBe(false);
    expect(isAllowedGoogleLink('http://console.cloud.google.com/')).toBe(false);
  });
});
