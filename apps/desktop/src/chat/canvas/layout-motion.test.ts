// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackLayoutMotion } from './layout-motion';

function transition(el: Element, type: string, propertyName: string): void {
  const e = new Event(type, { bubbles: true });
  Object.defineProperty(e, 'propertyName', { value: propertyName });
  el.dispatchEvent(e);
}

/** jsdom lays nothing out, so each element is given the height it would have. */
function column(height: number): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ height }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

describe('trackLayoutMotion — is a column sliding?', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.innerHeight = 900;
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('a column’s width transition counts from its start to its end', () => {
    const motion = trackLayoutMotion(document);
    const overview = column(900);
    expect(motion.moving()).toBe(false);
    transition(overview, 'transitionrun', 'width');
    expect(motion.moving()).toBe(true);
    transition(overview, 'transitionend', 'width');
    expect(motion.moving()).toBe(false);
    motion.dispose();
  });

  it('a cancelled transition stops counting too', () => {
    const motion = trackLayoutMotion(document);
    const rail = column(900);
    transition(rail, 'transitionrun', 'width');
    transition(rail, 'transitioncancel', 'width');
    expect(motion.moving()).toBe(false);
    motion.dispose();
  });

  it('a hover colour or a small control’s width does not hold the page', () => {
    const motion = trackLayoutMotion(document);
    transition(column(900), 'transitionrun', 'background-color');
    transition(column(24), 'transitionrun', 'width');
    expect(motion.moving()).toBe(false);
    motion.dispose();
  });

  it('a transition whose end never comes, or whose element left, stops counting', () => {
    const motion = trackLayoutMotion(document);
    const gone = column(900);
    transition(gone, 'transitionrun', 'width');
    gone.remove();
    expect(motion.moving()).toBe(false);
    const stuck = column(900);
    transition(stuck, 'transitionrun', 'width');
    vi.advanceTimersByTime(1300);
    expect(motion.moving()).toBe(false);
    motion.dispose();
  });
});
