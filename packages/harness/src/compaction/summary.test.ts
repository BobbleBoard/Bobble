import { describe, expect, it } from 'vitest';
import { textTokens } from './estimate';
import { conversation, GOOD_SUMMARY } from './fixtures';
import { INSTRUCTION_TOKENS } from './policy';
import { SUMMARY_SECTIONS } from './sections';
import { parseSummary, summariserRequest, summariserRetry } from './summary';
import type { SummaryRecord } from './types';

describe('the summariser request is a cache hit', () => {
  const messages = conversation(4);

  it('is the conversation as it was, by reference, plus one instruction', () => {
    const req = summariserRequest(messages, { previous: null, maxTokens: 1000 });
    expect(req.messages).toHaveLength(messages.length + 1);
    for (const [i, m] of messages.entries()) expect(req.messages[i]).toBe(m);
    const last = req.messages[req.messages.length - 1];
    expect(last?.role).toBe('user');
    for (const s of SUMMARY_SECTIONS) expect(req.instruction).toContain(`## ${s.heading}`);
    expect(req.instruction).toContain('do not call a tool');
  });

  it('asks only for what is new when a checkpoint is already in the prompt', () => {
    const previous = { checkpoint: 2 } as SummaryRecord;
    const req = summariserRequest(messages, { previous, maxTokens: 1000 });
    expect(req.instruction).toContain('Checkpoint 2 above');
    expect(req.instruction).toContain('ONLY what is new');
  });

  it('costs no more than the policy budgets for it', () => {
    const previous = { checkpoint: 9 } as SummaryRecord;
    const req = summariserRequest(messages, { previous, maxTokens: 2048, focus: 'the files made' });
    expect(textTokens(req.instruction)).toBeLessThanOrEqual(INSTRUCTION_TOKENS);
  });

  it('retries on the same prefix, with the bad answer and the complaint appended', () => {
    const req = summariserRequest(messages, { previous: null, maxTokens: 1000 });
    const retry = summariserRetry(req, '## Goal\n- x', { missing: ['decisions'], why: '' });
    for (const [i, m] of req.messages.entries()) expect(retry.messages[i]).toBe(m);
    expect(retry.messages).toHaveLength(req.messages.length + 2);
    expect(JSON.stringify(retry.messages.at(-1))).toContain('## Decisions');
  });
});

describe('the summary parser', () => {
  it('accepts a well-formed summary and reads its sections', () => {
    const parsed = parseSummary(GOOD_SUMMARY);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.sections.constraints).toEqual(['Dark theme', 'No frameworks']);
    expect(parsed.sections.errors).toEqual([]); // "(none)" is an answer, and empty
    expect(parsed.sections.open).toHaveLength(2);
    expect(parsed.warnings).toEqual([]);
  });

  it('rejects a summary missing a required section, and names it', () => {
    const parsed = parseSummary(GOOD_SUMMARY.replace(/## Decisions\n[^\n]*\n/, ''));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.missing).toEqual(['decisions']);
    expect(parsed.why).toContain('Decisions');
  });

  it('rejects a section that is present but left empty', () => {
    const parsed = parseSummary(
      GOOD_SUMMARY.replace('- Add the forecast panel\n- Wire the data\n', ''),
    );
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.missing).toEqual(['open']);
  });

  it('drops thinking and preamble, and reads the headings small models write', () => {
    const messy = `<think>Let me summarise.</think>Sure! Here is the checkpoint.

**Goal:**
- Build it
### Constraints & Preferences
- None
## Done
- [x] Skeleton
## Key Decisions
- (none)
## Files
- (none)
## Errors
- (none)
## Pending Tasks
1. Forecast panel
## Next Steps
1. Write the panel`;
    const parsed = parseSummary(messy);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.sections.done).toEqual(['Skeleton']);
    expect(parsed.sections.open).toEqual(['Forecast panel']);
    expect(parsed.warnings).toContain('words outside the sections were dropped');
  });
});
