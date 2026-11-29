/**
 * IS THERE ANY INTERNET? — answered by what actually happened, not by a probe.
 *
 * The user: "model still has search and web tools even when there's no internet, and
 * gets confused looping in them."
 *
 * The looping is not a preference the model can be talked out of. llama-server
 * constrains the emitted tool name to the ADVERTISED list, so a model that wants
 * to look something up and has `web_search` in front of it will keep calling
 * `web_search` however many times it fails. The only thing that stops it is
 * taking the tool away.
 *
 * Deciding that with a connectivity PROBE would be worse than the bug: this app
 * is offline-first by design, and pinging a third party on the off-chance is
 * exactly the traffic it exists not to generate. The web tools already tell us —
 * a DNS or connect failure IS the answer — so the latch is set by their own
 * failures and costs nothing until one happens.
 *
 * It expires rather than sticking: someone whose wifi drops for a minute should
 * get search back without restarting the app, and {@link OFFLINE_TTL_MS} is far
 * longer than any single turn, so a turn can never loop through it.
 */

/** How long a network failure keeps the web tools off the table. */
export const OFFLINE_TTL_MS = 5 * 60 * 1000;

/** The tools that need the internet, and are withheld while it is missing. */
export const NETWORK_TOOLS: ReadonlySet<string> = new Set(['web_search', 'web_fetch']);

/**
 * Error text that means "the network is not there", as distinct from "that page
 * said 404" — a site being down is not a reason to withdraw search.
 *
 * Node's undici reports a failed connection as the famously unhelpful `fetch
 * failed` with the real reason on `cause`, which is flattened into the message
 * by the time a tool result carries it; the codes below are what appears there.
 */
const NETWORK_FAILURE =
  /\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETDOWN|ENETUNREACH|EHOSTUNREACH|ERR_INTERNET_DISCONNECTED)\b|fetch failed|getaddrinfo|network is unreachable|could not resolve host/i;

/** True when this text is a tool failing because there is no network. */
export function isNetworkFailure(text: string): boolean {
  return NETWORK_FAILURE.test(text);
}

/** The one line handed back so the model stops retrying and answers instead. */
export const OFFLINE_TOOL_NOTE =
  'There is no internet connection right now, so the web tools cannot be used: they are ' +
  'disabled until it is back. Do not try to search or fetch again — answer from what you already ' +
  'know and from the files on this machine, and say plainly which parts you could not verify.';

/*
 * NO CONNECTION, KNOWN UP FRONT — AND THE TOOLS MARKED, NOT REMOVED.
 *
 * The user (2026-11-29): "if no wifi, it should be immediately clear and tools
 * requiring wifi should be marked as such and not removed but marked by the
 * harness 'disabled, no connection'". The latch above learns it only from a
 * failed web call, and took the tools away. So, at the start of every turn, the
 * routing table is read — a LOCAL question (`route -n get default`), no traffic
 * to anyone, which keeps the rule this file was written under — and with no
 * default route the turn's note says what is disabled, and each such tool
 * answers "disabled" at once instead of trying.
 */

/** Is there a route out of this Mac? true / false, or null when it cannot tell. */
export async function hasDefaultRoute(
  run: (cmd: string, args: readonly string[]) => Promise<{ code: number; stdout: string }>,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean | null> {
  try {
    if (platform === 'darwin') {
      const r = await run('/sbin/route', ['-n', 'get', 'default']);
      return r.code === 0 && /\binterface:/.test(r.stdout);
    }
    if (platform === 'linux') {
      const r = await run('ip', ['route', 'show', 'default']);
      return r.code === 0 ? r.stdout.trim() !== '' : null;
    }
  } catch {
    return null;
  }
  return null;
}

/** Does this call need the internet? (A local page in the browser does not.) */
export function needsInternet(toolName: string, input: unknown): boolean {
  if (NETWORK_TOOLS.has(toolName)) return true;
  if (toolName.startsWith('google_') && toolName !== 'google_status') return true;
  if (toolName === 'browser_navigate') {
    const url = (input as { url?: unknown } | null)?.url;
    return (
      typeof url === 'string' &&
      /^https?:\/\//i.test(url.trim()) &&
      !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?:[:/]|$)/i.test(url.trim())
    );
  }
  return false;
}

/** What a disabled call answers — at once, without trying. */
export function disabledOfflineReason(toolName: string): string {
  const what = NETWORK_TOOLS.has(toolName)
    ? 'the web tools (search and fetch)'
    : toolName.startsWith('google_')
      ? 'Google'
      : 'a web page';
  return (
    `Disabled — no connection: this Mac has no internet right now, so ${what} cannot be reached. ` +
    'Do not retry it. Answer from what you know and the files on this machine, and say plainly ' +
    'what needs the connection.'
  );
}

/** The turn's note when there is no connection: what is disabled, and what to do. */
export const OFFLINE_TURN_NOTE =
  'No internet connection on this Mac right now. Disabled until it is back: web search and ' +
  'fetch, web pages in the built-in browser, Google, and anything that would have to download ' +
  'first (a 3D, image or audio module that is not installed yet). Everything else works. Do the ' +
  'request with what is on this machine — build it yourself where you can — and tell the person ' +
  'which part needs the connection.';

/** The latch. Session-scoped state, kept out of the module's callers. */
export interface OfflineLatch {
  /** Record a tool outcome; returns true when this one tripped the latch. */
  note(toolName: string, isError: boolean, text: string): boolean;
  /** Are the web tools currently withheld? */
  offline(): boolean;
  /** Forget everything (a fresh session starts hopeful). */
  reset(): void;
}

export function createOfflineLatch(now: () => number = Date.now): OfflineLatch {
  let since: number | null = null;
  return {
    note(toolName, isError, text) {
      if (!NETWORK_TOOLS.has(toolName)) return false;
      if (!isError) {
        // A web call that WORKED is proof the network is back — better evidence
        // than the clock, so it clears the latch early.
        since = null;
        return false;
      }
      if (!isNetworkFailure(text)) return false;
      const already = since !== null && now() - since < OFFLINE_TTL_MS;
      since = now();
      return !already;
    },
    offline() {
      return since !== null && now() - since < OFFLINE_TTL_MS;
    },
    reset() {
      since = null;
    },
  };
}
