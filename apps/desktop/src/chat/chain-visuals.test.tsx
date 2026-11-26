// @vitest-environment jsdom
/** The lightbox steps through every picture of the chat, not one chain's (D34). */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { ChainRowThumbs, ChainThumbs, type ChainVisual, useLightboxStore } from './chain-visuals';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  useLightboxStore.getState().close();
});

const pic = (name: string): ChainVisual => ({ path: `/work/${name}`, name });
const first = [pic('sketch.png'), pic('render-1.png')];
const second = [pic('render-2.png'), pic('render-3.png'), pic('final.png')];

async function mountChains(): Promise<HTMLDivElement> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <>
        <section>
          <ChainThumbs items={first} />
        </section>
        <section>
          <ChainThumbs items={second} />
          <ChainRowThumbs items={[second[1] as ChainVisual]} all={second} />
        </section>
      </>,
    ),
  );
  return host;
}

describe('the lightbox across the chat', () => {
  it('opened from the second chain, it holds every picture, starting at the one clicked', async () => {
    const c = await mountChains();
    const thumbs = c.querySelectorAll('[data-testid="chain-thumb"]');
    await act(async () => (thumbs[2] as HTMLButtonElement).click()); // render-2, the second chain's first
    const s = useLightboxStore.getState();
    expect(s.items.map((v) => v.name)).toEqual([
      'sketch.png',
      'render-1.png',
      'render-2.png',
      'render-3.png',
      'final.png',
    ]);
    expect(s.index).toBe(2);
    // ← goes back into the first chain.
    act(() => useLightboxStore.getState().step(-1));
    expect(useLightboxStore.getState().items[useLightboxStore.getState().index]?.name).toBe(
      'render-1.png',
    );
  });

  it("an expanded row's picture opens at its place in the whole run", async () => {
    const c = await mountChains();
    await act(async () =>
      (c.querySelector('[data-testid="chain-row-thumb"]') as HTMLButtonElement).click(),
    );
    const s = useLightboxStore.getState();
    expect(s.items).toHaveLength(5);
    expect(s.items[s.index]?.name).toBe('render-3.png');
  });

  it('a chain no longer on the page is not in the run', async () => {
    const c = await mountChains();
    await act(async () => root?.render(<ChainThumbs items={second} />));
    await act(async () =>
      (c.querySelector('[data-testid="chain-thumb"]') as HTMLButtonElement).click(),
    );
    expect(useLightboxStore.getState().items.map((v) => v.name)).toEqual([
      'render-2.png',
      'render-3.png',
      'final.png',
    ]);
  });
});
