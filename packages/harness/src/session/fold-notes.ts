/**
 * THE PERSON'S MESSAGE IS THE LAST THING BEFORE THE MODEL'S TURN.
 *
 * The harness hands each turn one hidden note (the working folder, a skill, a health
 * note) from `before_agent_start`, and pi appends it as its own user-role message
 * AFTER the person's. So the turn the model answers ends in a block of instructions
 * with no request in it.
 *
 * MEASURED 2026-11-26 (Qwen3.8 Flash-Next, the 45-second film's first request,
 * replayed six times each): as sent, three of six first thoughts were "The user
 * hasn't asked anything yet — just system instructions. There's no task to perform";
 * with the note saying the request is above, one of six; with the note folded into
 * the person's own message, none. In live runs the model then did the task anyway,
 * but its first thought said there was none, and that thought is training data.
 *
 * So in what goes to the model, a turn note that directly follows the person's
 * message joins it. The session keeps both entries as they are (the chat shows the
 * person's words alone), and the fold is a pure function of the history, so the same
 * history always reaches the model the same way and the prompt cache holds.
 */
import type { ContextEvent } from '@mariozechner/pi-coding-agent';

type Message = ContextEvent['messages'][number];
type Part = { type: string; text?: string };

/** The note's text, or null when it carries more than text. */
function noteText(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  const parts = content as Part[];
  if (!parts.every((p) => p.type === 'text')) return null;
  return parts.map((p) => p.text ?? '').join('');
}

/** The person's message with the note after it, or null when it cannot take one. */
function withNote(user: Message, note: string): Message | null {
  const u = user as unknown as { role: string; content: unknown };
  if (u.role !== 'user') return null;
  if (typeof u.content === 'string') {
    return { ...u, content: `${u.content}\n\n${note}` } as unknown as Message;
  }
  if (Array.isArray(u.content)) {
    return {
      ...u,
      content: [...(u.content as Part[]), { type: 'text', text: `\n\n${note}` }],
    } as unknown as Message;
  }
  return null;
}

/**
 * Fold each turn note of `types` into the person's message right before it. Returns
 * the same array when there is nothing to fold.
 */
export function foldTurnNotes(messages: readonly Message[], types: ReadonlySet<string>): Message[] {
  const out: Message[] = [];
  let folded = false;
  for (const m of messages) {
    const c = m as unknown as { role: string; customType?: string; content?: unknown };
    const prev = out[out.length - 1];
    if (
      c.role === 'custom' &&
      c.customType !== undefined &&
      types.has(c.customType) &&
      prev !== undefined
    ) {
      const text = noteText(c.content);
      const merged = text === null ? null : withNote(prev, text);
      if (merged !== null) {
        out[out.length - 1] = merged;
        folded = true;
        continue;
      }
    }
    out.push(m);
  }
  return folded ? out : (messages as Message[]);
}
