import { describe, expect, it } from 'vitest';
import { planEdits, planNote } from './edit-plan.js';

const page = [
  '<section>',
  '  <div class="grid">',
  '      <div class="card">',
  '          <div class="feature-icon">sun</div>',
  '          <h3>High-performance panels</h3>',
  '      </div>',
  '  </div>',
  '  body { overflow-x: hidden; }',
  '</section>',
  '',
].join('\n');

describe('planEdits — an edit does what it can (2026-11-22)', () => {
  it('keeps entries that match, as they are', () => {
    const plan = planEdits(page, [
      { oldText: '<h3>High-performance panels</h3>', newText: '<h3>Panels</h3>' },
    ]);
    expect(plan?.apply).toHaveLength(1);
    expect(plan?.left).toHaveLength(0);
    expect(plan?.reindented).toHaveLength(0);
  });

  it('puts an entry that is off by indentation alone at the file’s indentation, newText shifted the same', () => {
    const plan = planEdits(page, [
      {
        oldText:
          '              <div class="feature-icon">sun</div>\n              <h3>High-performance panels</h3>',
        newText:
          '              <div class="feature-icon">moon</div>\n              <h3>Panels</h3>\n                <p>new</p>',
      },
    ]);
    expect(plan?.reindented).toEqual([0]);
    expect(plan?.apply[0]?.oldText).toBe(
      '          <div class="feature-icon">sun</div>\n          <h3>High-performance panels</h3>',
    );
    expect(plan?.apply[0]?.newText).toBe(
      '          <div class="feature-icon">moon</div>\n          <h3>Panels</h3>\n            <p>new</p>',
    );
  });

  it('also when the model indented LESS than the file', () => {
    const plan = planEdits(page, [
      {
        oldText: '<div class="card">\n    <div class="feature-icon">sun</div>',
        newText: '<div class="card wide">\n    <div class="feature-icon">sun</div>',
      },
    ]);
    expect(plan?.reindented).toEqual([0]);
    expect(plan?.apply[0]?.newText).toBe(
      '      <div class="card wide">\n          <div class="feature-icon">sun</div>',
    );
  });

  it('applies the rest when one entry is wrong, and names only that one', () => {
    const edits = [
      { oldText: '<h3>High-performance panels</h3>', newText: '<h3>Panels</h3>' },
      { oldText: 'body { overscroll-x: hidden; }', newText: 'body { overflow: auto; }' },
    ];
    const plan = planEdits(page, edits);
    expect(plan?.apply).toHaveLength(1);
    expect(plan?.left.map((l) => l.index)).toEqual([1]);
    if (plan === null) throw new Error('expected a plan');
    const note = planNote(plan, edits.length);
    expect(note).toContain('Applied 1 of 2. NOT applied: edits[1]');
    expect(note).toContain('overflow-x');
  });

  it('does not guess when the indentation shift is not the same on every line', () => {
    const plan = planEdits(page, [
      { oldText: '    <div class="card">\n    <div class="feature-icon">sun</div>', newText: 'x' },
    ]);
    expect(plan?.apply).toHaveLength(0);
    expect(plan?.left).toHaveLength(1);
  });

  it('leaves a malformed batch to the tool and its diagnosis', () => {
    expect(planEdits(page, [{ newText: 'x' }])).toBeNull();
  });
});
