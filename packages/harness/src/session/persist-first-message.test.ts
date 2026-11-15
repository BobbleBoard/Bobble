import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SessionManager } from '@mariozechner/pi-coding-agent';
import { describe, expect, it } from 'vitest';
import { persistFromFirstMessage } from './persist-first-message.js';

const user = (text: string) => ({
  role: 'user' as const,
  content: [{ type: 'text' as const, text }],
  timestamp: Date.now(),
});
const assistant = (text: string) =>
  ({
    role: 'assistant',
    content: [{ type: 'text', text }],
    api: 'openai-completions',
    provider: 'local',
    model: 'm',
    usage: {
      input: 1,
      output: 1,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 2,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp: Date.now(),
  }) as never;

function fresh(): SessionManager {
  const dir = mkdtempSync(path.join(tmpdir(), 'persist-first-'));
  return SessionManager.create(dir, dir);
}

const lines = (file: string) =>
  readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { type: string });

describe('a chat is kept from the message the person sent', () => {
  it('pi alone writes nothing until the reply (what lost stopped chats)', () => {
    const sm = fresh();
    sm.appendMessage(user('resize this'));
    expect(existsSync(sm.getSessionFile() as string)).toBe(false);
  });

  it('writes the file at the first message, and nothing for a chat never sent to', () => {
    const sm = fresh();
    expect(persistFromFirstMessage(sm)).toBe(true);
    sm.appendModelChange('local', 'm');
    expect(existsSync(sm.getSessionFile() as string)).toBe(false);
    sm.appendMessage(user('resize this'));
    const file = sm.getSessionFile() as string;
    expect(lines(file).map((e) => e.type)).toEqual(['session', 'model_change', 'message']);
  });

  it('then appends each entry once: one header, every message, before and after the reply', () => {
    const sm = fresh();
    persistFromFirstMessage(sm);
    persistFromFirstMessage(sm); // pi re-imports the extension: twice is once
    sm.appendMessage(user('one'));
    sm.appendCustomEntry('bobble-note', { a: 1 });
    sm.appendMessage(assistant('two'));
    sm.appendMessage(user('three'));
    const types = lines(sm.getSessionFile() as string).map((e) => e.type);
    expect(types.filter((t) => t === 'session')).toHaveLength(1);
    expect(types).toEqual(['session', 'message', 'custom', 'message', 'message']);
  });
});
