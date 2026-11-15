/**
 * The composer's half of draft-store.ts: which chat's draft this composer holds,
 * restoring it on mount, keeping it as it changes, and letting it go on send.
 *
 * WHOSE DRAFT. An unsent new chat's is {@link NEW_CHAT_DRAFT}; a chat with messages,
 * its session file. The key read off the store can flicker during a chat switch (the
 * old composer sees the next chat's pointer for a render before it unmounts; the new
 * one can mount a moment before its chat's messages land), so the composer keeps the
 * key of the draft it HOLDS and moves to the live key only when what is on screen is
 * not the person's own unsaved writing — empty, or exactly what was loaded.
 */
import type { SerializedEditorState } from 'lexical';
import { type MutableRefObject, useCallback, useEffect, useRef } from 'react';
import { usePiStore } from '../../state/pi-slice';
import { pdFileUrl } from '../canvas/file-preview';
import {
  clearDraft,
  type DraftAttachment,
  loadDraft,
  NEW_CHAT_DRAFT,
  saveDraft,
} from './draft-store';

interface EditorLike {
  snapshot: () => SerializedEditorState;
  restore: (draft: SerializedEditorState) => void;
  setText: (text: string) => void;
  text: () => string;
}

const SAVE_AFTER_MS = 250;

const sigOf = (text: string, attachments: readonly { id: string }[]): string =>
  `${text}\u0000${attachments.map((a) => a.id).join(',')}`;

/** The key of the draft the chat on screen has, or null (a chat with no file yet). */
export function draftKeyOf(s: {
  messages: readonly unknown[];
  queuedSends: readonly unknown[];
  session?: { sessionFile?: string } | null;
}): string | null {
  if (s.messages.length === 0 && s.queuedSends.length === 0) return NEW_CHAT_DRAFT;
  return s.session?.sessionFile ?? null;
}

async function pixelsOf(path: string): Promise<string | null> {
  try {
    await window.piDesktop?.invoke('attachments:hand', { path });
    const res = await fetch(pdFileUrl(path));
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(typeof r.result === 'string' ? r.result : null);
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** A kept picture's pixels read back from its file; one that is gone is a file again. */
async function hydrate<A extends DraftAttachment>(a: A): Promise<A> {
  if (a.kind !== 'image' || a.dataUri !== undefined || a.path === undefined) return a;
  const uri = await pixelsOf(a.path);
  return uri === null ? { ...a, kind: 'file' } : { ...a, dataUri: uri };
}

export function useComposerDraft<A extends DraftAttachment>(input: {
  apiRef: MutableRefObject<EditorLike | null>;
  text: string;
  attachments: readonly A[];
  setAttachments: (next: A[]) => void;
}): { onSent: () => void } {
  const { apiRef, text, attachments, setAttachments } = input;
  const liveKey = usePiStore(draftKeyOf);
  /** The chat whose draft is on screen (undefined until the first load). */
  const ownerRef = useRef<string | null | undefined>(undefined);
  /** What was put on screen by a load (or a send): not the person's own writing. */
  const loadedSigRef = useRef(sigOf('', []));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ text, attachments });
  latest.current = { text, attachments };

  const saveNow = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const owner = ownerRef.current;
    if (owner === null || owner === undefined) return;
    const { text: t, attachments: a } = latest.current;
    if (sigOf(t, a) === loadedSigRef.current) return;
    let editor: SerializedEditorState | null = null;
    try {
      editor = apiRef.current?.snapshot() ?? null;
    } catch {
      editor = null;
    }
    saveDraft(owner, { editor, text: t, attachments: a });
    loadedSigRef.current = sigOf(t, a);
  }, [apiRef]);

  // Move to the live chat's draft when what is on screen is not unsaved writing.
  const empty = text.trim() === '' && attachments.length === 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-checked when the key or emptiness changes
  useEffect(() => {
    if (liveKey === ownerRef.current) return;
    const untouched = empty || sigOf(text, attachments) === loadedSigRef.current;
    if (!untouched) return;
    saveNow();
    ownerRef.current = liveKey;
    const draft = liveKey === null ? null : loadDraft(liveKey);
    const api = apiRef.current;
    if (draft === null) {
      if (!empty) {
        api?.setText('');
        setAttachments([]);
      }
      loadedSigRef.current = sigOf('', []);
      return;
    }
    try {
      if (draft.editor !== null && api !== null) api.restore(draft.editor);
      else api?.setText(draft.text);
    } catch {
      api?.setText(draft.text);
    }
    const kept = draft.attachments as unknown as A[];
    setAttachments(kept);
    loadedSigRef.current = sigOf(draft.text, kept);
    // Pictures come back as paths; their pixels are read from the files.
    void Promise.all(kept.map((a) => hydrate(a))).then((full) => {
      if (ownerRef.current !== liveKey) return;
      if (latest.current.attachments.map((a) => a.id).join(',') !== kept.map((a) => a.id).join(','))
        return;
      setAttachments(full);
    });
  }, [liveKey, empty]);

  // Keep it as it changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: saves on content changes only
  useEffect(() => {
    if (ownerRef.current === undefined) return;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(saveNow, SAVE_AFTER_MS);
  }, [text, attachments]);

  // A switch or a quit mid-sentence keeps the sentence.
  useEffect(() => {
    const flush = (): void => saveNow();
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, [saveNow]);

  const onSent = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const owner = ownerRef.current;
    if (owner !== null && owner !== undefined) clearDraft(owner);
    loadedSigRef.current = sigOf('', []);
  }, []);

  return { onSent };
}
