import { describe, expect, it } from 'vitest';
import {
  briefMessage,
  bundledFontFor,
  bundleFonts,
  carryWords,
  contrastOf,
  extractPage,
  fitScene,
  formatFrom,
  largestType,
  lintErrors,
  missingWords,
  normalizeDesign,
  normalizeStoryboard,
  parseJsonReply,
  quotedWords,
  raiseSmallType,
  readablePalette,
  repaintUnreadable,
  reviewOf,
  sceneMessage,
  typeFloor,
} from './compose.js';

describe('fonts the renderer has', () => {
  it('keeps a bundled family and maps the rest by kind', () => {
    expect(bundledFontFor('Inter')).toBe('Inter');
    expect(bundledFontFor("'Playfair Display'")).toBe('Playfair Display');
    expect(bundledFontFor('Space Grotesk')).toBe('Outfit');
    expect(bundledFontFor('Syne')).toBe('Outfit');
    expect(bundledFontFor('Bebas Neue')).toBe('League Gothic');
    expect(bundledFontFor('Fira Code')).toBe('JetBrains Mono');
    expect(bundledFontFor('DM Serif Display')).toBe('Playfair Display');
  });

  it('rewrites every family list in a page and drops a local() face that only quieted lint', () => {
    // What Orqo writes, from its own training data.
    const page =
      "<style>body { font-family: 'Space Grotesk', -apple-system, sans-serif; }\n" +
      '#k { font-family: "JetBrains Mono", monospace; }\n' +
      "@font-face { font-family: 'Space Grotesk'; src: local('Syne'); }</style>" +
      '<div style="font-family: Syne, sans-serif">x</div>';
    const out = bundleFonts(page);
    expect(out).toContain("font-family: 'Outfit', -apple-system, sans-serif;");
    expect(out).toContain("font-family: 'JetBrains Mono', monospace;");
    expect(out).toContain('style="font-family: \'Outfit\', sans-serif"');
    expect(out).not.toContain('@font-face');
  });

  it('keeps a face that points at a file in the project', () => {
    const page = "@font-face { font-family: 'Brand'; src: url('assets/fonts/brand.woff2'); }";
    expect(bundleFonts(page)).toContain('@font-face');
  });
});

describe('type at the reading floor', () => {
  it('is 2.6% of the short side', () => {
    expect(typeFloor(1920, 1080)).toBe(29);
    expect(typeFloor(1080, 1920)).toBe(29);
  });
  it('raises smaller px sizes only', () => {
    expect(raiseSmallType('a{font-size: 22px} b{font-size:124px}', 29)).toBe(
      'a{font-size: 29px} b{font-size:124px}',
    );
  });
});

describe('the design and storyboard, made playable', () => {
  it('a design gets its format’s size, bundled fonts and a floored scale', () => {
    const d = normalizeDesign({
      format: '9:16',
      width: 1920,
      height: 1080,
      typography: { display: 'Syne', mono: 'Fira Code', scale: { h1: 92, kicker: 22 } },
    });
    expect([d.width, d.height]).toEqual([1080, 1920]);
    expect(d.typography.display).toBe('Outfit');
    expect(d.typography.mono).toBe('JetBrains Mono');
    expect(d.typography.scale).toEqual({ h1: 92, kicker: 29 });
  });

  it('a storyboard is all authored scenes, unique ids, the total their sum', () => {
    const s = normalizeStoryboard({
      total_duration: 99,
      scenes: [
        { id: 'Hook', duration: 4, source: { type: 'block', name: 'code-morph' }, beat: 'a' },
        { id: 'hook', duration: 0, beat: 'b' },
        { id: 'cta', duration: 3, beat: 'c' },
      ],
    });
    expect(s.scenes.map((x) => x.id)).toEqual(['hook', 'hook-2', 'cta']);
    expect(s.scenes.every((x) => x.source?.type === 'scene')).toBe(true);
    expect(s.total_duration).toBe(10);
  });

  it('reads a JSON reply fenced or bare', () => {
    expect(parseJsonReply('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonReply('here: {"a":2} done')).toEqual({ a: 2 });
    expect(parseJsonReply('no json')).toBeNull();
  });
});

describe('the messages, in the shapes it was trained on', () => {
  it('the brief says the language as its briefs say tone', () => {
    expect(briefMessage('6s title card', 'inglês')).toBe(
      '# Brief\n\n6s title card\nIdioma: inglês — todo texto na tela em inglês.',
    );
  });
  it('a scene request names the scene, its duration and its beat last', () => {
    const d = normalizeDesign({ format: '16:9' });
    const s = normalizeStoryboard({
      scenes: [{ id: 'hook', duration: 4, beat: 'kicker + headline' }],
    });
    expect(sceneMessage(d, s, s.scenes[0] as never)).toMatch(
      /\n\nGere a cena "hook" \(duração 4s\)\.\nBeat: kicker \+ headline$/,
    );
  });
});

describe('a scene page fitted to its slot', () => {
  const design = normalizeDesign({ format: '16:9' });
  const scene = { id: 'hook', duration: 4, beat: '' };
  it('takes the storyboard’s duration and size on its root', () => {
    const page =
      '<div id="root" data-composition-id="hook" data-start="0" data-duration="6" data-width="1080" data-height="1080">' +
      '</div><script>window.__timelines["hook"] = tl;</script>';
    const out = fitScene(page, design, scene);
    expect(out).toContain('data-duration="4"');
    expect(out).toContain('data-width="1920"');
    expect(out).toContain('data-height="1080"');
  });
  it('keys the timeline by the root’s id', () => {
    const page =
      '<div id="root" data-composition-id="hook" data-duration="4"></div><script>window.__timelines["intro"] = tl;</script>';
    expect(fitScene(page, design, scene)).toContain('window.__timelines["hook"] =');
  });
});

describe('reading replies and lint', () => {
  it('takes the page out of a fenced reply', () => {
    expect(extractPage('ok\n```html\n<!doctype html><html></html>\n```')).toBe(
      '<!doctype html><html></html>\n',
    );
  });
  it('lint errors, one line each, without colour', () => {
    const said =
      '◆  Linting x\n\n  \u001b[31m✗\u001b[39m gsap_from_opacity_noop: "#seal" has CSS opacity 0\n  ⚠ a warning\n';
    expect(lintErrors(said)).toEqual(['gsap_from_opacity_noop: "#seal" has CSS opacity 0']);
  });
});

describe('the brief’s own words', () => {
  it('finds double-quoted words and single-quoted names, not apostrophes', () => {
    expect(
      quotedWords(
        'Make a 6-second animated title card for our product launch: "Tidewell" with the tagline "Stop leaks before they start", in our brand teal.',
      ),
    ).toEqual(['Tidewell', 'Stop leaks before they start']);
    expect(quotedWords("Reel da ONG 'Raízes': a cada R$50 doados. It's ours.")).toEqual(['Raízes']);
  });

  it('carries a word no beat names into the first scene', () => {
    const story = normalizeStoryboard({
      scenes: [{ id: 'tidewell', duration: 6, beat: 'marca TIDEWELL sobe; tagline em seguida' }],
    });
    const out = carryWords(story, ['Tidewell', 'Stop leaks before they start']);
    expect(out.scenes[0]?.beat).toBe(
      "marca TIDEWELL sobe; tagline em seguida Texto exato na tela: 'Stop leaks before they start'.",
    );
  });

  it('a word the beat promises and the page does not show is missing', () => {
    const scene = {
      id: 's',
      duration: 6,
      beat: "Texto exato na tela: 'Stop leaks before they start'.",
    };
    const page =
      '<style>.t{}</style><h1>TIDEWELL</h1><p>Your home, in your pocket.</p><script>"Stop leaks"</script>';
    expect(missingWords(page, scene, ['Stop leaks before they start', 'Tidewell'])).toEqual([
      'Stop leaks before they start',
    ]);
    expect(
      missingWords('<p>Stop leaks before&nbsp;they start</p>', scene, [
        'Stop leaks before they start',
      ]),
    ).toEqual([]);
  });
});

describe('the review', () => {
  it('counts errors and the warnings a viewer sees, and scores missing words', () => {
    const report = {
      lint: {
        findings: [
          { code: 'studio_missing_editable_id', severity: 'warning', message: 'no id' },
          { code: 'gsap_from_opacity_noop', severity: 'error', message: 'opacity 0 twice' },
        ],
      },
      layout: { issues: [{ code: 'content_overlap', severity: 'warning', message: 'A over B' }] },
      craft: {
        findings: [
          { code: 'text_below_floor', severity: 'warning', message: '22 px', fixHint: 'set 28 px' },
        ],
      },
    };
    const r = reviewOf(report, ['Tidewell']);
    expect(r.errors).toBe(1);
    expect(r.warnings).toBe(2);
    expect(r.score).toBe(3 + 2 + 4);
    expect(r.issues).toContain('text_below_floor: 22 px Fix: set 28 px');
    expect(r.issues.some((i) => i.startsWith('studio_missing_editable_id'))).toBe(false);
    expect(r.issues.at(-1)).toContain("'Tidewell' não aparece");
  });
});

describe('the format a brief asks for in words', () => {
  it('reads explicit ratios and the words for vertical and square', () => {
    expect(formatFrom('Vídeo de 14s em 9:16 (Reels)')).toBe('9:16');
    expect(formatFrom("Reel da ONG 'Raízes'")).toBe('9:16');
    expect(formatFrom("Card LinkedIn da consultoria 'Vetor'")).toBe('1:1');
    expect(formatFrom('8s product teaser: AI video editor')).toBeUndefined();
  });
  it('a format asked for wins over the art director’s', () => {
    const d = normalizeDesign({ format: '16:9' }, undefined, '9:16');
    expect([d.format, d.width, d.height]).toEqual(['9:16', 1080, 1920]);
  });
});

describe('colours a viewer can read', () => {
  it('measures contrast', () => {
    expect(contrastOf('#000', '#fff')).toBeCloseTo(21, 0);
    expect(contrastOf('#007F68', '#007F68')).toBe(1);
    expect(contrastOf('nope', '#fff')).toBeNull();
  });
  it('corrects an accent the colour of the page (Tidewell)', () => {
    const p = readablePalette({
      bg: '#007F68',
      fg: '#F7FFF2',
      accent: '#007F68',
      muted: '#C8E6DB',
    });
    expect(p.accent).toBe('#F7FFF2');
    expect(p.fg).toBe('#F7FFF2');
    expect(p.muted).toBe('#C8E6DB');
  });
  it('corrects ink that cannot be read (62% black on near-black)', () => {
    expect(readablePalette({ bg: '#1a1a1a', fg: '#000000' }).fg).toBe('#F7F8FA');
    expect(readablePalette({ bg: '#f5f1e8', fg: '#f7f7f7' }).fg).toBe('#0B0E14');
  });
  it('repaints text the page swallows, leaving text on its own background', () => {
    const page =
      '<style>html, body { width: 1px; background: #007F68; }\n#brand { font-size: 32px; color: #007F68; }\n#tag { color: #F7FFF2; }\n#btn { background: #fff; color: #007F68; }</style>';
    const out = repaintUnreadable(page, '#F7FFF2');
    expect(out).toContain('#brand { font-size: 32px; color: #F7FFF2; }');
    expect(out).toContain('#btn { background: #fff; color: #007F68; }');
  });
  it('finds the largest type', () => {
    expect(largestType('a{font-size:32px} b{font-size: 40.5px}')).toBe(40.5);
  });
});
