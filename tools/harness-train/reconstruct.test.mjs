import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { asideShare, convergence, largestStep, lineMatch, stripAsides } from './reconstruct.mjs';

test('asides are cut from the thinking, an unclosed one to the end', () => {
  assert.equal(
    stripAsides('Bars first.\n<aside>theirs uses 80px bars</aside>\nThen the line.'),
    'Bars first.\n\nThen the line.',
  );
  assert.equal(stripAsides('Start.<aside>open to the end'), 'Start.');
  assert.ok(Math.abs(asideShare(['abc<aside>x</aside>']) - 16 / 19) < 1e-9);
  assert.equal(asideShare([]), 0);
});

test('line match ignores layout and where gsap is vendored', () => {
  const a =
    '<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>\n  <div>x</div>';
  const b = '<script src="assets/vendor/gsap@3.14.2/dist/gsap.min.js"></script>\n<div>x</div>\n\n';
  assert.equal(lineMatch(a, b), 1);
  assert.equal(lineMatch('a\nb\nc\nd', 'a\nb'), 0.5);
});

function tree(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'recon-'));
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), t);
  }
  return dir;
}

test('convergence finds each reference file by name in the made tree', () => {
  const ref = tree({ 'index.html': 'a\nb', 'compositions/chart.html': 'c\nd\ne\nf' });
  const made = tree({
    'tree/motion/x/index.html': 'a\nb',
    'tree/motion/x/compositions/chart.html': 'c\nd\ne\nz',
    'x.mp4': 'bin',
  });
  const c = convergence(made, ref);
  assert.equal(c.exact, false);
  assert.equal(c.files.find((f) => f.reference === 'index.html').exact, true);
  assert.equal(c.match, 0.75);
  assert.equal(c.files.find((f) => f.reference === 'index.html').match, 1);
});

test('the largest step: a paste is one write holding most of the reference', () => {
  const ref = tree({ 'index.html': Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n') });
  const call = (name, args) => ({
    role: 'assistant',
    tool_calls: [{ function: { name, arguments: args } }],
  });
  const pasted = [
    call('write', {
      path: 'index.html',
      content: Array.from({ length: 9 }, (_, i) => `line ${i}`).join('\n'),
    }),
  ];
  assert.equal(largestStep(pasted, ref), 0.9);
  const built = [
    call('write', { path: 'index.html', content: 'line 0\nline 1\nbox' }),
    call('edit', { path: 'index.html', edits: [{ oldText: 'box', newText: 'line 2\nline 3' }] }),
    call('bash', { command: "cat > a.html << 'EOF'\nline 4\nline 5\nline 6\nEOF" }),
  ];
  assert.equal(largestStep(built, ref), 0.3);
});

test('a thought keeps its own reasoning and loses the sentences about the finished files', async () => {
  const { cleanThought } = await import('./reconstruct.mjs');
  const leak = /\b(?:the reference|the target)\b/i;
  assert.equal(
    cleanThought(
      'Bars first, then the line. The reference uses 80px bars. I will rough in the axis.',
      leak,
    ),
    'Bars first, then the line. I will rough in the axis.',
  );
  assert.equal(cleanThought('The target has it all. The reference too. ok', leak), null);
  assert.equal(cleanThought('<aside>all of it</aside>', leak), null);
});

test('byte-exact means the same text, only a final newline aside', () => {
  const ref = tree({ 'index.html': '<p>a</p>\n  <p>b</p>\n' });
  assert.equal(convergence(tree({ 'index.html': '<p>a</p>\n  <p>b</p>' }), ref).exact, true);
  // Same lines after whitespace, but not the same bytes: a match of 1, not exact.
  const loose = convergence(tree({ 'index.html': '<p>a</p>\n<p>b</p>\n' }), ref);
  assert.equal(loose.match, 1);
  assert.equal(loose.exact, false);
});
