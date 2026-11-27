import { describe, expect, it } from 'vitest';
import { instructionsPreamble } from './attached-files';
import { buildAgentMessage } from './composer/agent-message';
import { refillFrom } from './rewind-refill';

const strip = (r: ReturnType<typeof refillFrom>) => ({
  text: r.text,
  attachments: r.attachments.map(({ id: _id, ...rest }) => rest),
});

describe('refillFrom', () => {
  it('puts back what was typed and what was attached, as the composer holds them', () => {
    const typed = 'look at these';
    const body = buildAgentMessage(typed, [
      { kind: 'image', name: 'cat.png', path: '/Users/x/cat.png', bytes: 2048 },
      { kind: 'folder', name: 'site', path: '/Users/x/site' },
      { kind: 'file', name: 'deck.pdf', path: '/Users/x/deck.pdf', bytes: 9000 },
      { kind: 'text', name: 'notes.md', path: '/Users/x/notes.md', text: '# notes\nhi' },
      { kind: 'text', name: 'pasted content', text: 'a long paste' },
      { kind: 'quote', name: 'Reference', text: 'the passage' },
    ]);
    const out = strip(
      refillFrom({ text: typed, agentText: body, images: ['data:image/png;base64,AAAA'] }),
    );
    expect(out.text).toBe(typed);
    expect(out.attachments).toEqual([
      {
        kind: 'image',
        name: 'cat.png',
        dataUri: 'data:image/png;base64,AAAA',
        path: '/Users/x/cat.png',
      },
      { kind: 'folder', name: 'site', path: '/Users/x/site' },
      { kind: 'file', name: 'deck.pdf', path: '/Users/x/deck.pdf' },
      { kind: 'text', name: 'notes.md', text: '# notes\nhi', path: '/Users/x/notes.md' },
      { kind: 'text', name: 'pasted content', text: 'a long paste', pasted: true },
      { kind: 'quote', name: 'Reference', text: 'the passage' },
    ]);
  });

  it('reads a reloaded message, whose text IS what pi was sent', () => {
    const body = `${instructionsPreamble('be brief')}${buildAgentMessage('hello', [
      { kind: 'text', name: 'a.txt', path: '/tmp/a.txt', text: 'A' },
    ])}`;
    const out = strip(refillFrom({ text: body }));
    expect(out.text).toBe('hello');
    expect(out.attachments).toEqual([
      { kind: 'text', name: 'a.txt', text: 'A', path: '/tmp/a.txt' },
    ]);
  });

  it('keeps a picture with no file as its pixels', () => {
    const out = strip(refillFrom({ text: 'what is this', images: ['data:image/png;base64,BB'] }));
    expect(out.attachments).toEqual([
      { kind: 'image', name: 'image', dataUri: 'data:image/png;base64,BB' },
    ]);
  });

  it('is just the words for a plain message', () => {
    expect(strip(refillFrom({ text: 'hi there' }))).toEqual({ text: 'hi there', attachments: [] });
  });
});
