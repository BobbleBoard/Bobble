import { describe, expect, it } from 'vitest';
import { rewriteCdn } from './cdn.js';

describe('rewriteCdn — a CDN script is a local file', () => {
  it('GSAP and three from jsDelivr become assets/vendor paths, each copied once', () => {
    const html = [
      '<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>',
      '<script src="https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js"></script>',
    ].join('\n');
    const r = rewriteCdn(html);
    expect(r.html).not.toContain('jsdelivr');
    expect(r.html).toContain('src="assets/vendor/gsap@3.14.2/dist/gsap.min.js"');
    expect(r.copies).toEqual([
      {
        pkgDir: 'gsap',
        file: 'dist/gsap.min.js',
        dest: 'assets/vendor/gsap@3.14.2/dist/gsap.min.js',
      },
      {
        pkgDir: 'three',
        file: 'build/three.min.js',
        dest: 'assets/vendor/three@0.147.0/build/three.min.js',
      },
    ]);
    expect(r.unvendored).toEqual([]);
  });

  it('a library the module does not keep is left and named', () => {
    const r = rewriteCdn(
      '<script src="https://cdn.jsdelivr.net/npm/animejs@3.2.1/lib/anime.min.js"></script>',
    );
    expect(r.html).toContain('cdn.jsdelivr.net');
    expect(r.unvendored).toEqual(['animejs@3.2.1']);
  });

  it('the Lottie player is local (the launch film plays a .lottie through it)', () => {
    const r = rewriteCdn(
      '<script src="https://cdn.jsdelivr.net/npm/lottie-web@5.12.2/build/player/lottie.min.js"></script>',
    );
    expect(r.html).toContain('src="assets/vendor/lottie-web@5.12.2/build/player/lottie.min.js"');
    expect(r.copies).toEqual([
      {
        pkgDir: 'lottie-web',
        file: 'build/player/lottie.min.js',
        dest: 'assets/vendor/lottie-web@5.12.2/build/player/lottie.min.js',
      },
    ]);
    expect(r.unvendored).toEqual([]);
  });
});
