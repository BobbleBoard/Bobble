/**
 * A CHAT IS KEPT FROM THE MESSAGE THE PERSON SENT, NOT FROM THE MODEL'S REPLY.
 *
 * pi writes a session file only once it holds an assistant message (SessionManager's
 * `_persist`). So a new chat whose first turn was stopped before a word came back, held
 * by the memory guard while the model loaded, or cut off by quitting the app, was never
 * on disk — and its row left the sidebar, taking the person's message with it. The user
 * (2026-11-13): a chat is added "only when the enter button is clicked … never removed
 * until you click delete, even if the user stops or pauses".
 *
 * So the file is written as soon as it holds a message of any kind (a chat opened and
 * never sent to still writes nothing). The patch is on the one SessionManager instance
 * pi gives the extension, and it is idempotent: pi re-imports the extension per session.
 */

import { appendFileSync } from 'node:fs';

const PATCHED = Symbol.for('bobble.harness.persistFromFirstMessage');

interface EntryLike {
  readonly type: string;
  readonly message?: { readonly role?: string };
}

interface ManagerLike {
  persist?: boolean;
  sessionFile?: string;
  flushed?: boolean;
  fileEntries?: EntryLike[];
  _rewriteFile?: () => void;
  _persist?: (entry: unknown) => void;
  [PATCHED]?: true;
}

/** Patch `sm` so its file is written from the first message on. False when it cannot be. */
export function persistFromFirstMessage(sm: unknown): boolean {
  const m = sm as ManagerLike | null;
  if (m === null || typeof m !== 'object') return false;
  if (m[PATCHED] === true) return true;
  const original = m._persist;
  if (typeof original !== 'function' || typeof m._rewriteFile !== 'function') return false;
  const appendOne = (entry: unknown): void => {
    // pi's own path appends one entry once flushed; keep that exact behaviour.
    original.call(m, entry);
  };
  m._persist = function persist(this: ManagerLike, entry: unknown): void {
    if (this.persist !== true || typeof this.sessionFile !== 'string') return;
    const hasMessage = (this.fileEntries ?? []).some((e) => e.type === 'message');
    const hasAssistant = (this.fileEntries ?? []).some(
      (e) => e.type === 'message' && e.message?.role === 'assistant',
    );
    if (hasAssistant) {
      appendOne(entry);
      return;
    }
    if (!hasMessage) {
      this.flushed = false;
      return;
    }
    if (this.flushed !== true) {
      // The whole file at once — never appended, so the header is never doubled.
      this._rewriteFile?.();
      this.flushed = true;
      return;
    }
    // Written, and still no reply: pi's own path would skip this entry and reset `flushed`.
    appendFileSync(this.sessionFile, `${JSON.stringify(entry)}\n`);
  };
  m[PATCHED] = true;
  return true;
}
