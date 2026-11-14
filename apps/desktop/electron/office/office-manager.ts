/**
 * Office-editor manager: one `WebContentsView` per office canvas tab, backed by
 * the vendored GenOffice editors (vendor/genoffice, Apache-2.0).
 *
 * This is browser-manager.ts's twin. The canvas already knows how to overlay a
 * native view at a renderer-reported rect and hide it on tab switch; an office
 * tab is that same machinery pointed at an editor view instead of a web page.
 * The blank-pane recovery below is copied deliberately rather than abstracted —
 * see the note on `setBoundsFor`.
 *
 * The seam is loaded LAZILY and its absence is not fatal. A build without
 * `vendor/genoffice/embed/out` still runs; office tabs simply report
 * unavailable and the canvas falls back to the read-only mammoth preview. That
 * matters because the vendored tree is a fork of a fast-moving upstream, and a
 * broken vendor build should degrade the office feature, not brick the app.
 */
import { existsSync, type FSWatcher, watch as fsWatch, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve as resolvePath } from 'node:path';
import { createIpcEventSender, createLogger } from '@bobble/shared';
import { app, BrowserWindow, type WebContents, type WebContentsView } from 'electron';
import type { AppEventMap } from '../ipc-contract';
import { officeChromeCss, officeChromeScript } from './office-chrome';
import type { OfficeBounds, OfficeKind } from './office-contract';
import { swapCss } from './office-css-swap';
import { type OfficeThemeTokens, officeThemeCss } from './office-theme';

const log = createLogger('desktop:office');
const requireCjs = createRequire(import.meta.url);
const events = createIpcEventSender<AppEventMap>();

/** mtime + size — enough to tell "the file was rewritten" from a no-op event. */
interface FileStamp {
  mtimeMs: number;
  size: number;
}

interface Entry {
  view: WebContentsView;
  owner: WebContents;
  visible: boolean;
  kind: OfficeKind;
  filePath: string;
  /** Last size pushed, so a reflow is forced only on a real size change and not
   * on the scroll/focus churn that also re-emits bounds. */
  lastW: number;
  lastH: number;
  /** Last bounds pushed — re-applied to the fresh editor after a reload. */
  lastBounds?: OfficeBounds;
  /**
   * Watcher on the file's DIRECTORY, not the file: every edit the pipeline
   * makes is a temp file + `os.replace`, which swaps the inode out from under
   * a watch on the file itself (the first edit would be the last one seen).
   */
  watcher?: FSWatcher;
  /** The stamp of the file as the editor last loaded it. */
  loaded?: FileStamp;
  reloadTimer?: NodeJS.Timeout;
  reloading?: boolean;
  /** A change landed mid-reload: go again when this one has settled. */
  reloadAgain?: boolean;
  /** Closed while hidden to give its memory back; what to restore when it is shown again. */
  asleep?: { state: EditorViewState | null };
  sleepTimer?: NodeJS.Timeout;
}

/** Change → reload debounce: a pipeline write is several events in a row. */
const RELOAD_DEBOUNCE_MS = 400;
/** Univer lays the document out AFTER did-finish-load; cut over after this. */
const RELOAD_SETTLE_MS = 700;
/** A change this soon after the editor's own save IS that save. */
const OWN_SAVE_WINDOW_MS = 2_500;
/*
 * A HIDDEN EDITOR SLEEPS. MEASURED 2026-11-08 (memory-audit.mjs, no model): each open
 * document holds 325-370 MB — its own renderer (~140 MB) and its share of the GPU
 * process — and kept all of it while hidden behind another tab. After this long hidden,
 * an editor with no unsaved edits saves its place (page, slide, scroll) and closes; it is
 * built again from the file the next time its tab is shown. BOBBLE_OFFICE_SLEEP_MS sets it
 * (0 never sleeps).
 */
const SLEEP_AFTER_MS = Number(process.env.BOBBLE_OFFICE_SLEEP_MS ?? 60_000);

/**
 * What the vendored editors expose as `window.__pdViewState` (a Bobble patch
 * in each renderer App): where the reader is, whether the document has
 * unsaved edits, and when the editor itself last wrote the file.
 */
interface EditorViewState {
  dirty?: boolean;
  savedAt?: number;
  [k: string]: unknown;
}

async function readViewState(view: WebContentsView): Promise<EditorViewState | null> {
  const wc = view.webContents;
  if (!wc || wc.isDestroyed()) return null;
  try {
    const v = (await wc.executeJavaScript(
      'window.__pdViewState?.get?.() ?? null',
      true,
    )) as EditorViewState | null;
    return v !== null && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

function writeViewState(view: WebContentsView, state: EditorViewState): void {
  const wc = view.webContents;
  if (!wc || wc.isDestroyed()) return;
  const { dirty: _d, savedAt: _s, ...where } = state;
  const js = `window.__pdViewState?.set?.(${JSON.stringify(where)})`;
  // Twice: the editors lay out lazily and a scroll set before the pages exist
  // is clamped to zero.
  wc.executeJavaScript(js, true).catch(() => undefined);
  setTimeout(() => {
    if (!wc.isDestroyed()) wc.executeJavaScript(js, true).catch(() => undefined);
  }, 500);
}

function stampOf(filePath: string): FileStamp | undefined {
  try {
    const st = statSync(filePath);
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return undefined;
  }
}

const entries = new Map<string, Entry>();
const wiredOwners = new Set<number>();

/** The subset of vendor/genoffice/embed we actually call. */
interface OfficeSeam {
  configureDocsRuntime(c: { preloadPath: string; rendererFile: string }): void;
  configureSheetsRuntime(c: {
    preloadPath: string;
    rendererFile: string;
    sidecarPath?: string;
  }): void;
  configureSlidesRuntime(c: {
    preloadPath: string;
    rendererFilePath: string;
    rendererDevUrl?: string;
  }): void;
  configurePdfRuntime(c: { preloadPath: string; rendererFile: string }): void;
  configureMarkdownRuntime(c: { preloadPath: string; rendererFile: string }): void;
  registerDocsIpc(): void;
  registerSheetsIpc(): void;
  createDocsView(openPath?: string): WebContentsView;
  createSheetsView(options?: { includeAiHandlers?: boolean }): WebContentsView;
  createSlidesView(openPath?: string | null): WebContentsView;
  createPdfView(openPath?: string | null): WebContentsView;
  createMarkdownView(openPath?: string | null): WebContentsView;
  setForcedWorkbookPath(path: string | undefined): void;
  setUiLang(lang: string): void;
  teardownDocsRenderer(contents: WebContents): void;
  docsQueryDirty(view: WebContentsView): Promise<boolean>;
}

/**
 * Chrome we hide inside every editor view.
 *
 * Their AI dock is Genspark-account-bound and Bobble's own chat is the chat, so
 * the dock is dead weight that was taking roughly half the canvas width. Not
 * registering its IPC (see vendor/genoffice/embed/index.ts) stops it FUNCTIONING
 * but not DRAWING — the renderer still lays it out, which is why hiding it here
 * is a second, separate step rather than a belt-and-braces duplicate.
 *
 * Done as injected CSS rather than a patch to their components so the vendored
 * tree stays as close to upstream as possible — this is a fork we have to
 * cherry-pick into, and every edited file is a future merge conflict.
 *
 * The trademark rule (Apache-2.0 §6 grants no trademark rights) is also served
 * here: `.ai-panel` / `.copilot` carry the Genspark wordmark and logo.
 */
const HIDE_AI_DOCK_CSS = `
  /* Hide the DOCK, not the panel inside it. .ai-dock is a flex item with
     flex-shrink:0 and width:var(--ai-panel-width, 360px); hiding only its child
     .ai-panel left 360px of dead space reserved and squeezed the document into
     the remainder — which looked like a broken layout rather than a hidden
     dock. Same for sheets' .copilot, which is its own flex item. */
  .ai-dock, .copilot, .ai-panel, .ai-panel-resizer, .ai-rail { display: none !important; }

  /* The ribbon's AI slot. Every editor marks these buttons .ai-entry, so hiding
     the GROUP that contains one removes the Genspark wordmark and logo from the
     ribbon without leaving an empty ribbon group behind. */
  .ai-entry { display: none !important; }
  .ribbon-group:has(.ai-entry), .ribbon-tool-group:has(.ai-entry) { display: none !important; }

  /* The COLLAPSED form of that group. At narrow widths the ribbon folds a group
     into one dropdown button, and that button carries the "Genspark AI" label
     but none of the .ai-entry classes — so the selectors above stop matching at
     exactly the widths a canvas sidebar uses, and the wordmark floats back over
     the document when opened. scripts/vendor-genoffice.sh stamps the marker,
     because CSS cannot match text content. */
  [data-rbgroup="pd-ai-suppressed"] { display: none !important; }

  /* Slides renders the AI commands a SECOND time, in a floating bar over the
     slide canvas that shares nothing with the ribbon — .stage-ai-bar inside
     .stage-zoom-box. Three container guesses failed to hide it; one DOM query
     named it. The lesson is in the commit message: query the DOM before
     theorising about which container something lives in. */
  .stage-ai-bar, [class*="ai-bar"], .stage-ai-btn { display: none !important; }
`;

let seam: OfficeSeam | null = null;
let seamTried = false;

/**
 * The live theme, remembered so a view created LATER is themed at birth. Without
 * this, opening a second document after a theme change gives it the default
 * light chrome — a flash of white inside a dark app, and only on some tabs.
 */
let themeCss = officeThemeCss({}, false);
let themeDark = false;

/**
 * Everything a freshly loaded view needs, in one place.
 *
 * The dark stamp has to land as an ATTRIBUTE, not just CSS: the spreadsheet grid
 * is drawn by Univer rather than the DOM, so CSS cannot reach it, and the
 * vendored sheets app reads `data-pd-dark` when it constructs Univer. The
 * runtime call after that corrects an editor that was built before we stamped —
 * creation-time alone leaves an already-open document stale the moment the app
 * theme changes.
 */
function applyToView(wc: WebContents | undefined): void {
  if (!wc || wc.isDestroyed()) return;
  // Swapped, not added: an earlier theme's `!important` sheets would outrank
  // the new ones (a light app's report wore the dark status bar).
  void swapCss(wc, [themeCss, officeChromeCss(themeDark)]);
  void wc
    .executeJavaScript(
      `document.documentElement.dataset.pdDark = ${JSON.stringify(themeDark ? '1' : '0')};` +
        `window.__pdSetUniverDark?.(${themeDark});` +
        officeChromeScript(),
      true,
    )
    .catch(() => undefined);
}

export function setOfficeTheme(tokens: OfficeThemeTokens, dark: boolean): void {
  themeCss = officeThemeCss(tokens, dark);
  themeDark = dark;
  for (const entry of entries.values()) applyToView(entry.view.webContents);
}

/** Root of the vendored build output — repo tree in dev, resources when packaged. */
function vendorRoot(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'genoffice')
    : join(app.getAppPath(), '..', '..', 'vendor', 'genoffice');
}

function moduleOut(root: string, name: string): string {
  return join(root, 'apps', name, 'out');
}

/**
 * Load + configure the seam once. Returns null when the vendored tree has not
 * been built, which is a supported state — see the file header.
 */
function loadSeam(): OfficeSeam | null {
  if (seamTried) return seam;
  seamTried = true;

  const root = vendorRoot();
  const bundle = join(root, 'embed', 'out', 'index.cjs');
  if (!existsSync(bundle)) {
    log.warn('office seam not built — office tabs unavailable', { bundle });
    return null;
  }

  try {
    // A real CJS require, not a bundler-resolved import: the seam is built
    // separately from us (scripts/build-genoffice.mjs) and must stay outside
    // our main bundle, or a fork rebuild would force a Bobble rebuild.
    const mod = requireCjs(bundle) as OfficeSeam;

    // Before anything renders: upstream's i18n defaults to 'zh'.
    try {
      mod.setUiLang('en');
    } catch {
      /* older vendor build without the export — ribbons stay zh, nothing breaks */
    }

    const docs = moduleOut(root, 'docs');
    const sheets = moduleOut(root, 'sheets');
    const slides = moduleOut(root, 'slides');
    const pdf = moduleOut(root, 'pdf');
    const markdown = moduleOut(root, 'markdown');

    mod.configureDocsRuntime({
      preloadPath: join(docs, 'preload', 'index.js'),
      rendererFile: join(docs, 'renderer', 'index.html'),
    });
    mod.configureSheetsRuntime({
      preloadPath: join(sheets, 'preload', 'index.js'),
      rendererFile: join(sheets, 'renderer', 'index.html'),
      sidecarPath: join(
        root,
        'apps/sheets/native/xlsx-engine/target/release',
        process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar',
      ),
    });
    // Slides names its fields differently from the other four. Upstream
    // inconsistency, not a typo here.
    mod.configureSlidesRuntime({
      preloadPath: join(slides, 'preload', 'index.js'),
      rendererFilePath: join(slides, 'renderer', 'index.html'),
    });
    mod.configurePdfRuntime({
      preloadPath: join(pdf, 'preload', 'index.js'),
      rendererFile: join(pdf, 'renderer', 'index.html'),
    });
    mod.configureMarkdownRuntime({
      preloadPath: join(markdown, 'preload', 'index.js'),
      rendererFile: join(markdown, 'renderer', 'index.html'),
    });

    // Their AI/project/home/tabs IPC is deliberately never registered — see the
    // note in vendor/genoffice/embed/index.ts. Only the document channels.
    mod.registerDocsIpc();
    mod.registerSheetsIpc();

    seam = mod;
    log.info('office seam loaded', { root });
    return seam;
  } catch (err) {
    log.error('office seam failed to load', { err: String(err) });
    return null;
  }
}

export function officeAvailable(): boolean {
  return loadSeam() !== null;
}

/**
 * Repaint an owner's visible office views. Same root cause as the browser
 * overlay: an occluded native view can come back as a blank frame because its
 * compositor surface was dropped and nothing schedules a paint on restore.
 */
function invalidateOwned(owner: WebContents): void {
  for (const entry of entries.values()) {
    if (entry.owner === owner && entry.visible && !entry.view.webContents?.isDestroyed()) {
      entry.view.webContents.invalidate();
    }
  }
}

function wireOwner(owner: WebContents, win: BrowserWindow): void {
  if (wiredOwners.has(owner.id)) return;
  wiredOwners.add(owner.id);
  owner.once('destroyed', () => {
    wiredOwners.delete(owner.id);
    for (const [tabId, entry] of [...entries]) {
      if (entry.owner === owner) destroyView(tabId);
    }
  });
  const repaint = (): void => invalidateOwned(owner);
  win.on('show', repaint);
  win.on('restore', repaint);
  win.on('focus', repaint);
}

function makeView(s: OfficeSeam, kind: OfficeKind, filePath: string): WebContentsView {
  switch (kind) {
    case 'docs':
      return s.createDocsView(filePath);
    case 'slides':
      return s.createSlidesView(filePath);
    case 'pdf':
      return s.createPdfView(filePath);
    case 'markdown':
      return s.createMarkdownView(filePath);
    case 'sheets':
      // Queue BEFORE constructing: the renderer consumes the queued path once
      // Univer has mounted, which is after this call returns.
      s.setForcedWorkbookPath(filePath);
      return s.createSheetsView({ includeAiHandlers: false });
  }
}

export function createOfficeView(
  tabId: string,
  kind: OfficeKind,
  filePath: string,
  owner: WebContents,
): { ok: boolean; created?: boolean; error?: string } {
  const existing = entries.get(tabId);
  if (existing) return { ok: true, created: false };

  const s = loadSeam();
  if (s === null) return { ok: false, error: 'office editors are not available in this build' };

  const win = BrowserWindow.fromWebContents(owner);
  if (win === null) {
    log.warn('office:create with no owning window', { tabId });
    return { ok: false, error: 'no owning window' };
  }

  let view: WebContentsView;
  try {
    view = buildView(s, tabId, kind, filePath, win);
  } catch (err) {
    log.error('office view creation failed', { tabId, kind, err: String(err) });
    return { ok: false, error: String(err) };
  }

  const entry: Entry = {
    view,
    owner,
    visible: false,
    kind,
    filePath,
    lastW: 0,
    lastH: 0,
    loaded: stampOf(filePath),
  };
  entries.set(tabId, entry);
  watchFile(tabId, entry);
  wireOwner(owner, win);
  // Created hidden; showing it cancels this.
  scheduleSleep(tabId, entry);
  log.info('office view created', { tabId, kind, wcId: view.webContents.id });
  return { ok: true, created: true };
}

/**
 * One editor view: created, chromed, paint-forced and attached HIDDEN. The
 * create path shows it through the first set-bounds; the reload path shows it
 * once the fresh editor has painted, in the old one's place.
 */
function buildView(
  s: OfficeSeam,
  tabId: string,
  kind: OfficeKind,
  filePath: string,
  win: BrowserWindow,
): WebContentsView {
  const view = makeView(s, kind, filePath);

  // Inject on EVERY load, not once: their editors navigate internally (new
  // document, reload after save) and a one-shot injection silently stops
  // applying the first time that happens.
  const applyChrome = (): void => {
    void view.webContents?.insertCSS(HIDE_AI_DOCK_CSS).catch(() => undefined);
    applyToView(view.webContents);
  };
  view.webContents.on('dom-ready', applyChrome);
  // Again after load: Univer is constructed during the app's mount, which is
  // after dom-ready, so the runtime setDarkMode hook does not exist yet then.
  view.webContents.on('did-finish-load', applyChrome);
  applyChrome();

  /**
   * Force the compositor to hand this view a display surface once it has
   * loaded.
   *
   * MEASURED: the FIRST office view of a session never paints — capturePage()
   * returns an empty image forever while the view reports visible:true with
   * correct bounds. It is not format-specific; reordering the acceptance probe
   * moved the failure from docx to xlsx, which is what proved it positional.
   * The cause is that opening the first office tab is also what opens the canvas
   * panel, so the view is attached and shown while the window has not yet
   * allocated that region, and nothing later re-asserts it.
   *
   * A bare invalidate() is not enough — there is no surface to invalidate. The
   * visibility toggle is what makes Electron allocate one.
   */
  view.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      const entry = entries.get(tabId);
      // Only the view the tab currently shows: a reload's incoming view is
      // still hidden at this point and gets the same toggle when it is shown.
      if (entry === undefined || entry.view !== view || !entry.visible) return;
      const wc = view.webContents;
      if (!wc || wc.isDestroyed()) return;
      view.setVisible(false);
      view.setVisible(true);
      wc.invalidate();
    }, 120);
  });

  view.setVisible(false);
  win.contentView.addChildView(view);
  return view;
}

/**
 * AN EDITOR NOBODY SEES, for the model's look at a whole document
 * (office-look.ts). Built through the same seam as a tab's editor, on a
 * hidden window of its own at the size asked for — never attached to the
 * person's canvas, so paging through a deck here moves nothing they are
 * looking at. Null when the editors are not in this build.
 */
export function openLookView(
  kind: OfficeKind,
  filePath: string,
  size: { width: number; height: number },
): { view: WebContentsView; close: () => void } | null {
  const s = loadSeam();
  if (s === null) return null;
  const win = new BrowserWindow({
    width: size.width,
    height: size.height,
    show: false,
    frame: false,
    paintWhenInitiallyHidden: true,
    webPreferences: { backgroundThrottling: false },
  });
  let view: WebContentsView;
  try {
    view = makeView(s, kind, filePath);
  } catch (err) {
    log.warn('office look view failed', { kind, err: String(err) });
    win.destroy();
    return null;
  }
  const applyChrome = (): void => {
    void view.webContents?.insertCSS(HIDE_AI_DOCK_CSS).catch(() => undefined);
    applyToView(view.webContents);
  };
  view.webContents.on('dom-ready', applyChrome);
  view.webContents.on('did-finish-load', applyChrome);
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: size.width, height: size.height });
  return {
    view,
    close: () => {
      try {
        win.contentView.removeChildView(view);
      } catch {
        /* window already gone */
      }
      try {
        const wc = view.webContents;
        if (wc && !wc.isDestroyed()) {
          if (kind === 'docs') seam?.teardownDocsRenderer(wc);
          wc.close();
        }
      } catch (err) {
        log.warn('office look view teardown', { err: String(err) });
      }
      if (!win.isDestroyed()) win.destroy();
    },
  };
}

/* ── live reload ─────────────────────────────────────────────────────────── */

/**
 * Watch the open file so an edit made OUTSIDE the editor — the model's
 * `office edit deck.pptx --chart …`, a save from another app — shows up in the
 * tab without anyone re-opening it. The user: "you should be able to see the pdf
 * or any xlsx pptx docx being edited live".
 *
 * The directory is watched and events filtered to the file's own name: the
 * pipeline writes `.deck.editing.pptx` beside the deck and `os.replace`s it in,
 * so the deck's inode changes with every edit and a watch on the file itself
 * would fire once and go deaf.
 */
function watchFile(tabId: string, entry: Entry): void {
  const dir = dirname(entry.filePath);
  const name = basename(entry.filePath);
  try {
    entry.watcher = fsWatch(dir, { persistent: false }, (_event, file) => {
      if (file !== null && file !== undefined && file.toString() !== name) return;
      scheduleReload(tabId);
    });
    entry.watcher.on('error', (err) => log.warn('office watch error', { tabId, err: String(err) }));
  } catch (err) {
    log.warn('office watch failed', { tabId, dir, err: String(err) });
  }
}

function scheduleReload(tabId: string): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  if (entry.reloadTimer !== undefined) clearTimeout(entry.reloadTimer);
  entry.reloadTimer = setTimeout(() => {
    entry.reloadTimer = undefined;
    void reloadView(tabId, { force: false });
  }, RELOAD_DEBOUNCE_MS);
}

function closeView(entry: Entry, view: WebContentsView, tabId: string): void {
  try {
    BrowserWindow.fromWebContents(entry.owner)?.contentView.removeChildView(view);
  } catch {
    /* window already gone */
  }
  try {
    const wc = view.webContents;
    // A destroyed WebContentsView leaves `webContents` UNDEFINED, not merely
    // destroyed — guard the access itself, not just isDestroyed().
    if (wc && !wc.isDestroyed()) {
      if (entry.kind === 'docs') seam?.teardownDocsRenderer(wc);
      wc.close();
    }
  } catch (err) {
    log.warn('office view teardown', { tabId, err: String(err) });
  }
}

/**
 * Swap the tab's editor for a fresh one showing the file as it is on disk now.
 *
 * A fresh VIEW rather than a reload of the existing one: the editors take
 * their file at construction (the sheets one through a queued path) and none
 * exposes a "re-open" — and a page reload would show the ribbon with no
 * document for a second. The new view loads HIDDEN behind the old one, is
 * shown once its editor has laid the document out, and the old one goes; on
 * screen that is a cut from the old page to the new, no blank in between.
 *
 * Skipped while the document has unsaved edits — never yank the user's work,
 * forced or not; a re-present of a document someone is typing in is theirs to
 * resolve. Not forced: a change landing while the editor itself has focus is
 * its own save, adopted without a reload. Forced (a re-present): reloads even
 * then — but only when the bytes on disk are not the ones already shown, so a
 * present right after an edit the watcher has swapped in is one cut, not two.
 */
export async function reloadView(
  tabId: string,
  opts: { force: boolean },
): Promise<{ ok: boolean; reloaded: boolean; reason?: string }> {
  const entry = entries.get(tabId);
  if (entry === undefined) return { ok: false, reloaded: false, reason: 'no such tab' };
  // Asleep, it reads the file as it is when it is next shown.
  if (entry.asleep !== undefined) return { ok: true, reloaded: false, reason: 'asleep' };
  if (entry.reloading) {
    entry.reloadAgain = true;
    return { ok: true, reloaded: false, reason: 'reload in flight' };
  }
  const stamp = stampOf(entry.filePath);
  // Mid-replace (the temp file is about to be moved in): the next event brings
  // the real stamp.
  if (stamp === undefined) return { ok: true, reloaded: false, reason: 'file not readable' };
  const same =
    entry.loaded !== undefined &&
    entry.loaded.mtimeMs === stamp.mtimeMs &&
    entry.loaded.size === stamp.size;
  if (same) return { ok: true, reloaded: false, reason: 'unchanged' };
  // The editor's own account of itself: its scroll/slide/page to carry over,
  // unsaved edits, its last save. The seam's docs dirty query is the fallback
  // for a vendor build without the hook.
  const state = await readViewState(entry.view);
  if (state?.dirty === true || (await isDirty(tabId))) {
    log.info('office reload skipped: unsaved edits', { tabId, forced: opts.force });
    return { ok: true, reloaded: false, reason: 'unsaved edits' };
  }
  if (!opts.force) {
    const savedAt = typeof state?.savedAt === 'number' ? state.savedAt : 0;
    if (Date.now() - savedAt < OWN_SAVE_WINDOW_MS) {
      entry.loaded = stamp;
      return { ok: true, reloaded: false, reason: 'the editor just saved it' };
    }
    const wc = entry.view.webContents;
    if (wc && !wc.isDestroyed() && wc.isFocused()) {
      entry.loaded = stamp;
      return { ok: true, reloaded: false, reason: 'editor has focus (its own save)' };
    }
  }
  const s = loadSeam();
  const win = BrowserWindow.fromWebContents(entry.owner);
  if (s === null || win === null) return { ok: false, reloaded: false, reason: 'no window' };

  entry.reloading = true;
  entry.reloadAgain = false;
  let next: WebContentsView;
  try {
    next = buildView(s, tabId, entry.kind, entry.filePath, win);
  } catch (err) {
    entry.reloading = false;
    log.error('office reload failed', { tabId, err: String(err) });
    return { ok: false, reloaded: false, reason: String(err) };
  }
  const wc = next.webContents;
  await new Promise<void>((resolve) => {
    const done = (): void => resolve();
    wc.once('did-finish-load', done);
    wc.once('did-fail-load', done);
    setTimeout(done, 8_000);
  });
  await new Promise((r) => setTimeout(r, RELOAD_SETTLE_MS));

  const current = entries.get(tabId);
  if (current !== entry) {
    // The tab closed while the new editor loaded.
    closeView(entry, next, tabId);
    return { ok: true, reloaded: false, reason: 'tab closed' };
  }
  const old = entry.view;
  entry.view = next;
  entry.loaded = stamp;
  if (entry.lastBounds !== undefined) next.setBounds(entry.lastBounds);
  // Same slide / page / scroll / sheet as before the cut.
  if (state !== null) writeViewState(next, state);
  if (entry.visible) {
    next.setVisible(true);
    // The same surface-allocating toggle the create path needs.
    next.setVisible(false);
    next.setVisible(true);
    if (!wc.isDestroyed()) wc.invalidate();
    reflow(entry);
  }
  closeView(entry, old, tabId);
  entry.reloading = false;
  log.info('office view reloaded', { tabId, kind: entry.kind, forced: opts.force });
  if (!entry.owner.isDestroyed()) {
    events.send(entry.owner, 'office:reloaded', { tabId, filePath: entry.filePath });
  }
  if (entry.reloadAgain) {
    entry.reloadAgain = false;
    scheduleReload(tabId);
  }
  return { ok: true, reloaded: true };
}

function scheduleSleep(tabId: string, entry: Entry): void {
  if (entry.sleepTimer !== undefined) clearTimeout(entry.sleepTimer);
  entry.sleepTimer = undefined;
  if (!(SLEEP_AFTER_MS > 0)) return;
  entry.sleepTimer = setTimeout(() => void sleepView(tabId), SLEEP_AFTER_MS);
}

async function sleepView(tabId: string): Promise<void> {
  const entry = entries.get(tabId);
  if (entry === undefined || entry.visible || entry.asleep !== undefined || entry.reloading) return;
  const state = await readViewState(entry.view);
  // Never close over someone's unsaved work.
  if (state?.dirty === true || (await isDirty(tabId))) {
    scheduleSleep(tabId, entry);
    return;
  }
  if (entries.get(tabId) !== entry || entry.visible || entry.reloading) return;
  closeView(entry, entry.view, tabId);
  entry.asleep = { state };
  log.info('office view asleep', { tabId, kind: entry.kind });
}

/** Build a sleeping tab's editor again, from the file as it is now; shown by the caller. */
function wakeView(tabId: string, entry: Entry): boolean {
  const s = loadSeam();
  const win = BrowserWindow.fromWebContents(entry.owner);
  if (s === null || win === null) return false;
  const saved = entry.asleep;
  entry.asleep = undefined;
  let view: WebContentsView;
  try {
    view = buildView(s, tabId, entry.kind, entry.filePath, win);
  } catch (err) {
    entry.asleep = saved;
    log.error('office view wake failed', { tabId, err: String(err) });
    return false;
  }
  entry.view = view;
  entry.loaded = stampOf(entry.filePath);
  if (entry.lastBounds !== undefined) view.setBounds(entry.lastBounds);
  view.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      if (entries.get(tabId) !== entry || entry.view !== view) return;
      // The same page, slide and scroll as when it went to sleep.
      if (saved?.state != null) writeViewState(view, saved.state);
      reflow(entry);
    }, RELOAD_SETTLE_MS);
  });
  log.info('office view woke', { tabId, kind: entry.kind });
  return true;
}

/**
 * Make the editor re-measure itself against the view it now occupies.
 *
 * A `resize` event is the documented way in, but Univer debounces it and reads
 * the size from its own container observer, which does not always run for a
 * host-driven resize. So we do both: fire the event, and — for the sheets and
 * slides renderers — ask Univer's render units to re-size explicitly. Belt and
 * braces is right here because the failure is silent and looks like a layout
 * bug rather than a missed notification.
 */
function reflow(entry: Entry): void {
  const wc = entry.view.webContents;
  if (!wc || wc.isDestroyed()) return;
  const js = `(() => {
    window.dispatchEvent(new Event('resize'));
    try {
      // The editors keep their instance in module scope, so the only way in is
      // the hook the vendored App.tsx installs for exactly this.
      window.__pdUniverResize?.();
    } catch { /* the editors differ; the event above is the floor */ }
    // Two frames later: the flex layout settles first, and a canvas resized
    // against a stale container is the bug we are fixing, not a fix for it.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      window.__pdUniverResize?.();
    }));
  })()`;
  wc.executeJavaScript(js, true).catch(() => undefined);
}

export function setBoundsFor(tabId: string, bounds: OfficeBounds, visible: boolean): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  const next = {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.max(0, Math.round(bounds.width)),
    height: Math.max(0, Math.round(bounds.height)),
  };
  if (entry.asleep !== undefined) {
    if (!visible) {
      entry.lastBounds = next;
      return;
    }
    entry.lastBounds = next;
    if (!wakeView(tabId, entry)) return;
  }
  const grew = next.width !== entry.lastW || next.height !== entry.lastH;
  entry.lastW = next.width;
  entry.lastH = next.height;
  entry.lastBounds = next;
  entry.view.setBounds(next);
  // MEASURED: dragging the canvas divider took the view from 440px to 760px
  // wide and Univer's grid canvas stayed at 458.5px — 300px of dead background
  // on the right, which is exactly what the user saw. The editors size their canvas
  // once and only reflow on a `resize` event; a WebContentsView resized from
  // the main process does not reliably deliver one to the guest. We already
  // knew this — the toolbar toggle dispatches the same event for the same
  // reason — it just was never wired to the view's own geometry.
  if (grew) reflow(entry);
  if (entry.visible !== visible) {
    entry.view.setVisible(visible);
    entry.visible = visible;
    if (visible) {
      if (entry.sleepTimer !== undefined) clearTimeout(entry.sleepTimer);
      entry.sleepTimer = undefined;
    } else {
      scheduleSleep(tabId, entry);
    }
    // Show edge: the hidden→visible transition can present one stale frame
    // before the next paint lands, so force a repaint the moment we reveal.
    if (visible && !entry.view.webContents?.isDestroyed()) entry.view.webContents.invalidate();
  }
}

export function destroyView(tabId: string): void {
  const entry = entries.get(tabId);
  if (entry === undefined) return;
  entries.delete(tabId);
  if (entry.reloadTimer !== undefined) clearTimeout(entry.reloadTimer);
  if (entry.sleepTimer !== undefined) clearTimeout(entry.sleepTimer);
  try {
    entry.watcher?.close();
  } catch {
    /* already closed */
  }
  closeView(entry, entry.view, tabId);
  log.info('office view destroyed', { tabId });
}

/** Last capture failure reason, surfaced to probes — silence is not a diagnosis. */
export let lastCaptureError: string | null = null;

export async function captureView(tabId: string): Promise<string | null> {
  const entry = entries.get(tabId);
  if (entry === undefined) {
    lastCaptureError = `no view for tab ${tabId}`;
    return null;
  }
  const wc = entry.view.webContents;
  if (!wc || wc.isDestroyed()) {
    lastCaptureError = 'webContents gone';
    return null;
  }
  lastCaptureError = `visible=${entry.visible} bounds=${JSON.stringify(entry.view.getBounds())}`;
  try {
    // capturePage forces a renderer frame even when occluded or on another
    // Space, unlike screencapture(1) — which this host denies anyway.
    const img = await wc.capturePage();
    if (img.isEmpty()) {
      lastCaptureError = `empty image; ${lastCaptureError}`;
      return null;
    }
    lastCaptureError = null;
    return img.toDataURL();
  } catch (err) {
    lastCaptureError = `${String(err)}; ${lastCaptureError}`;
    log.warn('office capture failed', { tabId, err: String(err) });
    return null;
  }
}

/**
 * Capture the editor showing `filePath`, for the model's own look at what it
 * made — `present` and the `office` tool both end here.
 *
 * The renderer opens the tab (present:show → office:create) a beat after the
 * bridge is asked, so this WAITS for the view to appear and for its editor to
 * finish drawing: Univer lays the document out after `did-finish-load`, and a
 * capture taken on load is a blank sheet. Same paint-forcing toggle the create
 * path uses, because the FIRST office view of a session otherwise never gets a
 * surface (see createOfficeView).
 */
export async function captureViewForFile(
  filePath: string,
  opts: { waitMs?: number; settleMs?: number } = {},
): Promise<string | null> {
  const want = resolvePath(filePath);
  const deadline = Date.now() + (opts.waitMs ?? 10_000);
  let entry: Entry | undefined;
  let foundTab = '';
  while (Date.now() < deadline) {
    const hit = [...entries.entries()].find(([, e]) => resolvePath(e.filePath) === want);
    if (hit !== undefined) {
      [foundTab, entry] = hit;
      break;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  if (entry === undefined) {
    lastCaptureError = `no office view opened for ${filePath}`;
    return null;
  }
  // A sleeping editor is built again to be looked at.
  if (entry.asleep !== undefined && !wakeView(foundTab, entry)) {
    lastCaptureError = 'the editor is asleep and could not be woken';
    return null;
  }
  const wc = entry.view.webContents;
  if (wc.isLoading()) {
    await new Promise<void>((resolve) => {
      const done = (): void => resolve();
      wc.once('did-finish-load', done);
      wc.once('did-fail-load', done);
      setTimeout(done, 8_000);
    });
  }
  await new Promise((r) => setTimeout(r, opts.settleMs ?? 1_800));
  const tabId = [...entries.entries()].find(([, e]) => e === entry)?.[0];
  if (tabId === undefined) return null;
  const first = await captureView(tabId);
  if (first !== null) return first;
  // No surface yet — force one, the way the create path does, and try again.
  entry.view.setVisible(false);
  entry.view.setVisible(true);
  wc.invalidate();
  await new Promise((r) => setTimeout(r, 600));
  return captureView(tabId);
}

/**
 * The editor's `__pdViewState` for a tab, or null (no tab, no hook). With
 * `set`, the editor is navigated there first (a slide, a page, a sheet) and
 * given a moment to move before the state is read back.
 */
export async function viewStateOf(
  tabId: string,
  set?: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const entry = entries.get(tabId);
  if (entry === undefined) return null;
  if (set !== undefined) {
    writeViewState(entry.view, set);
    await new Promise((r) => setTimeout(r, 400));
  }
  return readViewState(entry.view);
}

export async function isDirty(tabId: string): Promise<boolean> {
  const entry = entries.get(tabId);
  if (entry === undefined || entry.kind !== 'docs' || seam === null) return false;
  try {
    return await seam.docsQueryDirty(entry.view);
  } catch {
    return false;
  }
}

/**
 * Synthesize a left click inside the editor. Playwright drives the DOM, and the
 * editor is a native view above it — without this there is no way to exercise
 * the ribbon from a probe, so "clicking around" would be a claim rather than a
 * check.
 */
export function clickView(tabId: string, x: number, y: number): boolean {
  const entry = entries.get(tabId);
  const wc = entry?.view.webContents;
  if (!wc || wc.isDestroyed()) return false;
  const at = { x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 } as const;
  // Focus first and move before pressing. A WebContentsView that has never been
  // focused drops synthetic input on the floor, and a down/up with no preceding
  // move lands without the hover state many ribbon controls key off — both look
  // identical to "the click did nothing".
  wc.focus();
  wc.sendInputEvent({ type: 'mouseMove', x: at.x, y: at.y });
  wc.sendInputEvent({ ...at, type: 'mouseDown' });
  wc.sendInputEvent({ ...at, type: 'mouseUp' });
  return true;
}

/** Test seam: how many views are live right now (a sleeping one is not). */
export function liveViewCount(): number {
  return [...entries.values()].filter((e) => e.asleep === undefined).length;
}
