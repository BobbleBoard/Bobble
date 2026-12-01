import { describe, expect, it } from 'vitest';
import { missingFor, windowsLine } from './sandbox-screen.js';

describe('the sandbox desktop tool says what an action is missing', () => {
  it('a screenshot needs nothing', () => {
    expect(missingFor({ action: 'screenshot' })).toBeNull();
  });
  it('a click needs where', () => {
    expect(missingFor({ action: 'click' })).toMatch(/needs x and y/);
    expect(missingFor({ action: 'click', x: 10, y: 20 })).toBeNull();
  });
  it('a drag needs where to let go', () => {
    expect(missingFor({ action: 'drag', x: 1, y: 2 })).toMatch(/x2 and y2/);
  });
  it('type needs text, key needs a key', () => {
    expect(missingFor({ action: 'type' })).toMatch(/needs text/);
    expect(missingFor({ action: 'key', key: '' })).toMatch(/ctrl\+l/);
    expect(missingFor({ action: 'key', key: 'Return' })).toBeNull();
  });
});

describe('the screen in words, for a model without vision', () => {
  it('each window with where it is, the focused one marked', () => {
    const line = windowsLine(
      [
        { title: 'Example Domain — Mozilla Firefox', x: 0, y: 75, w: 1280, h: 749 },
        { title: 'Terminal', x: 100, y: 100, w: 600, h: 400 },
      ],
      'Example Domain — Mozilla Firefox',
    );
    expect(line).toBe(
      ' Windows: "Example Domain — Mozilla Firefox" at 0,75 (1280×749), focused; "Terminal" at 100,100 (600×400).',
    );
  });
  it('says when nothing is open, and nothing from an agent too old to say', () => {
    expect(windowsLine([], '')).toContain(' No windows are open.');
    expect(windowsLine(undefined, undefined)).toBe('');
  });
});

describe('the bare desktop says how a program opens', () => {
  it('only when nothing but the desktop and its panel is showing', () => {
    const bare = windowsLine(
      [
        { title: 'Desktop', x: 0, y: 0, w: 1280, h: 800 },
        { title: 'xfce4-panel', x: 487, y: 751, w: 306, h: 49 },
      ],
      '',
    );
    expect(bare).toContain('`firefox-esr https://example.com &`');
    const open = windowsLine(
      [
        { title: 'Desktop', x: 0, y: 0, w: 1280, h: 800 },
        { title: 'Example Domain — Mozilla Firefox', x: 0, y: 75, w: 1280, h: 749 },
      ],
      '',
    );
    expect(open).not.toContain('firefox-esr');
  });
});
