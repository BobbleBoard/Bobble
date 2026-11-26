// @vitest-environment jsdom
/** Files dropped on another chat in the sidebar join that chat's draft (D33). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DraftStorage, loadDraft, saveDraft } from './draft-store';
import { useDropStore } from './drop-store';
import { dropIntoDraft } from './drop-to-draft';
import { withPath } from './file-paths';

type Invoke = (channel: string, payload: unknown) => Promise<unknown>;

/** The drafts' storage, in memory. */
let store: DraftStorage;

beforeEach(() => {
  const kept = new Map<string, string>();
  store = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => void kept.set(k, v),
  };
  const invoke: Invoke = async (channel, payload) => {
    if (channel === 'attachments:inspect') {
      const { paths } = payload as { paths: string[] };
      return {
        items: paths.map((path) =>
          path.endsWith('/assets')
            ? { path, kind: 'folder', entries: 3 }
            : { path, kind: 'file', bytes: 2048 },
        ),
      };
    }
    if (channel === 'attachments:save-image') return { ok: true, path: '/tmp/saved/pasted.png' };
    return null;
  };
  Object.assign(window, { piDesktop: { invoke: vi.fn(invoke), pathForFile: () => '' } });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('dropIntoDraft', () => {
  it('adds files to what the chat already had, the way the composer would', async () => {
    saveDraft(
      '/chats/plan.jsonl',
      {
        editor: null,
        text: 'Compare these',
        attachments: [{ id: 'a0', name: 'brief.md', kind: 'text', text: '# Brief' }],
      },
      store,
    );
    const notes = withPath(
      new File(['two lines\nof notes'], 'notes.txt', { type: 'text/plain' }),
      '/docs/notes.txt',
    );
    const pdf = withPath(
      new File(['%PDF'], 'report.pdf', { type: 'application/pdf' }),
      '/docs/report.pdf',
    );
    const folder = withPath(new File([''], 'assets'), '/docs/assets');
    const photo = withPath(new File(['png'], 'fox.png', { type: 'image/png' }), '/docs/fox.png');
    const pixels = new File(['png'], 'image.png', { type: 'image/png' });

    const n = await dropIntoDraft('/chats/plan.jsonl', [notes, pdf, folder, photo, pixels], store);

    expect(n).toBe(5);
    const draft = loadDraft('/chats/plan.jsonl', store);
    expect(draft?.text).toBe('Compare these');
    expect(draft?.attachments.map((a) => [a.name, a.kind, a.path ?? null])).toEqual([
      ['brief.md', 'text', null],
      ['notes.txt', 'text', '/docs/notes.txt'],
      ['report.pdf', 'file', '/docs/report.pdf'],
      ['assets', 'folder', '/docs/assets'],
      ['fox.png', 'image', '/docs/fox.png'],
      // Pixels with no file are saved, so the draft keeps them by path.
      ['image.png', 'image', '/tmp/saved/pasted.png'],
    ]);
    expect(draft?.attachments[1]?.text).toBe('two lines\nof notes');
    // A draft keeps no pixels.
    expect(draft?.attachments.some((a) => a.dataUri !== undefined)).toBe(false);
  });

  it('starts a draft for a chat that had none, and adds nothing it would skip', async () => {
    const gone = withPath(new File(['x'], 'gone.bin'), '/docs/gone.bin');
    (window.piDesktop.invoke as ReturnType<typeof vi.fn>).mockImplementation(async (ch: string) =>
      ch === 'attachments:inspect'
        ? { items: [{ path: '/docs/gone.bin', kind: 'missing' }] }
        : null,
    );
    expect(await dropIntoDraft('/chats/empty.jsonl', [gone], store)).toBe(0);
    expect(loadDraft('/chats/empty.jsonl', store)).toBeNull();
  });
});

describe('the drop store (D33)', () => {
  it('a drop on the edit goes to the edit; one on the chat area goes to the composer', () => {
    const taken: File[][] = [];
    const release = useDropStore.getState().claimDrops((files) => taken.push(files));
    const a = new File(['a'], 'a.txt');
    const b = new File(['b'], 'b.txt');
    useDropStore.getState().push([a]);
    useDropStore.getState().pushComposer([b]);
    expect(taken).toEqual([[a]]);
    expect(useDropStore.getState().files).toEqual([b]);
    release();
    useDropStore.getState().clear();
  });
});
