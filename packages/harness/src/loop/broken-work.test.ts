import { describe, expect, it } from 'vitest';
import { brokenWork, brokenWorkNudge, problemIn, touchedFiles } from './broken-work.js';

const call = (id: string, name: string, args: Record<string, unknown>) => ({
  role: 'assistant',
  content: [{ type: 'toolCall', id, name, arguments: args }],
});

describe('problemIn', () => {
  it('names the measured pelican: a double hyphen in an SVG comment', () => {
    expect(problemIn('p.svg', '<svg>\n<!-- legs -- pedals -->\n</svg>')).toMatch(
      /does not parse \(line 2/,
    );
    expect(problemIn('p.svg', '<svg><rect/></svg>')).toBeNull();
  });
  it('catches JSON that does not load', () => {
    expect(problemIn('a.json', '{"a": 1,}')).toMatch(/not valid JSON/);
    expect(problemIn('a.json', '{"a": 1}')).toBeNull();
  });
  it('catches a page whose inline script cannot run, and an unclosed script', () => {
    expect(problemIn('i.html', '<p>x</p><script>const a = ;</script>')).toMatch(
      /script 1 has a syntax error/,
    );
    expect(problemIn('i.html', '<p>x</p><script>let a = 1;')).toMatch(/never closed/);
    expect(
      problemIn(
        'i.html',
        '<script type="module">import x from "./x.js";</script><script>let a = 1;</script>',
      ),
    ).toBeNull();
  });
});

describe('brokenWork', () => {
  it('checks the files the turn wrote, newest first, as they are now', () => {
    const turn = [
      call('1', 'write', { path: 'ok.svg' }),
      call('2', 'edit', { path: 'bad.svg' }),
      call('3', 'write', { path: 'run.py' }),
    ];
    expect(touchedFiles(turn)).toEqual(['ok.svg', 'bad.svg']);
    const files: Record<string, string> = { '/w/ok.svg': '<svg/>', '/w/bad.svg': '<svg><g></svg>' };
    const b = brokenWork(turn, '/w', (abs) => files[abs] ?? null);
    expect(b?.path).toBe('bad.svg');
    if (b === null) throw new Error('expected a broken file');
    expect(brokenWorkNudge(b)).toContain('Fix it before you finish');
  });
  it('skips a write that failed and is quiet when everything holds', () => {
    const turn = [
      call('1', 'write', { path: 'bad.svg' }),
      { role: 'toolResult', toolCallId: '1', isError: true },
    ];
    expect(brokenWork(turn, '/w', () => '<svg><g></svg>')).toBeNull();
    expect(brokenWork([call('1', 'write', { path: 'ok.svg' })], '/w', () => '<svg/>')).toBeNull();
  });
});

describe('brokenWork — a kept copy is scratch (2026-11-22)', () => {
  it('does not send the turn back for a broken file in .held/', () => {
    const turn = [
      {
        role: 'assistant',
        content: [
          { type: 'toolCall', id: 'w', name: 'edit', arguments: { path: '.held/page.svg' } },
        ],
      },
      { role: 'toolResult', toolCallId: 'w', isError: false },
    ];
    expect(brokenWork(turn, '/w', () => '<svg><g></svg>')).toBeNull();
  });
});
