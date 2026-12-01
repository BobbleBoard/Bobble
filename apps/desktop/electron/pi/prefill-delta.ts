/**
 * A PRIME SENDS ONLY WHAT CHANGED.
 *
 * The composer's prime (`pi:prefill`) carried the whole resident conversation on
 * every call — every base prime, every typed prime while someone types, every
 * return to the window — and in a chat with screenshots that is the screenshots as
 * base64, tens of megabytes, copied into main and decoded there each time (the d57
 * freeze report, item 4). Between two primes almost all of it is the same: the
 * resident conversation is one array, re-made only when a turn publishes a new one,
 * and only the draft at its end moves.
 *
 * So the renderer sends the messages after the part main already holds, naming the
 * prime that part came from (its token) and how many leading messages to keep; main
 * keeps the last prime's messages per window and rebuilds the whole from them. The
 * kept messages are the SAME objects from one prime to the next, which is also what
 * lets the provider encode each one once (prefill-completion's encode cache). A base
 * main no longer holds (a restart, another window's prime, the hold expired) is
 * answered `resend`, and the renderer sends the whole.
 *
 * Pure: no Electron, no DOM — the renderer and main share it.
 */

export type PrimeMessage = Record<string, unknown>;

/** The leading messages to take from a prime main already holds. */
export interface PrimeBase {
  /** The token of the prime whose messages main holds. */
  readonly token: string;
  /** How many of its leading messages this prime begins with. */
  readonly keep: number;
}

/** A prime's messages as kept by whoever sent or received it. */
export interface HeldPrime {
  readonly token: string;
  readonly messages: readonly PrimeMessage[];
}

/** The renderer's half: what to send for `messages`, given the prime sent last. */
export function primeRequestParts(
  last: HeldPrime | null,
  messages: readonly PrimeMessage[],
  token: string,
): { messages: PrimeMessage[]; base?: PrimeBase; token: string } {
  let keep = 0;
  if (last !== null) {
    const n = Math.min(last.messages.length, messages.length);
    while (keep < n && last.messages[keep] === messages[keep]) keep += 1;
  }
  if (last === null || keep === 0) return { messages: [...messages], token };
  return { messages: messages.slice(keep), base: { token: last.token, keep }, token };
}

/**
 * Main's half: the whole messages of a prime, from its request and the prime held
 * for that window. Null when the request names a base that is not held — the
 * renderer then sends the whole.
 */
export function primeMessagesFrom(
  held: HeldPrime | undefined,
  req: { readonly messages: readonly PrimeMessage[]; readonly base?: PrimeBase },
): PrimeMessage[] | null {
  if (req.base === undefined) return [...req.messages];
  if (
    held === undefined ||
    held.token !== req.base.token ||
    req.base.keep < 0 ||
    held.messages.length < req.base.keep
  ) {
    return null;
  }
  return [...held.messages.slice(0, req.base.keep), ...req.messages];
}
