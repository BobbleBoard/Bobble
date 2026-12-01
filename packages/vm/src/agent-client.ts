/**
 * The Mac side of the guest agent's one-line requests (`mounts`, `status`, the
 * desktop's): one
 * JSON header out, one JSON line back. Commands go through the Swift client
 * (`bobble-vm exec`), not this — pi spawns that as its shell.
 */
import net from 'node:net';

/**
 * Where the agent is: the helper's unix socket, relayed into the guest over vsock
 * (Relay.swift) — never the guest's IP, which a VPN on the Mac can route away.
 */
export interface AgentAddress {
  readonly socket: string;
  readonly token: string;
}

export interface AgentStatus {
  readonly ok: boolean;
  /** cloud-init's word for the first boot: running, done, error, … */
  readonly cloudInit?: string;
  readonly uptime?: number;
  readonly memTotalMiB?: number;
  readonly memAvailableMiB?: number;
  /** sha256 of the agent's own file: the app sends its copy when this differs. */
  readonly agent?: string;
}

export interface MountsResult {
  readonly ok: boolean;
  readonly mounted?: readonly string[];
  readonly failed?: readonly string[];
  readonly message?: string;
}

/** One request, one reply line; rejects on a closed line, a bad reply or the timeout. */
export function agentRequest<T>(
  at: AgentAddress,
  op: string,
  extra: Record<string, unknown> = {},
  timeoutMs = 10_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ path: at.socket });
    let buf = '';
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error(`the sandbox computer did not answer (${op})`));
    }, timeoutMs);
    sock.on('connect', () => {
      sock.write(`${JSON.stringify({ token: at.token, op, ...extra })}\n`);
    });
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      const nl = buf.indexOf('\n');
      if (nl === -1) return;
      clearTimeout(timer);
      sock.end();
      try {
        resolve(JSON.parse(buf.slice(0, nl)) as T);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    sock.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    sock.on('close', () => {
      clearTimeout(timer);
      if (!buf.includes('\n')) reject(new Error(`the sandbox computer closed the line (${op})`));
    });
  });
}

/** Whether the agent answers at all (a status that comes back). */
export async function agentUp(at: AgentAddress, timeoutMs = 1500): Promise<AgentStatus | null> {
  try {
    return await agentRequest<AgentStatus>(at, 'status', {}, timeoutMs);
  } catch {
    return null;
  }
}
