import { describe, expect, it } from 'vitest';
import {
  EFFORT_LEVELS,
  effortKnobs,
  isEffortLevel,
  parseNativeEffort,
  withNativeEffort,
} from './effort.js';

describe('effortKnobs', () => {
  it('has knobs for every level', () => {
    for (const level of EFFORT_LEVELS) {
      expect(effortKnobs(level).level).toBe(level);
    }
  });

  it('monotonically increases reliability knobs with effort', () => {
    const order = EFFORT_LEVELS.map(effortKnobs);
    for (let i = 1; i < order.length; i++) {
      const prev = order[i - 1];
      const cur = order[i];
      expect(cur).toBeDefined();
      expect(prev).toBeDefined();
      if (prev === undefined || cur === undefined) continue;
      expect(cur.repairAttempts).toBeGreaterThanOrEqual(prev.repairAttempts);
      expect(cur.abortThreshold).toBeGreaterThanOrEqual(prev.abortThreshold);
      expect(cur.reviewPasses).toBeGreaterThanOrEqual(prev.reviewPasses);
      expect(cur.wanderSteerAfter).toBeGreaterThanOrEqual(prev.wanderSteerAfter);
      expect(cur.wanderAbortAfter).toBeGreaterThanOrEqual(prev.wanderAbortAfter);
      expect(cur.verifyFixAttempts).toBeGreaterThanOrEqual(prev.verifyFixAttempts);
      expect(cur.imageRefinePasses).toBeGreaterThanOrEqual(prev.imageRefinePasses);
    }
  });

  it('forces NO review or adversarial pass at ANY effort', () => {
    // The user: "we don't by default want any reviews/adversarial or anything,
    // especially if the user is just saying hi or asking for some file
    // operation." A critique after every turn is a whole extra model call on the
    // one slot, and at the default effort it fired on literally every message.
    // Help is asked for now, not imposed — reviewTurn still honours an explicit
    // request, it is just never forced.
    for (const level of ['low', 'medium', 'high', 'max'] as const) {
      expect(effortKnobs(level).reviewPasses).toBe(0);
      expect(effortKnobs(level).adversarialChecks).toBe(false);
    }
  });

  it('enables the REAL verify only at high and max (with a bounded fix budget)', () => {
    expect(effortKnobs('low').realVerify).toBe(false);
    expect(effortKnobs('medium').realVerify).toBe(false);
    expect(effortKnobs('high').realVerify).toBe(true);
    expect(effortKnobs('max').realVerify).toBe(true);
    // Verify is disabled below high, and its fix budget only opens at high+.
    expect(effortKnobs('low').verifyFixAttempts).toBe(0);
    expect(effortKnobs('medium').verifyFixAttempts).toBe(0);
    expect(effortKnobs('high').verifyFixAttempts).toBeGreaterThan(0);
    expect(effortKnobs('max').verifyFixAttempts).toBeGreaterThanOrEqual(
      effortKnobs('high').verifyFixAttempts,
    );
  });

  it('has NO per-turn tool-call cap at any effort', () => {
    // The user: "remove the tool call cap." A cap can only ever fire on a long job —
    // a stuck one trips the repeat guard or its wall clock long before the count.
    for (const level of EFFORT_LEVELS) {
      expect(effortKnobs(level)).not.toHaveProperty('maxTurnSteps');
    }
  });

  it('scales the unproductive-wandering thresholds with effort, abort always above steer', () => {
    for (const level of EFFORT_LEVELS) {
      const k = effortKnobs(level);
      // The abort threshold must sit strictly above the steer nudge so the model
      // always gets ONE "act now" nudge before the turn is aborted.
      expect(k.wanderAbortAfter).toBeGreaterThan(k.wanderSteerAfter);
    }
    expect(effortKnobs('max').wanderSteerAfter).toBeGreaterThan(
      effortKnobs('low').wanderSteerAfter,
    );
  });

  it('isEffortLevel guards unknown strings', () => {
    expect(isEffortLevel('high')).toBe(true);
    expect(isEffortLevel('turbo')).toBe(false);
  });
});

describe('the model’s own effort, set by the slider', () => {
  const qwen = {
    param: 'reasoning_effort',
    levels: { low: 'low', medium: 'medium', high: 'medium', max: 'xhigh' },
  } as const;
  it('reads the app’s command, and nothing malformed', () => {
    expect(parseNativeEffort(JSON.stringify(qwen))).toEqual(qwen);
    expect(parseNativeEffort('off')).toBe('off');
    expect(parseNativeEffort('{"param":"x","levels":{"low":"a"}}')).toBeNull();
    expect(parseNativeEffort('nope')).toBeNull();
  });
  it('puts the level’s value in the template kwargs, beside what is there', () => {
    const out = withNativeEffort(
      { messages: [], chat_template_kwargs: { enable_thinking: true } },
      qwen,
      'max',
    );
    expect(out.chat_template_kwargs).toEqual({ enable_thinking: true, reasoning_effort: 'xhigh' });
    expect(withNativeEffort({ messages: [] }, qwen, 'high').chat_template_kwargs).toEqual({
      reasoning_effort: 'medium',
    });
  });
  it('leaves a request that named its own effort, and does nothing without a model setting', () => {
    const own = { chat_template_kwargs: { reasoning_effort: 'low' } };
    expect(withNativeEffort(own, qwen, 'max')).toBe(own);
    const body = { messages: [] };
    expect(withNativeEffort(body, null, 'max')).toBe(body);
  });
});
