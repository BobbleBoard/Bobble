/**
 * A MOTION-GRAPHICS VIDEO COMPOSED FROM THE BRIEF — one server per job.
 *
 * The user (2026-10-26): "attempt to get good results with hyperframes with
 * orqo". Orqo Hype v1 is a 7B made only to write HyperFrames compositions
 * (catalog `orqo-hype-v1`, `purpose: 'motion'`), so it never appears as a
 * model to talk to. A job starts the app's own llama-server on its GGUF, runs
 * the composer (gen-tools motion/compose.ts: its own staged prompts, one scene
 * per call, HyperFrames' check on each, the best kept and repaired, the scenes
 * joined), and stops the server — the chat model keeps the machine's one
 * serious slot between jobs, as with OmniSVG (omnisvg.ts).
 *
 * The renders go through the sealed HyperFrames (seal.ts): no network but
 * localhost, its own home, telemetry off.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  type ChatFn,
  type ComposeOutcome,
  composeVideo,
} from '@bobble/gen-tools/motion/compose';
import { isInstalled, readMotionInstall } from '@bobble/gen-tools/motion/manifest';
import { ensureLlamaCpp, getCatalogModel, modelDir } from '@bobble/inference';
import { createLogger } from '@bobble/shared';

const log = createLogger('desktop:motion-compose');

export const MOTION_COMPOSER_ID = 'orqo-hype-v1';

/** The composer's GGUF, and whether it and the motion module are both here. */
export function motionComposerFiles(): { gguf: string; ready: boolean; missing: string[] } {
  const model = getCatalogModel(MOTION_COMPOSER_ID);
  const name = model?.files[0]?.name ?? 'gguf/sft-v9b-mix-Q4_K_M.gguf';
  const dir = modelDir(MOTION_COMPOSER_ID);
  // As the download lays it out (the repo's gguf/ folder), or flat beside it.
  const gguf =
    [path.join(dir, name), path.join(dir, path.basename(name))].find((f) => existsSync(f)) ??
    path.join(dir, name);
  const missing: string[] = [];
  if (!existsSync(gguf)) missing.push(path.basename(name));
  if (!isInstalled(readMotionInstall())) missing.push('the motion module');
  return { gguf, ready: missing.length === 0, missing };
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

async function waitHealthy(base: string, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok && ((await r.json()) as { status?: string }).status === 'ok') return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('the motion composer did not come up in time');
}

export interface ComposeMotionParams {
  readonly brief: string;
  /** The project goes to `<dir>`; the video to `<dir>/renders/<name>.mp4`. */
  readonly dir: string;
  readonly name: string;
  readonly format?: string;
  readonly language?: string;
  readonly signal?: AbortSignal;
}

/** Compose one video from a brief; the server lives exactly as long as the job. */
export async function composeMotion(
  params: ComposeMotionParams,
  onStep?: (line: string) => void,
): Promise<ComposeOutcome> {
  const files = motionComposerFiles();
  if (!files.ready) {
    throw new Error(`the motion composer is not set up (missing ${files.missing.join(', ')})`);
  }
  const install = readMotionInstall();
  if (!isInstalled(install)) throw new Error('the motion module is not installed');

  const { serverPath } = await ensureLlamaCpp();
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const args = [
    '-m',
    files.gguf,
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '-c',
    '16384',
    '-ngl',
    '99',
    '--parallel',
    '1',
    '--jinja',
  ];
  log.info('motion composer starting', { port });
  const child = spawn(serverPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const stderr: string[] = [];
  child.stderr?.on('data', (d: Buffer) => {
    stderr.push(d.toString());
    if (stderr.length > 40) stderr.shift();
  });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const onStop = (): void => {
    child.kill('SIGTERM');
  };
  if (params.signal?.aborted === true) onStop();
  else params.signal?.addEventListener('abort', onStop, { once: true });

  const chat: ChatFn = async (messages, opts) => {
    const r = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        messages,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
        stream: false,
      }),
      ...(params.signal !== undefined ? { signal: params.signal } : {}),
    });
    const j = (await r.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      timings?: { predicted_n?: number };
    };
    const c = j.choices?.[0];
    return {
      text: c?.message?.content ?? '',
      finish: c?.finish_reason ?? 'none',
      ...(j.timings?.predicted_n !== undefined ? { outTokens: j.timings.predicted_n } : {}),
    };
  };

  try {
    await Promise.race([
      waitHealthy(base, 90_000),
      exited.then(() => {
        throw new Error(`the motion composer exited: ${stderr.slice(-5).join('').trim()}`);
      }),
    ]);
    return await composeVideo(
      {
        install,
        chat,
        /* At most three scenes, two pages each and one repair: a chat waits on
           this (the bridge gives a request 15 minutes). */
        maxScenes: 3,
        candidates: 2,
        repairs: 1,
        ...(params.language !== undefined ? { language: params.language } : {}),
        ...(params.format !== undefined ? { format: params.format } : {}),
        ...(onStep !== undefined ? { onStep } : {}),
      },
      {
        brief: params.brief,
        dir: params.dir,
        name: params.name,
        ...(params.signal !== undefined ? { signal: params.signal } : {}),
      },
    );
  } finally {
    params.signal?.removeEventListener('abort', onStop);
    // The server itself first, never its parent (an orphan aborts in Metal teardown).
    child.kill('SIGTERM');
    await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}
