/**
 * Ask the app to wake the sandbox computer and say where its agent is — the
 * same `ensure` the `bobble-vm exec` client sends, for a tool in the pi process
 * (the sandbox desktop) that talks to the agent itself.
 */
import net from 'node:net';
import type { AgentAddress } from './agent-client.js';

export function ensureVmAgent(
  controlPath: string,
  roots: readonly string[] = [],
  timeoutMs = 5 * 60_000,
): Promise<AgentAddress> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ path: controlPath });
    let buf = '';
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error('the sandbox computer did not start in time'));
    }, timeoutMs);
    sock.on('connect', () => sock.write(`${JSON.stringify({ op: 'ensure', roots })}\n`));
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let nl = buf.indexOf('\n');
      while (nl !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        nl = buf.indexOf('\n');
        let o: Record<string, unknown>;
        try {
          o = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if ('progress' in o) continue;
        clearTimeout(timer);
        sock.end();
        if (o.ok === true && typeof o.socket === 'string' && typeof o.token === 'string') {
          resolve({ socket: o.socket, token: o.token });
        } else {
          reject(
            new Error(
              typeof o.message === 'string' ? o.message : 'the sandbox computer could not start',
            ),
          );
        }
        return;
      }
    });
    sock.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}
