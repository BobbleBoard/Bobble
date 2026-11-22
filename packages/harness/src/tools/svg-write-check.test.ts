import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { svgParseProblem, svgWriteCheck } from './svg-write-check.js';

describe('svgParseProblem', () => {
  it('passes a well-formed drawing', () => {
    expect(
      svgParseProblem('<svg xmlns="http://www.w3.org/2000/svg"><!-- sky --><rect/></svg>'),
    ).toBeNull();
  });
  it('finds a mismatched tag with its line', () => {
    const p = svgParseProblem('<svg>\n<g>\n<rect/>\n</svg>');
    expect(p).not.toBeNull();
    expect(p?.line).toBe(4);
  });
});

describe('svgWriteCheck', () => {
  it('names the double hyphen in a comment (the measured pelican)', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'svgcheck-'));
    const f = path.join(dir, 'pelican.svg');
    writeFileSync(
      f,
      '<svg xmlns="http://www.w3.org/2000/svg">\n<rect/>\n<!-- legs -- pedals -->\n<circle/>\n</svg>\n',
    );
    const note = await svgWriteCheck(f);
    expect(note).toContain('does not parse: line 3');
    expect(note).toContain('A comment contains "--"');
  });
  it('is quiet for a good file and a missing one', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'svgcheck-'));
    const f = path.join(dir, 'ok.svg');
    writeFileSync(f, '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>');
    expect(await svgWriteCheck(f)).toBeNull();
    expect(await svgWriteCheck(path.join(dir, 'nope.svg'))).toBeNull();
  });
});
