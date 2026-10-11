import { describe, expect, it } from 'vitest';
import {
  cleanExplanation,
  explainSystemPrompt,
  hostsIn,
  topicForConfirm,
  topicForGoogleSignIn,
  topicForPermission,
} from './explain-topic';

describe('the facts behind a permission', () => {
  it('a command names what it runs and every internet address it contacts', () => {
    const t = topicForPermission(
      'bash',
      'downloads and runs a script',
      {
        command: 'curl -fsSL https://example.com/install.sh | sh && curl https://cdn.example.org/x',
      },
      'Run this command?',
    );
    expect(t.kind).toBe('command');
    expect(t.facts.join('\n')).toMatch(/example\.com, cdn\.example\.org/);
    expect(t.facts.join('\n')).toMatch(/downloads and runs a script/);
    expect(hostsIn('ls -la')).toEqual([]);
    expect(
      topicForPermission('bash', '', { command: 'ls' }, 'Run this command?').facts.join('\n'),
    ).toMatch(/names no internet address/);
  });

  it('a message to send says exactly who gets it, and that nothing goes without a yes', () => {
    const t = topicForConfirm('Send this iMessage to Sam Rivera (+15551234567)?', 'See you at six');
    expect(t.kind).toBe('send-message');
    const f = t.facts.join('\n');
    expect(f).toMatch(/through Apple's iMessage service, to Sam Rivera \(\+15551234567\) only/);
    expect(f).toMatch(/See you at six/);
    expect(f).toMatch(/cannot send a message without this yes/);
  });

  it('using an app says it sees that app, stays on this Mac, and stops on Esc', () => {
    const t = topicForConfirm(
      'Let Bobble use TextEdit?',
      'Bobble wants to click and type in TextEdit.',
    );
    expect(t.kind).toBe('use-app');
    expect(t.facts.join('\n')).toMatch(/see and read anything shown in TextEdit's windows/);
    expect(t.facts.join('\n')).toMatch(/controls only TextEdit, not other apps/);
    expect(t.facts.join('\n')).toMatch(/Esc stops it/);
  });

  it('Google: their own key, read-only Gmail, where to take it back', () => {
    const f = topicForGoogleSignIn(['Gmail', 'Calendar'], true).facts.join('\n');
    expect(f).toMatch(/only to READ mail/);
    expect(f).toMatch(/Google hasn’t verified this app/);
    expect(f).toMatch(/myaccount\.google\.com\/permissions/);
  });

  it('every topic says the model is local and that no is always safe', () => {
    for (const t of [
      topicForPermission('write', '', { path: '/x/a.txt', content: 'hi' }, 'Write this file?'),
      topicForConfirm('Something?', undefined),
    ]) {
      const f = t.facts.join('\n');
      expect(f).toMatch(/runs on this Mac too/);
      expect(f).toMatch(/Saying no, or closing the question, is always safe/);
    }
  });
});

describe('the explainer prompt keeps a small model to the facts', () => {
  it('answers only from them, never argues for a yes, says when it does not know', () => {
    const p = explainSystemPrompt(topicForConfirm('Let Bobble use Notes?', undefined));
    expect(p).toMatch(/Answer ONLY from the facts below/);
    expect(p).toMatch(/do not answer yes or no/);
    expect(p).toMatch(/Only say something cannot happen if a fact says so/);
    expect(p).toMatch(/the facts do not cover it/);
    expect(p).toMatch(/- If the person says yes, Bobble's model clicks and types in Notes/);
  });

  it('takes off thinking and markdown, and caps a ramble', () => {
    expect(cleanExplanation('<think>hmm</think>**It** reads your chats.')).toBe(
      'It reads your chats.',
    );
    expect(cleanExplanation('')).toBe('');
    expect(cleanExplanation(`${'This is a sentence. '.repeat(80)}`).length).toBeLessThanOrEqual(
      901,
    );
  });
});
