// node --test tools/harness-train/label_steps.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply, badness, effectsOf, labelSample } from './label_steps.mjs';

const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: args } });
const step = (calls, content = '') => ({ role: 'assistant', content, tool_calls: calls });
const result = (id, content) => ({ role: 'tool', tool_call_id: id, content });

test('replays writes, edits and heredocs; an edit whose old text is gone fails', () => {
  const fs = new Map();
  assert.equal(
    apply(fs, effectsOf(call('a', 'write', { path: 'p.html', content: '<h1>A</h1>' }))[0]),
    true,
  );
  assert.equal(apply(fs, { path: 'p.html', edits: [{ oldText: 'A', newText: 'B' }] }), true);
  assert.equal(fs.get('p.html'), '<h1>B</h1>');
  assert.equal(apply(fs, { path: 'p.html', edits: [{ oldText: 'Z', newText: 'Q' }] }), false);
  const h = effectsOf(
    call('b', 'bash', { command: "cat > d.svg <<'EOF'\n<svg/>\nEOF\nsee d.svg" }),
  );
  assert.deepEqual(h, [{ path: 'd.svg', content: '<svg/>\n' }]);
  const py = effectsOf(
    call('c', 'bash', { command: "python3 -c \"open('x.html','w').write(s)\"" }),
  );
  assert.deepEqual(py, [{ path: 'x.html', content: null }]);
});

test('badness counts problems, tells and script errors', () => {
  assert.equal(badness('Problems (2): …\nLooks generated (1) — …', undefined), 5);
  assert.equal(badness('Problems: none found.', undefined), 0);
  assert.equal(badness('Problems: none found.\nUncaught SyntaxError', undefined), 4);
});

test('a failed edit and a worsening step are masked; the fixes and the rest are trained', async () => {
  const sample = {
    messages: [
      { role: 'system', content: 's' },
      { role: 'user', content: 'make a page' },
      step([call('1', 'write', { path: 'p.html', content: 'v1' })]), // rough first version
      result('1', 'Wrote p.html'),
      step([call('2', 'edit', { path: 'p.html', edits: [{ oldText: 'nope', newText: 'x' }] })]), // fails
      result('2', 'Error: could not find the old text in p.html'),
      step([call('3', 'edit', { path: 'p.html', edits: [{ oldText: 'v1', newText: 'v2' }] })]), // fix, better
      result('3', 'Edited p.html'),
      step([call('4', 'edit', { path: 'p.html', edits: [{ oldText: 'v2', newText: 'v3' }] })]), // worse
      result('4', 'Edited p.html'),
      step([call('5', 'edit', { path: 'p.html', edits: [{ oldText: 'v3', newText: 'v4' }] })]), // brings it back
      result('5', 'Edited p.html'),
      { role: 'assistant', content: 'Done — the page is ready.' },
    ],
  };
  const scores = {
    v1: 'Problems (2):',
    v2: 'Problems (1):',
    v3: 'Problems (3):',
    v4: 'Problems: none found.',
  };
  const r = await labelSample(sample, async (_name, content) => scores[content]);
  const flags = r.messages.filter((m) => m.role === 'assistant').map((m) => m.train);
  assert.deepEqual(flags, [true, false, true, false, true, true]);
  assert.equal(r.keep, true);
  assert.equal(r.finalBadness, 0);
});

test('claiming done with problems left holds the whole sample back', async () => {
  const sample = {
    messages: [
      { role: 'user', content: 'draw' },
      step([call('1', 'write', { path: 'd.svg', content: 'bad' })]),
      result('1', 'Wrote d.svg'),
      { role: 'assistant', content: "Here's your drawing — done." },
    ],
  };
  const r = await labelSample(sample, async () => 'Problems (2):');
  assert.equal(r.keep, false);
});
