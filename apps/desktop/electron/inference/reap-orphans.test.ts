import { describe, expect, it, vi } from 'vitest';
import { orphanedServers, parseProcessRows, reapOrphanedServers } from './reap-orphans';

const ROOT = '/Users/user/.cache/pi-desktop/llamacpp/b9934/llama-b9934';

/* Real `ps -axo pid=,ppid=,command=` shape, from the session that motivated
 * this: three 6.5GB orphans left by closed app instances, one live server, and
 * unrelated processes that must never be touched. */
const PS = [
  ` 6199     1 ${ROOT}/llama-server -m /Users/user/.cache/pi-desktop/models/gemma.gguf`,
  `59322     1 ${ROOT}/llama-server -m /Users/user/.cache/pi-desktop/models/gemma.gguf`,
  `59479     1 ${ROOT}/llama-server -m /Users/user/.cache/pi-desktop/models/gemma.gguf`,
  `60888 60856 ${ROOT}/llama-server -m /Users/user/.cache/pi-desktop/models/gemma.gguf`,
  '60856     1 /Applications/Bobble.app/Contents/MacOS/Electron',
  '  501     1 /usr/sbin/cupsd',
  ' 7777     1 /opt/homebrew/bin/llama-server -m /Users/user/my-own/model.gguf',
].join('\n');

describe('parseProcessRows', () => {
  it('reads pid, ppid and the full command', () => {
    const rows = parseProcessRows(PS);
    expect(rows).toHaveLength(7);
    expect(rows[0]).toMatchObject({ pid: 6199, ppid: 1 });
    expect(rows[0]?.command).toContain('llama-server');
  });

  it('ignores blank and malformed lines', () => {
    expect(parseProcessRows('\n\nnot a process line\n')).toEqual([]);
  });
});

describe('orphanedServers', () => {
  it('finds the servers whose owner is gone', () => {
    expect(orphanedServers(parseProcessRows(PS), ROOT).map((r) => r.pid)).toEqual([
      6199, 59322, 59479,
    ]);
  });

  /* THE important negative: a server owned by a LIVE app — a second window, or
   * a concurrent benchmark run — must survive. Killing it would take down a run
   * in progress, which is worse than the leak. */
  it('leaves a server with a living parent alone', () => {
    expect(orphanedServers(parseProcessRows(PS), ROOT).map((r) => r.pid)).not.toContain(60888);
  });

  it('never touches a llama-server the user started from their own build', () => {
    expect(orphanedServers(parseProcessRows(PS), ROOT).map((r) => r.pid)).not.toContain(7777);
  });

  it('treats a vanished parent as orphaned, not just ppid 1', () => {
    const rows = parseProcessRows(`4242 9999 ${ROOT}/llama-server -m x.gguf`);
    expect(orphanedServers(rows, ROOT).map((r) => r.pid)).toEqual([4242]);
  });

  it('reaps the external engines run out of our venvs, not a pip install', () => {
    const engines = '/c/engines';
    const rows = [
      {
        pid: 5,
        ppid: 1,
        command: `/c/engines/mlx-venv/bin/python3 /c/engines/mlx-venv/bin/rapid-mlx serve /c/store/x --port 1`,
      },
      {
        pid: 6,
        ppid: 1,
        command: `/c/engines/mlx-venv/bin/python3 -m mlx_lm.server --model /c/store/x`,
      },
      { pid: 7, ppid: 1, command: `/c/engines/vllm-venv/bin/vllm serve /c/store/x` },
      { pid: 8, ppid: 1, command: `/c/engines/mlx-venv/bin/python3 -m pip install rapid-mlx` },
      { pid: 9, ppid: 1, command: `/c/engines/mlx-venv/bin/rapid-mlx serve --help` },
      { pid: 10, ppid: 2, command: `/c/engines/mlx-venv/bin/rapid-mlx serve /c/store/y` },
      { pid: 2, ppid: 1, command: 'Bobble' },
      { pid: 11, ppid: 1, command: `/Users/me/own-venv/bin/rapid-mlx serve /c/store/x` },
    ];
    expect(orphanedServers(rows, ['/c/llamacpp', engines], 999).map((r) => r.pid)).toEqual([
      5, 6, 7, 9,
    ]);
  });

  it('reaps an orphaned mlx-vlm server by the library folder it was serving', () => {
    // MEASURED 2026-10-17: the app was killed and `uv run … mlx_vlm.server`
    // stayed up with a 16 GB model. It runs from uv's cache, so the library's
    // MLX shelf in its --model is what marks it as ours.
    const lib = '/lib/LLM/MLX';
    const rows = [
      {
        pid: 20,
        ppid: 1,
        command: `/h/.local/bin/uv run --no-project --python 3.12 --with mlx-vlm==0.7.8 mlx_vlm.server --model ${lib}/dg --port 1`,
      },
      {
        pid: 21,
        ppid: 1,
        command: `/h/.cache/uv/x/bin/python mlx_vlm.server --model /elsewhere/dg`,
      },
    ];
    expect(orphanedServers(rows, ['/c/llamacpp', lib], 999).map((r) => r.pid)).toEqual([20]);
  });

  it('cannot select the current process', () => {
    const rows = parseProcessRows(`${process.pid} 1 ${ROOT}/llama-server -m x.gguf`);
    expect(orphanedServers(rows, ROOT)).toEqual([]);
  });
});

describe('reapOrphanedServers', () => {
  it('kills exactly the orphans and reports them', () => {
    const killed: number[] = [];
    const stopped = reapOrphanedServers(ROOT, {
      ps: () => PS,
      kill: (pid) => killed.push(pid),
    });
    expect(killed).toEqual([6199, 59322, 59479]);
    expect(stopped).toEqual([6199, 59322, 59479]);
  });

  /* This runs on the launch path: tidying up must never stop the app booting. */
  it('survives ps failing', () => {
    expect(
      reapOrphanedServers(ROOT, {
        ps: () => {
          throw new Error('ps unavailable');
        },
        kill: () => undefined,
      }),
    ).toEqual([]);
  });

  it('survives a kill failing, and still tries the rest', () => {
    const killed: number[] = [];
    const stopped = reapOrphanedServers(ROOT, {
      ps: () => PS,
      kill: (pid) => {
        if (pid === 6199) throw new Error('ESRCH');
        killed.push(pid);
      },
    });
    expect(killed).toEqual([59322, 59479]);
    expect(stopped).toEqual([59322, 59479]);
  });

  it('says nothing when there is nothing to reap', () => {
    const log = vi.fn();
    expect(reapOrphanedServers(ROOT, { ps: () => '', kill: () => undefined, log })).toEqual([]);
    expect(log).not.toHaveBeenCalled();
  });
});
