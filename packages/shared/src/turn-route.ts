/**
 * ONE TURN ANSWERED BY ANOTHER SERVER.
 *
 * A hook decides before the turn that this message goes elsewhere (the health
 * route, gen-tools health/route.ts) and leaves the route here; the provider's
 * stream takes it on the next request for that same message. Everything after
 * that is an ordinary turn: the reply streams into the thread, Stop stops it, and
 * the conversation goes on with the answer in it. The chat's own server is never
 * sent the request, so its saved prefix stays warm.
 *
 * On `globalThis` under a registered symbol, as pi imports an extension anew for
 * each session and the hook and the provider must see the same slot.
 */
export interface TurnRoute {
  /** The message this answers: a request for anything else leaves the route alone. */
  readonly forPrompt: string;
  /** OpenAI-compatible root, ending in /v1. */
  readonly baseUrl: string;
  readonly modelId: string;
  readonly window: number;
  readonly system: string;
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly content: string }[];
  readonly temperature: number;
  readonly maxTokens: number;
  /** Said before the model says anything, whatever it goes on to say. */
  readonly opening?: string;
  /** Added to the reply when it ends, from what it said (the sources it cited). */
  readonly closing?: (reply: string) => string;
}

const SLOT = Symbol.for('bobble.turn-route');
type Holder = { [SLOT]?: TurnRoute | null };

export function setTurnRoute(route: TurnRoute | null): void {
  (globalThis as Holder)[SLOT] = route;
}

/** The route for this message, once: a retry within the turn has it from the caller. */
export function takeTurnRoute(lastUserText: string): TurnRoute | null {
  const route = (globalThis as Holder)[SLOT] ?? null;
  if (route === null || !lastUserText.includes(route.forPrompt)) return null;
  (globalThis as Holder)[SLOT] = null;
  return route;
}
