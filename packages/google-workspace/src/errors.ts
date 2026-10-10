/**
 * EVERY GOOGLE FAILURE, SAID IN WORDS WITH ITS FIX.
 *
 * A raw `403 PERMISSION_DENIED` in a tool result is something a small model
 * repeats to the person, or loops on. Each shape Google answers with becomes a
 * sentence that names what is wrong and what the person does about it:
 *
 *   - the API is off in their Cloud project → turn on <X> API, with Google's link
 *   - the grant does not cover the service → sign in again and tick it
 *   - signed out (`invalid_grant` on refresh) → sign in again; ~7 days in, the
 *     key is probably in Testing mode, so Publish it
 *   - offline → Google commands need the internet
 *   - not found / rate limited → plainly
 */
import { SERVICE_API } from './scopes.js';
import type { GoogleService } from './tool-names.js';

export const SETTINGS_PLACE = 'Settings → Extensions → Google Workspace';

interface GoogleErrorBody {
  readonly error?: {
    readonly code?: number;
    readonly message?: string;
    readonly status?: string;
    readonly errors?: readonly { readonly reason?: string }[];
    readonly details?: readonly {
      readonly reason?: string;
      readonly metadata?: Readonly<Record<string, string>>;
    }[];
  };
}

/** The reasons Google gave, flattened (`errors[].reason` and `details[].reason`). */
export function errorReasons(body: unknown): string[] {
  const e = (body as GoogleErrorBody | undefined)?.error;
  if (e === undefined) return [];
  return [
    ...(e.errors ?? []).map((x) => x.reason ?? ''),
    ...(e.details ?? []).map((x) => x.reason ?? ''),
    e.status ?? '',
  ].filter((r) => r !== '');
}

/** Google's own link for turning the API on, when it gave one. */
function activationUrl(body: unknown): string | undefined {
  const e = (body as GoogleErrorBody | undefined)?.error;
  for (const d of e?.details ?? []) {
    const url = d.metadata?.activationUrl;
    if (typeof url === 'string' && url.startsWith('https://')) return url;
  }
  const m = e?.message?.match(/https:\/\/console\.(?:developers|cloud)\.google\.com\/\S+/);
  return m?.[0]?.replace(/[).,]+$/, '');
}

/** The sentence for an API error response. */
export function apiErrorText(status: number, body: unknown, service: GoogleService): string {
  const reasons = errorReasons(body);
  const has = (...r: string[]) => r.some((x) => reasons.includes(x));
  const api = SERVICE_API[service].name;
  if (has('accessNotConfigured', 'SERVICE_DISABLED')) {
    const url = activationUrl(body);
    return `The ${api} is turned off in the Google Cloud project behind Bobble's sign-in key. Turn it on${url !== undefined ? ` here: ${url}` : ' in Google Cloud → APIs & Services'} — then try again.`;
  }
  if (has('insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
    return `Bobble wasn't given ${api.replace(/ API$/, '')} access when it signed in. Sign in again in ${SETTINGS_PLACE} and leave that box ticked on Google's screen.`;
  }
  if (status === 401) {
    return `Google signed Bobble out. Sign in again in ${SETTINGS_PLACE}.`;
  }
  if (status === 404) {
    return 'Google found nothing with that id — check it (or the link) and try again.';
  }
  if (status === 429 || has('rateLimitExceeded', 'userRateLimitExceeded', 'RESOURCE_EXHAUSTED')) {
    return 'Google is rate-limiting these requests. Wait a minute, then try again.';
  }
  const message = (body as GoogleErrorBody | undefined)?.error?.message;
  return `Google said no (${status}${message !== undefined ? `: ${message}` : ''}).`;
}

/** The sentence for a request that never reached Google. */
export function networkErrorText(error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  return `Google commands need the internet, and Google could not be reached (${detail}).`;
}

/**
 * The sentence for being signed out — with the Testing-mode hint when the
 * grant died about a week after it was made (Google expires Testing-mode
 * grants after 7 days).
 */
export function signedOutText(connectedAt: number | undefined, now: number = Date.now()): string {
  const base = `Google signed Bobble out. Sign in again in ${SETTINGS_PLACE}.`;
  if (connectedAt === undefined) return base;
  const days = (now - connectedAt) / 86_400_000;
  return days >= 6 && days <= 8.5
    ? `${base} It has been about 7 days: your sign-in key is in Testing mode — in Google Cloud → Google Auth Platform → Audience, press Publish app so it stops expiring.`
    : base;
}
