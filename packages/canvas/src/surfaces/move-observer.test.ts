import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeMove } from './move-observer';

/** A stand-in IntersectionObserver: the test says what ratio the box is seen at. */
class FakeIO {
  static all: FakeIO[] = [];
  disconnected = false;
  constructor(
    readonly cb: (entries: { intersectionRatio: number }[]) => void,
    readonly options: { rootMargin: string; threshold: number },
  ) {
    FakeIO.all.push(this);
  }
  observe(): void {}
  disconnect(): void {
    this.disconnected = true;
  }
  see(ratio: number): void {
    this.cb([{ intersectionRatio: ratio }]);
  }
}
const live = (): FakeIO => FakeIO.all.filter((io) => !io.disconnected).at(-1) as FakeIO;

describe('observeMove — a box moved at the same size', () => {
  let rect = { x: 800, y: 90, width: 440, height: 700 };
  const el = document.createElement('div');
  el.getBoundingClientRect = () =>
    ({
      ...rect,
      left: rect.x,
      top: rect.y,
      right: rect.x + rect.width,
      bottom: rect.y + rect.height,
    }) as DOMRect;
  beforeEach(() => {
    FakeIO.all = [];
    vi.stubGlobal('IntersectionObserver', FakeIO);
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 1512,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, 'clientHeight', {
      value: 900,
      configurable: true,
    });
    rect = { x: 800, y: 90, width: 440, height: 700 };
  });
  afterEach(() => vi.unstubAllGlobals());

  it('watches the box’s own rect, reports nothing at first, and reports a move', () => {
    const onMove = vi.fn();
    const stop = observeMove(el, onMove);
    expect(live().options.rootMargin).toBe('-90px -272px -110px -800px');
    live().see(1); // the first report: where it is
    expect(onMove).not.toHaveBeenCalled();
    rect = { ...rect, x: 504 }; // the overview docked: the canvas slid left
    live().see(0.4);
    expect(onMove).toHaveBeenCalledTimes(1);
    // …and it is watched again around its new place.
    expect(live().options.rootMargin).toBe('-90px -568px -110px -504px');
    stop();
    expect(FakeIO.all.every((io) => io.disconnected)).toBe(true);
  });

  it('a box partly clipped at the start is watched at the ratio it starts at', () => {
    const onMove = vi.fn();
    observeMove(el, onMove);
    live().see(0.5);
    expect(live().options.threshold).toBe(0.5);
    live().see(0.5);
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it('no IntersectionObserver: nothing to watch, nothing thrown', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    expect(() => observeMove(el, () => undefined)()).not.toThrow();
  });
});
