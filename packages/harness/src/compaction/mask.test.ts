import type { Message, ToolResultMessage } from '@mariozechner/pi-ai';
import { describe, expect, it } from 'vitest';
import { messageTokens } from './estimate';
import { call, conversation, result } from './fixtures';
import { applyMasks, howToGetBack, isMaskedResult, MASK_MARKER, maskedOutputText } from './mask';

const textOf = (m: Message | undefined) =>
  m?.role === 'toolResult' ? m.content.map((c) => (c.type === 'text' ? c.text : '')).join('') : '';

describe('masking old tool outputs', () => {
  const messages = conversation(3);

  it('keeps every call and replaces only the chosen outputs', () => {
    const next = applyMasks(messages, new Set(['c0', 'c1']));
    expect(next).toHaveLength(messages.length);
    messages.forEach((m, i) => {
      if (m.role === 'toolResult' && (m.toolCallId === 'c0' || m.toolCallId === 'c1')) return;
      expect(next[i]).toBe(m); // untouched messages keep their identity
    });
    const masked = next[3] as ToolResultMessage;
    const original = messages[3] as ToolResultMessage;
    expect(masked.toolCallId).toBe(original.toolCallId);
    expect(masked.toolName).toBe('read');
    expect(masked.isError).toBe(false);
    expect(isMaskedResult(masked)).toBe(true);
    expect(messageTokens(masked)).toBeLessThan(messageTokens(original) / 10);
  });

  it('says how to get the output back, and keeps its first line', () => {
    const text = textOf(applyMasks(messages, new Set(['c0']))[3]);
    expect(text).toContain(MASK_MARKER);
    expect(text).toContain('read src/file0.ts again');
    expect(text.split('\n')[0]).toContain('// line of src/file0.ts');
  });

  it('keeps an error first line, the failure signal a summary loses', () => {
    const err = result(
      'e',
      'bash',
      'Error: Cannot find module ./chart\n    at line 3\n    at line 9',
      {
        isError: true,
      },
    );
    const text = maskedOutputText(
      err,
      call('e', 'bash', { command: 'node app.js' }).content[0] as never,
    );
    expect(text.startsWith('Error: Cannot find module ./chart')).toBe(true);
    expect(text).toContain('run the command again');
  });

  it('drops a picture and says so', () => {
    const shot = result('p', 'read', 'board.png — a picture, below.', { picture: true });
    const [next] = applyMasks([shot], new Set(['p']));
    expect(next?.role === 'toolResult' && next.content.some((c) => c.type === 'image')).toBe(false);
    expect(textOf(next)).toContain('1 picture');
  });

  it('is idempotent: a second pass changes nothing', () => {
    const ids = new Set(['c0', 'c2']);
    const once = applyMasks(messages, ids);
    const twice = applyMasks(once, ids);
    for (const [i, m] of twice.entries()) expect(m).toBe(once[i]);
  });

  it('names the tool when it has nothing better', () => {
    expect(howToGetBack('web_fetch')).toBe('call web_fetch again if you need it');
    expect(howToGetBack('grep', { path: 'src' })).toBe('call grep on src again if you need it');
  });
});
