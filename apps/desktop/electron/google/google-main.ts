/**
 * THE GOOGLE WORKSPACE CONNECTOR, MAIN'S HALF.
 *
 *  - The sign-in (google-flow.ts): the person's own Desktop-app key, PKCE, a
 *    one-use loopback on 127.0.0.1, their own browser. The refresh token is
 *    sealed with safeStorage (the Keychain) in ~/.pi/desktop/google.json.
 *  - The bridge: a Unix socket in a 0700 folder, a random token, one JSON line
 *    per request — `token` hands a pi child a short-lived access token (minted
 *    here, cached in memory), `status` says who is connected. The model's
 *    shell never sees a token: nothing goes in env or on disk.
 *  - An env contributor: every pi spawn gets PI_DESKTOP_GOOGLE (the services
 *    that are ticked AND granted, only while on and signed in), the state
 *    (off / setup / on), the access level, and the bridge's socket + token.
 *  - The setup sheet's IPC (google-contract.ts).
 *
 * UNDER A PROBE (`PI_E2E=1`) nothing leaves the Mac and nothing touches the
 * Keychain: secrets are stored unsealed in the probe's own home, no browser
 * opens, and "Sign in" connects a sample account (you@example.com) at once —
 * enough to photograph every state of the sheet without a real Google.
 * With `PI_E2E_SAFE_STORAGE_SPY=1` the box gets a stand-in that answers like
 * a working Keychain and records every call on `globalThis.__piSafeStorageCalls`,
 * so a probe can prove which paths would reach the real Keychain (and raise
 * macOS's "wants to access key … Safe Storage" prompt) — a launch must not.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, unlinkSync } from 'node:fs';
import net from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import type {
  GoogleBridgeRequest,
  GoogleStatusResult,
} from '@pi-desktop/google-workspace/bridge-protocol';
import { parseClientJson, revokeToken } from '@pi-desktop/google-workspace/oauth';
import { missingServices, scopesFor } from '@pi-desktop/google-workspace/scopes';
import {
  GOOGLE_ACCESS_ENV,
  GOOGLE_ENV,
  GOOGLE_READ_ONLY_ENV,
  GOOGLE_SOCK_ENV,
  GOOGLE_STATE_ENV,
  GOOGLE_TOKEN_ENV,
  type GoogleService,
} from '@pi-desktop/google-workspace/tool-names';
import { createLogger, type IpcHandlers, registerIpcHandlers } from '@pi-desktop/shared';
import { app, type IpcMain, safeStorage, shell } from 'electron';
import { createSecretBox, type SafeStorageLike, type SecretBox } from '../devices/secret-box';
import { registerPiEnvContributor } from '../pi/pi-env';
import { readSettings } from '../settings/settings-main';
import { type GoogleInvokeMap, type GoogleUiStatus, isAllowedGoogleLink } from './google-contract';
import { runSignIn, TokenMinter } from './google-flow';
import { GoogleStore } from './google-store';
import { type LoopbackHandle, startLoopback } from './loopback';

const log = createLogger('desktop:google');
const underProbe = (): boolean => process.env.PI_E2E === '1';

let store: GoogleStore | null = null;
let box: SecretBox | null = null;
let minter: TokenMinter | null = null;
let pending: LoopbackHandle | null = null;
let bridge: { socket: string; token: string } | null = null;

/** A Keychain stand-in for probes that records each call (see the header). */
function probeSafeStorage(): SafeStorageLike | null {
  if (process.env.PI_E2E_SAFE_STORAGE_SPY !== '1') return null;
  const g = globalThis as { __piSafeStorageCalls?: string[] };
  g.__piSafeStorageCalls ??= [];
  const calls = g.__piSafeStorageCalls;
  const seal = (p: string) => Buffer.from(`spy:${p}`, 'utf8');
  const unseal = (b: Buffer) => b.toString('utf8').replace(/^spy:/, '');
  const noted = <T>(name: string, value: T): T => {
    calls.push(name);
    return value;
  };
  return {
    isEncryptionAvailable: () => noted('isEncryptionAvailable', true),
    encryptString: (p) => noted('encryptString', seal(p)),
    decryptString: (b) => noted('decryptString', unseal(b)),
    isAsyncEncryptionAvailable: async () => noted('isAsyncEncryptionAvailable', true),
    encryptStringAsync: async (p) => noted('encryptStringAsync', seal(p)),
    decryptStringAsync: async (b) =>
      noted('decryptStringAsync', { shouldReEncrypt: false, result: unseal(b) }),
  };
}

function deps(): { store: GoogleStore; box: SecretBox; minter: TokenMinter } {
  if (store === null || box === null || minter === null) {
    box = createSecretBox(underProbe() ? probeSafeStorage() : safeStorage);
    store = new GoogleStore(path.join(homedir(), '.pi', 'desktop', 'google.json'), box);
    minter = new TokenMinter((input, init) => fetch(input, init), store);
  }
  return { store, box, minter };
}

/** The setup sheet's view of what is stored. */
async function uiStatus(): Promise<GoogleUiStatus> {
  const { store: s, box: b } = deps();
  const doc = s.read();
  const a = doc.account;
  return {
    hasClient: doc.client !== undefined,
    ...(doc.client?.projectId !== undefined ? { projectId: doc.client.projectId } : {}),
    signedIn: a !== undefined,
    ...(a !== undefined ? { account: a.email } : {}),
    services: a?.services ?? [],
    access: a?.access ?? 'read-write',
    missing: a !== undefined ? missingServices(a.scopes, a.services, a.access, readOnlyNow()) : [],
    protection: await b.protection(),
    signingIn: pending !== null,
  };
}

/**
 * The services kept to reading (the strict default: Gmail). A read-only Gmail
 * asks Google only to read mail at sign-in, and needs no more than that to be
 * usable; turning it off needs one more sign-in, which grants sending.
 */
function readOnlyNow(): GoogleService[] {
  return readSettings().googleWorkspace.mailReadOnly ? ['mail'] : [];
}

/** The services a pi spawn may use: ticked in Settings, asked for and granted at sign-in. */
export function usableServices(
  ticked: readonly GoogleService[],
  account:
    | {
        services: readonly GoogleService[];
        scopes: readonly string[];
        access: 'read' | 'read-write';
      }
    | undefined,
  /** Services kept to reading: reading is all they need granted. */
  readOnly: readonly GoogleService[] = [],
): GoogleService[] {
  if (account === undefined) return [];
  const missing = new Set(
    missingServices(account.scopes, account.services, account.access, readOnly),
  );
  return ticked.filter((s) => account.services.includes(s) && !missing.has(s));
}

function bridgeStatus(): GoogleStatusResult {
  const settings = readSettings().googleWorkspace;
  const account = deps().store.read().account;
  if (!settings.enabled)
    return { state: 'off', services: [], access: settings.access, missing: [] };
  if (account === undefined) {
    return {
      state: 'setup',
      services: [],
      access: settings.access,
      missing: [],
      needs:
        deps().store.read().client === undefined ? 'no sign-in key added yet' : 'not signed in',
    };
  }
  return {
    state: 'on',
    account: account.email,
    services: usableServices(settings.services, account, readOnlyNow()),
    access: account.access,
    missing: missingServices(account.scopes, account.services, account.access, readOnlyNow()),
  };
}

// ── the bridge socket ───────────────────────────────────────────────────────

function startBridge(): void {
  const dir = mkdtempSync(path.join(tmpdir(), 'pi-google-'));
  const socket = path.join(dir, 'g.sock');
  const token = randomBytes(24).toString('hex');
  if (existsSync(socket)) unlinkSync(socket);
  const server = net.createServer((conn) => {
    let buffer = '';
    conn.setEncoding('utf8');
    conn.on('error', () => {
      /* a peer reset must never crash main */
    });
    conn.on('data', (chunk: string) => {
      buffer += chunk;
      const nl = buffer.indexOf('\n');
      if (nl < 0) return;
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      void answer(conn, line, token);
    });
  });
  server.on('error', (e) => log.error('google bridge error', { error: String(e) }));
  server.listen(socket, () => log.info('google bridge listening'));
  app.on('will-quit', () => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bridge = { socket, token };
}

async function answer(conn: net.Socket, line: string, token: string): Promise<void> {
  let req: GoogleBridgeRequest;
  try {
    req = JSON.parse(line) as GoogleBridgeRequest;
  } catch {
    return;
  }
  const reply = (body: object) => {
    try {
      conn.write(`${JSON.stringify({ id: req.id, ...body })}\n`);
    } catch {
      /* peer gone */
    }
  };
  if (req.token !== token) {
    reply({ ok: false, error: 'unauthorized' });
    return;
  }
  try {
    if (req.method === 'status') {
      reply({ ok: true, result: bridgeStatus() });
      return;
    }
    if (req.method === 'token') {
      if (!readSettings().googleWorkspace.enabled) {
        reply({ ok: false, error: 'Google Workspace is switched off in Settings → Extensions.' });
        return;
      }
      if (underProbe()) {
        reply({
          ok: true,
          result: { accessToken: 'probe-access-token', expiresAt: Date.now() + 3_600_000 },
        });
        return;
      }
      reply({ ok: true, result: await deps().minter.token(req.params?.force === true) });
      return;
    }
    reply({ ok: false, error: `unknown method ${String(req.method)}` });
  } catch (error) {
    reply({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}

// ── the setup sheet's IPC ───────────────────────────────────────────────────

const handlers: IpcHandlers<GoogleInvokeMap> = {
  'google:status': () => uiStatus(),
  'google:set-client': async (req) => {
    const parsed = parseClientJson(req.json);
    if (!parsed.ok) return { ok: false, error: parsed.error, status: await uiStatus() };
    await deps().store.setClient(
      parsed.client.clientId,
      parsed.client.clientSecret,
      parsed.projectId,
    );
    deps().minter.reset();
    log.info('google: a Desktop-app key was added');
    return { ok: true, status: await uiStatus() };
  },
  'google:clear-client': async () => {
    deps().store.clearAll();
    deps().minter.reset();
    return { status: await uiStatus() };
  },
  'google:sign-in': async (req) => {
    if (pending !== null) {
      return {
        ok: false,
        error: 'A sign-in is already waiting in your browser.',
        status: await uiStatus(),
      };
    }
    const { store: s, minter: m } = deps();
    try {
      if (underProbe()) {
        if (s.read().client === undefined)
          throw new Error('Add your Google sign-in key first (step 4 above).');
        // Under a probe Google "grants" exactly what was asked for.
        await s.setAccount({
          email: 'you@example.com',
          refreshToken: 'probe-refresh-token',
          scopes: scopesFor(req.services, req.access, readOnlyNow()),
          services: req.services,
          access: req.access,
          connectedAt: Date.now(),
        });
      } else {
        await runSignIn(
          {
            fetch: (input, init) => fetch(input, init),
            store: s,
            open: (url) => shell.openExternal(url),
            startLoopback: (state) => startLoopback(state),
            onStarted: (h) => {
              pending = h;
            },
          },
          req.services,
          req.access,
          readOnlyNow(),
        );
      }
      m.reset();
      log.info('google: signed in');
      return { ok: true, status: await uiStatus() };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn('google: sign-in did not finish', { error: message });
      return { ok: false, error: message, status: await uiStatus() };
    } finally {
      pending = null;
    }
  },
  'google:cancel-sign-in': () => {
    pending?.close();
    pending = null;
    return { ok: true };
  },
  'google:sign-out': async () => {
    const { store: s, minter: m } = deps();
    if (!underProbe()) {
      const refresh = await s.refreshToken().catch(() => null);
      if (refresh !== null) await revokeToken((input, init) => fetch(input, init), refresh);
    }
    s.clearAccount();
    m.reset();
    return { status: await uiStatus() };
  },
  'google:open-link': async (req) => {
    if (!isAllowedGoogleLink(req.url)) return { ok: false };
    if (underProbe()) return { ok: true };
    try {
      await shell.openExternal(req.url);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  },
};

/** Wire the Google Workspace connector into main: its bridge, its env for every spawn, its IPC. */
export function registerGoogleIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
): void {
  startBridge();
  registerPiEnvContributor(() => {
    const settings = readSettings().googleWorkspace;
    const status = settings.enabled ? bridgeStatus() : null;
    return {
      [GOOGLE_STATE_ENV]: status?.state ?? 'off',
      [GOOGLE_ENV]: status?.state === 'on' ? status.services.join(',') : '',
      [GOOGLE_ACCESS_ENV]: status?.access ?? settings.access,
      [GOOGLE_READ_ONLY_ENV]: readOnlyNow().join(','),
      ...(settings.enabled && bridge !== null
        ? { [GOOGLE_SOCK_ENV]: bridge.socket, [GOOGLE_TOKEN_ENV]: bridge.token }
        : {}),
    };
  });
  registerIpcHandlers<GoogleInvokeMap>(ipcMain, handlers, { allowSender });
}
