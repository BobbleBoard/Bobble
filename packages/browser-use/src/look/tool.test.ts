import { describe, expect, it } from 'vitest';
import type { BrowserBridge } from '../bridge-client.js';
import { bridgeBackend } from './tool.js';

describe("see in the app's browser", () => {
  it('renders in its own hidden view at the asked size, never the visible agent tab', async () => {
    // MEASURED 2026-11-21: every page was judged at the canvas pane's 439 px and
    // `--width` did nothing, because `see` drove the agent's own tab.
    const calls: { method: string; params: Record<string, unknown> }[] = [];
    const bridge = {
      request: async (method: string, params: Record<string, unknown> = {}) => {
        calls.push({ method, params });
        return method === 'evaluate' ? '{}' : {};
      },
    } as unknown as BrowserBridge;
    await bridgeBackend(bridge).measure('file:///w/index.html', {
      width: 390,
      height: 844,
      click: 'Split',
      fill: 'Bill=50',
      waitMs: 0,
    });
    expect(calls[0]).toEqual({
      method: 'navigate',
      params: { url: 'file:///w/index.html', view: 'look', width: 390, height: 844 },
    });
    expect(calls.length).toBeGreaterThan(3);
    for (const c of calls) expect(c.params.view).toBe('look');
  });
});
