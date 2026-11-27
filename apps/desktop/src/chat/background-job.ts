/**
 * The chat's side of background jobs, pure: the command "Run in background"
 * sends, and reading a bash result that says its command became a job.
 */

/** The command a "Run in background" press sends (pi runs it at once, even mid-turn). */
export const backgroundCallCommand = (callId: string): string =>
  `/harness job background ${callId}`;

/**
 * A result that says the command became a background job: its number and what
 * it printed before that. Null for any other result.
 */
export function backgroundedJob(text: string | undefined): { id: number; printed: string } | null {
  if (text === undefined) return null;
  const m = /(?:^|\n)[^\n]*? so it is now background job (\d+), still running/.exec(text);
  if (m === null) return null;
  return { id: Number(m[1]), printed: text.slice(0, m.index).trim() };
}
