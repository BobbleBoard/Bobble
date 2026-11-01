/**
 * The office viewer's chrome: Bobble's, not a full Office ribbon.
 *
 * The user (2026-11-01): "the 'show toolbar' shouldn't be there, you can have it just show
 * the tools by default, they don't conflict too much, may have to edit some things eg.
 * 'autosave' toggle doesn't need to be there and you may wish to stylize these into the
 * app style and make them more minimal, putting a bunch behind an 'advanced' toggle. also
 * pptx of course need a tray/panel to show the slides the bottom (collapsible via a
 * sticking out down arrow < rounded button) but also when the left sidebar is collapsed
 * … show the slides on the left side, still collapsible and able to be put on the bottom
 * if the user desires."
 *
 * Injected, so the vendored editors stay as they came. All five root their command strip
 * at `.ribbon`; sheets keeps `.ribbon-tabs` as a sibling. An older version collapsed the
 * strip behind a "Show toolbar" chip, which is gone along with its reserved row.
 */

/** Attribute on <html>: the rest of the commands are showing. */
export const ADVANCED_ATTR = 'data-pd-advanced';
/** Attribute on <html>: where the slides are (`left`, `bottom`, or `none` when tucked). */
export const TRAY_ATTR = 'data-pd-tray';

export function officeChromeCss(dark: boolean): string {
  const hover = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const active = dark ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.09)';
  const rule = dark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)';
  const handle = dark ? '#2c2c2e' : '#ffffff';
  const handleEdge = dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)';
  return `
/* What is not ours to show. */
.autosave-toggle, .qa-sep, #pd-toolbar-toggle { display: none !important; }
html:not([${ADVANCED_ATTR}]) .pd-adv { display: none !important; }

/* The command strip, one quiet line of tabs and one of tools. */
.ribbon, .ribbon-tabs { border-bottom: 0 !important; box-shadow: none !important; }
.ribbon-tabs {
  display: flex !important;
  align-items: center !important;
  height: 34px !important;
  min-height: 34px !important;
  padding: 0 8px !important;
  gap: 2px !important;
  overflow: hidden !important;
}
.ribbon-tabs .qa-btn {
  width: 26px !important;
  height: 26px !important;
  border-radius: 7px !important;
}
.ribbon-tabs .qa-btn:hover, .ribbon-tab:hover, #pd-advanced-toggle:hover { background: ${hover} !important; }
.ribbon-tab, #pd-advanced-toggle {
  appearance: none;
  height: 26px !important;
  padding: 0 10px !important;
  border: 0 !important;
  border-radius: 7px !important;
  background: transparent;
  color: inherit;
  font: 500 12px/26px inherit !important;
  white-space: nowrap;
  cursor: pointer;
  opacity: 0.72;
}
.ribbon-tab.active { background: ${active} !important; color: inherit !important; opacity: 1; }
.ribbon-tab.active::after { display: none !important; }
#pd-advanced-toggle { margin-left: 2px; }
html[${ADVANCED_ATTR}] #pd-advanced-toggle { opacity: 1; }

.ribbon-body {
  height: 40px !important;
  min-height: 40px !important;
  max-height: 40px !important;
  align-items: center !important;
  padding: 0 8px 6px !important;
  gap: 2px !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
  scrollbar-width: none;
  border-bottom: 0 !important;
}
.ribbon-body::-webkit-scrollbar { display: none; }
.ribbon-sep {
  align-self: center !important;
  height: 18px !important;
  margin: 0 4px !important;
  background: ${rule} !important;
}
.ribbon-group, .ribbon-group-items {
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  height: 32px !important;
  padding: 0 !important;
  gap: 2px !important;
}
.rb-big {
  flex-direction: row !important;
  height: 28px !important;
  padding: 0 7px !important;
  gap: 5px !important;
  border-radius: 7px !important;
  font-size: 12px !important;
  white-space: nowrap;
}
.rb-big svg { width: 16px !important; height: 16px !important; }
.rb-big:hover, .rb-col button:hover { background: ${hover} !important; }
.rb-col {
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  height: 28px !important;
  gap: 2px !important;
}
.rb-col > * { flex: none; }
.rb-clip-col { display: none !important; }

/* Scrollbars that keep out of the way, and a corner that is not white. */
::-webkit-scrollbar { width: 8px; height: 8px; background: transparent; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: ${rule}; border-radius: 4px; }
::-webkit-scrollbar-thumb:hover { background: ${handleEdge}; }
::-webkit-scrollbar-corner { background: transparent; }
.status-bar { border-top: 0 !important; }

/* THE SLIDES. On the left when there is room, along the bottom when there is not. */
html[${TRAY_ATTR}="none"] .slide-list,
html[${TRAY_ATTR}="none"] .thumb-resizer,
html[${TRAY_ATTR}="bottom"] .thumb-resizer { display: none !important; }
html[${TRAY_ATTR}="bottom"] [data-pd-tray-host] { flex-direction: column-reverse !important; }
html[${TRAY_ATTR}="bottom"] [data-pd-tray-host] > :not(.slide-list) { width: 100% !important; min-height: 0 !important; }
html[${TRAY_ATTR}="bottom"] .slide-list {
  display: flex !important;
  flex: none !important;
  flex-direction: row !important;
  gap: 8px;
  width: 100% !important;
  align-items: flex-start;
  height: 80px !important;
  padding: 10px 12px !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
  border-right: 0 !important;
  border-top: 1px solid ${handleEdge} !important;
}
html[${TRAY_ATTR}="bottom"] .slide-list .thumb { flex: none; margin: 0 !important; }
.slide-list { background: ${handle} !important; border-right: 1px solid ${handleEdge} !important; }
html[${TRAY_ATTR}="bottom"] .slide-list { border-right: 0 !important; }
.slide-list .thumb { background: transparent !important; border-width: 1px !important; border-color: ${rule} !important; border-radius: 6px !important; }
.slide-list .thumb.active { border-color: var(--accent, ${handleEdge}) !important; }

/* The tab sticking out of the tray's edge, and the one that moves it. */
.pd-tray-btn {
  position: fixed;
  z-index: 2147483000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid ${handleEdge};
  background: ${handle};
  color: inherit;
  cursor: pointer;
}
.pd-tray-btn:hover svg { opacity: 1; }
.pd-tray-btn svg { opacity: 0.72; }
.pd-tray-btn svg { width: 14px; height: 14px; }
`.trim();
}

/**
 * Injected into every editor view. Idempotent: it runs again on each in-app navigation
 * (new document, reload after save), and a second control would otherwise stack up.
 */
export function officeChromeScript(): string {
  return `
(() => {
  const ADV = ${JSON.stringify(ADVANCED_ATTR)};
  const TRAY = ${JSON.stringify(TRAY_ATTR)};
  const root = document.documentElement;
  document.getElementById('pd-toolbar-toggle')?.remove();
  root.removeAttribute('data-pd-toolbar');
  // TRADEMARK SWEEP.
  //
  // Apache-2.0 §6 grants no trademark rights, so the wordmark must not ship —
  // and selector-based hiding kept missing places it appears. It was hidden in
  // the ribbon, then reappeared in the ribbon's COLLAPSED dropdown, then again
  // in a floating bar over the slide canvas whose container is neither. Each
  // fix was correct and each was incomplete, because the rule was "hide these
  // containers" when the obligation is "this text must not be visible".
  //
  // So: match the text, hide the nearest thing that looks like a control. Runs
  // on every load and on DOM changes, since these bars mount lazily.
  const hide = (el) => el.style.setProperty('display', 'none', 'important');

  const sweep = () => {
    // 1. Anything that says it, wherever it lives.
    for (const el of document.querySelectorAll('button, [class*="entry"], [class*="tool"]')) {
      if (/genspark/i.test((el.textContent || '').trim())) hide(el);
    }
    // 2. The AI command set, and whatever bar exists only to hold it.
    //
    // Hiding the wordmark alone left "AI Beautify" and "AI Fact Check" sitting
    // in a floating bar over the slide — the same group, rendered somewhere the
    // container selectors did not reach. Every one of these buttons carries
    // .ai-entry, so walking up to the nearest ancestor whose visible children
    // are ALL .ai-entry finds the bar without needing to know its class. The
    // all-children test is what stops this from hiding a real toolbar that
    // merely happens to contain one AI button.
    for (const el of document.querySelectorAll('.ai-entry')) {
      hide(el);
      let node = el.parentElement;
      for (let depth = 0; node && depth < 4; depth++) {
        const kids = Array.from(node.children).filter(
          (c) => !/sep|spacer/i.test(c.className || ''),
        );
        if (kids.length > 0 && kids.every((c) => c.classList.contains('ai-entry'))) {
          hide(node);
          node = node.parentElement;
          continue;
        }
        break;
      }
    }
  };

  // WHAT ONE LINE OF TOOLS HOLDS. A person editing a slide or a page wants these; the
  // rest are a click away, under Advanced, exactly as the editors made them.
  const ESSENTIAL_TABS = /^(home|insert|file)$/i;
  const ADVANCED_GROUP = /paste|slide show|from current|from beginning|reuse|sensitivity|design ideas|arrange|replace|select all|find\\b/i;
  const tagAdvanced = () => {
    for (const tab of document.querySelectorAll('.ribbon-tab')) {
      const adv = !ESSENTIAL_TABS.test((tab.textContent || '').trim());
      // The tab in use stays, or its tools would have no name.
      tab.classList.toggle('pd-adv', adv && !tab.classList.contains('active'));
    }
    for (const group of document.querySelectorAll('.ribbon-group')) {
      group.classList.toggle('pd-adv', ADVANCED_GROUP.test((group.textContent || '').trim().slice(0, 60)));
    }
    // A separator separates: none first, and none beside a group that is not there.
    for (const body of document.querySelectorAll('.ribbon-body')) {
      let shown = false;
      for (const child of body.children) {
        if (child.classList.contains('ribbon-sep')) {
          const next = child.nextElementSibling;
          child.classList.toggle('pd-adv', !shown || !next || next.classList.contains('pd-adv'));
        } else if (!child.classList.contains('pd-adv')) {
          shown = true;
        }
      }
    }
  };
  const ensureAdvanced = () => {
    const strip = document.querySelector('.ribbon-tabs');
    if (!strip) return;
    let btn = document.getElementById('pd-advanced-toggle');
    if (btn && btn.parentElement !== strip) { btn.remove(); btn = null; }
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'pd-advanced-toggle';
      btn.type = 'button';
      btn.addEventListener('click', () => {
        if (root.hasAttribute(ADV)) root.removeAttribute(ADV);
        else root.setAttribute(ADV, '');
        btn.textContent = root.hasAttribute(ADV) ? 'Less' : 'Advanced';
        window.dispatchEvent(new Event('resize'));
      });
    }
    btn.textContent = root.hasAttribute(ADV) ? 'Less' : 'Advanced';
    // After the last tab the editor drew, wherever that is.
    const tabs = strip.querySelectorAll('.ribbon-tab');
    const last = tabs[tabs.length - 1];
    if (last && last.nextElementSibling !== btn) last.after(btn);
  };

  // THE SLIDES' TRAY. "auto" until the person places it.
  const SVG = (d) => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>';
  const CHEVRON = { down: 'M4 6l4 4 4-4', up: 'M4 10l4-4 4 4', left: 'M10 4L6 8l4 4', right: 'M6 4l4 4-4 4' };
  const DOCK = { toBottom: 'M2.5 3.5h11v9h-11zM2.5 9.5h11', toLeft: 'M2.5 3.5h11v9h-11zM6.5 3.5v9' };
  const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const place = () => read('pd-slides-tray', 'auto');
  const tucked = () => read('pd-slides-tray-tucked', '0') === '1';
  const side = () => { const p = place(); return p === 'auto' ? (innerWidth >= 900 ? 'left' : 'bottom') : p; };
  const button = (id, label) => {
    let b = document.getElementById(id);
    if (!b) {
      b = document.createElement('button');
      b.id = id;
      b.type = 'button';
      b.className = 'pd-tray-btn';
      b.setAttribute('aria-label', label);
      b.title = label;
      document.body.appendChild(b);
    }
    return b;
  };
  const layoutTray = () => {
    const list = document.querySelector('.slide-list') ||
      (window.__pdTrayHost && window.__pdTrayHost.isConnected ? window.__pdTrayHost.querySelector('.slide-list') : null);
    const hasSlides = !!document.querySelector('.thumb') || !!list;
    const handle = document.getElementById('pd-tray-handle');
    const dock = document.getElementById('pd-tray-dock');
    if (!hasSlides) { handle?.remove(); dock?.remove(); return; }
    if (list?.parentElement) {
      list.parentElement.setAttribute('data-pd-tray-host', '');
      window.__pdTrayHost = list.parentElement;
    }
    const where = side();
    const shown = tucked() ? 'none' : where;
    const was = root.getAttribute(TRAY);
    if (was !== shown) {
      root.setAttribute(TRAY, shown);
      window.dispatchEvent(new Event('resize'));
    }
    const h = button('pd-tray-handle', tucked() ? 'Show slides' : 'Hide slides');
    const d = button('pd-tray-dock', where === 'left' ? 'Put slides along the bottom' : 'Put slides on the left');
    d.innerHTML = SVG(where === 'left' ? DOCK.toBottom : DOCK.toLeft);
    h.onclick = () => { write('pd-slides-tray-tucked', tucked() ? '0' : '1'); layoutTray(); };
    d.onclick = () => { write('pd-slides-tray', where === 'left' ? 'bottom' : 'left'); layoutTray(); };
    const host = window.__pdTrayHost;
    const box = host ? host.getBoundingClientRect() : { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
    const edge = (el, s) => Object.assign(el.style, s);
    if (where === 'bottom') {
      const tray = tucked() || !list ? 0 : list.getBoundingClientRect().height;
      // One pixel over the tray's edge: the tab covers the line, and the two are one shape.
      const bottom = box.bottom - tray + (tucked() ? 0 : 1);
      const mid = (box.left + box.right) / 2;
      h.innerHTML = SVG(tucked() ? CHEVRON.up : CHEVRON.down);
      edge(h, { left: (mid - 22) + 'px', top: (bottom - 18) + 'px', width: '44px', height: '18px', borderRadius: '9px 9px 0 0', borderBottom: '0' });
      edge(d, { left: (mid + 26) + 'px', top: (bottom - 18) + 'px', width: '22px', height: '18px', borderRadius: '9px 9px 0 0', borderBottom: '0' });
    } else {
      const left = tucked() || !list ? box.left : list.getBoundingClientRect().right - 1;
      const mid = (box.top + box.bottom) / 2;
      h.innerHTML = SVG(tucked() ? CHEVRON.right : CHEVRON.left);
      edge(h, { left: left + 'px', top: (mid - 22) + 'px', width: '18px', height: '44px', borderRadius: '0 9px 9px 0', borderLeft: '0', borderBottom: '' });
      edge(d, { left: left + 'px', top: (mid + 26) + 'px', width: '18px', height: '22px', borderRadius: '0 9px 9px 0', borderLeft: '0', borderBottom: '' });
    }
    // Never over what is being edited in a very short view.
    h.style.display = d.style.display = innerHeight < 160 ? 'none' : '';
  };

  const tidy = () => { sweep(); tagAdvanced(); ensureAdvanced(); layoutTray(); };
  tidy();
  if (!window.__pdChromeObserver) {
    let pending = false;
    window.__pdChromeObserver = new MutationObserver((records) => {
      // Our own controls moving are not news.
      if (records.every((r) => r.target instanceof Element && r.target.closest('.pd-tray-btn'))) return;
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; window.__pdTidy?.(); });
    });
    window.__pdChromeObserver.observe(document.documentElement, { childList: true, subtree: true });
    addEventListener('resize', () => window.__pdTidy?.());
  }
  window.__pdTidy = tidy;
})();
`.trim();
}
