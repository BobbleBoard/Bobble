/**
 * A key that changes when the transcript's SHAPE does — a new message, a tool
 * result landing, a different chat or branch — and not on every streamed token.
 *
 * The Outputs and Changes cards diff edits and scan for files; doing that on
 * each token of a long reply would be wasted work, because nothing they count
 * exists until a tool call has a result, and a result is its own message.
 */
import { usePiStore } from '../../state/pi-slice';

export function useTranscriptKey(): string {
  return usePiStore((s) => {
    let results = 0;
    for (const m of s.messages) if (m.kind === 'toolResult') results += 1;
    const last = s.messages[s.messages.length - 1]?.id ?? '';
    return `${s.sessionEpoch}:${s.messages[0]?.id ?? ''}:${s.messages.length}:${last}:${results}`;
  });
}
