/**
 * WHERE THE GOOGLE SIGN-IN LIVES: `~/.pi/desktop/google.json`, mode 0600.
 *
 * It holds the person's own OAuth client (its id in the clear; its secret
 * sealed), and once they sign in, the account, what Google granted, and the
 * refresh token — sealed. Sealing is the SecretBox Devices already uses
 * (../devices/secret-box.ts: Electron safeStorage → the macOS Keychain), with
 * its honest protection report: `none` on a machine with no keychain, which
 * the setup sheet says out loud.
 *
 * Access tokens are NEVER written here; they live in main's memory for their
 * hour (google-main.ts).
 *
 * Electron-free: the file path, the fs calls and the box are injected, so the
 * whole of it runs under vitest with a fake SafeStorage.
 */
import * as fs from 'node:fs';
import path from 'node:path';
import type { GoogleAccess, GoogleService } from '@pi-desktop/google-workspace/tool-names';
import { isSealedSecret, type SealedSecret, type SecretBox } from '../devices/secret-box';

export interface GoogleFile {
  readonly v: 1;
  readonly client?: {
    readonly clientId: string;
    readonly clientSecret: SealedSecret;
    readonly projectId?: string;
  };
  readonly account?: {
    readonly email: string;
    readonly refreshToken: SealedSecret;
    /** Scopes Google actually granted. */
    readonly scopes: readonly string[];
    /** The services and access asked for at sign-in. */
    readonly services: readonly GoogleService[];
    readonly access: GoogleAccess;
    /** Epoch ms — for the "about 7 days: Testing mode" hint. */
    readonly connectedAt: number;
  };
}

export interface GoogleStoreIO {
  read(file: string): string | null;
  write(file: string, text: string): void;
  remove(file: string): void;
}

export const nodeGoogleStoreIO: GoogleStoreIO = {
  read(file) {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  },
  write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { mode: 0o600 });
    fs.chmodSync(file, 0o600);
  },
  remove(file) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* already gone */
    }
  },
};

const EMPTY: GoogleFile = { v: 1 };

/** Parse the file defensively; anything malformed reads as nothing stored. */
export function parseGoogleFile(text: string | null): GoogleFile {
  if (text === null) return EMPTY;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return EMPTY;
  }
  const c = o.client as Record<string, unknown> | undefined;
  const a = o.account as Record<string, unknown> | undefined;
  const client =
    c !== undefined && typeof c.clientId === 'string' && isSealedSecret(c.clientSecret)
      ? {
          clientId: c.clientId,
          clientSecret: c.clientSecret,
          ...(typeof c.projectId === 'string' ? { projectId: c.projectId } : {}),
        }
      : undefined;
  const account =
    a !== undefined && typeof a.email === 'string' && isSealedSecret(a.refreshToken)
      ? {
          email: a.email,
          refreshToken: a.refreshToken,
          scopes: Array.isArray(a.scopes)
            ? a.scopes.filter((s): s is string => typeof s === 'string')
            : [],
          services: (Array.isArray(a.services) ? a.services : []) as GoogleService[],
          access: (a.access === 'read' ? 'read' : 'read-write') as GoogleAccess,
          connectedAt: typeof a.connectedAt === 'number' ? a.connectedAt : 0,
        }
      : undefined;
  return {
    v: 1,
    ...(client !== undefined ? { client } : {}),
    ...(client !== undefined && account !== undefined ? { account } : {}),
  };
}

export class GoogleStore {
  constructor(
    private readonly file: string,
    private readonly box: SecretBox,
    private readonly io: GoogleStoreIO = nodeGoogleStoreIO,
  ) {}

  read(): GoogleFile {
    return parseGoogleFile(this.io.read(this.file));
  }

  private write(doc: GoogleFile): void {
    this.io.write(this.file, `${JSON.stringify(doc, null, 2)}\n`);
  }

  /** Keep the person's client; a new client forgets any old sign-in (it belonged to the old key). */
  async setClient(clientId: string, clientSecret: string, projectId?: string): Promise<void> {
    this.write({
      v: 1,
      client: {
        clientId,
        clientSecret: await this.box.seal(clientSecret),
        ...(projectId !== undefined ? { projectId } : {}),
      },
    });
  }

  /** The client with its secret opened, or null. */
  async client(): Promise<{ clientId: string; clientSecret: string } | null> {
    const c = this.read().client;
    if (c === undefined) return null;
    const { plain } = await this.box.open(c.clientSecret);
    return { clientId: c.clientId, clientSecret: plain };
  }

  async setAccount(account: {
    email: string;
    refreshToken: string;
    scopes: readonly string[];
    services: readonly GoogleService[];
    access: GoogleAccess;
    connectedAt: number;
  }): Promise<void> {
    const doc = this.read();
    if (doc.client === undefined) throw new Error('No sign-in key is stored.');
    this.write({
      ...doc,
      account: { ...account, refreshToken: await this.box.seal(account.refreshToken) },
    });
  }

  async refreshToken(): Promise<string | null> {
    const a = this.read().account;
    if (a === undefined) return null;
    return (await this.box.open(a.refreshToken)).plain;
  }

  /** Forget the sign-in, keep the key (signing out). */
  clearAccount(): void {
    const doc = this.read();
    if (doc.client === undefined) {
      this.io.remove(this.file);
      return;
    }
    this.write({ v: 1, client: doc.client });
  }

  /** Forget everything (removing the key). */
  clearAll(): void {
    this.io.remove(this.file);
  }
}
