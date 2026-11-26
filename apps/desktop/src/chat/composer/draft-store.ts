/**
 * WHAT YOU WERE WRITING STAYS WHERE YOU LEFT IT.
 *
 * The user (2026-11-13): "when I type something into the input box then go back and
 * forth from a new chat or even close the app, what was in the new chat input bar,
 * files, images, text, pastes etc. persists".
 *
 * The composer is a fresh instance per chat (ChatApp keys it on the session), so its
 * text and attachments went with it on every switch. A draft is kept here per chat:
 * an unsent new chat under {@link NEW_CHAT_DRAFT}, a chat with messages under its
 * session file. It is saved as you type and read back when the composer mounts.
 *
 * In the renderer's localStorage, which Electron keeps on disk across launches. A
 * picture is kept as its file's path (every attached picture has one: dropped from a
 * folder, copied out of a temp folder, or its pasted pixels saved), never its pixels,
 * so a draft of photos is a few hundred bytes. Text attachments (a big paste) keep
 * their text: that is the draft.
 */
import type { SerializedEditorState } from 'lexical';

/** The key of the one new chat that has not been sent yet. */
export const NEW_CHAT_DRAFT = 'new-chat';

const STORE_KEY = 'bobble.composer.drafts.v1';
/** Drafts older than this are let go. */
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;
/** At most this many chats keep a draft (the newest). */
const MAX_DRAFTS = 40;

/** An attachment as a draft keeps it: everything but a picture's pixels. */
export interface DraftAttachment {
  readonly id: string;
  readonly name: string;
  /** `quote`: a passage referenced from the thread, kept with the draft. */
  readonly kind: 'image' | 'text' | 'file' | 'folder' | 'quote';
  readonly bytes?: number;
  readonly text?: string;
  readonly path?: string;
  readonly entries?: number;
  readonly pasted?: boolean;
  /** The `@` pill it came from (restored with the editor). */
  readonly mention?: string;
  /** Only for a picture that has no file at all (its save failed). */
  readonly dataUri?: string;
}

export interface Draft {
  /** The editor exactly as it was, pills and all. */
  readonly editor: SerializedEditorState | null;
  /** Its plain text, for an editor that cannot take the snapshot back. */
  readonly text: string;
  readonly attachments: readonly DraftAttachment[];
  readonly at: number;
}

type Drafts = Record<string, Draft>;

/** The storage, swappable for tests. */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function storage(): DraftStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readAll(s: DraftStorage | null): Drafts {
  if (s === null) return {};
  try {
    const raw = s.getItem(STORE_KEY);
    const parsed = raw === null ? null : (JSON.parse(raw) as unknown);
    return parsed !== null && typeof parsed === 'object' ? (parsed as Drafts) : {};
  } catch {
    return {};
  }
}

function writeAll(s: DraftStorage | null, all: Drafts, now: number): void {
  if (s === null) return;
  const kept = Object.entries(all)
    .filter(([, d]) => now - d.at < KEEP_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_DRAFTS);
  try {
    s.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    /* Full: keep every draft but the pixels of pictures that never had a file. */
    try {
      const lean = kept.map(([k, d]) => [
        k,
        { ...d, attachments: d.attachments.map(({ dataUri: _drop, ...a }) => a) },
      ]);
      s.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(lean)));
    } catch {
      /* the draft lives on screen until the composer goes; nothing else to do */
    }
  }
}

/** Whether a draft has anything in it. */
export function isEmptyDraft(d: Pick<Draft, 'text' | 'attachments'>): boolean {
  return d.text.trim() === '' && d.attachments.length === 0;
}

/** The draft kept for a chat, or null. */
export function loadDraft(key: string, s: DraftStorage | null = storage()): Draft | null {
  const d = readAll(s)[key];
  return d !== undefined && !isEmptyDraft(d) ? d : null;
}

/** Keep (or, when empty, drop) a chat's draft. */
export function saveDraft(
  key: string,
  draft: Omit<Draft, 'at'>,
  s: DraftStorage | null = storage(),
  now: number = Date.now(),
): void {
  const all = readAll(s);
  if (isEmptyDraft(draft)) {
    if (all[key] === undefined) return;
    delete all[key];
  } else {
    all[key] = {
      editor: draft.editor,
      text: draft.text,
      attachments: draft.attachments.map(leanAttachment),
      at: now,
    };
  }
  writeAll(s, all, now);
}

/** Drop a chat's draft — it was sent. */
export function clearDraft(key: string, s: DraftStorage | null = storage()): void {
  const all = readAll(s);
  if (all[key] === undefined) return;
  delete all[key];
  writeAll(s, all, Date.now());
}

/** A picture with a file keeps the path, not the pixels. */
export function leanAttachment(a: DraftAttachment): DraftAttachment {
  if (a.kind === 'image' && a.path !== undefined && a.dataUri !== undefined) {
    const { dataUri: _pixels, ...rest } = a;
    return rest;
  }
  return a;
}
