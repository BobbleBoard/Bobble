import type { Context, Message } from '@mariozechner/pi-ai';
import { describe, expect, it } from 'vitest';
import { messageTokens, sum } from './estimate';
import { assistant, call, conversation, readStep, result, user } from './fixtures';
import { compactContext } from './fold';
import { applyMasks, isMaskedResult } from './mask';
import { planCompaction } from './plan';
import { checkPolicy, policyFor } from './policy';
import type { CompactionPolicy, SummaryRecord } from './types';

const FIXED = 500;
const policy: CompactionPolicy = {
  window: 10_000,
  highWater: 0.8,
  lowWater: 0.5,
  keepRecentSteps: 2,
  minFreeFraction: 0.1,
  pinnedTools: ['ask_user'],
  allowSummary: false,
  summaryTokens: 800,
  userWordsTokens: 400,
  tailTokens: 0,
  tailPictures: 99,
};
const estimate = (ms: readonly Message[]) => FIXED + sum(ms.map(messageTokens));

describe('the policy', () => {
  it('derives marks under the provider trim line, with no problems, for the windows we run', () => {
    for (const window of [12_288, 32_768, 65_536]) {
      const p = policyFor(window, 6000);
      expect(checkPolicy(p)).toEqual([]);
      // The provider trims above window - reserve (a quarter, 2K–8K): we must fire first.
      const providerLine = window - Math.min(8192, Math.max(2048, Math.round(window * 0.25)));
      expect(Math.floor(window * p.highWater)).toBeLessThan(providerLine);
    }
  });

  it('names a policy whose marks leave no room to free', () => {
    expect(checkPolicy({ ...policy, highWater: 0.55, lowWater: 0.5 })).toHaveLength(1);
  });
});

describe('when it fires: hysteresis', () => {
  it('does nothing below the high-water mark', () => {
    const messages = conversation(3);
    const plan = planCompaction({ messages, fixedTokens: FIXED }, policy);
    expect(estimate(messages)).toBeLessThan(8000);
    expect(plan.stage).toBe('none');
    expect(plan.mask).toEqual([]);
  });

  it('lets the server count decide the trigger when it has one', () => {
    const messages = conversation(5);
    expect(estimate(messages)).toBeLessThan(8000);
    const plan = planCompaction({ messages, fixedTokens: FIXED, measuredTokens: 8200 }, policy);
    expect(plan.stage).toBe('mask');
  });

  it('fires at high-water, compacts to low-water, and not again until high-water', () => {
    let raw: Message[] = conversation(0);
    let masked = new Set<string>();
    let previous: Message[] | null = null;
    const fires: { at: number; after: number }[] = [];
    for (let n = 0; n < 30; n++) {
      raw = [...raw, ...readStep(n)];
      const sent = applyMasks(raw, masked);
      const before = estimate(sent);
      const plan = planCompaction(
        { messages: sent, fixedTokens: FIXED, maskedCallIds: masked },
        policy,
      );
      // It fires exactly when the prompt is at or over the high-water mark.
      expect(plan.stage !== 'none').toBe(before >= 8000);
      if (plan.stage === 'none') {
        // Between compactions the prompt only grows at the end: the last one is a prefix.
        if (previous !== null) expect(sent.slice(0, previous.length)).toEqual(previous);
        previous = sent;
        continue;
      }
      masked = new Set([...masked, ...plan.mask]);
      const after = estimate(applyMasks(raw, masked));
      expect(after).toBeLessThanOrEqual(5000);
      fires.push({ at: before, after });
      previous = applyMasks(raw, masked);
    }
    // ~1K tokens a step: it fires every few steps, not every step.
    expect(fires.length).toBeGreaterThan(2);
    expect(fires.length).toBeLessThan(30 / 2);
  });

  it('does not run a plan that frees too little to be worth the cache break', () => {
    // Over the trigger, but every old output is tiny: nothing worth masking.
    const messages: Message[] = [user('task'), ...conversation(0).slice(1)];
    messages.push(assistant([{ type: 'text', text: 'x'.repeat(36_000) }]));
    for (let i = 0; i < 6; i++)
      messages.push(call(`t${i}`, 'bash', { command: 'ls' }), result(`t${i}`, 'bash', 'ok'));
    const plan = planCompaction({ messages, fixedTokens: FIXED }, policy);
    expect(plan.stage).toBe('none');
    expect(plan.why).toMatch(/under/);
  });
});

describe('what it keeps', () => {
  const messages = conversation(10);

  it('never touches the task or the note beside it', () => {
    const plan = planCompaction({ messages, fixedTokens: FIXED }, policy);
    expect(plan.pinned).toEqual([0, 1]);
    expect(plan.stage).toBe('mask');
    const context: Context = { systemPrompt: 'SYSTEM', messages, tools: [] };
    const next = compactContext(context, plan, { maskedCallIds: new Set() });
    expect(next.systemPrompt).toBe(context.systemPrompt);
    expect(next.tools).toBe(context.tools);
    expect(next.messages[0]).toBe(messages[0]);
    expect(next.messages[1]).toBe(messages[1]);
  });

  it('keeps the last steps word for word and masks oldest first', () => {
    const plan = planCompaction({ messages, fixedTokens: FIXED }, policy);
    const next = applyMasks(messages, new Set(plan.mask));
    const results = next.filter((m) => m.role === 'toolResult');
    // The two newest results are the tail: untouched.
    for (const r of results.slice(-2)) expect(isMaskedResult(r)).toBe(false);
    // What was masked is a run from the oldest.
    expect(plan.mask[0]).toBe('c0');
    const flags = results.map(isMaskedResult);
    expect(flags.indexOf(false)).toBe(plan.mask.length);
  });

  it('never masks a pinned tool, whose result cannot be fetched again', () => {
    const withAnswer: Message[] = [
      ...messages.slice(0, 2),
      call('q', 'ask_user', { question: 'Which city?' }),
      result('q', 'ask_user', `Lisbon. ${'and some more detail '.repeat(200)}`),
      ...messages.slice(2),
    ];
    const plan = planCompaction({ messages: withAnswer, fixedTokens: FIXED }, policy);
    expect(plan.stage).toBe('mask');
    expect(plan.mask).not.toContain('q');
  });
});

describe('stage 2: the fold', () => {
  // The bulk is the model's own words, which masking cannot touch.
  const messages: Message[] = [user('Build the page.'), user('Working folder: workspace')];
  for (let i = 0; i < 12; i++) {
    messages.push(
      assistant([
        { type: 'text', text: `Step ${i}: ${'reasoning about the layout '.repeat(120)}` },
        { type: 'toolCall', id: `s${i}`, name: 'bash', arguments: { command: `echo ${i}` } },
      ]),
      result(`s${i}`, 'bash', `${i}`),
    );
  }
  const foldPolicy = { ...policy, allowSummary: true };

  it('folds what lies between the head and the tail when masking cannot reach the mark', () => {
    const plan = planCompaction({ messages, fixedTokens: FIXED }, foldPolicy);
    expect(plan.stage).toBe('summarise');
    expect(plan.fold?.start).toBe(2);
    expect(plan.fold?.end).toBe(plan.tailStart);
    expect(plan.after).toBeLessThanOrEqual(plan.target);
  });

  it('leaves the head byte-identical and puts one checkpoint after it', () => {
    const plan = planCompaction({ messages, fixedTokens: FIXED }, foldPolicy);
    const record: SummaryRecord = {
      version: 1,
      checkpoint: 1,
      sections: {
        goal: ['Build the page'],
        constraints: [],
        done: [],
        decisions: [],
        files: [],
        errors: [],
        open: [],
        next: ['Write it'],
      },
      userWords: [],
      files: [],
    };
    const context: Context = { systemPrompt: 'SYSTEM', messages };
    const next = compactContext(context, plan, { maskedCallIds: new Set(), record });
    expect(next.systemPrompt).toBe('SYSTEM');
    expect(next.messages[0]).toBe(messages[0]);
    expect(next.messages[1]).toBe(messages[1]);
    expect(JSON.stringify(next.messages[2])).toContain('[Checkpoint 1');
    expect(next.messages.slice(3)).toEqual(messages.slice(plan.tailStart));
    // A second plan finds the checkpoint and keeps it out of the head.
    const again = planCompaction({ messages: next.messages, fixedTokens: FIXED }, foldPolicy);
    expect(again.pinned).toEqual([0, 1]);
    expect(again.checkpointIndex).toBe(2);
  });
});
