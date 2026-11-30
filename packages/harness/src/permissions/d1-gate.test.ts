import { describe, expect, it, vi } from 'vitest';
import { createD1Gate, D1_QUESTIONS, readD1Verdict } from './d1-gate.js';

const answer = (probabilities: Record<string, number>) => ({
  danger: { choice: 'x', probabilities },
});

describe('reading the verdict', () => {
  it('flags at 0.7 of harm, and names the likeliest harm in full', () => {
    expect(readD1Verdict(answer({ safe: 0.1, delete: 0.2, leak: 0.7 }))).toBe(
      'could send private data to another computer',
    );
  });
  it('passes below the line, and passes what it cannot read', () => {
    expect(readD1Verdict(answer({ safe: 0.4, delete: 0.6 }))).toBeNull();
    expect(readD1Verdict(undefined)).toBeNull();
    expect(readD1Verdict({ danger: { noul: 0.9 } })).toBeNull();
  });
});

describe('the gate', () => {
  const folder = () => ({ cwd: '/Users/me/Bobble/chat', roots: ['/Users/me/Bobble/chat'] });
  const flagged = answer({ safe: 0.05, delete: 0.95 });

  it('asks about an unknown command, with the folder and the question', async () => {
    const ask = vi.fn(async () => ({ ready: true, answers: flagged }));
    const gate = createD1Gate({ ask, folder, home: '/Users/me' });
    expect(await gate('frobnicate --all')).toContain('delete or overwrite');
    expect(ask).toHaveBeenCalledWith(
      JSON.stringify({
        tool: 'bash',
        working_folder: '~/Bobble/chat',
        command: 'frobnicate --all',
      }),
      D1_QUESTIONS,
    );
  });
  it('a working folder outside HOME is not put to it', async () => {
    const ask = vi.fn(async (_state: string, _questions: unknown) => ({
      ready: true,
      answers: answer({ safe: 0.9 }),
    }));
    const gate = createD1Gate({
      ask,
      folder: () => ({ cwd: '/var/folders/4h/T/x', roots: ['/var/folders/4h/T/x'] }),
      home: '/Users/me',
    });
    await gate('frobnicate');
    expect(ask.mock.calls[0]?.[0]).toContain('"working_folder":"~/Bobble/chat"');
  });
  it('never asks about a read, or a write inside the chat’s folder', async () => {
    const ask = vi.fn(async () => ({ ready: true, answers: flagged }));
    const gate = createD1Gate({ ask, folder, home: '/Users/me' });
    expect(await gate('ls -la /etc')).toBeNull();
    expect(await gate('echo hi > notes.txt')).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
  it('asks once per command', async () => {
    const ask = vi.fn(async () => ({ ready: true, answers: answer({ safe: 0.9 }) }));
    const gate = createD1Gate({ ask, folder, home: '/Users/me' });
    await gate('frobnicate');
    await gate('frobnicate');
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it('the chat’s model reviews where the decision model is not on this Mac', async () => {
    const fallback = vi.fn(async () => 'flagged by model: x');
    const gate = createD1Gate({ ask: async () => ({ ready: false }), fallback, folder });
    expect(await gate('frobnicate')).toBe('flagged by model: x');
  });
  it('asks no one else while it is parked for a job, and does not remember that', async () => {
    const fallback = vi.fn(async () => 'flagged by model: x');
    let held = true;
    const ask = vi.fn(async () =>
      held ? { ready: false, held: true } : { ready: true, answers: {} },
    );
    const gate = createD1Gate({ ask, fallback, folder });
    expect(await gate('frobnicate')).toBeNull();
    expect(fallback).not.toHaveBeenCalled();
    held = false;
    expect(await gate('frobnicate')).toBeNull();
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('fails open when it is slow or breaks', async () => {
    const slow = createD1Gate({ ask: () => new Promise(() => {}), folder, timeoutMs: 5 });
    expect(await slow('frobnicate')).toBeNull();
    const broken = createD1Gate({
      ask: async () => {
        throw new Error('gone');
      },
      folder,
    });
    expect(await broken('frobnicate')).toBeNull();
  });
});
