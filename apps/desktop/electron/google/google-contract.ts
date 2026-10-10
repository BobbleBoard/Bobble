/**
 * The Google Workspace connector's IPC — the setup sheet's whole conversation
 * with main. Composed into ../ipc-contract.ts.
 *
 *   google:status        what is stored: a key? signed in as whom? granted what?
 *   google:set-client    the person's Desktop-app client JSON (refused in words otherwise)
 *   google:clear-client  forget the key (and any sign-in with it)
 *   google:sign-in       loopback + PKCE in the person's own browser; resolves when done
 *   google:cancel-sign-in
 *   google:sign-out      revoke at Google, forget the sign-in, keep the key
 *   google:open-link     open a Google Cloud page (allow-listed) in the browser
 *
 * The switch and the ticks are the `googleWorkspace` setting (settings:set).
 */
import type { GoogleAccess, GoogleService } from '@pi-desktop/google-workspace/tool-names';

export interface GoogleUiStatus {
  /** A Desktop-app client has been added. */
  readonly hasClient: boolean;
  readonly projectId?: string;
  readonly signedIn: boolean;
  readonly account?: string;
  /** The services and access asked for at the last sign-in. */
  readonly services: readonly GoogleService[];
  readonly access: GoogleAccess;
  /** Ticked at sign-in, not granted on Google's screen. */
  readonly missing: readonly GoogleService[];
  /** How the stored secrets are protected (the Devices wording). */
  readonly protection: 'os' | 'weak' | 'none';
  /** A sign-in is waiting in the browser. */
  readonly signingIn: boolean;
}

export type GoogleInvokeMap = {
  'google:status': { request: undefined; response: GoogleUiStatus };
  'google:set-client': {
    request: { json: string };
    response: { ok: boolean; error?: string; status: GoogleUiStatus };
  };
  'google:clear-client': { request: undefined; response: { status: GoogleUiStatus } };
  'google:sign-in': {
    request: { services: GoogleService[]; access: GoogleAccess };
    response: { ok: boolean; error?: string; status: GoogleUiStatus };
  };
  'google:cancel-sign-in': { request: undefined; response: { ok: boolean } };
  'google:sign-out': { request: undefined; response: { status: GoogleUiStatus } };
  'google:open-link': { request: { url: string }; response: { ok: boolean } };
};

export const GOOGLE_INVOKE_CHANNELS = [
  'google:status',
  'google:set-client',
  'google:clear-client',
  'google:sign-in',
  'google:cancel-sign-in',
  'google:sign-out',
  'google:open-link',
] as const satisfies readonly (keyof GoogleInvokeMap)[];

/** The Google Cloud pages the setup sheet may open — and nothing else. */
export function isAllowedGoogleLink(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      (u.hostname === 'console.cloud.google.com' ||
        u.hostname === 'console.developers.google.com' ||
        u.hostname === 'myaccount.google.com' ||
        u.hostname === 'support.google.com')
    );
  } catch {
    return false;
  }
}
