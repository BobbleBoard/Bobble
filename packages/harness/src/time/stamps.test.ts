import { describe, expect, it } from 'vitest';
import { sentPrompt } from '../prompt/compact-prompt.js';
import {
  clockWords,
  createTimeStamps,
  elapsedWords,
  TIME_PROMPT_LINE,
  timeStampsEnabled,
  wireTimeStamps,
} from './stamps.js';

const T0 = new Date(2026, 10, 26, 14, 0, 0).getTime();

describe('createTimeStamps', () => {
  it('stamps nothing before the request has run 30 s', () => {
    const s = createTimeStamps();
    s.start(T0);
    expect(s.stamp(T0 + 1_000)).toBeNull();
    expect(s.stamp(T0 + 29_999)).toBeNull();
  });

  it('stamps the first result at or past 30 s, then not again for 30 s', () => {
    const s = createTimeStamps();
    s.start(T0);
    expect(s.stamp(T0 + 41_000)).toBe('14:00:41 · 41s since the request');
    expect(s.stamp(T0 + 50_000)).toBeNull();
    expect(s.stamp(T0 + 70_999)).toBeNull();
    expect(s.stamp(T0 + 71_000)).toBe('14:01:11 · 1m 11s since the request');
  });

  it('gives ten quick calls in ten seconds no stamp each', () => {
    const s = createTimeStamps();
    s.start(T0);
    const lines = Array.from({ length: 10 }, (_, i) => s.stamp(T0 + 35_000 + i * 1_000));
    expect(lines.filter((l) => l !== null)).toHaveLength(1);
  });

  it('stamps nothing until a request starts the clock', () => {
    const s = createTimeStamps();
    expect(s.started).toBe(false);
    expect(s.stamp(T0 + 60_000)).toBeNull();
  });

  it('restarts the count on a new request', () => {
    const s = createTimeStamps();
    s.start(T0);
    s.stamp(T0 + 40_000);
    s.start(T0 + 600_000);
    expect(s.stamp(T0 + 610_000)).toBeNull();
    expect(s.stamp(T0 + 631_000)).toBe('14:10:31 · 31s since the request');
  });
});

describe('words', () => {
  it('says elapsed time briefly', () => {
    expect(elapsedWords(45_000)).toBe('45s');
    expect(elapsedWords(220_000)).toBe('3m 40s');
    expect(elapsedWords(3_725_000)).toBe('1h 02m');
  });
  it('says the local clock in 24 hours', () => {
    expect(clockWords(new Date(2026, 0, 1, 9, 5, 7).getTime())).toBe('09:05:07');
  });
});

/** The handlers a real pi would hold, by event, for driving the wiring. */
function fakePi() {
  const handlers = new Map<string, ((event: unknown) => unknown)[]>();
  const pi = {
    on(name: string, fn: (event: unknown) => unknown) {
      handlers.set(name, [...(handlers.get(name) ?? []), fn]);
    },
  };
  const emit = (name: string, event: unknown) =>
    (handlers.get(name) ?? []).map((fn) => fn(event)).at(-1);
  return { pi: pi as unknown as Parameters<typeof wireTimeStamps>[0], emit };
}

describe('wireTimeStamps', () => {
  const result = (text: string) => ({
    type: 'tool_result',
    toolName: 'read',
    content: [{ type: 'text', text }],
  });

  it("appends a harness-tagged stamp to the first result past 30 s of the person's request", () => {
    let now = T0;
    const { pi, emit } = fakePi();
    wireTimeStamps(pi, { now: () => now });
    emit('input', { type: 'input', text: 'do your best in 5 minutes', source: 'rpc' });
    now = T0 + 5_000;
    expect(emit('tool_result', result('a'))).toBeUndefined();
    now = T0 + 32_000;
    const out = emit('tool_result', result('b')) as { content: { text: string }[] };
    expect(out.content[0]?.text).toBe('b');
    expect(out.content[1]?.text).toBe(
      '\n\n<harness>\n14:00:32 · 32s since the request\n</harness>',
    );
  });

  it("does not restart the clock on the harness's own continuation", () => {
    let now = T0;
    const { pi, emit } = fakePi();
    wireTimeStamps(pi, { now: () => now });
    emit('input', { type: 'input', text: 'go', source: 'rpc' });
    now = T0 + 20_000;
    emit('input', { type: 'input', text: 'continue', source: 'extension' });
    now = T0 + 31_000;
    const out = emit('tool_result', result('x')) as { content: { text: string }[] };
    expect(out.content[1]?.text).toContain('31s since the request');
  });

  it('starts the clock on the first run when no input event came', () => {
    let now = T0;
    const { pi, emit } = fakePi();
    wireTimeStamps(pi, { now: () => now });
    emit('before_agent_start', { type: 'before_agent_start' });
    now = T0 + 30_000;
    expect(emit('tool_result', result('x'))).toBeDefined();
  });
});

describe('the prompt line', () => {
  it('rides after the harness-tag line by default, and goes with BOBBLE_TIMESTAMPS=0', () => {
    expect(sentPrompt('Base prompt.', {})).toContain(TIME_PROMPT_LINE);
    expect(sentPrompt('Base prompt.', {}).endsWith(TIME_PROMPT_LINE)).toBe(true);
    expect(sentPrompt('Base prompt.', { BOBBLE_TIMESTAMPS: '0' })).not.toContain(TIME_PROMPT_LINE);
    expect(timeStampsEnabled({ BOBBLE_TIMESTAMPS: 'off' })).toBe(false);
    expect(timeStampsEnabled({})).toBe(true);
  });
  it('is short', () => {
    expect(TIME_PROMPT_LINE.length).toBeLessThan(200);
  });
});
