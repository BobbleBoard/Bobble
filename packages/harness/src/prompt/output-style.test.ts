import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readOutputStyle } from './output-style.js';

describe('the output style line (read each turn)', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'style-'));
  it('is the line the app wrote', () => {
    const f = path.join(dir, 'a.json');
    writeFileSync(f, JSON.stringify({ line: 'The person prefers your replies to be concise.' }));
    expect(readOutputStyle(f)).toBe('The person prefers your replies to be concise.');
  });
  it('is nothing for Default, no file, or a broken one', () => {
    const f = path.join(dir, 'b.json');
    writeFileSync(f, JSON.stringify({ line: '' }));
    expect(readOutputStyle(f)).toBeNull();
    expect(readOutputStyle(path.join(dir, 'none.json'))).toBeNull();
    expect(readOutputStyle(undefined)).toBeNull();
    const g = path.join(dir, 'c.json');
    writeFileSync(g, '{not json');
    expect(readOutputStyle(g)).toBeNull();
  });
});
