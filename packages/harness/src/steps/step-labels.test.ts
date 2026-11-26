import { describe, expect, it } from 'vitest';
import {
  applyAssignment,
  createStepNamer,
  HARNESS_STEPS_ENTRY,
  inflectStep,
  parseStepAnswer,
  planStep,
  replaySteps,
  stepAsk,
  tidyName,
} from './step-labels.js';

describe('inflectStep: a plan item in both tenses', () => {
  it.each([
    ['Solve problem 8', 'Solving problem 8', 'Solved problem 8'],
    ['Write the tests', 'Writing the tests', 'Wrote the tests'],
    ['Run the suite', 'Running the suite', 'Ran the suite'],
    ['Plan the layout', 'Planning the layout', 'Planned the layout'],
    ['Fix the title overlap.', 'Fixing the title overlap', 'Fixed the title overlap'],
    ['Apply the patch', 'Applying the patch', 'Applied the patch'],
    ['Edit schedule.ts', 'Editing schedule.ts', 'Edited schedule.ts'],
    ['Open the brief', 'Opening the brief', 'Opened the brief'],
    ['Make the chart', 'Making the chart', 'Made the chart'],
    ['Verify the totals', 'Verifying the totals', 'Verified the totals'],
    ['Play the clip', 'Playing the clip', 'Played the clip'],
    ['Read the brief', 'Reading the brief', 'Read the brief'],
    ['Writing the tests', 'Writing the tests', 'Wrote the tests'],
    ['Cleaning up the folder', 'Cleaning up the folder', 'Cleaned up the folder'],
    ['Juggling flags', 'Juggling flags', 'Finished juggling flags'],
    ['Problem 8', 'Working on problem 8', 'Finished problem 8'],
    ['README cleanup', 'Working on README cleanup', 'Finished README cleanup'],
  ])('%s', (item, doing, done) => {
    expect(inflectStep(item)).toEqual({ doing, done });
  });
});

describe('tidyName', () => {
  it('drops markup and quotes and cuts at a word', () => {
    expect(tidyName('  "**Solving** problem 8"  ')).toBe('Solving problem 8');
    const long = tidyName(
      'Rendering frames one through four of the launch film and comparing them with the reference',
    );
    expect(long.length).toBeLessThanOrEqual(61);
    expect(long.endsWith('…')).toBe(true);
    expect(long).not.toMatch(/\s…$/);
  });
});

describe('parseStepAnswer', () => {
  it('reads a new step', () => {
    expect(
      parseStepAnswer('{"same": false, "doing": "solving problem 8", "done": "solved problem 8"}'),
    ).toEqual({ same: false, doing: 'Solving problem 8', done: 'Solved problem 8' });
  });
  it('reads the same step, whatever the names say', () => {
    expect(parseStepAnswer('{"same": true, "doing": "x", "done": "y"}')).toEqual({
      same: true,
      doing: '',
      done: '',
    });
  });
  it('makes the past tense itself when the model hands the same words back', () => {
    expect(
      parseStepAnswer(
        '{"same": false, "doing": "Writing Fibonacci script", "done": "Writing Fibonacci script"}',
      ),
    ).toEqual({ same: false, doing: 'Writing Fibonacci script', done: 'Wrote Fibonacci script' });
    expect(parseStepAnswer('{"same": false, "doing": "Creating notes.docx", "done": ""}')).toEqual({
      same: false,
      doing: 'Creating notes.docx',
      done: 'Created notes.docx',
    });
  });
  it('tolerates prose around the object', () => {
    expect(parseStepAnswer('Sure: {"same":false,"doing":"Checking totals","done":""} ok')).toEqual({
      same: false,
      doing: 'Checking totals',
      done: 'Checked totals',
    });
  });
  it('refuses names that only name the tool, or the example handed back', () => {
    expect(
      parseStepAnswer('{"same":false,"doing":"Running a command","done":"Ran a command"}'),
    ).toBe(undefined);
    expect(parseStepAnswer('{"same":false,"doing":"e.g. Solving problem 8","done":"x"}')).toBe(
      undefined,
    );
    expect(parseStepAnswer('not json')).toBe(undefined);
    expect(parseStepAnswer('{"same": false, "doing": "", "done": ""}')).toBe(undefined);
  });
});

describe('stepAsk', () => {
  it('is tagged as the harness and names the current step', () => {
    const ask = stepAsk({ doing: 'Solving problem 8' });
    expect(ask.startsWith('<harness>')).toBe(true);
    expect(ask).toContain('"Solving problem 8"');
    expect(stepAsk(null)).toContain('first step');
  });
});

describe('applyAssignment / replaySteps', () => {
  it('joins the same step and begins a new one, never moving a placed call', () => {
    let g = applyAssignment([], {
      calls: ['c1', 'c2'],
      same: false,
      doing: 'Reading the brief',
      done: 'Read the brief',
    });
    g = applyAssignment(g, { calls: ['c3'], same: true });
    g = applyAssignment(g, {
      calls: ['c3', 'c4'],
      same: false,
      doing: 'Drafting',
      done: 'Drafted',
      source: 'plan',
    });
    expect(g).toEqual([
      {
        id: 'c1',
        doing: 'Reading the brief',
        done: 'Read the brief',
        calls: ['c1', 'c2', 'c3'],
        source: 'model',
      },
      { id: 'c4', doing: 'Drafting', done: 'Drafted', calls: ['c4'], source: 'plan' },
    ]);
  });
  it('a "same" with nothing before it still starts a step', () => {
    expect(applyAssignment([], { calls: ['c1'], same: true })).toEqual([
      { id: 'c1', doing: 'Working', done: 'Working', calls: ['c1'], source: 'model' },
    ]);
  });
  it('replays only its own entries, in order', () => {
    const entries = [
      { type: 'custom', customType: 'other', data: { calls: ['x'] } },
      {
        type: 'custom',
        customType: HARNESS_STEPS_ENTRY,
        data: { calls: ['c1'], same: false, doing: 'A', done: 'A!' },
      },
      { type: 'custom', customType: HARNESS_STEPS_ENTRY, data: { calls: ['c2'], same: true } },
      {
        type: 'custom',
        customType: HARNESS_STEPS_ENTRY,
        data: { calls: [7, 'c3'], same: false, doing: 'B', done: 'B!', source: 'plan' },
      },
    ];
    expect(replaySteps(entries)).toEqual([
      { id: 'c1', doing: 'A', done: 'A!', calls: ['c1', 'c2'], source: 'model' },
      { id: 'c3', doing: 'B', done: 'B!', calls: ['c3'], source: 'plan' },
    ]);
  });
});

describe('planStep', () => {
  it('names the in-progress item, or nothing', () => {
    expect(
      planStep([
        { text: 'Read the brief', status: 'done' },
        { text: 'Solve problem 8', status: 'in_progress' },
      ]),
    ).toEqual({ doing: 'Solving problem 8', done: 'Solved problem 8' });
    expect(planStep([{ text: 'Read the brief', status: 'pending' }])).toBe(null);
    expect(planStep(null)).toBe(null);
  });
});

describe('createStepNamer', () => {
  it('sends the shared prefix plus one tagged ask, grammar-constrained, thinking off', async () => {
    const seen: unknown[] = [];
    const namer = createStepNamer(async (req) => {
      seen.push(req);
      return '{"same": false, "doing": "Checking the totals", "done": "Checked the totals"}';
    });
    const prefix = [
      { role: 'system' as const, content: 'sys' },
      { role: 'user' as const, content: 'sum the column' },
    ];
    const answer = await namer({ priorMessages: prefix, current: null, tools: [{ name: 'bash' }] });
    expect(answer).toEqual({
      same: false,
      doing: 'Checking the totals',
      done: 'Checked the totals',
    });
    const req = seen[0] as {
      messages: { role: string; content: string }[];
      tools: unknown[];
      responseFormat: unknown;
      extraBody: unknown;
    };
    expect(req.messages.slice(0, 2)).toEqual(prefix);
    expect(req.messages[2]?.role).toBe('user');
    expect(req.messages[2]?.content.startsWith('<harness>')).toBe(true);
    expect(req.tools).toEqual([{ name: 'bash' }]);
    expect(req.responseFormat).toBeDefined();
    expect(req.extraBody).toEqual({ chat_template_kwargs: { enable_thinking: false } });
  });
  it('fails open', async () => {
    const namer = createStepNamer(async () => {
      throw new Error('down');
    });
    expect(await namer({ priorMessages: [], current: null })).toBe(undefined);
  });
});
