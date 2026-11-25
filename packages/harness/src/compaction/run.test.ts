import type { Context, Message } from '@mariozechner/pi-ai';
import { describe, expect, it } from 'vitest';
import { assistant, GOOD_SUMMARY, result, user } from './fixtures';
import { isCheckpointMessage } from './render';
import { runCompaction } from './run';
import type { SummariserRequest } from './summary';
import { type CompactionPolicy, newCompactionState } from './types';

const policy: CompactionPolicy = {
  window: 12_000,
  highWater: 0.7,
  lowWater: 0.4,
  keepRecentSteps: 2,
  minFreeFraction: 0.1,
  pinnedTools: [],
  allowSummary: true,
  summaryTokens: 800,
  userWordsTokens: 400,
  tailTokens: 0,
  tailPictures: 99,
};

/** A conversation whose bulk is the model's own words, so only a fold can shrink it. */
function wordy(): Context {
  const messages: Message[] = [user('Build the weather page.'), user('Working folder: workspace')];
  for (let i = 0; i < 12; i++) {
    messages.push(
      assistant([
        { type: 'text', text: `Step ${i}: ${'thinking about the layout '.repeat(100)}` },
        {
          type: 'toolCall',
          id: `s${i}`,
          name: 'write',
          arguments: { path: `part${i}.html`, content: '<div></div>' },
        },
      ]),
      result(`s${i}`, 'write', 'Wrote 11 bytes'),
    );
    if (i === 5) messages.push(user('Use Celsius everywhere.'));
  }
  return { systemPrompt: 'SYSTEM', messages, tools: [] };
}

describe('one compaction, end to end', () => {
  it('folds with one cache-hit summariser call and leaves the head alone', async () => {
    const context = wordy();
    const seen: SummariserRequest[] = [];
    const out = await runCompaction(context, newCompactionState(), policy, {
      fixedTokens: 500,
      complete: async (req) => {
        seen.push(req);
        return GOOD_SUMMARY;
      },
    });
    expect(out.applied).toBe('summarise');
    expect(seen).toHaveLength(1);
    for (const [i, m] of context.messages.entries()) expect(seen[0]?.messages[i]).toBe(m);
    expect(out.context.systemPrompt).toBe('SYSTEM');
    expect(out.context.messages[0]).toBe(context.messages[0]);
    expect(out.context.messages[1]).toBe(context.messages[1]);
    expect(isCheckpointMessage(out.context.messages[2])).toBe(true);
    // The user's later words survive verbatim, and the written files are on the trail.
    const checkpoint = JSON.stringify(out.context.messages[2]);
    expect(checkpoint).toContain('> Use Celsius everywhere.');
    expect(checkpoint).toContain('part0.html (wrote)');
    expect(out.state.checkpoint?.checkpoint).toBe(1);
  });

  it('falls back to masking when the summary is rejected twice', async () => {
    let calls = 0;
    const out = await runCompaction(wordy(), newCompactionState(), policy, {
      fixedTokens: 500,
      complete: async () => {
        calls += 1;
        return '## Goal\n- build it';
      },
    });
    expect(calls).toBe(2);
    expect(out.applied).toBe('mask-fallback');
    expect(out.state.checkpoint).toBeNull();
    expect(out.log.join('\n')).toContain('summary rejected');
  });

  it('falls back to masking when the model call fails', async () => {
    const out = await runCompaction(wordy(), newCompactionState(), policy, {
      fixedTokens: 500,
      complete: async () => {
        throw new Error('server busy');
      },
    });
    expect(out.applied).toBe('mask-fallback');
    expect(out.log.join('\n')).toContain('server busy');
  });
});
