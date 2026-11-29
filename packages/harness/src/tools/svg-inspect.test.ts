import { describe, expect, it } from 'vitest';
import { inlineSvgBlocks, inspectSvg, svgCheckNote } from './svg-inspect.js';

const kinds = (svg: string) => inspectSvg(svg).map((i) => i.kind);

describe('inspectSvg: what renders wrong, measured from the markup', () => {
  it('passes a clean drawing', () => {
    const svg = `<svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg">
      <rect x="20" y="20" width="160" height="60" fill="#eee"/>
      <text x="100" y="55" text-anchor="middle" font-size="14">Your device</text>
      <rect x="220" y="20" width="160" height="60" fill="#eee"/>
      <text x="300" y="55" text-anchor="middle" font-size="14">Access point</text>
      <line x1="180" y1="50" x2="220" y2="50" stroke="#333"/>
    </svg>`;
    expect(inspectSvg(svg)).toEqual([]);
  });

  /* SEEN (2026-11-28, the threat model): captions written side by side ran into each other. */
  it('finds two labels on top of each other', () => {
    const svg = `<svg viewBox="0 0 800 200">
      <text x="80" y="150" font-size="11">Unencrypted HTTP/DNS/FTP → Visible to Admin</text>
      <text x="290" y="150" font-size="11">Session tokens, cookies → Visible to Admin</text>
    </svg>`;
    const issues = inspectSvg(svg);
    expect(issues.map((i) => i.kind)).toEqual(['overlap']);
    expect(issues[0]?.text).toContain('Unencrypted HTTP');
  });

  it('does not call two lines of a label an overlap', () => {
    const svg = `<svg viewBox="0 0 400 200">
      <text x="20" y="40" font-size="14">First line of the label</text>
      <text x="20" y="58" font-size="14">Second line of the label</text>
    </svg>`;
    expect(kinds(svg)).toEqual([]);
  });

  it('finds a label wider than the box it sits in', () => {
    const svg = `<svg viewBox="0 0 600 200">
      <rect x="200" y="20" width="140" height="55" fill="#fda887"/>
      <text x="270" y="52" text-anchor="middle" font-size="11">URLs, form data, passwords, search queries (HTTP/FTP)</text>
    </svg>`;
    const issues = inspectSvg(svg);
    expect(issues.map((i) => i.kind)).toEqual(['out-of-box']);
    expect(issues[0]?.text).toMatch(/140-wide box/);
  });

  it('reads font sizes from a <style> class and follows a translate', () => {
    const svg = `<svg viewBox="0 0 600 200"><style>.big { font-size: 30px; font-weight: bold; }</style>
      <g transform="translate(40, 20)">
        <rect x="0" y="0" width="120" height="50" fill="#fff"/>
        <text x="10" y="35" class="big">A much longer title</text>
      </g>
    </svg>`;
    expect(kinds(svg)).toContain('out-of-box');
  });

  it('skips geometry under a transform it cannot follow', () => {
    const svg = `<svg viewBox="0 0 600 200">
      <g transform="rotate(30)">
        <rect x="0" y="0" width="40" height="20" fill="#fff"/>
        <text x="5" y="15">A label much longer than its box</text>
      </g>
    </svg>`;
    expect(kinds(svg)).toEqual([]);
  });

  it('finds a label cut off by the canvas edge', () => {
    const svg = `<svg viewBox="0 0 300 100"><text x="200" y="50" font-size="16">Runs right off the edge</text></svg>`;
    expect(kinds(svg)).toEqual(['off-canvas']);
  });

  /* SEEN: two section panels with no fill rendered as solid black slabs. */
  it('finds a large rect with no fill (it renders black)', () => {
    const svg = `<svg viewBox="0 0 1200 850"><style>.box { fill: #eee; }</style>
      <rect x="30" y="220" width="1140" height="140" rx="8"/>
      <rect x="50" y="235" width="280" height="55" class="box"/>
      <g fill="#fff"><rect x="30" y="480" width="1140" height="160"/></g>
    </svg>`;
    const issues = inspectSvg(svg);
    expect(issues.map((i) => i.kind)).toEqual(['black-fill']);
    expect(issues[0]?.text).toContain('1140×140 at (30, 220)');
  });

  it('finds an unescaped & (the file does not render at all)', () => {
    const svg = `<svg viewBox="0 0 400 100"><text x="10" y="40">Tokens & cookies</text></svg>`;
    expect(kinds(svg)).toContain('ampersand');
    const ok = `<svg viewBox="0 0 400 100"><text x="10" y="40">Tokens &amp; cookies &#8594;</text></svg>`;
    expect(kinds(ok)).not.toContain('ampersand');
  });

  it('finds tags left open, and an <svg> with no size', () => {
    expect(
      kinds('<svg viewBox="0 0 10 10"><g><rect width="1" height="1" fill="red"/></svg>'),
    ).toContain('unclosed');
    expect(kinds('<svg><rect width="1" height="1" fill="red"/></svg>')).toEqual(['no-size']);
  });

  it('reads multi-line labels from tspans', () => {
    const svg = `<svg viewBox="0 0 400 200">
      <rect x="20" y="20" width="200" height="80" fill="#eee"/>
      <text x="30" y="45" font-size="14"><tspan x="30">Encrypted</tspan><tspan x="30" dy="1.2em">or not?</tspan></text>
    </svg>`;
    expect(kinds(svg)).toEqual([]);
  });
});

describe('the note on the result', () => {
  it('says nothing for a clean drawing that is not a diagram', () => {
    expect(svgCheckNote({ path: 'logo.svg', issues: [], route: null, cli: true })).toBeNull();
  });

  it('lists what is wrong, how to look, and points a diagram at the tool without refusing it', () => {
    const note = svgCheckNote({
      path: 'flow.svg',
      issues: [{ kind: 'overlap', text: 'Two labels overlap: …' }],
      route: 'diagram',
      cli: true,
    });
    expect(note).toContain('Checked flow.svg as it will render');
    expect(note).toContain('- Two labels overlap');
    expect(note).toContain('`coordinate present flow.svg`');
    expect(note).toContain('diagram tool');
    expect(note).not.toMatch(/Not written/);
  });

  it('finds the drawn <svg> blocks in a page', () => {
    const page =
      '<main><svg viewBox="0 0 1 1"><rect/></svg><p>x</p><svg viewBox="0 0 2 2"></svg></main>';
    expect(inlineSvgBlocks(page)).toHaveLength(2);
  });
});
