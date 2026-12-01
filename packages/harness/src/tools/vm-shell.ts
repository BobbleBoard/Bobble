/**
 * COMMANDS RUN IN THE SANDBOX COMPUTER — when the app says there is one.
 *
 * The user (2026-11-28): "real sandbox, VM that everything runs in by default,
 * real computer control eg. computer use, bash, on user's system is not available
 * by default". When the desktop has a sandbox computer set up and switched on, and
 * the folder is not in Full Access, it hands pi two variables at spawn:
 *
 *   BOBBLE_VM_SHELL     the `bobble-vm` binary — the bash tool's shell becomes
 *                       `bobble-vm exec -c <command>`, which runs the command in
 *                       the Linux VM and passes its output and exit code back
 *   BOBBLE_VM_CONTROL   the app's control line, which wakes the VM if it slept
 *
 * Everything else about bash stays: jobs, timeouts, the reviewer, stdin answers.
 * Each command also carries the folders it may see (BOBBLE_VM_ROOTS): the chat's
 * own folder and the ones added beside it. The guest runs it in a private mount
 * namespace holding just those, at the paths they have on the Mac.
 */

export const VM_SHELL_ENV = 'BOBBLE_VM_SHELL';
export const VM_CONTROL_ENV = 'BOBBLE_VM_CONTROL';
export const VM_ROOTS_ENV = 'BOBBLE_VM_ROOTS';

/** Whether this pi's commands run in the sandbox computer. */
export function inVm(env: NodeJS.ProcessEnv = process.env): boolean {
  const shell = env[VM_SHELL_ENV];
  return shell !== undefined && shell !== '' && (env[VM_CONTROL_ENV] ?? '') !== '';
}

/** The bash tool's shell when commands go to the VM; null when they run here. */
export function vmShellConfig(
  env: NodeJS.ProcessEnv = process.env,
): { shell: string; args: string[] } | null {
  return inVm(env) ? { shell: env[VM_SHELL_ENV] as string, args: ['exec', '-c'] } : null;
}

/** A command's env with the folders it may see in the VM. */
export function withVmRoots(
  childEnv: NodeJS.ProcessEnv,
  roots: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  if (!inVm(env)) return childEnv;
  const clean = [...new Set(roots.filter((r) => r.startsWith('/')))];
  return {
    ...childEnv,
    [VM_SHELL_ENV]: env[VM_SHELL_ENV],
    [VM_CONTROL_ENV]: env[VM_CONTROL_ENV],
    [VM_ROOTS_ENV]: JSON.stringify(clean),
  };
}

/** The sentence the working-folder line gains when commands run in the VM. */
export function vmPromptSentence(env: NodeJS.ProcessEnv = process.env): string {
  return inVm(env)
    ? ' Commands run in a Linux computer of their own (Debian, arm64; sudo and apt work): these folders are at the same paths there, and nothing else of this Mac is — no macOS apps or commands. Its own screen (a Linux desktop with Firefox) is `sandbox_screen`, in the sandbox-desktop group.'
    : '';
}
