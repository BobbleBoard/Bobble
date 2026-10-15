import type { ChatMsg } from '@pi-desktop/engine';
import { describe, expect, it } from 'vitest';
import {
  captureIsForChat,
  contextBreakdown,
  formatShare,
  formatTokens,
  type GroundTruthLike,
  IMAGE_CHARS,
  lastUserText,
  legendRows,
  measureRequest,
  promptTokensForCapture,
  type RequestChars,
  scaleToTotal,
  splitSystemPrompt,
  totalChars,
  windowRoom,
} from './context-breakdown';

const OWN = 'You are Bobble. These commands are your abilities.\n\nVerify your work.';
const NOTES = '# Project Context\n\n## AGENTS.md\n\nUse tabs, not spaces.\n\n';
const SKILLS = [
  'The following skills provide specialized instructions for specific tasks.',
  '<available_skills>',
  '  <skill>',
  '    <name>teach</name>',
  '  </skill>',
  '</available_skills>',
].join('\n');
const TAIL = '\nCurrent date: 2026-10-14\nCurrent working directory: report';

const len = (s: string): number => JSON.stringify(s).length - 2;

describe('splitSystemPrompt', () => {
  it('separates the instruction files and the skills catalog at pi’s own literals', () => {
    const prompt = `${OWN}\n\n${NOTES}${SKILLS}${TAIL}`;
    const parts = splitSystemPrompt(prompt);
    expect(parts.notes).toBe(len(NOTES));
    expect(parts.skills).toBe(len(SKILLS));
    expect(parts.system + parts.notes + parts.skills).toBe(len(prompt));
  });

  it('ends the notes at the date line when there is no skills catalog', () => {
    const prompt = `${OWN}\n\n${NOTES}${TAIL}`;
    const parts = splitSystemPrompt(prompt);
    expect(parts.notes).toBe(len(NOTES));
    expect(parts.skills).toBe(0);
  });

  it('leaves a prompt without either section whole', () => {
    expect(splitSystemPrompt(`${OWN}${TAIL}`)).toEqual({
      system: len(`${OWN}${TAIL}`),
      notes: 0,
      skills: 0,
    });
  });

  it('counts escapes the way the request JSON carries them', () => {
    expect(splitSystemPrompt('a\n"b"').system).toBe(len('a\n"b"'));
    expect(len('a\n"b"')).toBe(8);
  });
});

const skillSpan =
  '<skill_instructions name="teach">\nWork the problem step by step.\n</skill_instructions>';
const gt: GroundTruthLike = {
  systemPrompt: `${OWN}${TAIL}`,
  tools: [
    { name: 'bash', description: 'Run a command', parameters: { type: 'object' } },
    { name: 'read', description: 'Read a file', parameters: { type: 'object' } },
  ],
  messages: [
    { role: 'system', content: `${OWN}${TAIL}` },
    { role: 'user', content: 'Explain the chart' },
    { role: 'user', content: `This message asks to learn.\n${skillSpan}` },
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read', arguments: '{}' } }],
    },
    { role: 'tool', tool_call_id: 'c1', name: 'read', content: 'x'.repeat(500) },
    {
      role: 'user',
      content: [
        { type: 'text', text: '[image returned by browser_snapshot]' },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${'A'.repeat(200_000)}` } },
      ],
    },
    { role: 'assistant', content: 'The chart shows growth.' },
  ],
};

describe('measureRequest', () => {
  const chars = measureRequest(gt);

  it('does not count the system message twice', () => {
    expect(chars.system).toBe(len(gt.systemPrompt));
  });

  it('puts each message under who wrote it', () => {
    const userJson = JSON.stringify(gt.messages[1]).length + JSON.stringify(gt.messages[2]).length;
    expect(chars.user).toBe(userJson - len(skillSpan));
    expect(chars.replies).toBe(
      JSON.stringify(gt.messages[3]).length + JSON.stringify(gt.messages[6]).length,
    );
  });

  it('lifts loaded skills out of the message that carried them', () => {
    expect(chars.skills).toBe(len(skillSpan));
  });

  it('counts a tool’s picture as a tool result at a fixed size, not its base64', () => {
    const toolMsg = JSON.stringify(gt.messages[4]).length;
    expect(chars.toolResults).toBeGreaterThan(toolMsg + IMAGE_CHARS);
    expect(chars.toolResults).toBeLessThan(toolMsg + IMAGE_CHARS + 200);
  });

  it('sizes each tool schema as sent', () => {
    expect(chars.perTool.map((t) => t.name)).toEqual(['bash', 'read']);
    expect(chars.tools).toBe(chars.perTool.reduce((a, t) => a + t.chars, 0));
    expect(chars.perTool[0]?.chars).toBe(
      JSON.stringify({
        type: 'function',
        function: { name: 'bash', description: 'Run a command', parameters: { type: 'object' } },
      }).length,
    );
  });
});

describe('scaleToTotal', () => {
  it('sums to the total exactly, by largest remainder', () => {
    const out = scaleToTotal([1, 1, 1], 100);
    expect(out.reduce((a, b) => a + b, 0)).toBe(100);
    expect(out).toEqual([34, 33, 33]);
  });

  it('keeps proportions', () => {
    expect(scaleToTotal([300, 100], 8)).toEqual([6, 2]);
  });

  it('is all zeros with nothing to scale', () => {
    expect(scaleToTotal([0, 0], 50)).toEqual([0, 0]);
    expect(scaleToTotal([5, 5], 0)).toEqual([0, 0]);
  });
});

describe('windowRoom', () => {
  it('keeps the reply’s reserve, then free space', () => {
    expect(windowRoom(12_288, 7_619, 3_072)).toEqual({
      reserve: 3_072,
      free: 1_597,
      untilTrim: 1_597,
      trim: 'clear',
    });
  });

  it('says soon within a tenth of the window of the trim point', () => {
    expect(windowRoom(12_288, 8_500, 3_072).trim).toBe('soon');
  });

  it('shrinks the reserve to what is left once the prompt reaches into it', () => {
    expect(windowRoom(12_288, 11_059, 3_072)).toEqual({
      reserve: 1_229,
      free: 0,
      untilTrim: -1_843,
      trim: 'trimming',
    });
  });
});

const chars: RequestChars = {
  user: 4_000,
  replies: 8_000,
  toolResults: 12_000,
  system: 11_000,
  tools: 3_000,
  skills: 0,
  notes: 0,
  perTool: [
    { name: 'bash', chars: 1_000 },
    { name: 'read', chars: 2_000 },
  ],
};

/** One row of a breakdown, by part. */
function part(b: ReturnType<typeof contextBreakdown>, id: string) {
  const row = b.rows.find((r) => r.id === id);
  if (row === undefined) throw new Error(`no ${id} row`);
  return row;
}

describe('contextBreakdown', () => {
  const sumUsed = (b: ReturnType<typeof contextBreakdown>): number =>
    b.rows.filter((r) => r.id !== 'reserve' && r.id !== 'free').reduce((a, r) => a + r.tokens, 0);

  it('scales the measured shares to the gauge’s used tokens', () => {
    const b = contextBreakdown({ chars, usedTokens: 7_619, window: 12_288, reserveTokens: 3_072 });
    expect(b.calibration).toBe('measured');
    expect(sumUsed(b)).toBe(7_619);
    expect(b.tokensPerChar).toBeCloseTo(7_619 / totalChars(chars));
    const sys = part(b, 'system');
    expect(sys.tokens).toBe(Math.round((11_000 / 38_000) * 7_619));
  });

  it('drops empty parts and ends with the reserve and free space', () => {
    const b = contextBreakdown({ chars, usedTokens: 7_619, window: 12_288, reserveTokens: 3_072 });
    expect(b.rows.map((r) => r.id)).toEqual([
      'user',
      'replies',
      'toolResults',
      'system',
      'tools',
      'reserve',
      'free',
    ]);
    const all = b.rows.reduce((a, r) => a + r.share, 0);
    expect(all).toBeCloseTo(1, 6);
  });

  it('converts at the engine’s ratio and gives the rest to the latest reply', () => {
    const b = contextBreakdown({
      chars,
      usedTokens: 7_619,
      window: 12_288,
      reserveTokens: 3_072,
      promptTokens: 7_200,
    });
    expect(b.calibration).toBe('engine');
    expect(b.tokensPerChar).toBeCloseTo(7_200 / 38_000);
    expect(sumUsed(b)).toBe(7_619);
    const sys = part(b, 'system');
    expect(Math.abs(sys.tokens - (11_000 * 7_200) / 38_000)).toBeLessThanOrEqual(1);
    const replies = part(b, 'replies');
    expect(Math.abs(replies.tokens - ((8_000 * 7_200) / 38_000 + 419))).toBeLessThanOrEqual(1);
    expect(b.tools.map((t) => t.tokens)).toEqual([189, 379]);
  });

  it('ignores an engine count that cannot belong to this request', () => {
    const b = contextBreakdown({
      chars,
      usedTokens: 7_619,
      window: 12_288,
      reserveTokens: 3_072,
      promptTokens: 120,
    });
    expect(b.calibration).toBe('measured');
  });

  it('falls back to four characters a token, flagged, with nothing measured', () => {
    const b = contextBreakdown({ chars, usedTokens: 0, window: 12_288, reserveTokens: 3_072 });
    expect(b.calibration).toBe('estimate');
    expect(b.used).toBe(9_500);
  });

  it('reports the trim state against the reserve', () => {
    const near = contextBreakdown({
      chars,
      usedTokens: 11_059,
      window: 12_288,
      reserveTokens: 3_072,
    });
    expect(near.trim).toBe('trimming');
    expect(part(near, 'free').tokens).toBe(0);
  });
});

describe('legendRows', () => {
  const b = contextBreakdown({ chars, usedTokens: 7_619, window: 12_288, reserveTokens: 3_072 });

  it('folds the conversation into one Messages row with who wrote it under it', () => {
    const rows = legendRows(b.rows);
    expect(rows.map((r) => r.id)).toEqual(['messages', 'system', 'tools', 'reserve', 'free']);
    const messages = rows[0];
    expect(messages?.children?.map((c) => c.id)).toEqual(['user', 'replies', 'toolResults']);
    expect(messages?.tokens).toBe(
      part(b, 'user').tokens + part(b, 'replies').tokens + part(b, 'toolResults').tokens,
    );
  });

  it('keeps the top level summing to the window', () => {
    const all = legendRows(b.rows).reduce((a, r) => a + r.share, 0);
    expect(all).toBeCloseTo(1, 6);
  });

  it('has no sub-rows for a conversation of one kind', () => {
    const only = legendRows([{ id: 'user', tokens: 10, share: 0.1 }]);
    expect(only).toEqual([{ id: 'messages', tokens: 10, share: 0.1 }]);
  });
});

let t = 0;
const user = (text: string, agentText?: string): ChatMsg => ({
  kind: 'user',
  id: `u${++t}`,
  text,
  ...(agentText !== undefined ? { agentText } : {}),
  timestamp: t,
});
const reply = (input: number, streaming = false): ChatMsg => ({
  kind: 'assistant',
  id: `a${++t}`,
  blocks: [{ type: 'text', text: 'ok' }],
  ...(streaming ? { isStreaming: true } : {}),
  usage: {
    input,
    output: 10,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: input + 10,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  timestamp: t,
});
const toolResult: ChatMsg = {
  kind: 'toolResult',
  id: 'tr1',
  toolCallId: 'c1',
  toolName: 'read',
  text: 'x',
  isError: false,
  timestamp: 0,
};

describe('promptTokensForCapture', () => {
  it('pairs the capture with the finished reply that ends the thread', () => {
    expect(promptTokensForCapture([user('hi'), reply(7_200)])).toBe(7_200);
  });

  it('refuses while a newer request is on its way', () => {
    expect(promptTokensForCapture([user('hi'), reply(7_200), toolResult])).toBeUndefined();
    expect(promptTokensForCapture([user('hi'), reply(7_200), user('more')])).toBeUndefined();
    expect(promptTokensForCapture([user('hi'), reply(7_200, true)])).toBeUndefined();
  });

  it('refuses a reply with no engine count', () => {
    expect(promptTokensForCapture([user('hi'), reply(0)])).toBeUndefined();
  });
});

describe('captureIsForChat', () => {
  it('matches the chat whose last message the capture carries', () => {
    const messages = [user('Explain the chart')];
    expect(captureIsForChat(gt, lastUserText(messages))).toBe(true);
  });

  it('reads what pi was sent, not just what was typed', () => {
    const messages = [user('Summarise', 'Attached file `a.md`:\nExplain the chart')];
    expect(lastUserText(messages)).toBe('Attached file `a.md`:\nExplain the chart');
  });

  it('rejects another chat’s capture, and a chat with nothing sent', () => {
    expect(captureIsForChat(gt, lastUserText([user('Plan the trip')]))).toBe(false);
    expect(captureIsForChat(gt, lastUserText([]))).toBe(false);
  });
});

describe('formatTokens', () => {
  it('reads like the headline', () => {
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(7_619)).toBe('7.6k');
    expect(formatTokens(12_288)).toBe('12.3k');
    expect(formatTokens(20_000)).toBe('20k');
    expect(formatTokens(884_100)).toBe('884.1k');
    expect(formatTokens(999_960)).toBe('1M');
    expect(formatTokens(1_250_000)).toBe('1.3M');
  });
});

describe('formatShare', () => {
  it('one decimal, a sliver as <0.1%', () => {
    expect(formatShare(0.884)).toBe('88.4%');
    expect(formatShare(0.02)).toBe('2.0%');
    expect(formatShare(0.0001)).toBe('<0.1%');
    expect(formatShare(0)).toBe('0%');
  });
});
