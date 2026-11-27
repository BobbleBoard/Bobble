import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { click, render } from '../test-utils.tsx';
import { CanvasTabs, tabListSubtitle } from './canvas-tabs.tsx';
import { CanvasController } from './controller.ts';

function seededController(): CanvasController {
  let n = 0;
  const c = new CanvasController({
    idFactory: () => {
      n += 1;
      return `t${n}`;
    },
  });
  c.openTab({ kind: 'browser', title: 'New tab' });
  c.openTab({
    kind: 'svg',
    title: 'Chart',
    artifact: { id: 's', content: { kind: 'svg', text: '<svg><rect/></svg>' } },
  });
  c.openTab({ kind: 'image', title: 'Render', mediaSrc: 'a.png', mediaType: 'PNG' });
  return c;
}

describe('CanvasTabs', () => {
  it('renders a tab per controller tab with its label', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    const labels = [...container.querySelectorAll('.pd-canvas-tab-label')].map(
      (n) => n.textContent,
    );
    expect(labels).toEqual(['New tab', 'Chart', 'Render']);
    // Last-opened is active and its (media) surface is mounted.
    expect(
      container.querySelector('.pd-canvas-tab[data-active] .pd-canvas-tab-label')?.textContent,
    ).toBe('Render');
    expect(container.querySelector('.pd-media')).toBeTruthy();
  });

  it('focuses a tab on click and swaps the surface', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    const svgTabMain = container.querySelectorAll('.pd-canvas-tab-main')[1];
    await click(svgTabMain ?? null);
    expect(c.getState().activeTabId).toBe('t2');
    expect(container.querySelector('.pd-canvas-svg')).toBeTruthy();
    expect(container.querySelector('.pd-media')).toBeNull();
  });

  it('pulses a tab whose file changed under it, once per change', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    expect(container.querySelector('[data-testid="canvas-tab-updated"]')).toBeNull();
    await act(async () => {
      c.updateTab('t3', { updatedAt: 1000 });
    });
    const first = container.querySelector('[data-testid="canvas-tab-updated"]');
    expect(first).toBeTruthy();
    // A second change re-keys the element (so its animation replays); the
    // old node is gone, a new one stands in the same place.
    await act(async () => {
      c.updateTab('t3', { updatedAt: 2000 });
    });
    const second = container.querySelector('[data-testid="canvas-tab-updated"]');
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    expect(container.querySelectorAll('[data-testid="canvas-tab-updated"]')).toHaveLength(1);
  });

  it('closes a tab from its close control', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    await click(container.querySelector('.pd-canvas-tab-close'));
    expect(c.getState().tabs.map((t) => t.id)).toEqual(['t2', 't3']);
  });

  it('+ opens a menu and picks a new tab kind', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    // The + is a menu trigger now (round-8 #10) — no tab until a kind is picked.
    await click(container.querySelector('.pd-canvas-newtab'));
    const labels = [...container.querySelectorAll('.pd-canvas-menu-anchor .pd-menu-item')].map(
      (n) => n.textContent,
    );
    expect(labels).toEqual(['Files⌘P', 'Browser⌘T', 'Terminal', 'Background tasks']);
    const browser = [...container.querySelectorAll('.pd-menu-item')].find((n) =>
      n.textContent?.includes('Browser'),
    );
    await click(browser ?? null);
    expect(c.getState().tabs).toHaveLength(4);
    expect(c.getState().tabs[3]?.kind).toBe('browser');
  });

  it('renders each + menu row as ONE full-width interactive element with the shortcut inside it', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    await click(container.querySelector('.pd-canvas-newtab'));
    const rows = [...container.querySelectorAll('.pd-canvas-popmenu .pd-menu-item')];
    expect(rows).toHaveLength(4);
    // Every row IS the button/menuitem — the whole row (not just the label) is
    // the hit target, so there is no dead zone on the right.
    for (const row of rows) {
      expect(row.tagName).toBe('BUTTON');
      expect(row.getAttribute('role')).toBe('menuitem');
    }
    // The ⌘P shortcut lives INSIDE the same clickable Files row (right-aligned),
    // not in a separate non-clickable shortcut/whitespace zone.
    const files = rows.find((r) => r.textContent?.includes('Files'));
    const hint = files?.querySelector('.pd-menu-hint');
    expect(hint?.textContent).toBe('⌘P');
    expect(files?.contains(hint ?? null)).toBe(true);
  });

  it('shows the 4 new-tab options directly in the empty state (no + click needed)', async () => {
    const c = new CanvasController({ idFactory: () => 'e1' });
    const { container } = await render(<CanvasTabs controller={c} />);
    const home = container.querySelector('.pd-canvas-empty--home');
    expect(home).toBeTruthy();
    expect(home?.querySelector('.pd-canvas-empty-icon svg')).toBeTruthy();
    expect(container.querySelector('.pd-canvas-empty-title')?.textContent).toBe(
      'Nothing on the canvas yet',
    );
    expect(container.querySelector('.pd-canvas-empty-sub')).toBeTruthy();
    // The SAME 4 actions as the `+` menu are presented up-front (shared list),
    // each a full-width row with its shortcut inside it.
    const actions = [...container.querySelectorAll('.pd-canvas-empty-action')];
    expect(actions.map((n) => n.textContent)).toEqual([
      'Files⌘P',
      'Browser⌘T',
      'Terminal',
      'Background tasks',
    ]);
    // No `+` control is needed in the empty state (it stays for the tab strip).
    expect(container.querySelector('.pd-canvas-empty .pd-canvas-newtab')).toBeNull();
  });

  it('opens each surface from its empty-state option (Files → file tree, Terminal → terminal)', async () => {
    const c = new CanvasController({ idFactory: () => 'ft' });
    const { container } = await render(<CanvasTabs controller={c} />);
    // "Files" opens the full-canvas file tree surface, NOT a blank "untitled" file.
    const files = [...container.querySelectorAll('.pd-canvas-empty-action')].find((n) =>
      n.textContent?.includes('Files'),
    );
    await click(files ?? null);
    expect(c.getState().tabs).toHaveLength(1);
    expect(c.getState().tabs[0]?.kind).toBe('filetree');
    expect(c.getState().tabs.some((t) => t.kind === 'file')).toBe(false);
    expect(container.querySelector('.pd-canvas-filetree .pd-file-tree')).toBeTruthy();
  });

  it('empty-state option creates a tab of that kind (Terminal)', async () => {
    const c = new CanvasController({ idFactory: () => 't1' });
    const { container } = await render(<CanvasTabs controller={c} />);
    const terminal = [...container.querySelectorAll('.pd-canvas-empty-action')].find((n) =>
      n.textContent?.includes('Terminal'),
    );
    await click(terminal ?? null);
    expect(c.getState().tabs).toHaveLength(1);
    expect(c.getState().tabs[0]?.kind).toBe('terminal');
  });

  it('empty-state option routes the chosen kind through onNewTab when wired', async () => {
    const c = new CanvasController({ idFactory: () => 't1' });
    const onNewTab = vi.fn();
    const { container } = await render(<CanvasTabs controller={c} onNewTab={onNewTab} />);
    const browser = [...container.querySelectorAll('.pd-canvas-empty-action')].find((n) =>
      n.textContent?.includes('Browser'),
    );
    await click(browser ?? null);
    expect(onNewTab).toHaveBeenCalledWith('browser');
    // The handler owns creation → the canvas does not open a tab itself.
    expect(c.getState().tabs).toHaveLength(0);
  });

  it('renders the file tree in a filetree surface and routes a file pick to onFileTreeSelect', async () => {
    const c = new CanvasController({ idFactory: () => 'ft' });
    c.openTab({
      kind: 'filetree',
      title: 'Files',
      fileTreeRootLabel: 'proj',
      fileTree: [{ name: 'a.ts', path: 'a.ts', kind: 'file' }],
    });
    const onFileTreeSelect = vi.fn();
    const { container } = await render(
      <CanvasTabs controller={c} handlers={{ onFileTreeSelect }} />,
    );
    expect(container.querySelector('.pd-canvas-filetree')).toBeTruthy();
    await click(container.querySelector('.pd-file-tree-row[data-kind="file"]'));
    expect(onFileTreeSelect).toHaveBeenCalledWith('ft', expect.objectContaining({ path: 'a.ts' }));
  });

  it('hides the tab-bar Copy control on a browser tab (round-10 #3)', async () => {
    const c = new CanvasController({ idFactory: () => 'b1' });
    c.openTab({ kind: 'browser', title: 'Example', url: 'https://example.com' });
    const { container } = await render(<CanvasTabs controller={c} />);
    // A browser tab exposes no Copy control even with a URL set.
    expect(container.querySelector('[aria-label="Copy"]')).toBeNull();
  });

  it('fires onMenuOpenChange when the + menu opens and closes', async () => {
    const c = seededController();
    const onMenuOpenChange = vi.fn();
    const { container } = await render(
      <CanvasTabs controller={c} onMenuOpenChange={onMenuOpenChange} />,
    );
    await click(container.querySelector('.pd-canvas-newtab'));
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);
    // Picking an item closes the menu → onMenuOpenChange(false).
    const terminal = [...container.querySelectorAll('.pd-menu-item')].find((n) =>
      n.textContent?.includes('Terminal'),
    );
    await click(terminal ?? null);
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('renders a live subagent tab and fires onSubagentSelect on a row click', async () => {
    const c = new CanvasController({ idFactory: () => 'sa' });
    c.openTab({
      kind: 'subagent',
      title: 'Background tasks',
      subagents: [
        { id: 'w1', name: 'Research', step: 'Reading files…', status: 'running' },
        { id: 'w2', name: 'Refactor', step: 'Done', status: 'done' },
      ],
    });
    const onSubagentSelect = vi.fn();
    const { container } = await render(
      <CanvasTabs controller={c} handlers={{ onSubagentSelect }} />,
    );
    // Running first, then finished — the panel's order is by state, not by list order.
    const rows = [...container.querySelectorAll('.pd-bgt-item')];
    expect(rows.map((r) => r.querySelector('.pd-bgt-title')?.textContent)).toEqual([
      'Research',
      'Refactor',
    ]);
    // The eye opens its chat (no in-panel view handler here: the app's select).
    await click(rows[0]?.querySelector('[data-testid="bg-task-view-w1"]') ?? null);
    expect(onSubagentSelect).toHaveBeenCalledWith('sa', 'w1');
    // Anywhere else on the row unfolds it in place.
    await click(rows[0]?.querySelector('.pd-bgt-main') ?? null);
    expect(container.querySelector('[data-testid="bg-task-detail-w1"]')).not.toBeNull();

    // Live update: pushing new SubagentItem[] via the controller re-renders rows.
    await act(async () => {
      c.updateTab('sa', {
        subagents: [{ id: 'w1', name: 'Research', step: 'Summarizing…', status: 'running' }],
      });
    });
    const stepText = container.querySelector('.pd-bgt-step')?.textContent;
    expect(stepText).toBe('Summarizing…');
  });

  it('opens a subagent tab from the + menu', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    await click(container.querySelector('.pd-canvas-newtab'));
    const subagents = [...container.querySelectorAll('.pd-menu-item')].find((n) =>
      n.textContent?.includes('Background tasks'),
    );
    await click(subagents ?? null);
    expect(c.getState().tabs[3]?.kind).toBe('subagent');
  });

  it('+ menu routes the chosen kind through onNewTab', async () => {
    const c = seededController();
    const onNewTab = vi.fn();
    const { container } = await render(<CanvasTabs controller={c} onNewTab={onNewTab} />);
    await click(container.querySelector('.pd-canvas-newtab'));
    const terminal = [...container.querySelectorAll('.pd-menu-item')].find((n) =>
      n.textContent?.includes('Terminal'),
    );
    await click(terminal ?? null);
    expect(onNewTab).toHaveBeenCalledWith('terminal');
    // The handler owns creation → the canvas does not open a tab itself.
    expect(c.getState().tabs).toHaveLength(3);
  });

  it('places the new-tab + at the RIGHTMOST of the tab strip (after all tabs), not adjacent to the active tab', async () => {
    const c = seededController(); // active is the last (image "Render") tab
    const { container } = await render(<CanvasTabs controller={c} />);
    // Exactly ONE + and it is NOT nested inside any tab slot (it used to sit in
    // the active tab's slot — now it's a standalone element after the strip).
    const plus = container.querySelector('.pd-canvas-newtab');
    expect(plus).toBeTruthy();
    expect(container.querySelectorAll('.pd-canvas-newtab')).toHaveLength(1);
    expect(plus?.closest('.pd-canvas-tab-slot')).toBeNull();

    // Order within the tab bar: [tab list] → [ + ] → [panel controls]. The + is
    // a direct child of the bar AFTER the whole scrolling tab list.
    const kids = [...(container.querySelector('.pd-canvas-tabbar')?.children ?? [])];
    const viewportIdx = kids.findIndex((n) => n.classList.contains('pd-canvas-tablist-viewport'));
    const plusIdx = kids.findIndex((n) => n.querySelector('.pd-canvas-newtab') !== null);
    const controlsIdx = kids.findIndex((n) => n.classList.contains('pd-canvas-tabbar-controls'));
    expect(viewportIdx).toBeGreaterThanOrEqual(0);
    expect(plusIdx).toBeGreaterThan(viewportIdx);
    expect(controlsIdx).toBeGreaterThan(plusIdx);

    // Focusing another tab does NOT move the + (no longer per-active-tab).
    await click(container.querySelector('.pd-canvas-tab-main'));
    expect(container.querySelectorAll('.pd-canvas-newtab')).toHaveLength(1);
    expect(container.querySelector('.pd-canvas-newtab')?.closest('.pd-canvas-tab-slot')).toBeNull();
  });

  it('omits the tab-strip + when there are no tabs (the empty home state owns new-tab)', async () => {
    const c = new CanvasController({ idFactory: () => 'e1' });
    const { container } = await render(<CanvasTabs controller={c} />);
    // No tabs → no tab-strip +, but the empty-state action list is present.
    expect(container.querySelector('.pd-canvas-tabbar .pd-canvas-newtab')).toBeNull();
    expect(container.querySelectorAll('.pd-canvas-empty-action')).toHaveLength(4);
  });

  it('renders the per-kind operation bar for the active tab', async () => {
    const c = seededController(); // active image tab → media operation bar
    const { container } = await render(<CanvasTabs controller={c} />);
    const opbar = container.querySelector('.pd-canvas-opbar');
    expect(opbar?.getAttribute('data-kind')).toBe('image');
    expect(opbar?.querySelector('.pd-media-title')?.textContent).toContain('Render');

    // Switch to the browser tab → browser operation bar (URL + nav).
    await click(container.querySelector('.pd-canvas-tab-main'));
    expect(container.querySelector('.pd-canvas-opbar[data-kind="browser"]')).toBeTruthy();
    expect(container.querySelector('.pd-canvas-opbar .pd-browser-url')).toBeTruthy();
  });

  it('routes the operation-bar media download through the handler contract', async () => {
    const c = seededController(); // active image tab
    const onMediaDownload = vi.fn();
    const { container } = await render(
      <CanvasTabs controller={c} handlers={{ onMediaDownload }} />,
    );
    await click(container.querySelector('.pd-canvas-opbar .pd-media-download button'));
    expect(onMediaDownload).toHaveBeenCalledWith('t3', 'PNG');
  });

  it('drops the fullscreen, ›› minimize, and left-sidebar controls from the bar', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    expect(container.querySelector('[aria-label="Expand to fullscreen"]')).toBeNull();
    expect(container.querySelector('[aria-label="Restore size"]')).toBeNull();
    expect(container.querySelector('[aria-label="Minimize canvas"]')).toBeNull();
    expect(container.querySelector('[aria-label="Toggle sidebar"]')).toBeNull();
  });

  it('panel-toggle shows an X (Close) when open and emits onCollapse', async () => {
    const c = seededController();
    const onCollapse = vi.fn();
    const { container } = await render(<CanvasTabs controller={c} onCollapse={onCollapse} />);
    // Open canvas → the toggle is a "Close canvas panel" control (X glyph, #16).
    await click(container.querySelector('[aria-label="Close canvas panel"]'));
    expect(onCollapse).toHaveBeenCalledTimes(1);
    // The app owns the slide; internal collapsed state is untouched.
    expect(c.getState().collapsed).toBe(false);
  });

  it('panel-toggle collapses to the restore rail (panel icon) when onCollapse is not wired', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    await click(container.querySelector('[aria-label="Close canvas panel"]'));
    expect(c.getState().collapsed).toBe(true);
    expect(container.querySelector('.pd-canvas-tabs--collapsed')).toBeTruthy();
    // The rail reopens the panel (panel icon → open).
    await click(container.querySelector('[aria-label="Open canvas panel"]'));
    expect(c.getState().collapsed).toBe(false);
  });

  it('panel-toggle glyph follows the app-owned panelOpen prop', async () => {
    const c = seededController();
    const { container, rerender } = await render(
      <CanvasTabs controller={c} panelOpen onCollapse={() => {}} />,
    );
    expect(container.querySelector('[aria-label="Close canvas panel"]')).toBeTruthy();
    await rerender(<CanvasTabs controller={c} panelOpen={false} onCollapse={() => {}} />);
    expect(container.querySelector('[aria-label="Open canvas panel"]')).toBeTruthy();
  });

  it('toggles a markdown file tab between rendered prose and raw source', async () => {
    const c = new CanvasController({ idFactory: () => 'f1' });
    c.openTab({
      kind: 'file',
      title: 'Doc',
      filePath: 'README.md',
      artifact: { id: 'a', filename: 'README.md', content: { kind: 'markdown', text: '# Hello' } },
    });
    const { container } = await render(<CanvasTabs controller={c} />);
    // Markdown defaults to rendered → prose, and the filename is NOT duplicated
    // in the surface (only the op-bar breadcrumb names it — #12).
    expect(container.querySelector('.pd-canvas-markdown')).toBeTruthy();
    expect(container.querySelector('.pd-file-name')).toBeNull();
    // Switch to Raw → the CodeMirror source viewer.
    const raw = [...container.querySelectorAll('.pd-segment')].find((n) => n.textContent === 'Raw');
    await click(raw ?? null);
    expect(container.querySelector('.cm-editor')).toBeTruthy();
  });

  it("copies a file tab's content from ONE Copy in its operation bar, beside Open", async () => {
    const c = new CanvasController({ idFactory: () => 'f1' });
    c.openTab({
      kind: 'file',
      title: 'data.json',
      filePath: '/w/data.json',
      artifact: { id: 'a', filename: 'data.json', content: { kind: 'code', text: '{"a":1}' } },
    });
    const onCopy = vi.fn();
    const { container } = await render(<CanvasTabs controller={c} onCopy={onCopy} />);
    // One copy control, in the operation bar — not in the tab strip, not inside the file.
    const copies = container.querySelectorAll('[aria-label="Copy"], [aria-label="Copy code"]');
    expect(copies).toHaveLength(1);
    const copyBtn = container.querySelector('.pd-canvas-opbar [aria-label="Copy"]');
    expect(copyBtn).toBeTruthy();
    expect(container.querySelector('.pd-canvas-tabbar [aria-label="Copy"]')).toBeNull();
    await click(copyBtn);
    expect(onCopy).toHaveBeenCalledWith('{"a":1}');
    // Feedback: the control now reads "Copied".
    expect(container.querySelector('[aria-label="Copied"]')).toBeTruthy();
  });

  it('offers no pop-out button unless the app asks for one', async () => {
    const { container } = await render(<CanvasTabs controller={seededController()} />);
    expect(container.querySelector('[aria-label="Pop out to a window"]')).toBeNull();
  });

  it('routes browser navigation through the handler contract', async () => {
    const c = new CanvasController({ idFactory: () => 'b1' });
    c.openTab({ kind: 'browser', title: 'New tab' });
    const onSurfaceMount = vi.fn();
    await render(<CanvasTabs controller={c} handlers={{ onSurfaceMount }} />);
    // The active browser tab reports its native mount slot keyed by (tabId, kind).
    expect(onSurfaceMount).toHaveBeenCalledWith('b1', 'browser', expect.anything());
  });
});

/*
 * THE TAB LIST AND ONE TAB AT A TIME (the user, 2026-11-26, D31): a dropdown of
 * every tab just left of +, beside a strip that still scrolls; and when only one
 * tab fits, that tab alone with the dropdown as the way to change.
 */
describe('CanvasTabs: the tab list (D31)', () => {
  it('sits just left of + and lists every tab, the selected one marked', async () => {
    const c = seededController();
    const { container } = await render(<CanvasTabs controller={c} />);
    const kids = [...(container.querySelector('.pd-canvas-tabbar')?.children ?? [])];
    const listIdx = kids.findIndex((n) =>
      n.querySelector('[data-testid="canvas-tab-menu-button"]'),
    );
    const plusIdx = kids.findIndex((n) => n.querySelector('.pd-canvas-newtab'));
    expect(listIdx).toBeGreaterThan(0);
    expect(plusIdx).toBe(listIdx + 1);
    await click(container.querySelector('[data-testid="canvas-tab-menu-button"]'));
    const rows = [...container.querySelectorAll('[data-testid="canvas-tab-menu-row"]')];
    expect(rows.map((r) => r.querySelector('.pd-canvas-tabmenu-title')?.textContent)).toEqual([
      'New tab',
      'Chart',
      'Render',
    ]);
    expect(rows.map((r) => r.hasAttribute('data-current'))).toEqual([false, false, true]);
    expect(rows[2]?.querySelector('[role="menuitemradio"]')?.getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('picks a tab and closes; closes a tab from its row and stays open; Escape closes', async () => {
    const c = seededController();
    const onMenuOpenChange = vi.fn();
    const { container } = await render(
      <CanvasTabs controller={c} onMenuOpenChange={onMenuOpenChange} />,
    );
    const button = container.querySelector('[data-testid="canvas-tab-menu-button"]');
    await click(button);
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);
    await click(
      container.querySelectorAll(
        '[data-testid="canvas-tab-menu-row"] .pd-canvas-tabmenu-main',
      )[1] ?? null,
    );
    expect(c.getState().activeTabId).toBe('t2');
    expect(container.querySelector('[data-testid="canvas-tab-menu"]')).toBeNull();
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(false);

    await click(button);
    await click(
      container.querySelectorAll(
        '[data-testid="canvas-tab-menu-row"] .pd-canvas-tabmenu-close',
      )[0] ?? null,
    );
    expect(c.getState().tabs.map((t) => t.id)).toEqual(['t2', 't3']);
    expect(container.querySelectorAll('[data-testid="canvas-tab-menu-row"]')).toHaveLength(2);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[data-testid="canvas-tab-menu"]')).toBeNull();
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('gives the native views back when the last tab is closed from the list', async () => {
    const c = new CanvasController({ idFactory: () => 'only' });
    c.openTab({ kind: 'browser', title: 'Docs' });
    const onMenuOpenChange = vi.fn();
    const { container } = await render(
      <CanvasTabs controller={c} onMenuOpenChange={onMenuOpenChange} />,
    );
    await click(container.querySelector('[data-testid="canvas-tab-menu-button"]'));
    await click(container.querySelector('.pd-canvas-tabmenu-close'));
    expect(c.getState().tabs).toHaveLength(0);
    expect(container.querySelector('[data-testid="canvas-tab-menu-button"]')).toBeNull();
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('says where each tab lives', () => {
    const tab = { id: 'x', kind: 'file' as const, title: 'LIST.md' };
    expect(tabListSubtitle({ ...tab, subtitle: 'Sales CSV' })).toBe('Sales CSV');
    expect(tabListSubtitle({ ...tab, filePath: '/Users/someone/notes/LIST.md' })).toBe('~/notes');
    expect(tabListSubtitle({ ...tab, filePath: '/home/someone/a/b/c/d/LIST.md' })).toBe('…/c/d');
    expect(tabListSubtitle({ ...tab, filePath: '/tmp/LIST.md' })).toBe('/tmp');
    expect(tabListSubtitle({ ...tab, filePath: '/tmp/proj/scripts/run.sh' })).toBe(
      '…/proj/scripts',
    );
    expect(tabListSubtitle({ ...tab, kind: 'browser', url: 'https://example.com/docs/' })).toBe(
      'example.com/docs',
    );
    expect(tabListSubtitle({ ...tab, kind: 'browser', url: 'about:blank' })).toBeUndefined();
    expect(tabListSubtitle(tab)).toBeUndefined();
  });

  it('shows the selected tab alone when two do not fit, and the strip again when they do', async () => {
    // jsdom has no layout: the strip's and the tabs' widths are given here.
    let room = 200;
    const width = (el: HTMLElement): number =>
      el.classList.contains('pd-canvas-tablist') ? room : 0;
    const client = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const offset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return width(this);
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('pd-canvas-tab-slot') ? 150 : 0;
      },
    });
    try {
      const c = seededController();
      const { container } = await render(<CanvasTabs controller={c} />);
      const list = container.querySelector('.pd-canvas-tablist') as HTMLElement;
      expect(list.hasAttribute('data-single')).toBe(true);
      const slots = [...list.querySelectorAll('.pd-canvas-tab-slot')];
      expect(slots.map((s) => s.hasAttribute('data-measure'))).toEqual([true, true, false]);
      expect(slots.map((s) => s.hasAttribute('inert'))).toEqual([true, true, false]);
      expect(container.querySelector('.pd-canvas-tabfade')).toBeNull();
      // Picked from the list: that tab is the one shown.
      await click(container.querySelector('[data-testid="canvas-tab-menu-button"]'));
      await click(
        container.querySelectorAll(
          '[data-testid="canvas-tab-menu-row"] .pd-canvas-tabmenu-main',
        )[0] ?? null,
      );
      const after = [...list.querySelectorAll('.pd-canvas-tab-slot')];
      expect(after.map((s) => s.hasAttribute('data-measure'))).toEqual([false, true, true]);
      // Room for two: the strip again.
      room = 400;
      await act(async () => {
        list.dispatchEvent(new Event('scroll'));
      });
      expect(list.hasAttribute('data-single')).toBe(false);
      expect(list.querySelectorAll('.pd-canvas-tab-slot[data-measure]')).toHaveLength(0);
    } finally {
      if (client) Object.defineProperty(HTMLElement.prototype, 'clientWidth', client);
      if (offset) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offset);
    }
  });
});
