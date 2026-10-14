import type { ArtifactCandidate, ChatMsg } from '@pi-desktop/engine';
import { describe, expect, it } from 'vitest';
import {
  abbreviateHome,
  backgroundRows,
  backgroundSummary,
  CHAT_MIN_WIDTH,
  chatChanges,
  chatOutputs,
  contextTone,
  folderView,
  OVERVIEW_WIDTH,
  outputTypeLabel,
  overviewPlacement,
  permissionWords,
} from './overview-logic';

const WS = '/Users/someone/Bobble/report-notes';

let t = 0;
const call = (id: string, name: string, args: Record<string, unknown>): ChatMsg => ({
  kind: 'assistant',
  id: `a-${id}`,
  timestamp: ++t,
  blocks: [{ type: 'toolCall', id, name, arguments: args }],
});
const result = (id: string, toolName: string, text = 'ok', isError = false): ChatMsg => ({
  kind: 'toolResult',
  id: `tr-${id}`,
  toolCallId: id,
  toolName,
  text,
  isError,
  timestamp: ++t,
});

describe('chatOutputs', () => {
  it('lists each written file once, newest first, with a type word', () => {
    const messages: ChatMsg[] = [
      call('w1', 'write', { path: 'notes.md', content: '# Notes\n' }),
      result('w1', 'write'),
      call('w2', 'write', { path: 'chart.py', content: 'print(1)\n' }),
      result('w2', 'write'),
      // notes.md edited again — it moves to the top, still one row.
      call('e1', 'edit', { path: 'notes.md', old_string: '# Notes', new_string: '# Report' }),
      result('e1', 'edit'),
    ];
    const rows = chatOutputs(messages, [], WS);
    expect(rows.map((r) => r.name)).toEqual(['notes.md', 'chart.py']);
    expect(rows[0]?.path).toBe(`${WS}/notes.md`);
    expect(rows.map((r) => r.label)).toEqual(['Text', 'Code']);
  });

  it('leaves out writes that failed or have not finished', () => {
    const messages: ChatMsg[] = [
      call('w1', 'write', { path: 'refused.py', content: 'x' }),
      result('w1', 'write', 'refused', true),
      call('w2', 'write', { path: 'pending.md', content: 'x' }),
    ];
    expect(chatOutputs(messages, [], WS)).toEqual([]);
  });

  it('adds generated media, in the order the tool listed it', () => {
    const messages: ChatMsg[] = [
      call('w1', 'write', { path: 'notes.md', content: 'x' }),
      result('w1', 'write'),
      call('g1', 'generate_image', { prompt: 'a fox' }),
      result(
        'g1',
        'generate_image',
        'Made 2 images:\n1. /Users/someone/Bobble/generated/fox-0.png\n2. /Users/someone/Bobble/generated/fox-1.png',
      ),
    ];
    const rows = chatOutputs(messages, [], WS);
    expect(rows.map((r) => r.name)).toEqual(['fox-1.png', 'fox-0.png', 'notes.md']);
    expect(rows[0]?.label).toBe('Image');
  });

  it("merges the store's artifacts only for calls in THIS transcript", () => {
    const messages: ChatMsg[] = [
      call('c1', 'custom_save', { to: 'x' }),
      result('c1', 'custom_save'),
    ];
    const artifacts: ArtifactCandidate[] = [
      { kind: 'file', path: 'saved.csv', op: 'write', toolCallId: 'c1' },
      // Another chat's write, left in the store by a switch.
      { kind: 'file', path: '/elsewhere/other.md', op: 'write', toolCallId: 'other-chat' },
      // A read is not an output.
      { kind: 'file', path: 'read.md', op: 'read', toolCallId: 'c1' },
    ];
    const rows = chatOutputs(messages, artifacts, WS);
    expect(rows.map((r) => r.path)).toEqual([`${WS}/saved.csv`]);
    expect(rows[0]?.label).toBe('Spreadsheet');
  });
});

describe('chatChanges', () => {
  it('totals every successful edit and write across the chat', () => {
    const messages: ChatMsg[] = [
      call('w1', 'write', { path: 'a.md', content: 'one\ntwo\nthree' }),
      result('w1', 'write'),
      call('e1', 'edit', { path: 'a.md', old_string: 'one\ntwo', new_string: 'one\n2' }),
      result('e1', 'edit'),
      call('e2', 'edit', { path: 'a.md', old_string: 'three', new_string: 'three\nfour' }),
      result('e2', 'edit'),
      call('e3', 'edit', { path: 'b.ts', old_string: 'a', new_string: 'b' }),
      result('e3', 'edit'),
    ];
    // a.md: the write +3; two→2 is +1 −1; three→three,four is +1 (the kept line
    // is context). b.ts: +1 −1.
    expect(chatChanges(messages, WS)).toEqual({ files: 2, added: 3 + 1 + 1 + 1, deleted: 1 + 1 });
  });

  it('counts a multi-hunk edit in full', () => {
    const messages: ChatMsg[] = [
      call('e1', 'multi_edit', {
        path: 'c.ts',
        edits: [
          { old_string: 'x', new_string: 'y' },
          { old_string: 'p', new_string: 'q\nr' },
        ],
      }),
      result('e1', 'multi_edit'),
    ];
    const changes = chatChanges(messages, WS);
    expect(changes.files).toBe(1);
    expect(changes.added).toBe(3);
    expect(changes.deleted).toBe(2);
  });

  it('counts nothing for a failed or unfinished edit, and a redirect as a file only', () => {
    const messages: ChatMsg[] = [
      call('e1', 'edit', { path: 'a.md', old_string: 'x', new_string: 'y' }),
      result('e1', 'edit', 'no match', true),
      call('e2', 'edit', { path: 'b.md', old_string: 'x', new_string: 'y' }),
      call('b1', 'bash', { command: 'echo hi > out.txt' }),
      result('b1', 'bash'),
    ];
    expect(chatChanges(messages, WS)).toEqual({ files: 1, added: 0, deleted: 0 });
  });

  it('is empty for a chat that changed nothing', () => {
    expect(chatChanges([], WS)).toEqual({ files: 0, added: 0, deleted: 0 });
  });
});

describe('the small facts', () => {
  it('abbreviates the home folder, and only that', () => {
    expect(abbreviateHome('/Users/someone/Bobble/x')).toBe('~/Bobble/x');
    expect(abbreviateHome('/Users/someone')).toBe('~');
    expect(abbreviateHome('/Users/Shared/x')).toBe('/Users/Shared/x');
    expect(abbreviateHome('/tmp/x')).toBe('/tmp/x');
  });

  it('names a folder once, with where it lives beside it', () => {
    expect(folderView({ folder: WS, sandbox: false })).toEqual({
      name: 'report-notes',
      where: '~/Bobble',
    });
    expect(folderView({ folder: WS, projectName: 'Reports', sandbox: false })).toEqual({
      name: 'Reports',
      where: '~/Bobble/report-notes',
    });
    expect(folderView({ folder: '/x/sandbox/1', sandbox: true })).toEqual({
      name: 'No project',
      where: null,
    });
    expect(folderView({ folder: null, sandbox: false })).toBeNull();
  });

  it('says the permission mode in plain words', () => {
    expect(permissionWords('reviewer')).toBe('Asks before risky commands');
    expect(permissionWords('review-all')).toBe('Asks before every action');
    expect(permissionWords('bypass')).toBe('Runs everything without asking');
  });

  it('turns amber above three quarters and red above nine tenths', () => {
    expect(contextTone(0.62)).toBe('ok');
    expect(contextTone(0.75)).toBe('ok');
    expect(contextTone(0.8)).toBe('warn');
    expect(contextTone(0.95)).toBe('danger');
  });

  it('gives a file without an extension a word, not "Folder"', () => {
    expect(outputTypeLabel('/x/Makefile')).toBe('File');
    expect(outputTypeLabel('/x/page.html')).toBe('Page');
  });
});

describe('overviewPlacement', () => {
  it('docks while the chat keeps its readable width', () => {
    const roomy = CHAT_MIN_WIDTH + OVERVIEW_WIDTH + 100;
    expect(overviewPlacement({ mainWidth: roomy, panelLayoutWidth: 0 })).toBe('dock');
  });

  it('floats when docking would squeeze the chat', () => {
    expect(
      overviewPlacement({ mainWidth: CHAT_MIN_WIDTH + OVERVIEW_WIDTH - 1, panelLayoutWidth: 0 }),
    ).toBe('overlay');
  });

  it('gives the same answer docked, floating and mid-slide', () => {
    const total = CHAT_MIN_WIDTH + OVERVIEW_WIDTH + 10;
    for (const panel of [0, 100, OVERVIEW_WIDTH]) {
      expect(overviewPlacement({ mainWidth: total - panel, panelLayoutWidth: panel })).toBe('dock');
    }
  });
});

describe('backgroundRows', () => {
  it('lists what works for this chat, and sums it up', () => {
    const rows = backgroundRows({
      replying: true,
      generation: { id: 'g', modality: 'image', prompt: 'a fox', step: 12, total: 30 },
      subagents: [
        { childId: 'c1', title: 'engineer 1', running: true, statusLabel: 'working' },
        { childId: 'c2', title: 'done one', running: false },
      ],
      queued: [{ text: 'and then?\nmore' }],
    });
    expect(rows.map((r) => [r.title, r.state, r.status ?? null])).toEqual([
      ['Reply', 'running', null],
      ['Image · a fox', 'running', '12 of 30'],
      ['engineer 1', 'running', 'Working'],
      ['and then?', 'queued', 'Queued'],
    ]);
    expect(backgroundSummary(rows)).toBe('3 running · 1 queued');
  });

  it('says when nothing is running', () => {
    const rows = backgroundRows({ replying: false, generation: null, subagents: [], queued: [] });
    expect(rows).toEqual([]);
    expect(backgroundSummary(rows)).toBe('Nothing running');
  });
});
