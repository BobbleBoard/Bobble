import { describe, expect, it } from 'vitest';
import { formatLook, type PageLook, type SvgLook, svgMargins } from './report.js';

const page = (over: Partial<PageLook> = {}): PageLook => ({
  kind: 'page',
  title: 'Crumb',
  viewport: { w: 1280, h: 800 },
  page: { w: 1280, h: 2400 },
  sideways: false,
  headings: [{ tag: 'h1', text: 'Crumb' }],
  blocks: [{ el: 'header', y: 0, h: 120, bg: '#ffffff', heading: 'Crumb', text: 'Crumb Menu' }],
  blockCount: 1,
  controls: [{ tag: 'button', text: 'Order', href: '', w: 120, h: 44, dead: false }],
  images: { count: 0, broken: [], noAlt: 0, stretched: [] },
  text: {
    count: 12,
    sizes: { '16': 10, '48': 2 },
    small: [],
    smallCount: 0,
    clipped: [],
    clippedCount: 0,
    overlaps: [],
    lowContrast: [],
    lowContrastCount: 0,
  },
  fonts: ['Georgia'],
  colours: { text: ['#222222'], backgrounds: ['#ffffff'] },
  gaps: [],
  animations: 0,
  design: {
    bodyPx: 16,
    maxPx: 48,
    scale: 3,
    sizeCount: 2,
    paragraphs: 2,
    longLines: 0,
    avgLine: 70,
    sameBgNeighbours: 0,
    distinctBgs: 1,
    visuals: 0,
    firstScreen: 15,
    firstBlock: 'header',
  },
  forms: 0,
  canvas: 0,
  video: 0,
  ...over,
});

const svg = (over: Partial<SvgLook> = {}): SvgLook => ({
  kind: 'svg',
  viewBox: { x: 0, y: 0, w: 32, h: 32 },
  drawn: { x: 2, y: 2, w: 28, h: 28 },
  rendered: { w: 32, h: 32 },
  counts: { path: 5 },
  shapes: [{ tag: 'path', id: '', area: 400, fill: '#ffb02e', stroke: null }],
  shapeCount: 5,
  colours: [{ c: '#ffb02e', share: 0.9 }],
  colourCount: 1,
  outside: [],
  thin: [],
  gradients: 0,
  filters: 0,
  clips: 0,
  texts: [],
  smil: [],
  smilCount: 0,
  css: [],
  motion: [],
  ...over,
});

describe('look — a page as words', () => {
  it('says "none found" when nothing is wrong, and gives the design facts', () => {
    const t = formatLook('index.html', page());
    expect(t).toContain('Problems: none found.');
    expect(t).toContain('body text 16px, largest 48px (3×');
    expect(t).toContain('the first block (header) fills 15% of the first screen');
  });

  it('numbers every problem a person would notice, console errors first', () => {
    const t = formatLook(
      'index.html',
      page({
        sideways: true,
        page: { w: 1400, h: 2400 },
        text: {
          ...page().text,
          lowContrast: [
            { text: 'Order a treat', ratio: 1.9, fg: '#ffffff', bg: '#f5c26b', need: 4.5 },
          ],
          lowContrastCount: 1,
          overlaps: [{ a: 'Fresh bread', b: 'Order', share: 40 }],
        },
      }),
      { errors: ['ReferenceError: x is not defined'] },
    );
    expect(t).toMatch(/Problems \(4\):/);
    expect(t).toMatch(/1\. 1 console error: ReferenceError/);
    expect(t).toContain('scrolls sideways');
    expect(t).toContain('hard to read: "Order a treat" #ffffff on #f5c26b is 1.9:1 (needs 4.5:1)');
    expect(t).toContain('text on top of text (40% covered)');
  });

  it('says what a click changed, or that nothing did', () => {
    const moved = formatLook('index.html', page(), {
      click: {
        target: 'Menu',
        found: true,
        label: 'Menu',
        before: { url: 'file:///a.html', y: 0, visible: 900 },
        after: { url: 'file:///a.html', y: 1200, visible: 900, dialogs: 0 },
      },
    });
    expect(moved).toContain('Clicked "Menu": the page scrolled from 0 to 1,200 px.');
    const nothing = formatLook('index.html', page(), {
      click: {
        target: 'Order',
        found: true,
        before: { url: 'u', y: 0, visible: 900 },
        after: { url: 'u', y: 0, visible: 900, dialogs: 0 },
      },
    });
    expect(nothing).toContain('nothing visible changed');
    expect(formatLook('index.html', page(), { click: { target: 'Nope', found: false } })).toContain(
      'nothing on the page matches it',
    );
  });
});

describe('look — a drawing as words', () => {
  it('gives the margins, and no problems for a centred drawing', () => {
    const t = formatLook('icon.svg', svg());
    expect(t).toContain('Problems: none found.');
    expect(t).toContain('Margins: left 2, right 2, top 2, bottom 2.');
    expect(svgMargins(svg())).toEqual({ left: 2, right: 2, top: 2, bottom: 2 });
  });

  it('catches a cropped drawing, a tiny one and an off-centre one', () => {
    expect(formatLook('a.svg', svg({ outside: ['path', 'path'] }))).toContain(
      'reaches outside the canvas: path, path',
    );
    expect(formatLook('b.svg', svg({ drawn: { x: 1, y: 1, w: 12, h: 12 } }))).toContain(
      'the drawing fills only 38% × 38% of the canvas',
    );
    expect(formatLook('c.svg', svg({ drawn: { x: 10, y: 2, w: 20, h: 28 } }))).toContain(
      'off-centre: 8 more room on the left than the right',
    );
  });

  it('describes an animation by what moves', () => {
    const t = formatLook(
      'spin.svg',
      svg({
        smil: [
          {
            kind: 'animateTransform',
            attr: 'rotate',
            target: 'g#sun',
            dur: '4s',
            repeat: 'indefinite',
          },
        ],
        smilCount: 1,
        motion: [
          {
            target: 'g#sun',
            at: [
              { x: 0, y: 0, w: 10, h: 10, o: 1 },
              { x: 3, y: 1, w: 12, h: 12, o: 1 },
              { x: 0, y: 0, w: 10, h: 10, o: 1 },
              { x: -3, y: 1, w: 12, h: 12, o: 1 },
            ],
          },
        ],
      }),
    );
    expect(t).toContain(
      'Animation (1): animateTransform rotate on g#sun over 4s, repeat indefinite.',
    );
    expect(t).toContain('g#sun: moves, changes size');
  });
});

describe('formatLook — a file that does not parse', () => {
  it('says the parser error, not "a page, 0 wide" (the measured pelican)', () => {
    const out = formatLook('pelican.svg', {
      kind: 'parse-error',
      message:
        'This page contains the following errors: error on line 41 at column 7: Opening and ending tag mismatch: g line 30 and svg Below is a rendering of the page up to the first error.',
    });
    expect(out).toContain('pelican.svg does not parse');
    expect(out).toContain('error on line 41 at column 7');
    expect(out).not.toContain('Below is a rendering');
    // Chrome's own text has no spaces between its sentences, and may arrive cut.
    const tight = formatLook('b.svg', {
      kind: 'parse-error',
      message:
        'This page contains the following errors:error on line 1 at column 103: Unexpected closing tagBelow is a rendering of the page up to th…',
    });
    expect(tight).toContain(
      'b.svg does not parse, so nothing in it can be drawn or measured: error on line 1 at column 103: Unexpected closing tag\n',
    );
  });
});
