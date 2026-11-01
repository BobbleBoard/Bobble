import { describe, expect, it } from 'vitest';
import { ADVANCED_ATTR, officeChromeCss, officeChromeScript, TRAY_ATTR } from './office-chrome';

describe('the office viewer’s chrome', () => {
  it('the tools are always there, and AutoSave is not', () => {
    const css = officeChromeCss(true);
    expect(css).toContain('.autosave-toggle');
    expect(css).not.toContain('data-pd-toolbar');
    expect(officeChromeScript()).not.toContain('Show toolbar');
  });
  it('the rest of the commands wait behind Advanced', () => {
    expect(officeChromeCss(false)).toContain(`html:not([${ADVANCED_ATTR}]) .pd-adv`);
    expect(officeChromeScript()).toContain("'Advanced'");
  });
  it('the slides can be left, along the bottom, or tucked', () => {
    const css = officeChromeCss(false);
    for (const place of ['bottom', 'none']) expect(css).toContain(`[${TRAY_ATTR}="${place}"]`);
    const script = officeChromeScript();
    expect(script).toContain('Hide slides');
    expect(script).toContain('Put slides along the bottom');
  });
  it('the script parses, as it is injected as text', () => {
    expect(() => new Function(officeChromeScript())).not.toThrow();
  });
  it('the corner of a scroller is not left white', () => {
    expect(officeChromeCss(true)).toContain(
      '::-webkit-scrollbar-corner { background: transparent; }',
    );
  });
});
