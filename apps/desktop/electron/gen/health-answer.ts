/**
 * THE HEALTH MODEL'S SERVER, AND THE LOOKUP BEFORE IT ANSWERS.
 *
 * The route itself is gen-tools health/route.ts; the reply streams through the
 * chat's own turn (shared turn-route.ts). Here: the app's llama-server on the
 * health model's GGUF, up on the first health question and gone five minutes after
 * the last, since a follow-up is likely and it holds under 3 GB; the question
 * turned into search terms on that server; and the services asked. The chat's own
 * server never hears of it, so its saved prefix stays warm.
 *
 * Not on disk, or not up in time: this says so and the chat's own model answers,
 * with its note and the banner.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fallbackTerms, HEALTH_TERMS_SYSTEM, parseTerms } from '@bobble/gen-tools/health/route';
import { type HealthSource, lookUpHealth } from '@bobble/gen-tools/health/sources';
import { ensureLlamaCpp, getCatalogModel, modelDir } from '@bobble/inference';
import { createLogger } from '@bobble/shared';

const log = createLogger('desktop:health-answer');

export const HEALTH_MODEL_ID = 'medgemma-1.5-4b';
const WINDOW = 16_384;
const IDLE_MS = 5 * 60_000;
const UP_TIMEOUT_MS = 45_000;
const LOOKUP_TIMEOUT_MS = 6000;

export interface HealthPrepared {
  readonly ready: boolean;
  /** Why not, when it is not. */
  readonly why?: string;
  readonly baseUrl?: string;
  readonly modelId?: string;
  readonly modelName?: string;
  readonly window?: number;
  readonly terms?: readonly string[];
  readonly sources?: readonly HealthSource[];
}

function healthGguf(): string | null {
  const model = getCatalogModel(HEALTH_MODEL_ID);
  const name = model?.files[0]?.name;
  if (name === undefined) return null;
  const file = path.join(modelDir(HEALTH_MODEL_ID), name);
  return existsSync(file) ? file : null;
}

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

let server: { child: ChildProcess; root: string; idle: NodeJS.Timeout | null } | null = null;
let starting: Promise<string> | null = null;

/** The server itself, and wait: never leave one to abort in Metal teardown. */
export async function stopHealthServer(): Promise<void> {
  const s = server;
  server = null;
  if (s === null) return;
  if (s.idle !== null) clearTimeout(s.idle);
  const gone = new Promise<void>((resolve) => s.child.once('exit', () => resolve()));
  s.child.kill('SIGTERM');
  await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
  if (s.child.exitCode === null) s.child.kill('SIGKILL');
}

function touch(): void {
  if (server === null) return;
  if (server.idle !== null) clearTimeout(server.idle);
  server.idle = setTimeout(() => void stopHealthServer(), IDLE_MS);
  server.idle.unref?.();
}

async function startServer(gguf: string): Promise<string> {
  const { serverPath } = await ensureLlamaCpp();
  const port = await freePort();
  const root = `http://127.0.0.1:${port}`;
  const child = spawn(
    serverPath,
    [
      '-m',
      gguf,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '-c',
      String(WINDOW),
      '-ngl',
      '99',
      '--parallel',
      '1',
      '--jinja',
    ],
    { stdio: ['ignore', 'ignore', 'ignore'] },
  );
  let exited = false;
  child.once('exit', () => {
    exited = true;
    if (server?.child === child) server = null;
  });
  const deadline = Date.now() + UP_TIMEOUT_MS;
  while (Date.now() < deadline && !exited) {
    const ok = await fetch(`${root}/health`)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) {
      server = { child, root, idle: null };
      log.info('health model up', { port });
      return root;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill('SIGTERM');
  throw new Error(
    exited ? 'the health model exited as it started' : 'the health model was slow to start',
  );
}

async function serverRoot(gguf: string): Promise<string> {
  if (server !== null) return server.root;
  starting ??= startServer(gguf).finally(() => {
    starting = null;
  });
  return starting;
}

/** The model's own short list of search terms; the question's words if it has none. */
async function termsFor(root: string, question: string): Promise<string[]> {
  try {
    const r = await fetch(`${root}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: HEALTH_TERMS_SYSTEM },
          { role: 'user', content: question },
        ],
        temperature: 0,
        max_tokens: 40,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    const terms = parseTerms(j.choices?.[0]?.message?.content ?? '');
    if (terms.length > 0) return terms;
  } catch {
    /* the question's own words, below */
  }
  return fallbackTerms(question);
}

async function httpGet(url: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.text();
}

export async function prepareHealthAnswer(question: string): Promise<HealthPrepared> {
  const gguf = healthGguf();
  if (gguf === null) return { ready: false, why: 'the health model is not on this Mac' };
  try {
    const root = await serverRoot(gguf);
    touch();
    const terms = await termsFor(root, question);
    const sources = await lookUpHealth(terms, httpGet);
    touch();
    log.info('health lookup', { terms, sources: sources.length });
    return {
      ready: true,
      baseUrl: `${root}/v1`,
      modelId: HEALTH_MODEL_ID,
      modelName: getCatalogModel(HEALTH_MODEL_ID)?.displayName ?? HEALTH_MODEL_ID,
      window: WINDOW,
      terms,
      sources,
    };
  } catch (err) {
    return { ready: false, why: err instanceof Error ? err.message : String(err) };
  }
}
