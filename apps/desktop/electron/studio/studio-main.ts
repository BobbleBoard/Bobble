/**
 * THE STUDIO'S MAIN SIDE: start ComfyUI, run one graph, hand back the file.
 *
 * The pieces all existed already and had never been joined: `createComfySupervisor`
 * knows how to spawn and health-check the server, `ComfyClient` knows how to
 * queue a graph and collect its outputs, and `WORKFLOW_TEMPLATES` holds the
 * graphs. What was missing is the part that turns "the user has these weights on
 * disk and typed this prompt" into a job — which is mostly the unglamorous work
 * of telling Comfy's loader nodes the actual FILENAMES, because a template's
 * placeholder names (`t5xxl.safetensors`) are not what is in anyone's store.
 *
 * ONE JOB AT A TIME, for the same reason the store downloads one repo at a time:
 * these models want the machine's memory to themselves, and two at once finish
 * later than two in sequence while making both progress bars lie.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { type ComfySupervisorHandle, createComfySupervisor } from '@bobble/gen-service';
import { cacheRoot } from '@bobble/inference';
import { registerIpcHandlers } from '@bobble/shared';
import type { IpcMain } from 'electron';
import {
  comfyMainPy,
  comfyModelPathsYaml,
  ensureComfyCurrent,
  writeComfyModelPaths,
  writeComfyShim,
} from '../inference/engines-main';
import { tieredSpawn } from '../inference/worker-tier';
import type { StudioInvokeMap, StudioProgress } from './studio-contract';

type Emit = (channel: 'studio:progress', payload: StudioProgress) => void;

let handle: ComfySupervisorHandle | null = null;
let lastError: string | undefined;
const running = new Map<string, AbortController>();

function comfyVenvPython(): string {
  return path.join(cacheRoot(), 'engines', 'comfyui', '.venv', 'bin', 'python');
}

export function comfyEngineInstalled(): boolean {
  return engineInstalled();
}

/**
 * The studio's ComfyUI origin, for anything else in the app that needs one.
 *
 * The generation stack had none: `registerGenIpc` was never given a
 * `comfyResolveOrigin`, so its ComfyClient fell back to a rejection and every
 * ComfyUI-backed model — all of music, SFX and photoreal video — was
 * unreachable from the tools, while this file was already starting and
 * health-checking the exact server they needed. One supervisor, memoized here,
 * shared rather than duplicated: two ComfyUI servers on one machine would fight
 * for the same GPU and the same port.
 */
export async function comfyOrigin(): Promise<string> {
  if (!engineInstalled()) {
    throw new Error(
      'ComfyUI is not installed on this machine — install it from the Video or Audio studio, ' +
        'then music, sound effects and photoreal video will run here.',
    );
  }
  /*
   * REWRITE THE MODEL-PATHS FILE ON EVERY START, not only at install.
   *
   * It was written once, by the installer, and never again — so when the file
   * turned out to name directories that do not exist (see writeComfyModelPaths),
   * every machine that had already installed ComfyUI kept the broken copy, and
   * the only way to get a corrected one was to reinstall the engine to fix a
   * config file. MEASURED here: the app started ComfyUI against the stale yaml,
   * ComfyUI saw none of the downloaded weights, and a video job sat there.
   *
   * The content is deterministic, so writing it every time is a no-op whenever
   * it is already right, and self-healing whenever it is not.
   */
  writeComfyModelPaths();
  // Same argument for the H3 detection shim: an install that predates it would
  // otherwise need a reinstall to gain a file whose content is deterministic.
  writeComfyShim();
  // And for the checkout itself: one that predates the native 3D nodes moves
  // to master here, venv kept (engines-main: refreshComfyTree). A no-op once
  // it is current. Before the supervisor starts, so a running server never has
  // its files replaced under it.
  if (handle === null || handle.supervisor.running !== true) await ensureComfyCurrent();
  return supervisor().resolveOrigin();
}

function engineInstalled(): boolean {
  return existsSync(comfyMainPy()) && existsSync(comfyVenvPython());
}

/**
 * The supervisor, created lazily and reused.
 *
 * ComfyUI takes a long time to come up the first time — it resolves a Torch MPS
 * wheel and imports its whole node graph before `/system_stats` answers — so
 * starting it per job would put that on the clock of every generation. Memoized
 * here; the supervisor's own `resolveOrigin` memoizes the start beneath it.
 */
/** The ComfyUI server's pid while it runs — the memory guard's handle on it. */
export function comfyServerPid(): number | undefined {
  return handle?.supervisor.pid;
}

function supervisor(): ComfySupervisorHandle {
  handle ??= createComfySupervisor({
    pythonPath: comfyVenvPython(),
    mainPy: comfyMainPy(),
    // Behind the pointer — see inference/worker-tier.ts.
    spawnFn: tieredSpawn,
    ...(existsSync(comfyModelPathsYaml()) ? { extraModelPathsYaml: comfyModelPathsYaml() } : {}),
  });
  return handle;
}

export function registerStudioIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
  _emit: Emit,
): void {
  registerIpcHandlers<StudioInvokeMap>(
    ipcMain,
    {
      'studio:status': async () => ({
        engineInstalled: engineInstalled(),
        engineRunning: handle?.supervisor.running === true,
        ...(lastError === undefined ? {} : { error: lastError }),
      }),

      /*
       * RETIRED 2026-11-27. This ran a ComfyUI graph built from whatever weights
       * were in the model store — written for LTX-Video 0.9.6 and FLUX.1, both
       * removed when the catalog kept only the current model of each kind. Video,
       * music, sound effects and pictures run through the catalog (gen-manager)
       * now; nothing in the renderer calls this channel.
       */
      'studio:generate': async () => ({
        ok: false,
        error:
          'The studio graph runner is retired — generate from the chat or the Image, Video and Audio studios.',
      }),

      'studio:cancel': async (req) => {
        const controller = running.get(req.jobId);
        if (controller === undefined) return { ok: false };
        controller.abort();
        return { ok: true };
      },
    },
    { allowSender },
  );
}

/** Stop the ComfyUI server on quit — it is a Python process holding a model. */
export function disposeStudio(): void {
  void handle?.supervisor.dispose();
  handle = null;
}

/**
 * Stop ComfyUI when nobody is using it (inference/idle-unload.ts). It keeps the
 * last job's models in memory between jobs; the next job starts it again.
 * Resolves true when a running server was stopped.
 */
export async function unloadStudioWhenIdle(): Promise<boolean> {
  if (handle === null || running.size > 0 || handle.supervisor.running !== true) return false;
  const stopping = handle;
  handle = null;
  await stopping.supervisor.dispose();
  return true;
}
