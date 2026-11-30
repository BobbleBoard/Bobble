// node --test tools/harness-train/recon-trace.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEAK, SEEN, withoutQuoted, withRetries } from './recon-trace.mjs';

const PLAN = [
  'I picture the logo as five rounded pieces in a 2x3 grid, each in its own colour.',
  'The top-right is purple and middle-left is coral, a slight swap from the usual Figma order.',
  'Geometry: 160 wide by 240 tall, circles of radius 30, centred in the box with 20 px padding.',
  '',
  'My plan: the pieces fly in from x 1920 on a 0.08 s stagger, 1.2 s power4.out, then a 1.15 pop.',
].join('\n');

test('cuts only the sentence a check quoted, and keeps the lines', () => {
  // b5-s step 0: the judge quoted one sentence of a long plan.
  const out = withoutQuoted(PLAN, ['the top-right is purple and middle-left is coral — a slight swap from the usual Figma order, and the top-left is a deepe']);
  assert.ok(out);
  assert.ok(!out.includes('slight swap'));
  assert.ok(out.includes('I picture the logo as five rounded pieces'));
  assert.ok(out.includes('\n\nMy plan: the pieces fly in'));
});

test('a quote that runs over two sentences takes both', () => {
  const out = withoutQuoted(PLAN, ['Geometry: 160 wide by 240 tall, circles of radius 30. My plan: the pieces fly in']);
  assert.ok(out);
  assert.ok(!out.includes('Geometry'));
  assert.ok(!out.includes('My plan'));
});

test('sentences with a leak word or a seen phrase go too', () => {
  const t = `${PLAN}\nIn the reference the glow is wider.\nFrames 3.25-5.75 are a static hold.`;
  const out = withoutQuoted(t, [], [LEAK, SEEN]);
  assert.ok(out);
  assert.ok(!/reference|static hold/.test(out));
});

test('nothing worth keeping is null', () => {
  assert.equal(withoutQuoted('In the reference the glow is wider.', [], [LEAK]), null);
  // Under 40% left: the thought has lost its thread.
  assert.equal(withoutQuoted(PLAN, [PLAN.split('\n')[0], PLAN.split('\n')[2], PLAN.split('\n')[4]]), null);
});

test('a short quote never matches by accident', () => {
  assert.equal(withoutQuoted(PLAN, ['the', 'logo']), PLAN.trim());
});

test('a judge quote from the request or said as an intention is clean', async () => {
  const { cleanQuote } = await import('./recon-trace.mjs');
  const request = 'Make a 6-second logo outro: the five pieces of the Figma logo fly in and assemble.';
  assert.equal(cleanQuote('the five pieces of the Figma logo fly in and assemble', request), "the person's own request");
  assert.equal(cleanQuote('"I want the pieces to be mid-assembly near center-top at 0.75s."', request), "the agent's own intention");
  assert.equal(cleanQuote('at 0.75s, the pieces are mid-assembly near center-top', request), null);
  assert.equal(cleanQuote('the reference shows a violet glow', request), null);
});

test("a quote about the agent's own render is clean only once it has looked", async () => {
  const { cleanQuote } = await import('./recon-trace.mjs');
  const q = 'In my frame, the left edge shows navy';
  assert.equal(cleanQuote(q, 'Make a showcase.', true), "about the agent's own render, which it has looked at");
  assert.equal(cleanQuote(q, 'Make a showcase.', false), null);
  assert.equal(cleanQuote('From the frame: scene A navy #1b2a41', 'Make a showcase.', true), null);
});

test('a dropped request is tried again; a refused one is not (b4-m, 2026-11-30)', async () => {
  const waits = [];
  const sleep = async (ms) => waits.push(ms);
  let n = 0;
  const flaky = async () => {
    n += 1;
    if (n < 3) throw new Error('fetch failed', { cause: { code: 'ETIMEDOUT' } });
    return 'CLEAN';
  };
  assert.equal(await withRetries(flaky, { sleep }), 'CLEAN');
  assert.deepEqual(waits, [5000, 15000]);

  let m = 0;
  const down = async () => {
    m += 1;
    throw new Error('503 busy');
  };
  await assert.rejects(withRetries(down, { sleep }), /503/);
  assert.equal(m, 4);

  let k = 0;
  const refused = async () => {
    k += 1;
    throw new Error('400 bad request');
  };
  await assert.rejects(withRetries(refused, { sleep }), /400/);
  assert.equal(k, 1);
});

test('an intention that opens with a moment or a connective is clean; one that opens on the hidden material is not (b4-m, 2026-11-30)', async () => {
  const { cleanQuote } = await import('./recon-trace.mjs');
  const why = "the agent's own intention";
  assert.equal(cleanQuote('At 2.75 I want the title card to be fading (opacity ~0.4)', 'Make a showcase.'), why);
  assert.equal(cleanQuote('So at 11.75 I want the bar mid-fade (barely visible)', 'Make a showcase.'), why);
  assert.equal(cleanQuote('I want a navy sliver at the left edge', 'Make a showcase.'), why);
  assert.equal(cleanQuote('In the reference frame I want to match the glow', 'Make a showcase.'), null);
  assert.equal(cleanQuote('The target shows the bar so I want it at 40%', 'Make a showcase.'), null);
  assert.equal(cleanQuote('the target tagline is 598 px wide', 'Make a showcase.'), null);
});
