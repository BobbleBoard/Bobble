import type { ChatMsg } from '@bobble/engine';
import { describe, expect, it } from 'vitest';
import { isResumePrompt, RESUME_PROMPT, stoppedReason, unfinishedTurn } from './session-stopped';

const user = (text: string): ChatMsg => ({ kind: 'user', id: `u-${text}`, text, timestamp: 1 });
const reply = (over: Partial<Extract<ChatMsg, { kind: 'assistant' }>> = {}): ChatMsg => ({
  kind: 'assistant',
  id: 'a1',
  blocks: [{ type: 'text', text: 'hi' }],
  timestamp: 2,
  ...over,
});
const result = (): ChatMsg =>
  ({
    kind: 'toolResult',
    id: 'r1',
    toolCallId: 'c1',
    toolName: 'bash',
    content: [],
    isError: false,
    timestamp: 3,
  }) as unknown as ChatMsg;

describe('unfinishedTurn', () => {
  it('is null for a reply that finished', () => {
    expect(unfinishedTurn([user('a'), reply({ stopReason: 'stop' })])).toBeNull();
  });

  it('is null while the reply is still streaming', () => {
    expect(unfinishedTurn([user('a'), reply({ isStreaming: true })])).toBeNull();
  });

  it('names a failed reply, with its error', () => {
    expect(
      unfinishedTurn([user('a'), reply({ stopReason: 'error', errorMessage: 'fetch failed' })]),
    ).toEqual({ kind: 'error', error: 'fetch failed' });
  });

  it('names a stopped reply', () => {
    expect(unfinishedTurn([user('a'), reply({ stopReason: 'aborted' })])).toEqual({
      kind: 'aborted',
    });
  });

  it('calls a message with no reply, or a tool result nobody read, cut', () => {
    expect(unfinishedTurn([user('a')])).toEqual({ kind: 'cut' });
    expect(unfinishedTurn([user('a'), reply({ stopReason: 'toolUse' }), result()])).toEqual({
      kind: 'cut',
    });
    expect(unfinishedTurn([user('a'), reply({ stopReason: 'toolUse' })])).toEqual({ kind: 'cut' });
  });

  it('looks past notes to the turn', () => {
    const note = { kind: 'notice', id: 'n', text: 'x', timestamp: 4 } as unknown as ChatMsg;
    expect(unfinishedTurn([user('a'), reply({ stopReason: 'error' }), note])).toEqual({
      kind: 'error',
    });
  });

  it('is null for an empty chat', () => {
    expect(unfinishedTurn([])).toBeNull();
  });
});

describe('the resume message', () => {
  it('is recognised, and nothing else is', () => {
    expect(isResumePrompt(RESUME_PROMPT)).toBe(true);
    expect(isResumePrompt(` ${RESUME_PROMPT}\n`)).toBe(true);
    expect(isResumePrompt('Continue')).toBe(false);
  });
});

describe('stoppedReason', () => {
  it('says what happened in words, never the raw error', () => {
    expect(stoppedReason({ kind: 'error', error: 'TypeError: fetch failed' }, 'interrupted')).toBe(
      'The connection to the model dropped.',
    );
    expect(stoppedReason({ kind: 'cut' }, 'interrupted')).toBe(
      'Bobble closed before this was finished.',
    );
    expect(stoppedReason(null, 'user')).toMatch(/^You paused this reply/);
  });
});
