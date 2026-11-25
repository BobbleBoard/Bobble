/**
 * TOKEN ESTIMATES, the same rule the provider trims by.
 *
 * Four characters a token for text, and a picture at its encoder's cost rather than
 * its base64 (the provider's IMAGE_TOKEN_ESTIMATE, context-trim.ts: a 1.2 MB PNG once
 * counted as ~400K "tokens" and was trimmed on its first look). Kept here, not
 * imported, because the provider is only a dev dependency of the harness. The
 * server's own count still decides the trigger when the caller has it.
 */
import type { Message } from '@mariozechner/pi-ai';

export const CHARS_PER_TOKEN = 4;
/** What a picture costs in the prompt: its vision tokens (provider: IMAGE_TOKEN_ESTIMATE). */
export const IMAGE_TOKENS = 1536;
/** A message's own template tokens (role markers, separators), whatever it holds. */
export const MESSAGE_OVERHEAD_TOKENS = 4;

export function textTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** About how many prompt tokens one message costs. Pure. */
export function messageTokens(m: Message): number {
  let n = MESSAGE_OVERHEAD_TOKENS;
  if (typeof m.content === 'string') return n + textTokens(m.content);
  for (const part of m.content) {
    switch (part.type) {
      case 'text':
        n += textTokens(part.text);
        break;
      case 'image':
        n += IMAGE_TOKENS;
        break;
      case 'thinking':
        n += textTokens(part.thinking);
        break;
      case 'toolCall':
        n += textTokens(part.name) + textTokens(JSON.stringify(part.arguments ?? {}));
        break;
    }
  }
  return n;
}

export function sum(values: readonly number[], start = 0, end = values.length): number {
  let n = 0;
  for (let i = start; i < end; i++) n += values[i] ?? 0;
  return n;
}
