/**
 * A SMALL llama-server THAT COMES UP WHEN ASKED AND LEAVES WHEN IDLE.
 *
 * For a tool's model beside the chat's (the health model, the decision model): up
 * on first use, kept while it is being used, stopped a while after. Stops the server
 * itself and waits: a server orphaned or killed in Metal teardown is what the crash
 * dialog has been made of before.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import net from 'node:net';
import { createLogger } from '@bobble/shared';

const log = createLogger('desktop:idle-server');

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() =>
        typeof addr === 'object' && addr ? resolve(addr.port) : reject(new Error('no port')),
      );
    });
  });
}

export interface IdleServerOptions {
  readonly name: string;
  readonly idleMs: number;
  readonly upTimeoutMs: number;
  /** The binary and its arguments, without host or port. */
  readonly command: () => Promise<{ serverPath: string; args: readonly string[] }>;
}

export class IdleServer {
  readonly #options: IdleServerOptions;
  #live: { child: ChildProcess; root: string; idle: NodeJS.Timeout | null } | null = null;
  #starting: Promise<string> | null = null;

  constructor(options: IdleServerOptions) {
    this.#options = options;
  }

  /** Its root URL, starting it if need be; every call keeps it up a while longer. */
  async root(): Promise<string> {
    if (this.#live === null) {
      this.#starting ??= this.#start().finally(() => {
        this.#starting = null;
      });
      await this.#starting;
    }
    const live = this.#live as { root: string } | null;
    if (live === null) throw new Error(`${this.#options.name} stopped as it started`);
    this.touch();
    return live.root;
  }

  /** Up, or on its way up. */
  running(): boolean {
    return this.#live !== null || this.#starting !== null;
  }

  touch(): void {
    const live = this.#live;
    if (live === null) return;
    if (live.idle !== null) clearTimeout(live.idle);
    live.idle = setTimeout(() => void this.stop(), this.#options.idleMs);
    live.idle.unref?.();
  }

  async stop(): Promise<void> {
    // One on its way up is stopped once it is: otherwise it lands after the stop.
    if (this.#starting !== null) await this.#starting.catch(() => undefined);
    const live = this.#live;
    this.#live = null;
    if (live === null) return;
    if (live.idle !== null) clearTimeout(live.idle);
    const gone = new Promise<void>((resolve) => live.child.once('exit', () => resolve()));
    live.child.kill('SIGTERM');
    await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
    if (live.child.exitCode === null) live.child.kill('SIGKILL');
  }

  async #start(): Promise<string> {
    const { serverPath, args } = await this.#options.command();
    const port = await freePort();
    const root = `http://127.0.0.1:${port}`;
    const child = spawn(serverPath, [...args, '--host', '127.0.0.1', '--port', String(port)], {
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    let exited = false;
    child.once('exit', () => {
      exited = true;
      if (this.#live?.child === child) this.#live = null;
    });
    child.once('error', () => {
      exited = true;
    });
    const deadline = Date.now() + this.#options.upTimeoutMs;
    while (Date.now() < deadline && !exited) {
      const ok = await fetch(`${root}/health`)
        .then((r) => r.ok)
        .catch(() => false);
      if (ok) {
        this.#live = { child, root, idle: null };
        log.info(`${this.#options.name} up`, { port });
        return root;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    child.kill('SIGTERM');
    throw new Error(
      exited
        ? `${this.#options.name} exited as it started`
        : `${this.#options.name} was slow to start`,
    );
  }
}
