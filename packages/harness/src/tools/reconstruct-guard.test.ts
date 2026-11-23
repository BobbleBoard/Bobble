import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RECONSTRUCT_HEADING,
  RECONSTRUCT_TOO_MUCH,
  reconstructRefusal,
  referenceLines,
  stepShare,
} from './reconstruct-guard.js';

const REF = path.resolve(
  import.meta.dirname,
  '../../../../tools/harness-train/docs/targets/reconstruct/nyt-graph',
);
const index = readFileSync(path.join(REF, 'index.html'), 'utf8');
const comp = readFileSync(path.join(REF, 'compositions/nyt-chart.html'), 'utf8');
const brief = `${RECONSTRUCT_HEADING}\n\nMake it again.\n\n## index.html\n\n\`\`\`html\n${index}\n\`\`\`\n\n## compositions/nyt-chart.html\n\n\`\`\`html\n${comp}\n\`\`\``;
const none = () => null;

describe('a reconstruction is built, not pasted (2026-11-22)', () => {
  it('reads the finished lines from the brief, and only from a reconstruction brief', () => {
    expect(referenceLines(brief)?.size).toBeGreaterThan(250);
    expect(referenceLines('# Taking over (teacher)\n```\na\n```')).toBeNull();
  });

  it('refuses the measured paste: the whole composition in one write', () => {
    const r = reconstructRefusal(
      brief,
      'write',
      { path: 'compositions/nyt-chart.html', content: comp },
      '/w',
    );
    expect(r?.startsWith(RECONSTRUCT_TOO_MUCH)).toBe(true);
  });

  it('lets natural pieces through: the index, the markup, the styles', () => {
    expect(
      reconstructRefusal(brief, 'write', { path: 'index.html', content: index }, '/w'),
    ).toBeNull();
    const style = comp.slice(comp.indexOf('<style'), comp.indexOf('</style>'));
    expect(
      reconstructRefusal(
        brief,
        'edit',
        { path: 'c.html', edits: [{ oldText: 'x', newText: style }] },
        '/w',
      ),
    ).toBeNull();
  });

  it('does nothing in an ordinary chat', () => {
    expect(reconstructRefusal(null, 'write', { path: 'a.html', content: comp }, '/w')).toBeNull();
  });

  it('counts only what is new to the file: rewriting what is already there adds nothing', () => {
    const ref = referenceLines(brief);
    if (ref === null) throw new Error('no reference');
    const onDisk = (abs: string) => (abs.endsWith('nyt-chart.html') ? comp : null);
    expect(
      stepShare(ref, 'write', { path: 'compositions/nyt-chart.html', content: comp }, '/w', onDisk),
    ).toBe(0);
    expect(
      stepShare(ref, 'write', { path: 'compositions/nyt-chart.html', content: comp }, '/w', none),
    ).toBeGreaterThan(0.8);
  });
});

describe('the finished copy in the sandbox is for looking, not copying in', () => {
  it('refuses cp, mv and a redirect from it, and lets diff and cat through', () => {
    for (const c of [
      'cp ~/reference/nyt-graph/compositions/nyt-chart.html compositions/',
      'cd compositions && mv $HOME/reference/nyt-graph/index.html .',
      'cat ~/reference/nyt-graph/index.html > index.html',
    ]) {
      expect(
        reconstructRefusal(brief, 'bash', { command: c }, '/w')?.startsWith(RECONSTRUCT_TOO_MUCH),
      ).toBe(true);
    }
    for (const c of [
      'diff -u ~/reference/nyt-graph/index.html index.html',
      'diff ~/reference/nyt-graph/index.html index.html > /dev/null 2>&1; echo $?',
      'cat ~/reference/nyt-graph/compositions/nyt-chart.html | head -40',
    ]) {
      expect(reconstructRefusal(brief, 'bash', { command: c }, '/w')).toBeNull();
    }
  });
});
