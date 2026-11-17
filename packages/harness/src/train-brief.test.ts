import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readTrainBrief } from './train-brief.js';

describe('readTrainBrief', () => {
  it('is nothing unless the gym points at a file with text in it', () => {
    expect(readTrainBrief(undefined)).toBeNull();
    expect(readTrainBrief('')).toBeNull();
    expect(readTrainBrief('/nope/brief.md')).toBeNull();
    const dir = mkdtempSync(join(tmpdir(), 'brief-'));
    writeFileSync(join(dir, 'empty.md'), '  \n');
    expect(readTrainBrief(join(dir, 'empty.md'))).toBeNull();
    writeFileSync(join(dir, 'b.md'), 'Be brief.\n');
    expect(readTrainBrief(join(dir, 'b.md'))).toBe('Be brief.');
  });
});
