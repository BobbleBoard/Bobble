import { describe, expect, it } from 'vitest';
import {
  clearDraft,
  type DraftStorage,
  leanAttachment,
  loadDraft,
  NEW_CHAT_DRAFT,
  saveDraft,
} from './draft-store';
import { draftKeyOf } from './use-composer-draft';

function memory(limit = Number.POSITIVE_INFINITY): DraftStorage & { raw: Map<string, string> } {
  const raw = new Map<string, string>();
  return {
    raw,
    getItem: (k) => raw.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limit) throw new Error('QuotaExceededError');
      raw.set(k, v);
    },
  };
}

const picture = {
  id: 'a1',
  name: 'shot.png',
  kind: 'image' as const,
  path: '/Users/someone/Bobble/attachments/shot.png',
  dataUri: `data:image/png;base64,${'A'.repeat(4000)}`,
};

describe('a draft stays where it was left', () => {
  it("keeps a new chat's text and files, and gives them back", () => {
    const s = memory();
    saveDraft(
      NEW_CHAT_DRAFT,
      { editor: null, text: 'resize this to 448', attachments: [picture] },
      s,
    );
    const d = loadDraft(NEW_CHAT_DRAFT, s);
    expect(d?.text).toBe('resize this to 448');
    expect(d?.attachments[0]?.path).toBe(picture.path);
  });

  it('keeps a picture as its path, not its pixels', () => {
    const s = memory();
    saveDraft('chat-a', { editor: null, text: '', attachments: [picture] }, s);
    expect(loadDraft('chat-a', s)?.attachments[0]?.dataUri).toBeUndefined();
    expect(leanAttachment({ ...picture, path: undefined }).dataUri).toBe(picture.dataUri);
  });

  it('an emptied box drops the draft, and a send clears it', () => {
    const s = memory();
    saveDraft('chat-a', { editor: null, text: 'hello', attachments: [] }, s);
    saveDraft('chat-a', { editor: null, text: '  ', attachments: [] }, s);
    expect(loadDraft('chat-a', s)).toBeNull();
    saveDraft('chat-b', { editor: null, text: 'x', attachments: [] }, s);
    clearDraft('chat-b', s);
    expect(loadDraft('chat-b', s)).toBeNull();
  });

  it('one chat’s draft is not another’s', () => {
    const s = memory();
    saveDraft(NEW_CHAT_DRAFT, { editor: null, text: 'new', attachments: [] }, s);
    saveDraft('chat-a', { editor: null, text: 'old', attachments: [] }, s);
    clearDraft('chat-a', s);
    expect(loadDraft(NEW_CHAT_DRAFT, s)?.text).toBe('new');
  });

  it('when storage is full, keeps the words and drops pixels that have no file', () => {
    const s = memory(2000);
    const loose = { ...picture, path: undefined };
    saveDraft('chat-a', { editor: null, text: 'words', attachments: [loose] }, s);
    const d = loadDraft('chat-a', s);
    expect(d?.text).toBe('words');
    expect(d?.attachments[0]?.dataUri).toBeUndefined();
  });

  it('lets go of drafts older than two months', () => {
    const s = memory();
    const old = Date.now() - 61 * 24 * 60 * 60 * 1000;
    saveDraft('chat-old', { editor: null, text: 'stale', attachments: [] }, s, old);
    saveDraft('chat-new', { editor: null, text: 'fresh', attachments: [] }, s);
    expect(loadDraft('chat-old', s)).toBeNull();
    expect(loadDraft('chat-new', s)?.text).toBe('fresh');
  });
});

describe('whose draft is on screen', () => {
  it('an unsent chat is the new chat; a chat with messages is its file', () => {
    expect(
      draftKeyOf({ messages: [], queuedSends: [], session: { sessionFile: '/s/a.jsonl' } }),
    ).toBe(NEW_CHAT_DRAFT);
    expect(
      draftKeyOf({ messages: [{}], queuedSends: [], session: { sessionFile: '/s/a.jsonl' } }),
    ).toBe('/s/a.jsonl');
    expect(draftKeyOf({ messages: [], queuedSends: [{}], session: {} })).toBeNull();
  });
});
