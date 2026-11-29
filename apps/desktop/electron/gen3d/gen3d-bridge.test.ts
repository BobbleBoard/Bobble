/**
 * The gen3d bridge over a REAL unix socket, driven by the harness's real client
 * — so the two halves of the wire contract (env keys, token, method names,
 * param names, reply shape) are pinned against each other rather than each side
 * being tested against its own assumptions.
 */
import { imageBridgeFromEnv } from '@bobble/harness';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  disposeGen3dBridge,
  gen3dBridgeEnv,
  handleMethod,
  type ModelRunners,
  type RunImageJob,
  registerGen3dBridge,
} from './gen3d-bridge';

const SOCK_ENV = 'BOBBLE_GEN3D_SOCK';
const TOKEN_ENV = 'BOBBLE_GEN3D_TOKEN';

function startBridge(run: RunImageJob, models: ModelRunners | null = null) {
  delete process.env[SOCK_ENV];
  delete process.env[TOKEN_ENV];
  registerGen3dBridge(run, models);
  const { sock, token } = gen3dBridgeEnv();
  return { sock: sock ?? '', token: token ?? '' };
}

/** The harness's real client, pointed at a socket/token pair. */
function clientFor(sock: string, token: string) {
  const client = imageBridgeFromEnv({ [SOCK_ENV]: sock, [TOKEN_ENV]: token });
  if (client === null) throw new Error('expected a bridge client for this env');
  return client;
}

afterEach(() => {
  disposeGen3dBridge();
  delete process.env[SOCK_ENV];
  delete process.env[TOKEN_ENV];
});

describe('registerGen3dBridge', () => {
  it('publishes a socket path + token on the env for the pi child to read', () => {
    const { sock, token } = startBridge(async () => ({ ok: true, path: '/a.png' }));
    expect(sock).not.toBe('');
    expect(token.length).toBeGreaterThan(16);
  });
});

describe('bridge ↔ harness client (real socket)', () => {
  it('carries a generate_image request through and returns the path', async () => {
    const run = vi.fn<RunImageJob>(async () => ({ ok: true, path: '/out/prompt-image.png' }));
    const { sock, token } = startBridge(run);

    const res = await clientFor(sock, token).generateImage('a red bicycle');

    expect(run).toHaveBeenCalledWith({
      prompt: 'a red bicycle',
      signal: expect.any(AbortSignal),
      onNote: expect.any(Function),
    });
    expect(res).toEqual({ ok: true, path: '/out/prompt-image.png' });
  });

  it('carries an edit_image request through, mapping imagePath → editFrom', async () => {
    const run = vi.fn<RunImageJob>(async () => ({ ok: true, path: '/out/edited-image.png' }));
    const { sock, token } = startBridge(run);

    const res = await clientFor(sock, token).editImage('/tmp/src.png', 'make the jacket red');

    expect(run).toHaveBeenCalledWith({
      prompt: 'make the jacket red',
      editFrom: '/tmp/src.png',
      signal: expect.any(AbortSignal),
      onNote: expect.any(Function),
    });
    expect(res).toEqual({ ok: true, path: '/out/edited-image.png' });
  });

  it('tells a new reason at once, with the step that waits, and not the same reason twice', async () => {
    const run = vi.fn<RunImageJob>(async (req) => {
      req.onNote?.({
        text: 'Waiting for memory — the chat model is loading',
        wait: true,
        stage: '3d',
      });
      req.onNote?.({
        text: 'Waiting for memory — the chat model is loading',
        wait: true,
        stage: '3d',
      });
      req.onNote?.({
        text: 'Waiting for memory — needs about 9.0 GB and only 6.1 GB is available',
        wait: true,
        stage: 'picture',
      });
      return { ok: true, path: '/out/prompt-image.png' };
    });
    const { sock, token } = startBridge(run);
    const notes: { text: string; wait?: boolean; stage?: string }[] = [];

    await clientFor(sock, token).generateImage('a tank', undefined, (n) => notes.push(n));

    expect(notes).toEqual([
      { text: 'Waiting for memory — the chat model is loading', wait: true, stage: '3d' },
      {
        text: 'Waiting for memory — needs about 9.0 GB and only 6.1 GB is available',
        wait: true,
        stage: 'picture',
      },
    ]);
  });

  it('tells the asker a memory wait ahead of the reply, once per stretch (NOTE_REPEAT_MS)', async () => {
    // The 2026-11-29 runs: a picture held ten minutes while its tool call printed
    // nothing. The hold now travels as a note line before the reply.
    const run = vi.fn<RunImageJob>(async (req) => {
      req.onNote?.({
        text: 'Waiting for memory — needs about 8.3 GB and only 5.1 GB is available',
        wait: true,
      });
      req.onNote?.({
        text: 'Waiting for memory — needs about 8.3 GB and only 5.2 GB is available',
        wait: true,
      });
      return { ok: true, path: '/out/prompt-image.png' };
    });
    const { sock, token } = startBridge(run);
    const notes: { text: string; wait?: boolean }[] = [];

    const res = await clientFor(sock, token).generateImage('a tank', undefined, (n) =>
      notes.push(n),
    );

    expect(notes).toEqual([
      { text: 'Waiting for memory — needs about 8.3 GB and only 5.1 GB is available', wait: true },
    ]);
    expect(res).toEqual({ ok: true, path: '/out/prompt-image.png' });
  });

  it('passes an engine refusal back as a clean reason, not a hang', async () => {
    const { sock, token } = startBridge(async () => ({
      ok: false,
      error: 'Mage-Flow-Edit-Turbo is not downloaded yet. Open Bobble 3D → Image…',
    }));
    const res = await clientFor(sock, token).editImage('/tmp/src.png', 'x');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('not downloaded yet');
  });

  it('rejects a wrong token', async () => {
    const run = vi.fn<RunImageJob>(async () => ({ ok: true, path: '/a.png' }));
    const { sock } = startBridge(run);
    const res = await clientFor(sock, 'not-the-token').generateImage('x');
    expect(res).toEqual({ ok: false, error: 'unauthorized' });
    expect(run).not.toHaveBeenCalled();
  });

  it('never hangs when the socket does not exist', async () => {
    const res = await clientFor('/tmp/definitely-not-a-socket-xyz.sock', 't').generateImage('x');
    expect(res.ok).toBe(false);
  });

  it('has NO client at all outside Pi Desktop (no bridge env → no tools)', () => {
    expect(imageBridgeFromEnv({})).toBeNull();
  });
});

describe('handleMethod', () => {
  it('refuses an unknown method', async () => {
    const res = await handleMethod('delete_everything', {}, async () => ({
      ok: true,
      path: '/a.png',
    }));
    expect(res).toEqual({ ok: false, error: 'unknown method: delete_everything' });
  });

  it('requires image_path for an edit', async () => {
    const run = vi.fn<RunImageJob>(async () => ({ ok: true, path: '/a.png' }));
    const res = await handleMethod('edit_image', { instruction: 'x' }, run);
    expect(res).toEqual({ ok: false, error: 'image_path is required' });
    expect(run).not.toHaveBeenCalled();
  });

  it('reports no engine rather than throwing when nothing is wired', async () => {
    const res = await handleMethod('generate_image', { prompt: 'x' }, null);
    expect(res.ok).toBe(false);
  });

  it('hands a finished picture back with a small look at it, for the model to judge', async () => {
    const run = vi.fn<RunImageJob>(async () => ({ ok: true, path: '/out/edit.png' }));
    const preview = vi.fn(async (p: string) => ({ data: `jpeg-of:${p}`, mimeType: 'image/jpeg' }));
    const made = await handleMethod(
      'generate_image',
      { prompt: 'x' },
      run,
      null,
      undefined,
      preview,
    );
    expect(made).toEqual({
      ok: true,
      path: '/out/edit.png',
      preview: { data: 'jpeg-of:/out/edit.png', mimeType: 'image/jpeg' },
    });
    const edited = await handleMethod(
      'edit_image',
      { imagePath: '/in.png', instruction: 'warmer' },
      run,
      null,
      undefined,
      preview,
    );
    expect(edited.ok && edited.preview?.mimeType).toBe('image/jpeg');
  });

  it('never lets a failed look fail the picture, and adds none to a failure', async () => {
    const run = vi.fn<RunImageJob>(async () => ({ ok: true, path: '/out/a.png' }));
    const broken = async () => {
      throw new Error('cannot decode');
    };
    expect(
      await handleMethod('generate_image', { prompt: 'x' }, run, null, undefined, broken),
    ).toEqual({
      ok: true,
      path: '/out/a.png',
    });
    const failing = vi.fn<RunImageJob>(async () => ({ ok: false, error: 'no weights' }));
    const preview = vi.fn(async () => ({ data: 'x', mimeType: 'image/jpeg' }));
    expect(
      await handleMethod('generate_image', { prompt: 'x' }, failing, null, undefined, preview),
    ).toEqual({
      ok: false,
      error: 'no weights',
    });
    expect(preview).not.toHaveBeenCalled();
  });
});

/*
 * THE 3D METHODS — the Bobble 3D connector's tools (harness model-tools.ts)
 * ride the same socket through the client's generic `call`.
 */
describe('bridge ↔ harness client — 3D', () => {
  it('carries generate_3d through with prompt, image and finish', async () => {
    const generate = vi.fn<ModelRunners['generate']>(async () => ({
      ok: true,
      path: '/out/fox/model.glb',
    }));
    const stage = vi.fn<ModelRunners['stage']>(async () => ({ ok: true, path: '/x.glb' }));
    const { sock, token } = startBridge(async () => ({ ok: true, path: '/a.png' }), {
      generate,
      stage,
    });
    const res = await clientFor(sock, token).call('generate_3d', {
      prompt: 'a fox',
      imagePath: '/pics/fox.png',
      finish: 'grey',
      resolution: 'low',
    });
    expect(generate).toHaveBeenCalledWith({
      prompt: 'a fox',
      imagePath: '/pics/fox.png',
      finish: 'grey',
      resolution: 'low',
      signal: expect.any(AbortSignal),
      onNote: expect.any(Function),
    });
    expect(res).toEqual({ ok: true, path: '/out/fox/model.glb' });
  });

  it('carries refine_3d through with op, model path and prompt', async () => {
    const generate = vi.fn<ModelRunners['generate']>(async () => ({ ok: true, path: '/x.glb' }));
    const stage = vi.fn<ModelRunners['stage']>(async () => ({
      ok: true,
      path: '/out/fox/rigged.glb',
    }));
    const { sock, token } = startBridge(async () => ({ ok: true, path: '/a.png' }), {
      generate,
      stage,
    });
    const res = await clientFor(sock, token).call('refine_3d', {
      op: 'rig',
      modelPath: '/out/fox/model.glb',
    });
    expect(stage).toHaveBeenCalledWith({
      op: 'rig',
      modelPath: '/out/fox/model.glb',
      signal: expect.any(AbortSignal),
      onNote: expect.any(Function),
    });
    expect(res).toEqual({ ok: true, path: '/out/fox/rigged.glb' });
  });

  /*
   * THE TOOL THAT ASKED HUNG UP (review wave-0923, delete #4). The harness's
   * client answers "cancelled" the moment its turn is aborted and closes the
   * socket, while the job — still waiting for memory or a cold engine — gets
   * its id later and was announced into whichever chat was current by then:
   * after a chat's delete, that is the next chat, never the deleted one. The
   * runner is told instead, so a job nobody is waiting for is not started.
   */
  it('tells the runner when the tool that asked hangs up before the reply', async () => {
    let seen: AbortSignal | undefined;
    let reply: () => void = () => {};
    const generate = vi.fn<ModelRunners['generate']>(
      (req) =>
        new Promise((resolve) => {
          seen = req.signal;
          reply = () => resolve({ ok: true, path: '/out/teapot.glb' });
        }),
    );
    const stage = vi.fn<ModelRunners['stage']>(async () => ({ ok: true, path: '/x.glb' }));
    const { sock, token } = startBridge(async () => ({ ok: true, path: '/a.png' }), {
      generate,
      stage,
    });
    const turn = new AbortController();
    const asked = clientFor(sock, token).call('generate_3d', { prompt: 'a teapot' }, turn.signal);
    await vi.waitFor(() => expect(generate).toHaveBeenCalled());
    expect(seen?.aborted).toBe(false);

    turn.abort(); // the chat's turn is stopped: the tool gives up and hangs up
    expect(await asked).toEqual({ ok: false, error: 'cancelled' });
    await vi.waitFor(() => expect(seen?.aborted).toBe(true));
    reply();
  });

  it('a reply already delivered is not taken back when the tool closes the socket', async () => {
    let seen: AbortSignal | undefined;
    const generate = vi.fn<ModelRunners['generate']>(async (req) => {
      seen = req.signal;
      return { ok: true, path: '/out/teapot.glb' };
    });
    const stage = vi.fn<ModelRunners['stage']>(async () => ({ ok: true, path: '/x.glb' }));
    const { sock, token } = startBridge(async () => ({ ok: true, path: '/a.png' }), {
      generate,
      stage,
    });
    const res = await clientFor(sock, token).call('generate_3d', { prompt: 'a teapot' });
    expect(res).toEqual({ ok: true, path: '/out/teapot.glb' });
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toBeDefined();
    expect(seen?.aborted).toBe(false);
  });
});

describe('handleMethod — 3D', () => {
  const models: ModelRunners = {
    generate: vi.fn(async () => ({ ok: true as const, path: '/m.glb' })),
    stage: vi.fn(async () => ({ ok: true as const, path: '/s.glb' })),
  };

  it('says the 3D engine is not available when no runners are wired', async () => {
    const res = await handleMethod('generate_3d', { prompt: 'x' }, null, null);
    expect(res).toEqual({ ok: false, error: 'the 3D engine is not available' });
  });

  it('drops an unknown finish or resolution rather than forwarding it', async () => {
    await handleMethod(
      'generate_3d',
      { prompt: 'x', finish: 'shiny', resolution: 'huge' },
      null,
      models,
    );
    expect(models.generate).toHaveBeenLastCalledWith({ prompt: 'x' });
  });

  it('refuses an unknown refinement and an empty model path', async () => {
    const bad = await handleMethod(
      'refine_3d',
      { op: 'polish', modelPath: '/m.glb' },
      null,
      models,
    );
    expect(bad.ok).toBe(false);
    const none = await handleMethod('refine_3d', { op: 'rig', modelPath: '' }, null, models);
    expect(none).toEqual({ ok: false, error: 'model_path is required' });
    expect(models.stage).not.toHaveBeenCalled();
  });
});
