import { describe, expect, it } from 'vitest';
import { CANVAS_MAX_WIDTH, CANVAS_MIN_WIDTH, canvasMaxWidth } from './canvas-store';

describe('canvasMaxWidth: never wider than the window leaves it', () => {
  it('a wide window keeps the usual caps', () => {
    expect(canvasMaxWidth(true, 1600)).toBe(CANVAS_MAX_WIDTH);
    expect(canvasMaxWidth(false, 1600)).toBe(1120);
  });
  it('a narrow window takes the sidebar and a chat column off first', () => {
    // 980 - 272 - 360: the case that put the close button off screen.
    expect(canvasMaxWidth(true, 980)).toBe(348);
    expect(canvasMaxWidth(false, 980)).toBe(620);
    expect(canvasMaxWidth(true, 1280, 272)).toBe(648);
  });
  it('never below the canvas minimum', () => {
    expect(canvasMaxWidth(true, 700)).toBe(CANVAS_MIN_WIDTH);
  });
});
