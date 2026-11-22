/**
 * A TURN THAT MADE SOMETHING TO LOOK AT — AND NEVER SHOWED IT.
 *
 * MEASURED 2026-11-22 (the minimal-prompt trial, Spark-X2.6 4B, headed): asked
 * to "draw a simple house as an SVG and show it to me", the model wrote
 * house.svg, read it back, and ended on "The file is saved at `house.svg`" —
 * nothing presented, the person left with a path. The compact prompt lost the
 * same habit in training (0/8 office documents shown, harness-train pilot 2).
 *
 * The full prompt answers this with a paragraph on every request. This answers
 * it at the moment it happens instead (memory `pi-desktop-moment-of-action`: a
 * result at the point of action moved the 4B where a guideline line did not):
 * the turn wrote a file a person looks at, the turn ended, no `present` came
 * after the write — say so once, with the exact command.
 *
 * Deliberately narrow: only `write` / `edit` of a file with a viewable
 * extension that SUCCEEDED, and only when nothing presented it afterwards.
 * Generated media already shows itself as a card; a script or a config file is
 * not something to look at.
 */

const VIEWABLE =
  /\.(svg|html?|png|jpe?g|webp|gif|pdf|docx|pptx|xlsx|md|glb|gltf|mp4|mov|webm|csv)$/i;

interface MessageLike {
  readonly role?: unknown;
  readonly content?: unknown;
  readonly toolCallId?: unknown;
  readonly isError?: unknown;
}

interface CallLike {
  readonly type?: unknown;
  readonly id?: unknown;
  readonly name?: unknown;
  readonly arguments?: unknown;
}

function presents(call: CallLike): boolean {
  if (call.name === 'present') return true;
  if (call.name !== 'bash') return false;
  const cmd = (call.arguments as { command?: unknown } | undefined)?.command;
  return typeof cmd === 'string' && /\bcoordinate\s+present\b/.test(cmd);
}

/**
 * The newest file this turn wrote for a person to look at and never presented,
 * or null. `messages` are the finished turn's (agent_end), oldest first.
 */
export function unshownWork(messages: readonly unknown[]): string | null {
  const failed = new Set<string>();
  for (const m of messages as MessageLike[]) {
    if (m?.role === 'toolResult' && m.isError === true && typeof m.toolCallId === 'string') {
      failed.add(m.toolCallId);
    }
  }
  let pending: string | null = null;
  for (const m of messages as MessageLike[]) {
    if (m?.role !== 'assistant' || !Array.isArray(m.content)) continue;
    for (const block of m.content as CallLike[]) {
      if (block?.type !== 'toolCall') continue;
      if (presents(block)) {
        pending = null;
        continue;
      }
      if (block.name !== 'write' && block.name !== 'edit') continue;
      if (typeof block.id === 'string' && failed.has(block.id)) continue;
      const path = (block.arguments as { path?: unknown } | undefined)?.path;
      if (typeof path === 'string' && VIEWABLE.test(path)) pending = path;
    }
  }
  return pending;
}

/** The one nudge: the command that shows it, and what to do with the preview. */
export function unshownWorkNudge(path: string): string {
  return `You made \`${path}\` but the person has not seen it. Run \`coordinate present ${path}\`, look at the preview it gives you, fix anything wrong, then finish.`;
}
