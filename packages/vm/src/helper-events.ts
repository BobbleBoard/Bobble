/**
 * The `bobble-vm run` helper's stdout, one JSON line per event (see Run.swift).
 */

export type VmHelperEvent =
  | {
      readonly event: 'state';
      readonly state: 'starting' | 'running' | 'paused' | 'stopping' | 'stopped' | 'error';
      readonly message?: string;
    }
  | { readonly event: 'vmpid'; readonly pid: number }
  | { readonly event: 'ip'; readonly ip: string }
  /** The relay into the guest agent is open (Relay.swift). */
  | { readonly event: 'agent-socket'; readonly path: string }
  | { readonly event: 'ok'; readonly op: string };

const STATES = new Set(['starting', 'running', 'paused', 'stopping', 'stopped', 'error']);

/** One line → an event, or null for anything else (a stray print, a partial line). */
export function parseHelperEvent(line: string): VmHelperEvent | null {
  let o: unknown;
  try {
    o = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof o !== 'object' || o === null) return null;
  const r = o as Record<string, unknown>;
  switch (r.event) {
    case 'state':
      return typeof r.state === 'string' && STATES.has(r.state)
        ? {
            event: 'state',
            state: r.state as 'starting',
            ...(typeof r.message === 'string' ? { message: r.message } : {}),
          }
        : null;
    case 'vmpid':
      return typeof r.pid === 'number' ? { event: 'vmpid', pid: r.pid } : null;
    case 'ip':
      return typeof r.ip === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(r.ip)
        ? { event: 'ip', ip: r.ip }
        : null;
    case 'agent-socket':
      return typeof r.path === 'string' && r.path.startsWith('/')
        ? { event: 'agent-socket', path: r.path }
        : null;
    case 'ok':
      return typeof r.op === 'string' ? { event: 'ok', op: r.op } : null;
    default:
      return null;
  }
}

/** What `bobble-vm check` prints. */
export interface VmCheck {
  readonly supported: boolean;
  readonly entitled: boolean;
  readonly maxCPUs: number;
  readonly minMemoryMiB: number;
  readonly maxMemoryMiB: number;
  readonly hostCPUs: number;
  readonly hostMemoryMiB: number;
  readonly rosetta: string;
}

export function parseCheck(text: string): VmCheck | null {
  try {
    const o = JSON.parse(text.trim()) as Partial<VmCheck>;
    return typeof o.supported === 'boolean' && typeof o.hostMemoryMiB === 'number'
      ? (o as VmCheck)
      : null;
  } catch {
    return null;
  }
}
