/**
 * After a `uv run --with` launch worked: keep ONE env for what it is for.
 *
 * Every place the app launches through `uv run --with` — the image and voice
 * workers, their module warms and the Qwen-Image conversion, the MLX server,
 * the 3D sidecar — calls this once the launch has proved itself. The work is
 * @bobble/inference's uv-envs.ts (why, and what is never removed); this is
 * only the app's hook: fire and forget, and a line in the log when an env went
 * or had to wait. MEASURED before it existed (2026-11-27): 157 environments,
 * 76 GB by `du`, in `~/.cache/uv`.
 */
import { spawn } from 'node:child_process';
import { keepOneUvEnv, type UvProbeChild } from '@bobble/inference';
import { createLogger } from '@bobble/shared';

const log = createLogger('desktop:uv-envs');

/** Record `env` and retire the env it superseded. `start` spawns uv as the launch did. */
export function keepUvEnv(
  label: string,
  start: (args: string[]) => UvProbeChild,
  env: readonly string[],
): void {
  void keepOneUvEnv(start, env)
    .then((r) => {
      if (r.retired.length > 0) {
        log.info('uv env: superseded envs removed', { label, role: r.role, retired: r.retired });
      }
      if (r.pending.length > 0) {
        log.info('uv env: superseded envs still in use, removed on a later launch', {
          label,
          pending: r.pending,
        });
      }
    })
    .catch((err) => log.warn('uv env: bookkeeping failed', { label, error: String(err) }));
}

/** A `start` for {@link keepUvEnv}: `uv <args>` with these variables, stdout piped. */
export function uvStarter(
  uvPath: string,
  env: NodeJS.ProcessEnv,
): (args: string[]) => UvProbeChild {
  return (args) => spawn(uvPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
}
