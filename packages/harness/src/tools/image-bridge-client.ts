/**
 * Image bridge client — the pi-child half of the gen3d image bridge.
 *
 * The generation engine (a uv/Python sidecar) is owned by Pi Desktop's main
 * process, so `generate_image` / `edit_image` cannot call it in-process. They
 * ask the APP over a Unix socket instead, and the app runs the job through the
 * same engine path the 3D studio uses, handing back the finished PNG's path.
 *
 * Transport mirrors subagent/bridge-client.ts: connect, send one
 * `{id, token, method, params}` line, await the reply. Env keys are kept in sync
 * with apps/desktop electron/gen3d/gen3d-bridge.ts.
 *
 * {@link imageBridgeFromEnv} returns null when the env is absent (a plain CLI
 * pi with no desktop app) — the caller then registers no tools at all, so
 * there is nothing to crash and nothing to hang.
 */
import net from 'node:net';

const SOCK_ENV = 'BOBBLE_GEN3D_SOCK';
const TOKEN_ENV = 'BOBBLE_GEN3D_TOKEN';
/** Which pi is asking — a subagent's id, absent for the chat's own pi (the app
 * stamps it on every pi it spawns; gen-tools' GEN_AGENT_ENV names the same key).
 * The app uses it to stop the jobs of a chat the user deletes. */
const AGENT_ENV = 'BOBBLE_AGENT_ID';
const CONNECT_TIMEOUT_MS = 5_000;
/** The app enforces the real per-job cap; this is a generous backstop so a dead
 * main process can never leave a tool call hanging forever. */
const REPLY_TIMEOUT_MS = 20 * 60_000;
/** A 3D build is a text-to-image pass, a structure pass, a shape pass and a
 * texture bake — MEASURED 225 s at 512 on this M5 Pro, several times that at
 * 1024 — so its backstop is the app's own 40-minute cap plus a margin. */
const MODEL_REPLY_TIMEOUT_MS = 45 * 60_000;

export type ImageBridgeResult =
  | {
      readonly ok: true;
      readonly path: string;
      /** A small look at the picture (main's gen3d-bridge), for the model to judge. */
      readonly preview?: { readonly data: string; readonly mimeType: string };
    }
  | { readonly ok: false; readonly error: string };

/**
 * A line about the job while it runs, sent by the app ahead of its reply
 * (gen3d-bridge's BridgeNote). `wait`: the machine is holding it for memory.
 */
export interface BridgeNote {
  readonly text: string;
  readonly wait?: boolean;
  /** Which step is held: a 3D job's picture, or its 3D stage. */
  readonly stage?: 'picture' | '3d';
}
export type BridgeNoteFn = (note: BridgeNote) => void;

/** A preview travels only while it is small (a ~384 px JPEG is tens of KB). */
const MAX_PREVIEW_CHARS = 256 * 1024;

export interface ImageBridge {
  generateImage(
    prompt: string,
    signal?: AbortSignal,
    onNote?: BridgeNoteFn,
  ): Promise<ImageBridgeResult>;
  editImage(
    imagePath: string,
    instruction: string,
    signal?: AbortSignal,
    onNote?: BridgeNoteFn,
  ): Promise<ImageBridgeResult>;
  /**
   * Any other method the app's bridge answers with a path — the 3D tools
   * (`generate_3d`, `refine_3d`; see model-tools.ts) ride the same socket, the
   * same engine owner and the same reply shape, so they need no second
   * transport. The reply's timeout is the app's own per-job cap; the client's
   * backstop is generous because a mesh takes minutes.
   */
  call(
    method: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    onNote?: BridgeNoteFn,
  ): Promise<ImageBridgeResult>;
}

function failed(error: string): ImageBridgeResult {
  return { ok: false, error };
}

function request(
  socketPath: string,
  token: string,
  method: string,
  params: Record<string, unknown>,
  signal: AbortSignal | undefined,
  replyTimeoutMs: number = REPLY_TIMEOUT_MS,
  agent?: string,
  onNote?: BridgeNoteFn,
): Promise<ImageBridgeResult> {
  return new Promise<ImageBridgeResult>((resolve) => {
    const socket = net.connect(socketPath);
    let buffer = '';
    let settled = false;
    const done = (r: ImageBridgeResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      clearTimeout(replyTimer);
      signal?.removeEventListener('abort', onAbort);
      socket.destroy();
      resolve(r);
    };
    const connectTimer = setTimeout(
      () => done(failed('the image engine bridge did not accept a connection')),
      CONNECT_TIMEOUT_MS,
    );
    connectTimer.unref?.();
    const replyTimer = setTimeout(
      () => done(failed('the generation engine did not answer in time')),
      replyTimeoutMs,
    );
    replyTimer.unref?.();
    const onAbort = (): void => done(failed('cancelled'));
    signal?.addEventListener('abort', onAbort, { once: true });

    socket.on('connect', () => {
      clearTimeout(connectTimer);
      socket.setEncoding('utf8');
      socket.write(
        `${JSON.stringify({ id: 1, token, method, params, ...(agent !== undefined ? { agent } : {}) })}\n`,
      );
    });
    /* One line: a note while the job runs (`{note, wait?}`, no `ok`), or the reply. */
    const take = (line: string): void => {
      try {
        const res = JSON.parse(line) as {
          ok?: boolean;
          path?: string;
          error?: string;
          note?: unknown;
          wait?: unknown;
          stage?: unknown;
          preview?: { data?: unknown; mimeType?: unknown };
        };
        if (res.ok === undefined && typeof res.note === 'string') {
          onNote?.({
            text: res.note,
            ...(res.wait === true ? { wait: true } : {}),
            ...(res.stage === 'picture' || res.stage === '3d' ? { stage: res.stage } : {}),
          });
          return;
        }
        if (res.ok === true && typeof res.path === 'string' && res.path.length > 0) {
          const p = res.preview;
          const preview =
            p !== undefined &&
            typeof p.data === 'string' &&
            p.data.length > 0 &&
            p.data.length <= MAX_PREVIEW_CHARS &&
            typeof p.mimeType === 'string' &&
            p.mimeType.startsWith('image/')
              ? { data: p.data, mimeType: p.mimeType }
              : undefined;
          done({ ok: true, path: res.path, ...(preview !== undefined ? { preview } : {}) });
          return;
        }
        done(failed(res.error ?? 'the image engine returned no image'));
      } catch {
        done(failed('bad image bridge response'));
      }
    };
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (let nl = buffer.indexOf('\n'); nl !== -1 && !settled; nl = buffer.indexOf('\n')) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line.trim() !== '') take(line);
      }
    });
    socket.on('error', (e) => done(failed(`image engine bridge error: ${String(e)}`)));
  });
}

/**
 * The image bridge, or `null` when Pi Desktop did not publish one (plain CLI
 * pi) — in which case the image tools are not registered at all.
 */
export function imageBridgeFromEnv(env: NodeJS.ProcessEnv = process.env): ImageBridge | null {
  const socketPath = env[SOCK_ENV];
  const token = env[TOKEN_ENV];
  if (socketPath === undefined || socketPath === '' || token === undefined || token === '') {
    return null;
  }
  const named = env[AGENT_ENV];
  const agent = named !== undefined && named !== '' ? named : undefined;
  return {
    generateImage: (prompt, signal, onNote) =>
      request(
        socketPath,
        token,
        'generate_image',
        { prompt },
        signal,
        REPLY_TIMEOUT_MS,
        agent,
        onNote,
      ),
    editImage: (imagePath, instruction, signal, onNote) =>
      request(
        socketPath,
        token,
        'edit_image',
        { imagePath, instruction },
        signal,
        REPLY_TIMEOUT_MS,
        agent,
        onNote,
      ),
    call: (method, params, signal, onNote) =>
      request(
        socketPath,
        token,
        method,
        params,
        signal,
        method.endsWith('_3d') ? MODEL_REPLY_TIMEOUT_MS : REPLY_TIMEOUT_MS,
        agent,
        onNote,
      ),
  };
}
