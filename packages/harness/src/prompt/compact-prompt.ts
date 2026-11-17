/**
 * THE SHORT RUNTIME PROMPT, for a model tuned to this harness.
 *
 * The user (2026-11-15): "we want to bake things in like system prompts general
 * guidelines, tool call formats and such so ideally we don't need them at
 * runtime". A tuned model is trained on the full prompt's behaviour (the gym's
 * teacher runs, tools/harness-train) and then gets only what changes per
 * machine and per chat: the date, its folder, and which commands exist here
 * (installed or not, switched on or off). About 150 tokens instead of ~3,000.
 *
 * Derived FROM the full prompt rather than built beside it, so the two never
 * disagree about which commands this Mac has. Self-contained on purpose (no
 * imports): the training data builder imports this same file with Node, so a
 * training sample's system prompt is byte-for-byte what the harness sends.
 */

export interface CompactParts {
  readonly date: string | null;
  readonly folder: string | null;
  readonly on: readonly string[];
  readonly off: readonly { name: string; how: string }[];
}

/** A command line of the full prompt's first block: `  name — what it does`. */
const COMMAND_LINE = /^ {2}([a-z0-9][a-z0-9-]*) — (.*)$/;

export function compactParts(full: string): CompactParts {
  const on: string[] = [];
  const off: { name: string; how: string }[] = [];
  for (const line of full.split('\n')) {
    const m = COMMAND_LINE.exec(line);
    if (m === null) continue;
    const [, name = '', what = ''] = m;
    if (
      /\bOFF on this Mac\b|\bnot connected on this Mac\b|\bnot installed on this Mac\b/i.test(what)
    ) {
      const how = /`([^`]+ status)`/.exec(what)?.[1] ?? `${name} status`;
      off.push({ name, how });
    } else on.push(name);
  }
  const date = /^Current date: (.+)$/m.exec(full)?.[1]?.trim() ?? null;
  const folder = /working folder `([^`]+)`/.exec(full)?.[1] ?? null;
  return { date, folder, on, off };
}

export function compactPrompt(full: string): string {
  const p = compactParts(full);
  const lines: string[] = [];
  if (p.date !== null) lines.push(`Current date: ${p.date}`);
  if (p.folder !== null) {
    lines.push(
      `Working folder: \`${p.folder}\` — every path is relative to it, and every command starts in it.`,
    );
  }
  if (p.on.length > 0) lines.push(`Commands (run with bash): ${p.on.join(', ')}.`);
  if (p.off.length > 0) {
    lines.push(
      `Off on this Mac: ${p.off.map((o) => `${o.name} (\`${o.how}\` says how to turn it on)`).join(', ')}.`,
    );
  }
  return lines.join('\n');
}

/** Which prompt this process sends: the full one unless BOBBLE_PROMPT says compact. */
export function promptMode(env: Record<string, string | undefined>): 'full' | 'compact' {
  return env.BOBBLE_PROMPT === 'compact' ? 'compact' : 'full';
}
