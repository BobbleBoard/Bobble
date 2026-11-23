import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keepChainTips } from '../fs-handlers';
import type { SessionSummary } from '../ipc-contract';
import { chatParentsPath, parentOf, readChatParents, recordChatParent } from './chat-parents';

describe('chat-parents — an edit stays one chat (2026-11-22)', () => {
  it('writes the fork’s parent down once, and reads it back', () => {
    const home = mkdtempSync(join(tmpdir(), 'parents-'));
    expect(recordChatParent('/s/fork.jsonl', '/s/base.jsonl', home)).toBe(true);
    expect(recordChatParent('/s/fork.jsonl', '/s/base.jsonl', home)).toBe(false);
    expect(recordChatParent('/s/a.jsonl', '/s/a.jsonl', home)).toBe(false);
    expect(readChatParents(home)).toEqual({ '/s/fork.jsonl': '/s/base.jsonl' });
  });

  it('reads a broken map as empty', () => {
    const home = mkdtempSync(join(tmpdir(), 'parents-'));
    recordChatParent('/s/x.jsonl', '/s/y.jsonl', home);
    writeFileSync(chatParentsPath(home), '{not json');
    expect(readChatParents(home)).toEqual({});
  });

  it('prefers the header’s own link, and fills a lost one', () => {
    const parents = { '/s/fork.jsonl': '/s/base.jsonl' };
    expect(parentOf('/s/fork.jsonl', '/s/other.jsonl', parents)).toBe('/s/other.jsonl');
    expect(parentOf('/s/fork.jsonl', null, parents)).toBe('/s/base.jsonl');
    expect(parentOf('/s/lone.jsonl', null, parents)).toBeNull();
  });

  it('collapses the base and its fork into one row once the link is filled', () => {
    const row = (
      file: string,
      modifiedAt: string,
      parentSession: string | null,
    ): SessionSummary => ({
      file,
      id: file,
      cwd: '/w',
      cwdLabel: '/w',
      startedAt: modifiedAt,
      modifiedAt,
      messageCount: 2,
      firstUserText: 'Attached image: fight.png',
      title: 'Attached image: fight.png',
      parentSession,
      supersedes: [],
    });
    const parents = { '/s/fork.jsonl': '/s/base.jsonl' };
    const listed = [
      row('/s/fork.jsonl', '2026-11-23T02:19:00Z', parentOf('/s/fork.jsonl', null, parents)),
      row('/s/base.jsonl', '2026-11-23T02:15:00Z', null),
    ];
    const kept = keepChainTips(listed);
    expect(kept.map((s) => s.file)).toEqual(['/s/fork.jsonl']);
    expect(kept[0]?.supersedes).toEqual(['/s/base.jsonl']);
  });
});
