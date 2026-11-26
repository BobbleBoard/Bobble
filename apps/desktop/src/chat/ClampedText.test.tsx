// @vitest-environment jsdom
/** A long user message folds behind Show more at its bottom left (D32). */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { ClampedText } from './ClampedText';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mounted: Array<{ container: HTMLElement; root: Root }> = [];
async function mount(node: ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  mounted.push({ container, root });
  return container;
}
afterEach(() => {
  for (const m of mounted.splice(0)) {
    act(() => m.root.unmount());
    m.container.remove();
  }
});

const lines = (n: number): string =>
  Array.from({ length: n }, (_, i) => `line ${i + 1} of the pasted spec`).join('\n');

describe('ClampedText', () => {
  it('leaves a short message whole, with no fold and no button', async () => {
    const c = await mount(<ClampedText text="Write the release notes" />);
    expect(c.querySelector('.pd-usermsg-fold')?.hasAttribute('data-folded')).toBe(false);
    expect(c.querySelector('.pd-usermsg-more')).toBeNull();
    expect(c.textContent).toBe('Write the release notes');
  });

  it('folds an enormous paste: lays out only its head, Show more after the text, no ellipsis', async () => {
    const c = await mount(<ClampedText text={lines(200)} />);
    const fold = c.querySelector('.pd-usermsg-fold');
    const body = c.querySelector('.pd-usermsg-body');
    const button = c.querySelector('.pd-usermsg-more');
    expect(fold?.hasAttribute('data-folded')).toBe(true);
    expect(body?.textContent?.split('\n')).toHaveLength(60);
    expect(body?.textContent?.endsWith('…')).toBe(false);
    expect(button?.textContent).toBe('Show more');
    expect(button?.getAttribute('aria-expanded')).toBe('false');
    // Its own line after the text, not inside it.
    expect(body?.contains(button ?? null)).toBe(false);
    expect(body?.nextElementSibling).toBe(button);
  });

  it('opens to the whole message with Show less, and folds again', async () => {
    const text = lines(200);
    const c = await mount(<ClampedText text={text} />);
    await act(async () => (c.querySelector('.pd-usermsg-more') as HTMLButtonElement).click());
    expect(c.querySelector('.pd-usermsg-fold')?.hasAttribute('data-folded')).toBe(false);
    expect(c.querySelector('.pd-usermsg-body')?.textContent).toBe(text);
    expect(c.querySelector('.pd-usermsg-more')?.textContent).toBe('Show less');
    await act(async () => (c.querySelector('.pd-usermsg-more') as HTMLButtonElement).click());
    expect(c.querySelector('.pd-usermsg-fold')?.hasAttribute('data-folded')).toBe(true);
    expect(c.querySelector('.pd-usermsg-more')?.textContent).toBe('Show more');
  });

  it('folds by drawn height: a message taller than fourteen lines folds', async () => {
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('pd-usermsg-body') ? 20 * 23 : 0;
      },
    });
    const style = window.getComputedStyle;
    window.getComputedStyle = ((el: Element) =>
      ({
        ...style(el),
        lineHeight: '23px',
        fontSize: '16px',
      }) as CSSStyleDeclaration) as typeof window.getComputedStyle;
    try {
      const c = await mount(<ClampedText text={'one long paragraph '.repeat(40)} />);
      expect(c.querySelector('.pd-usermsg-fold')?.hasAttribute('data-folded')).toBe(true);
      expect(c.querySelector('.pd-usermsg-more')?.textContent).toBe('Show more');
    } finally {
      window.getComputedStyle = style;
      if (height) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', height);
    }
  });
});
