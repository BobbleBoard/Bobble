/**
 * NO BODY TIMEOUT ON A LOCAL MODEL SERVER, AND A BLIND WINDOW THAT FITS THE REPLY.
 *
 * Node's fetch (its bundled undici) drops a response after 300 s without a byte of body,
 * with the error "terminated". mlx_lm.server holds a tool call back until it is complete
 * and sends nothing meanwhile (no keepalive, unlike rapid-mlx). MEASURED 2026-11-17:
 * SenseNova-Loop 9B writing one landing page in a single `write` (15K+ tokens at 15 tok/s)
 * was cut twice, ~300 s after its last streamed text. The stall watchdog decides about
 * silence on this path, so the request goes through an Agent with no body or header
 * timeout, built from Node's own global dispatcher's class: no undici dependency.
 */

type AgentClass = new (opts: { bodyTimeout: number; headersTimeout: number }) => object;
interface DispatcherLike {
  readonly dispatch?: unknown;
  readonly constructor?: AgentClass;
}

let patient: object | null | undefined;
let warming: Promise<unknown> | undefined;

function patientDispatcher(): object | null {
  if (patient !== undefined) return patient;
  // Node 26 keeps the real Agent at .2 and a wrapper at .1; older Nodes only .1.
  for (const version of [2, 1]) {
    const g = (globalThis as unknown as Record<symbol, DispatcherLike | undefined>)[
      Symbol.for(`undici.globalDispatcher.${version}`)
    ];
    if (g !== undefined && typeof g.dispatch === 'function' && g.constructor !== undefined) {
      try {
        patient = new g.constructor({ bodyTimeout: 0, headersTimeout: 0 });
        return patient;
      } catch {
        // Not an Agent class after all: try the other slot.
      }
    }
  }
  return null;
}

/**
 * A fetch whose requests carry the patient dispatcher. Node creates its global dispatcher
 * on the first fetch, so a `data:` fetch (no network) is made once before the first real
 * request; a Node without the slots gets plain fetch.
 */
export function withPatientBody(f: typeof fetch): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (patient === undefined && warming === undefined) {
      warming = fetch('data:,').catch(() => undefined);
    }
    if (warming !== undefined) await warming;
    const d = patientDispatcher();
    return f(input, d === null ? init : ({ ...(init ?? {}), dispatcher: d } as RequestInit));
  }) as typeof fetch;
}

/**
 * The longest a server that cannot report progress may stay silent: the reply's whole
 * token budget at this model's speed, plus a quarter, capped at 90 minutes, never under
 * the policy's own window. An unmeasured model is taken at 8 tok/s. Pure.
 */
export function blindWindowFor(
  maxTokens: number | undefined,
  tps: number | undefined,
  floorMs: number,
): number {
  if (maxTokens === undefined || !(maxTokens > 0)) return floorMs;
  const rate = tps !== undefined && tps > 0 ? tps : 8;
  return Math.min(Math.max(floorMs, (maxTokens / rate) * 1000 * 1.25), 90 * 60_000);
}
