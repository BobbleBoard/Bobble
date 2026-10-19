import { describe, expect, it } from 'vitest';
import { isPicturePath, isPng, pictureFileName } from './editor-files';

describe('pictureFileName', () => {
  it('keeps the hint readable and stamps it so two edits never collide', () => {
    expect(pictureFileName('Fox in snow.png', 1_700_000_000_000, 'a1b2c3')).toBe(
      `fox-in-snow-${(1_700_000_000_000).toString(36)}a1b2c3.png`,
    );
    expect(pictureFileName('x', 1, 'aa')).not.toBe(pictureFileName('x', 2, 'aa'));
  });

  it('cannot be steered out of its folder', () => {
    const name = pictureFileName('../../etc/passwd', 5, 'ff');
    expect(name).not.toContain('/');
    expect(name).not.toContain('..');
    expect(name.endsWith('.png')).toBe(true);
  });

  it('falls back to a plain word when the hint has nothing usable', () => {
    expect(pictureFileName('', 5, 'ff')).toMatch(/^picture-/);
    expect(pictureFileName('✨✨', 5, 'ff')).toMatch(/^picture-/);
  });

  it('keeps names short', () => {
    const name = pictureFileName('a'.repeat(200), 5, 'ff');
    expect(name.length).toBeLessThan(60);
  });
});

describe('isPng', () => {
  it('knows a PNG by its signature', () => {
    expect(isPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(true);
    expect(isPng(new Uint8Array([0xff, 0xd8, 0xff]))).toBe(false);
    expect(isPng(new Uint8Array([]))).toBe(false);
  });
});

describe('isPicturePath', () => {
  it('lets Vision read an absolute picture path and nothing else', () => {
    expect(isPicturePath('/x/fox.png')).toBe(true);
    expect(isPicturePath('/x/fox.JPG')).toBe(true);
    expect(isPicturePath('fox.png')).toBe(false);
    expect(isPicturePath('/x/notes.txt')).toBe(false);
  });
});
