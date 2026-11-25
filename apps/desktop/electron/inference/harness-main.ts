/**
 * FINDING THE CODING HARNESSES ALREADY ON THIS MACHINE.
 *
 * The user: "system pi detected and put in also". A harness picker that lists agents
 * without checking whether they exist is a menu of future error messages, so the
 * panel only offers what this probe actually found.
 *
 * WHY NOT `which`. A GUI app on macOS does not inherit the shell's PATH — it
 * gets launchd's, which typically lacks /opt/homebrew/bin, ~/.local/bin and
 * every version-manager shim. So `which claude` from here says "not installed"
 * for a user who has it working in their terminal, which is the most annoying
 * possible wrong answer. This searches the places those tools actually install
 * to, in addition to PATH.
 *
 * The renderer passes the ids and bin names from its own catalog, so adding a
 * harness stays a one-file data edit rather than a change on both sides of IPC.
 */
import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { HarnessDetected } from '../ipc-contract';

/** Where CLI agents land, beyond whatever PATH this process happens to have. */
function searchDirs(): string[] {
  const home = homedir();
  const fromPath = (process.env.PATH ?? '').split(path.delimiter).filter((p) => p.length > 0);
  return [
    ...fromPath,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    path.join(home, '.local/bin'),
    path.join(home, '.bun/bin'),
    path.join(home, '.deno/bin'),
    path.join(home, '.cargo/bin'),
    path.join(home, '.npm-global/bin'),
    path.join(home, '.volta/bin'),
  ];
}

/** Where `bin` is installed, or undefined — a few stats, no process spawned. */
export function findBinary(bin: string): string | undefined {
  for (const dir of searchDirs()) {
    const full = path.join(dir, bin);
    try {
      if (existsSync(full) && statSync(full).isFile()) return full;
    } catch {
      /* unreadable dir: not a match */
    }
  }
  return undefined;
}

/**
 * Ask the binary its version. Best-effort and short-fused: a harness that hangs
 * on `--version` must not hang the settings panel, and a missing version is
 * cosmetic — `installed` is already decided by the path.
 *
 * Asynchronous, and asked once per binary (the user, 2026-10-22: "opening the
 * app causes some initial unresponsiveness"): this ran `--version` with
 * execFileSync, so the launch's first `harness:detect` held main for 0.7 s
 * (MEASURED, electron/startup-profile.ts) and every click waited behind it.
 * Keyed by the file's mtime, so an upgrade is asked again.
 */
const execFileAsync = promisify(execFile);
const versions = new Map<string, Promise<string | undefined>>();
function versionOf(binPath: string): Promise<string | undefined> {
  let mtime = 0;
  try {
    mtime = statSync(binPath).mtimeMs;
  } catch {
    /* asked anyway */
  }
  const key = `${binPath}\0${mtime}`;
  const hit = versions.get(key);
  if (hit !== undefined) return hit;
  const job = execFileAsync(binPath, ['--version'], { encoding: 'utf8', timeout: 3000 })
    .then(({ stdout }) => {
      const first = stdout.trim().split('\n')[0]?.trim();
      return first !== undefined && first.length > 0 && first.length < 80 ? first : undefined;
    })
    .catch(() => undefined);
  versions.set(key, job);
  return job;
}

export async function detectHarnesses(
  probes: ReadonlyArray<{ id: string; bin: string }>,
): Promise<HarnessDetected[]> {
  return await Promise.all(
    probes.map(async ({ id, bin }): Promise<HarnessDetected> => {
      const found = findBinary(bin);
      if (found === undefined) return { id, installed: false };
      return { id, installed: true, path: found, version: await versionOf(found) };
    }),
  );
}

/** The agents Bobble will install from npm, and nothing else. */
const INSTALLABLE = new Set(['@anthropic-ai/claude-code', '@openai/codex']);

/**
 * ONE CLICK TO INSTALL AN AGENT (Settings → Harness).
 *
 * `npm install -g <package>`, with npm found the way the binaries are (a GUI app has
 * launchd's PATH). The words of a failure are kept short and say what to do.
 */
export async function installHarness(npmPackage: string): Promise<{ ok: boolean; error?: string }> {
  if (!INSTALLABLE.has(npmPackage)) return { ok: false, error: 'Bobble does not install that.' };
  const npm = findBinary('npm');
  if (npm === undefined) {
    return { ok: false, error: 'Installing needs Node.js (npm). Install Node.js, then try again.' };
  }
  const dirs = searchDirs().join(path.delimiter);
  try {
    await execFileAsync(npm, ['install', '-g', npmPackage], {
      encoding: 'utf8',
      timeout: 10 * 60_000,
      env: { ...process.env, PATH: dirs },
    });
    return { ok: true };
  } catch (e) {
    const text = String((e as { stderr?: string }).stderr ?? e);
    if (/EACCES|permission denied/i.test(text)) {
      return {
        ok: false,
        error: 'npm could not write its global folder. Fix npm permissions, then try again.',
      };
    }
    return { ok: false, error: 'The install did not finish. Check your connection, then try again.' };
  }
}
