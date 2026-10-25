import { describe, expect, it } from 'vitest';
import { editsWithImageModel, pictureOrigin } from './picture-origin';

describe('pictureOrigin — what the viewer’s bar does', () => {
  it('an image model’s output is edited with the image model', () => {
    const p = '/Users/x/Bobble/generated/a-blue-mug/cand0_seed602697309.png';
    expect(pictureOrigin(p)).toBe('generated');
    expect(editsWithImageModel(pictureOrigin(p))).toBe(true);
  });

  it('a photo you attached is edited with the image model too', () => {
    expect(pictureOrigin('/Users/x/Bobble/attachments/3f9a.png')).toBe('photo');
  });

  it('a chart, a drawing, a screenshot or an animation asks the chat', () => {
    for (const p of [
      '/Users/x/Bobble/chats/units/units-sold-by-year.png',
      '/Users/x/Bobble/generated/draw-a-bicycle/bicycle.png',
      '/Users/x/Bobble/generated/tidewell-title-card/animation.png',
      '/Users/x/Bobble/generated/tidewell-title-card/poster.png',
      '/tmp/screenshot.png',
    ]) {
      expect(pictureOrigin(p), p).toBe('made');
      expect(editsWithImageModel(pictureOrigin(p))).toBe(false);
    }
  });
});
