import { describe, expect, it } from 'vitest';
import {
  cutProblem,
  isPicturePath,
  isPng,
  isVideoPath,
  isWav,
  pictureFileName,
  soundFileName,
  videoFileName,
} from './editor-files';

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

describe("the Video editor's cut", () => {
  it('reads only clips AVFoundation can open', () => {
    expect(isVideoPath('/v/take.mp4')).toBe(true);
    expect(isVideoPath('/v/take.MOV')).toBe(true);
    expect(isVideoPath('/v/take.webm')).toBe(false);
    expect(isVideoPath('take.mp4')).toBe(false);
  });

  it('names a saved cut safely, as an MP4', () => {
    const name = videoFileName('../a red boat, at dusk', 5, 'ff');
    expect(name).toMatch(/^a-red-boat-at-dusk-[a-z0-9]+\.mp4$/);
    expect(videoFileName('', 5, 'ff')).toMatch(/^video-.*\.mp4$/);
  });

  it('says plainly what is wrong with a cut', () => {
    const ok = [{ path: '/v/a.mp4', start: 0.4, end: 3.2 }];
    expect(cutProblem(ok)).toBeNull();
    expect(cutProblem([])).toMatch(/nothing to export/);
    expect(cutProblem([{ path: '/v/a.webm', start: 0, end: 1 }])).toMatch(/MP4 or MOV/);
    expect(cutProblem([{ path: '/v/a.mp4', start: 2, end: 2 }])).toMatch(/no length/);
    expect(cutProblem([{ path: '/v/a.mp4', start: -1, end: 2 }])).toMatch(/no length/);
    expect(
      cutProblem(Array.from({ length: 65 }, () => ({ path: '/v/a.mp4', start: 0, end: 1 }))),
    ).toMatch(/too many shots/);
  });
});

describe('soundFileName', () => {
  it('names a kept sound by its hint, stamped, always .wav', () => {
    expect(soundFileName('Trimmed: Lo-fi bed', 1_700_000_000_000, 'a1b2c3')).toBe(
      `trimmed-lo-fi-bed-${(1_700_000_000_000).toString(36)}a1b2c3.wav`,
    );
    expect(soundFileName('', 5, 'ff')).toMatch(/^sound-.*\.wav$/);
    expect(soundFileName('../../x', 5, 'ff')).not.toContain('/');
  });
});

describe('isWav', () => {
  it('knows a WAV by its RIFF/WAVE header', () => {
    expect(isWav(new TextEncoder().encode('RIFF\0\0\0\0WAVEfmt '))).toBe(true);
    expect(isWav(new TextEncoder().encode('RIFF\0\0\0\0AVI LIST'))).toBe(false);
    expect(isWav(new Uint8Array([0x89, 0x50]))).toBe(false);
  });
});
