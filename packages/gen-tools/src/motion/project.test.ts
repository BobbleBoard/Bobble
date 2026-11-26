import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  filmVerdict,
  judgeFrames,
  localizeProject,
  newPage,
  prepareNewProject,
  RENDER_CONTRACT,
} from './project.js';

/** A module's node_modules with the files the CDN URLs name. */
function vendorDir(): string {
  const v = mkdtempSync(path.join(tmpdir(), 'motion-vendor-'));
  for (const [pkg, file] of [
    ['gsap', 'dist/gsap.min.js'],
    ['gsap', 'dist/DrawSVGPlugin.min.js'],
    ['three', 'build/three.min.js'],
  ] as const) {
    mkdirSync(path.join(v, pkg, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(v, pkg, file), `/* ${pkg} ${file} */`);
  }
  return v;
}

describe('a video the model writes itself', () => {
  it('the empty page is a root composition with its timeline registered, and nothing designed', () => {
    const page = newPage({ width: 1920, height: 1080, seconds: 12 });
    expect(page).toContain('data-composition-id="main"');
    expect(page).toContain('data-duration="12"');
    expect(page).toContain('window.__timelines["main"] = tl;');
    expect(page).not.toMatch(/<h1|<p\b|class="clip"/);
  });

  it('a new project has its page, its config and GSAP as a local file', () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'motion-new-')), 'film');
    const v = vendorDir();
    const r = prepareNewProject({ dir, vendorDir: v, width: 1080, height: 1920, seconds: 8 });
    expect(r.existed).toBe(false);
    const page = readFileSync(path.join(dir, 'index.html'), 'utf8');
    expect(page).toContain('src="assets/vendor/gsap@3.14.2/dist/gsap.min.js"');
    expect(existsSync(path.join(dir, 'assets/vendor/gsap@3.14.2/dist/gsap.min.js'))).toBe(true);
    expect(existsSync(path.join(dir, 'hyperframes.json'))).toBe(true);
  });

  it('keeps a page the model already wrote', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'motion-keep-'));
    writeFileSync(path.join(dir, 'index.html'), '<div id="root">mine</div>');
    const r = prepareNewProject({
      dir,
      vendorDir: vendorDir(),
      width: 1920,
      height: 1080,
      seconds: 5,
    });
    expect(r.existed).toBe(true);
    expect(readFileSync(path.join(dir, 'index.html'), 'utf8')).toBe('<div id="root">mine</div>');
  });

  it('makes the libraries a written page loads local, and names the ones it cannot', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'motion-local-'));
    mkdirSync(path.join(dir, 'compositions'));
    writeFileSync(
      path.join(dir, 'index.html'),
      '<script src="https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js"></script>' +
        '<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/DrawSVGPlugin.min.js"></script>' +
        '<script src="https://cdn.jsdelivr.net/npm/p5@1.9.0/lib/p5.min.js"></script>',
    );
    const r = localizeProject({ dir, vendorDir: vendorDir() });
    const page = readFileSync(path.join(dir, 'index.html'), 'utf8');
    expect(page).toContain('src="assets/vendor/three@0.147.0/build/three.min.js"');
    expect(page).toContain('src="assets/vendor/gsap@3.14.2/dist/DrawSVGPlugin.min.js"');
    expect(existsSync(path.join(dir, 'assets/vendor/three@0.147.0/build/three.min.js'))).toBe(true);
    expect(r.unvendored).toEqual(['p5@1.9.0']);
    // Twice is the same as once.
    localizeProject({ dir, vendorDir: vendorDir() });
    expect(readFileSync(path.join(dir, 'index.html'), 'utf8')).toBe(page);
  });

  it('says how three.js and canvas are driven, and what breaks a render', () => {
    expect(RENDER_CONTRACT).toContain('hf-seek');
    expect(RENDER_CONTRACT).toContain('window.__timelines["main"] = tl');
    expect(RENDER_CONTRACT).toMatch(/Math\.random/);
    // 2026-11-26: an hf-seek listener calling tl.render() put every tween back to its start.
    expect(RENDER_CONTRACT).toContain('never call tl.render()');
  });
});

describe('what a rendered film shows', () => {
  const flat = (v: number) => new Uint8Array(64).fill(v);
  const busy = (seed: number) =>
    Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + seed * 11) % 255);
  it('a film of one flat colour is blank', () => {
    expect(judgeFrames([flat(0), flat(0), flat(1)])).toEqual({ blank: true, still: true });
    expect(filmVerdict({ blank: true, still: true }, '1, 2 s')).toContain(
      'nothing on the page shows',
    );
  });
  it('a picture that never changes is still, and says which frames', () => {
    expect(judgeFrames([busy(1), busy(1), busy(1)])).toEqual({ blank: false, still: true });
    expect(filmVerdict({ blank: false, still: true }, '0.5, 3, 5.5 s')).toContain('0.5, 3, 5.5 s');
  });
  it('a small part that changes is movement (2026-11-26, a counter in one corner)', () => {
    const dark = () => new Uint8Array(2304).fill(8);
    const counted = dark();
    for (let i = 0; i < 42; i++) counted[300 + i] = 70;
    expect(judgeFrames([dark(), counted, counted, counted])).toEqual({
      blank: false,
      still: false,
    });
    // Noise of a few levels everywhere is not movement.
    const noisy = Uint8Array.from(dark(), (v, i) => v + (i % 3));
    expect(judgeFrames([dark(), noisy, dark()]).still).toBe(true);
  });
  it('a film that moves is neither', () => {
    expect(judgeFrames([busy(1), busy(2), busy(3)])).toEqual({ blank: false, still: false });
    expect(filmVerdict({ blank: false, still: false }, '')).toBeNull();
  });
});
