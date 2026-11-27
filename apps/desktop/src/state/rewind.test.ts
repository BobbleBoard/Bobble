import type { ChatMsg } from '@bobble/engine';
import { describe, expect, it } from 'vitest';
import { forkEntryFor, rewoundBranches } from './rewind';

const user = (id: string, text: string, agentText?: string): ChatMsg => ({
  kind: 'user',
  id,
  text,
  ...(agentText !== undefined ? { agentText } : {}),
  timestamp: 0,
});
const reply = (id: string): ChatMsg => ({
  kind: 'assistant',
  id,
  blocks: [{ type: 'text', text: 'ok' }],
  timestamp: 0,
});

describe('forkEntryFor', () => {
  const thread = [
    user('u0', 'first'),
    reply('a0'),
    user('u1', '', ''), // a picture alone: pi lists no entry for it
    reply('a1'),
    user('u2', 'third', 'Attached file: /x/a.txt\n\nthird'),
    reply('a2'),
  ];
  const listed = [
    { entryId: 'e0', text: '<user-instructions>be brief</user-instructions>\n\nfirst' },
    { entryId: 'e2', text: 'Attached file: /x/a.txt\n\nthird' },
  ];

  it("finds pi's entry by pi's own count, checked by the words", () => {
    expect(forkEntryFor(listed, thread, 0)).toBe('e0');
    expect(forkEntryFor(listed, thread, 4)).toBe('e2');
  });

  it('has none for a message with no words, or for a reply', () => {
    expect(forkEntryFor(listed, thread, 2)).toBeNull();
    expect(forkEntryFor(listed, thread, 1)).toBeNull();
  });

  it('falls back to the nearest entry with the words when the counts disagree', () => {
    const skewed = [{ entryId: 'x', text: 'something else' }, ...listed];
    expect(forkEntryFor(skewed, thread, 4)).toBe('e2');
  });

  it('is null when pi never had the message', () => {
    expect(forkEntryFor([listed[0] as (typeof listed)[0]], thread, 4)).toBeNull();
  });
});

describe('rewoundBranches', () => {
  const group = (files: string[], active: number) => ({
    files,
    snapshots: files.map(() => []),
    active,
  });

  it('drops alternates at and after the rewound message and repoints the ones before', () => {
    const out = rewoundBranches(
      { 0: group(['a', 'b'], 1), 2: group(['c', 'd'], 0), 3: group(['e', 'f'], 1) },
      2,
      'branch.jsonl',
    );
    expect(Object.keys(out)).toEqual(['0']);
    expect(out[0]?.files).toEqual(['a', 'branch.jsonl']);
    expect(out[0]?.active).toBe(1);
  });

  it('keeps the files when pi named no branch', () => {
    const out = rewoundBranches({ 0: group(['a', 'b'], 0) }, 1, null);
    expect(out[0]?.files).toEqual(['a', 'b']);
  });
});
