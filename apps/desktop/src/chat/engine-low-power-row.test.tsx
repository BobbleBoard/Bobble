// @vitest-environment jsdom
/**
 * LOW POWER FROM THE ENGINE MENU. The user (2026-10-22): "low power mode should
 * be easily toggleable from the gpu icon in the top left". The switch is the
 * Settings power mode: on is "Stay light", off is Adaptive.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
(window as unknown as { piDesktop: unknown }).piDesktop = {
  invoke: vi.fn(async () => undefined),
  onEvent: () => () => {},
};

const { LowPowerRow } = await import('./EngineMenu');
const { useSettingsStore } = await import('../state/settings-store');

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function setUp(powerMode: 'auto' | 'full' | 'low') {
  const seen: string[] = [];
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, powerMode },
    update: async ({ powerMode: next }) => {
      if (next !== undefined) seen.push(next);
      useSettingsStore.setState((x) => ({
        settings: { ...x.settings, ...(next !== undefined ? { powerMode: next } : {}) },
      }));
    },
  }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<LowPowerRow />));
  return seen;
}

const row = () => host?.querySelector('[data-testid="engine-low-power"]');
async function flip(): Promise<void> {
  const box = host?.querySelector('[data-testid="engine-low-power-switch"]');
  if (!(box instanceof HTMLElement)) throw new Error('no Low power switch');
  await act(async () => {
    box.click();
  });
}

describe('the Low power switch', () => {
  it('turns low power off to Adaptive, and back on', async () => {
    const seen = setUp('low');
    expect(row()?.getAttribute('data-on')).toBe('yes');
    await flip();
    expect(useSettingsStore.getState().settings.powerMode).toBe('auto');
    expect(row()?.getAttribute('data-on')).toBe('no');
    await flip();
    expect(seen).toEqual(['auto', 'low']);
    expect(row()?.textContent).toContain('never under 30 tok/s');
  });

  it('reads Full speed as off', () => {
    setUp('full');
    expect(row()?.getAttribute('data-on')).toBe('no');
    expect(row()?.textContent).toContain('Full speed, always.');
  });
});
