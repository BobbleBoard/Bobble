import { describe, expect, it } from 'vitest';
import { type FontPack, googleFamilies, localizeFonts } from './fonts.js';

const PACK: FontPack = {
  inter: {
    family: 'Inter',
    faces: [{ weight: '400', style: 'normal', file: 'inter/400-normal-latin.woff2' }],
  },
  'space mono': {
    family: 'Space Mono',
    faces: [{ weight: '700', style: 'normal', file: 'space-mono/700-normal-latin.woff2' }],
  },
};

describe('the font pack', () => {
  it('reads the families a Google Fonts URL asks for', () => {
    expect(
      googleFamilies(
        'https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&amp;family=Bebas+Neue&display=block',
      ),
    ).toEqual(['Space Mono', 'Bebas Neue']);
  });

  it('turns a Google stylesheet link into local faces and drops the preconnects', () => {
    const html =
      '<head><link rel="preconnect" href="https://fonts.googleapis.com" />\n' +
      '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />\n' +
      '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap" rel="stylesheet" />' +
      '</head><body style="font-family: Inter, sans-serif">x</body>';
    const r = localizeFonts(html, PACK);
    expect(r.html).not.toContain('googleapis');
    expect(r.html).not.toContain('gstatic');
    expect(r.html).toContain('src:url("assets/fonts/inter/400-normal-latin.woff2")');
    expect(r.files).toEqual(['inter/400-normal-latin.woff2']);
    expect(r.missing).toEqual([]);
  });

  it('replaces an @import, and leaves one whose family it lacks — naming it', () => {
    const html =
      '<style>@import url("https://fonts.googleapis.com/css2?family=Space+Mono:wght@700&display=block");</style>' +
      '<style>@import url("https://fonts.googleapis.com/css2?family=Gelasio&display=block");</style>';
    const r = localizeFonts(html, PACK, '../assets/fonts');
    expect(r.html).toContain('font-family:"Space Mono"');
    expect(r.html).toContain('url("../assets/fonts/space-mono/700-normal-latin.woff2")');
    expect(r.html).toContain('family=Gelasio');
    expect(r.missing).toEqual(['Gelasio']);
  });

  it('declares a family used bare, once, and never one the page declares itself', () => {
    const bare = localizeFonts('<head></head><p style="font-family: \'Inter\'">x</p>', PACK);
    expect(bare.html.match(/font-family:"Inter"/g)?.length).toBe(1);
    const own =
      '<style>@font-face{font-family:"Inter";src:url(x.woff2)}</style><p style="font-family: Inter">x</p>';
    expect(localizeFonts(own, PACK).html).toBe(own);
  });
});
