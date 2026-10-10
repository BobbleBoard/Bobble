/**
 * The wire between the pi child (this extension) and Electron main, which
 * holds the Google sign-in. Same shape as the mac-agent bridge: a Unix socket
 * in a 0700 directory (PI_GOOGLE_SOCK), a random token every request echoes
 * (PI_GOOGLE_TOKEN), one JSON object per line.
 *
 * WHY A BRIDGE AT ALL: the refresh token is sealed by the OS keychain
 * (safeStorage) and only main can open it. The extension asks for a
 * short-lived ACCESS token, keeps it in memory until it expires, and never
 * puts it in the environment or on disk — so nothing the model runs in a
 * shell can read it.
 */
import type { GoogleAccess, GoogleService } from './tool-names.js';

export type GoogleBridgeMethod = 'token' | 'status';

export interface GoogleBridgeRequest {
  readonly id: number;
  readonly token: string;
  readonly method: GoogleBridgeMethod;
  readonly params?: { readonly force?: boolean };
}

export interface GoogleBridgeResponse {
  readonly id: number;
  readonly ok: boolean;
  readonly result?: unknown;
  /** Already in words (signed out, offline, no key). */
  readonly error?: string;
}

export interface GoogleTokenResult {
  readonly accessToken: string;
  /** Epoch ms. */
  readonly expiresAt: number;
}

export type GoogleConnectorState =
  /** The connector is switched off. */
  | 'off'
  /** Switched on, but no sign-in key yet, or not signed in. */
  | 'setup'
  /** Switched on and signed in. */
  | 'on';

export interface GoogleStatusResult {
  readonly state: GoogleConnectorState;
  readonly account?: string;
  readonly services: readonly GoogleService[];
  readonly access: GoogleAccess;
  /** Services ticked in Bobble that Google did not grant at sign-in. */
  readonly missing: readonly GoogleService[];
  /** What is missing for `setup`, in words. */
  readonly needs?: string;
}
