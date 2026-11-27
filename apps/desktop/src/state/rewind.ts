/**
 * REWIND, the parts that are only arithmetic (pi-connect rewindToMessage does the
 * rest). The user, 2026-11-26: "a 'rewind' button that moves the latest user
 * message back into the composer and removes up until there from context,
 * literally rewinding".
 */
import type { ChatMsg, UserMsg } from '@bobble/engine';
import type { BranchGroup } from './pi-slice';

/** What pi was sent for a message: the words its fork list names it by. */
export function sentText(m: Pick<UserMsg, 'text' | 'agentText'>): string {
  return (m.agentText ?? m.text).trim();
}

/**
 * pi's entry for the thread's user message at `at`, from pi's fork list (the
 * chat's user messages in order, by their text; one with no text is not
 * listed). Counted the way pi counts, then checked by the words: pi's copy can
 * carry more than the thread's (the first message's instructions), never less.
 * When the count lands on another message, the nearest listed one with these
 * words. Null when pi has no message with them (or this one has none).
 */
export function forkEntryFor(
  listed: readonly { readonly entryId: string; readonly text: string }[],
  thread: readonly ChatMsg[],
  at: number,
): string | null {
  const target = thread[at];
  if (target === undefined || target.kind !== 'user') return null;
  const want = sentText(target);
  if (want === '') return null;
  let ordinal = -1;
  for (let i = 0; i <= at; i += 1) {
    const m = thread[i];
    if (m?.kind === 'user' && sentText(m) !== '') ordinal += 1;
  }
  if (listed[ordinal]?.text.includes(want) === true) return listed[ordinal]?.entryId ?? null;
  let best: string | null = null;
  let gap = Number.POSITIVE_INFINITY;
  listed.forEach((m, i) => {
    if (m.text.includes(want) && Math.abs(i - ordinal) < gap) {
      gap = Math.abs(i - ordinal);
      best = m.entryId;
    }
  });
  return best;
}

/**
 * The thread's alternates after a rewind to the user message numbered `ordinal`:
 * those at or after it are gone with the turns they switched between, and each
 * one before it now shows the branch the rewind left pi on (`file`), so switching
 * away and back lands on the rewound chat, not the one before the rewind.
 */
export function rewoundBranches(
  branches: Readonly<Record<number, BranchGroup>>,
  ordinal: number,
  file: string | null,
): Record<number, BranchGroup> {
  const out: Record<number, BranchGroup> = {};
  for (const [key, group] of Object.entries(branches)) {
    const n = Number(key);
    if (n >= ordinal) continue;
    if (file === null) {
      out[n] = group;
      continue;
    }
    const files = [...group.files];
    files[group.active] = file;
    out[n] = { ...group, files };
  }
  return out;
}
