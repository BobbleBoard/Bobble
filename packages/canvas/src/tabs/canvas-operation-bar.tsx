import {
  Button,
  IconButton,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconExternal,
  IconEye,
  IconMore,
  IconRefresh,
  OpenSplitButton,
  SegmentedControl,
} from '@bobble/ui';
import {
  type FormEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  IconAppGeneric,
  IconArrowLeft,
  IconArrowRight,
  IconCode,
  IconDownload,
  IconExpand,
  IconFolders,
  IconInline,
} from '../tab-icons.tsx';
import { FileTree } from './file-tree.tsx';
import type {
  CanvasTab,
  CanvasTabKind,
  FileTreeNode,
  FileViewMode,
  OpenWithApp,
} from './tab-model.ts';
import { useOutsideClose } from './use-outside-close.ts';

/**
 * Artifact kinds that have a distinct RENDERED preview vs. a RAW source view, so
 * the operation bar offers a rendered/raw toggle: an interactive html frame, a
 * drawn svg, a rendered markdown, and code (its raw view is the same source, but
 * the toggle stays for uniformity + a clean copyable editor). Round-9 img72.
 */
const RENDERABLE_KINDS: ReadonlySet<CanvasTabKind> = new Set(['html', 'svg', 'code', 'markdown']);

/**
 * Whether this tab shows a rendered/raw toggle. File tabs toggle for the
 * RENDERABLE kinds — markdown, html, svg (a `.ts` file has no separate rendered
 * form); artifact-backed html/svg/code/markdown tabs always do.
 */
export function hasViewToggle(tab: CanvasTab): boolean {
  // A file showing a LIVE EDIT DIFF has no raw↔rendered choice — the surface is
  // the diff, not the file's content — so hide the (dead) toggle until it settles.
  if (tab.diff !== undefined && tab.diff.length > 0) return false;
  if (tab.kind === 'file') return isRenderableFile(tab);
  return RENDERABLE_KINDS.has(tab.kind);
}

/**
 * Default view for any toggle-bearing tab: markdown/html/svg (file or artifact)
 * start RENDERED; a raw code file starts raw.
 */
export function viewModeDefault(tab: CanvasTab): FileViewMode {
  if (tab.kind === 'file') return fileViewModeDefault(tab);
  return 'rendered';
}

/**
 * True when a file tab renders as markdown (by content kind or by `.md`/`.mdx`
 * extension). Retained for callers that care specifically about markdown.
 */
export function isMarkdownFile(tab: CanvasTab): boolean {
  if (tab.artifact?.content.kind === 'markdown') return true;
  const name = tab.filePath ?? tab.artifact?.filename ?? tab.title ?? '';
  return /\.(md|markdown|mdx)$/i.test(name);
}

/**
 * True when a file has a real RENDERED form beside its raw source — markdown,
 * html, or svg — so the raw↔rendered toggle is meaningful (the user). By content
 * kind (set when the file was read) or by extension (before content lands).
 */
export function isRenderableFile(tab: CanvasTab): boolean {
  const kind = tab.artifact?.content.kind;
  if (kind === 'markdown' || kind === 'html' || kind === 'svg') return true;
  // A notice about the file has no source to show raw and nothing to render.
  if (kind === 'notice') return false;
  const name = tab.filePath ?? tab.artifact?.filename ?? tab.title ?? '';
  return /\.(md|markdown|mdx|html?|svg)$/i.test(name);
}

/** Default view for a file tab: renderable (md/html/svg) renders, code is raw. */
export function fileViewModeDefault(tab: CanvasTab): FileViewMode {
  return isRenderableFile(tab) ? 'rendered' : 'raw';
}

/**
 * Breadcrumb segments for a file tab: explicit `breadcrumb`, else the path split
 * on separators, else the artifact filename, else what the tab is showing.
 *
 * THE SUBTITLE BEATS THE TITLE for that last fallback, because a tab that has
 * one has a title that deliberately does not change: the "Activity" tab is
 * always called Activity and says `ls -la` underneath. Reading the title here
 * printed "Activity" directly below a tab already labelled Activity — the one
 * line of chrome that could have named the command, spent saying nothing.
 * Exported for unit tests.
 */
export function deriveBreadcrumb(tab: CanvasTab): string[] {
  if (tab.breadcrumb?.length) return tab.breadcrumb;
  const path = tab.filePath ?? tab.artifact?.filename;
  if (path) return path.split(/[/\\]/).filter(Boolean);
  const label = tab.subtitle ?? tab.title;
  return label ? [label] : [];
}

/** The most segments the bar shows before the middle collapses to one "…". */
export const CRUMB_LIMIT = 4;

/**
 * What the bar actually draws: the ROOT, an ellipsis standing for everything
 * between, the parent and the file. SEEN on the first generated SVG opened
 * with an absolute path — nine segments in a 300 px bar, every one shrunk to a
 * clipped glyph and its chevron ("›ᵃ… › o › a-r…"), the file name among them.
 * A breadcrumb that cannot show the file name is not showing a path. The full
 * path stays on the nav's title for hover.
 */
export function visibleCrumbs(crumbs: readonly string[]): readonly string[] {
  if (crumbs.length <= CRUMB_LIMIT) return crumbs;
  return ['…', crumbs[crumbs.length - 2] ?? '', crumbs[crumbs.length - 1] ?? ''];
}

/**
 * Display name for the media/file label — the base filename with its extension
 * stripped so the bar reads "<name> · <TYPE>" ("render.png" + PNG → "render ·
 * PNG", not "render.png · PNG"; img69 "Cover letter · DOCX"). Round-8 #8.
 */
function mediaName(tab: CanvasTab): string {
  const path = tab.filePath ?? tab.artifact?.filename ?? tab.title;
  const base = path ? (path.split(/[/\\]/).filter(Boolean).pop() ?? path) : 'Preview';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

export interface CanvasOperationBarProps {
  /** The ACTIVE tab whose operations this bar renders. */
  tab: CanvasTab;
  // browser
  onBrowserBack?: () => void;
  onBrowserForward?: () => void;
  onBrowserReload?: () => void;
  onBrowserNavigate?: (url: string) => void;
  onBrowserOpenExternal?: () => void;
  onBrowserMenu?: () => void;
  // file
  /** Primary "Open" segment — open with the DEFAULT app. */
  onOpen?: () => void;
  /** A specific app chosen from the "Open with" dropdown. */
  onOpenWith?: (appId: string) => void;
  onReveal?: () => void;
  /** The tab's Copy control, in line with the file tree and Open (the canvas
   * passes it for any tab with text to copy). */
  copy?: ReactNode;
  onFileTreeSelect?: (node: FileTreeNode) => void;
  /** Current raw↔rendered view for a markdown file tab (drives the toggle). */
  fileViewMode?: FileViewMode;
  /** The raw↔rendered toggle changed. */
  onFileViewModeChange?: (mode: FileViewMode) => void;
  // media (image | pdf)
  onMediaDownload?: (format: string) => void;
  onMediaRefresh?: () => void;
  onMediaExpand?: () => void;
  /** "Show in chat" — offered on a tab lifted from an inline card (`tab.inline`). */
  onShowInline?: () => void;
  // shared
  onClose?: () => void;
  className?: string;
}

/**
 * CanvasOperationBar — the SECOND bar under the tab strip, showing the active
 * tab's operations by kind: a file breadcrumb + file-tree + "Open ▾"; browser
 * back/fwd/refresh/URL/external/⋮; media name + download/refresh/expand/close;
 * and renderable html/svg/code/markdown tabs a rendered/raw toggle + name·type +
 * expand/close (round-9 img72). Only terminal/subagent render NOTHING — the bar
 * collapses so those surfaces get the full height. Every control is
 * presentational and emits its callback for the app.
 */
export function CanvasOperationBar(props: CanvasOperationBarProps): ReactElement | null {
  const { tab, className } = props;
  const inner = renderOps(props);
  if (!inner) return null;
  const rootClass = ['pd-canvas-opbar', className].filter(Boolean).join(' ');
  return (
    <div className={rootClass} data-kind={tab.kind}>
      {inner}
    </div>
  );
}

/** The per-kind operation set, or null for kinds with no bar. */
function renderOps(props: CanvasOperationBarProps): ReactNode {
  const { tab } = props;
  switch (tab.kind) {
    case 'file':
      return <FileOps {...props} />;
    case 'browser':
      return <BrowserOps {...props} />;
    case 'image':
    case 'video':
    case 'audio':
    case 'pdf':
    case 'model':
    case 'doc':
      return <MediaOps {...props} />;
    case 'html':
    case 'svg':
    case 'code':
    case 'markdown':
      return <RenderableOps {...props} />;
    case 'chart':
      return <ChartOps {...props} />;
    default:
      // terminal / subagent — no operation bar.
      return null;
  }
}

/* ── Rendered/raw toggle (shared: file + renderable ops) ─────────────────── */

/**
 * The rendered↔raw segmented toggle. `rendered` shows the live surface (prose /
 * frame / drawn svg); `raw` shows a syntax-highlighted source editor. Shared by
 * {@link FileOps} and {@link RenderableOps} so the two paths never diverge.
 */
function ViewModeToggle({
  mode,
  onChange,
}: {
  mode: FileViewMode;
  onChange?: (mode: FileViewMode) => void;
}) {
  return (
    <SegmentedControl
      className="pd-canvas-view-toggle"
      aria-label="View"
      value={mode}
      onValueChange={(value) => onChange?.(value as FileViewMode)}
      options={[
        {
          value: 'rendered',
          label: (
            <span title="Rendered" className="inline-flex">
              <IconEye size={14} />
              <span className="sr-only">Rendered</span>
            </span>
          ),
        },
        {
          value: 'raw',
          label: (
            <span title="Raw" className="inline-flex">
              <IconCode size={14} />
              <span className="sr-only">Raw</span>
            </span>
          ),
        },
      ]}
    />
  );
}

/* ── File ───────────────────────────────────────────────────────────────── */

/**
 * The "Open" split button: a primary segment that opens the file in the OS
 * DEFAULT app, and a divided ▾ that lists the other apps + "Open in folder".
 * Shared by {@link FileOps} and {@link MediaOps} so file / media / model / doc
 * tabs all open + reveal the real on-disk file the same way (targets tab.filePath).
 */
function OpenSplit({
  tab,
  onOpen,
  onOpenWith,
  onReveal,
}: Pick<CanvasOperationBarProps, 'tab' | 'onOpen' | 'onOpenWith' | 'onReveal'>) {
  const defaultApp = tab.defaultApp;
  // The dropdown lists every app EXCEPT the default (it lives on the primary
  // segment) — belt-and-braces even if the app already omitted it.
  const apps = (tab.openApps ?? []).filter((app) => app.id !== defaultApp?.id);
  return (
    /* The control itself is the design-system component now — the canvas and the
     * presentation card render ONE implementation, not two copies. */
    <OpenSplitButton
      {...(defaultApp !== undefined ? { defaultApp } : {})}
      apps={apps}
      onOpen={() => onOpen?.()}
      onOpenWith={(appId) => onOpenWith?.(appId)}
      {...(onReveal !== undefined
        ? { extraItem: { label: 'Open in folder', onSelect: () => onReveal() } }
        : {})}
    />
  );
}

/** The file picker's width and its distance from the canvas's own edges. */
const TREE_WIDTH = 280;
const TREE_GAP = 8;

/**
 * Where the file picker sits so it stays inside the canvas: how far right of
 * its anchor's right edge (`right: -dx`), and its width. It hangs under the
 * folder button, right-aligned; when the canvas is narrow that put its left
 * part past the canvas's left edge, where the chat column covered it (the user,
 * 2026-10-25: "this rendering below the chat area is also unacceptable"). So it
 * moves right until it clears that edge, and narrows when the canvas is thinner
 * than it. Pure.
 */
export function treePlacement(
  anchorRight: number,
  bounds: { left: number; right: number },
): { dx: number; width: number } {
  const width = Math.max(0, Math.min(TREE_WIDTH, bounds.right - bounds.left - 2 * TREE_GAP));
  const left = anchorRight - width;
  const dx = Math.max(0, bounds.left + TREE_GAP - left);
  return { dx: Math.round(dx), width: Math.round(width) };
}

function FileOps({
  tab,
  onOpen,
  onOpenWith,
  onReveal,
  copy,
  onFileTreeSelect,
  fileViewMode,
  onFileViewModeChange,
}: CanvasOperationBarProps) {
  const [treeOpen, setTreeOpen] = useState(false);
  const treeRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ dx: number; width: number } | null>(null);

  useOutsideClose(treeRef, treeOpen, () => setTreeOpen(false));

  // Measured before paint, so it never shows where it would be cut.
  useLayoutEffect(() => {
    const anchor = treeRef.current;
    const canvas = anchor?.closest('.pd-canvas-tabs');
    if (!treeOpen || !anchor || !canvas) {
      setPlace(null);
      return;
    }
    const b = canvas.getBoundingClientRect();
    setPlace(treePlacement(anchor.getBoundingClientRect().right, b));
  }, [treeOpen]);

  const fullCrumbs = deriveBreadcrumb(tab);
  const crumbs = visibleCrumbs(fullCrumbs);
  const showToggle = isRenderableFile(tab);
  const mode = fileViewMode ?? fileViewModeDefault(tab);
  return (
    <>
      <nav
        className="pd-canvas-crumbs"
        aria-label="File path"
        title={fullCrumbs.length > crumbs.length ? fullCrumbs.join('/') : undefined}
      >
        {crumbs.length > 0 ? (
          crumbs.map((segment, index) => {
            const last = index === crumbs.length - 1;
            // Cumulative prefix is a stable, unique key even with repeated names.
            const key = crumbs.slice(0, index + 1).join('/');
            const collapsed = segment === '…' && fullCrumbs.length > crumbs.length;
            return (
              <span
                key={key}
                className="pd-canvas-crumb"
                data-file={last || undefined}
                data-collapsed={collapsed || undefined}
              >
                {index > 0 ? (
                  <span className="pd-canvas-crumb-sep" aria-hidden="true">
                    <IconChevronRight size={12} />
                  </span>
                ) : null}
                <span className="pd-canvas-crumb-label">{segment}</span>
              </span>
            );
          })
        ) : (
          <span className="pd-canvas-crumb" data-file>
            <span className="pd-canvas-crumb-label">{tab.title || 'File'}</span>
          </span>
        )}
      </nav>
      <span className="pd-canvas-opbar-spacer" />
      {showToggle ? <ViewModeToggle mode={mode} onChange={onFileViewModeChange} /> : null}
      <div ref={treeRef} className="pd-canvas-opbar-pop">
        <IconButton
          size="sm"
          aria-label="Toggle file tree"
          aria-expanded={treeOpen}
          onClick={() => setTreeOpen((open) => !open)}
        >
          <IconFolders size={16} />
        </IconButton>
        {treeOpen ? (
          <div
            className="pd-canvas-tree-panel"
            role="dialog"
            aria-label="Files"
            style={place !== null ? { right: -place.dx, width: place.width } : undefined}
          >
            <FileTree
              tree={tab.fileTree ?? []}
              rootLabel={tab.fileTreeRootLabel}
              activePath={tab.filePath}
              onSelect={(node) => {
                onFileTreeSelect?.(node);
                setTreeOpen(false);
              }}
            />
          </div>
        ) : null}
      </div>
      {copy}
      {/* Only a tab that IS a file on disk can hand it to an app. A file tab with
          no path offered Open, a ▾ and "Open in folder" that all did nothing —
          SEEN on every presented text file (open-buttons-probe, 2026-09-23). */}
      {tab.filePath ? (
        <OpenSplit tab={tab} onOpen={onOpen} onOpenWith={onOpenWith} onReveal={onReveal} />
      ) : null}
    </>
  );
}

/**
 * The app's system icon (a `data:` URL) or the generic app glyph fallback, sized
 * for the split-button primary segment (`slot="split"`) or a menu row.
 */
function _AppIcon({ app, slot = 'split' }: { app?: OpenWithApp; slot?: 'split' | 'menu' }) {
  const className = slot === 'menu' ? 'pd-menu-icon pd-canvas-app-icon' : 'pd-canvas-app-icon';
  return (
    <span className={className} aria-hidden="true">
      {app?.iconDataUrl ? (
        <img src={app.iconDataUrl} alt="" width={16} height={16} />
      ) : (
        <IconAppGeneric size={16} />
      )}
    </span>
  );
}

/* ── Renderable (html | svg | code | markdown) ──────────────────────────── */

/** Type badge for a renderable tab: the code language (TS/PY/…) or the kind. */
function renderableType(tab: CanvasTab): string {
  if (tab.kind === 'code') return (tab.artifact?.content.language ?? 'CODE').toUpperCase();
  return tab.kind.toUpperCase();
}

/**
 * The bar for artifact-backed renderable tabs: a LEFT rendered/raw toggle, a
 * "Name · TYPE" label, then expand/close on the right (Copy lives in the tab
 * bar). The raw view is a syntax-highlighted source editor — shared with the
 * standalone `<Canvas>` via the surfaces, not re-implemented here.
 */
function RenderableOps({
  tab,
  copy,
  fileViewMode,
  onFileViewModeChange,
  onMediaExpand,
  onShowInline,
  onClose,
}: CanvasOperationBarProps) {
  const mode = fileViewMode ?? viewModeDefault(tab);
  return (
    <>
      <ViewModeToggle mode={mode} onChange={onFileViewModeChange} />
      <span className="pd-media-title">
        {mediaName(tab)} · <span className="pd-media-type">{renderableType(tab)}</span>
      </span>
      <span className="pd-canvas-opbar-spacer" />
      {tab.inline === true ? <ShowInChat onShowInline={onShowInline} /> : null}
      {copy}
      <IconButton size="sm" aria-label="Expand" onClick={() => onMediaExpand?.()}>
        <IconExpand size={16} />
      </IconButton>
      <IconButton size="sm" aria-label="Close" onClick={() => onClose?.()}>
        <IconClose size={16} />
      </IconButton>
    </>
  );
}

/**
 * "Show in chat" — the way back for a card that was moved over. The user: "a tab
 * in the canvas dropping out and becoming an inline card". The button is the
 * inverse of the card's corner control, in the same place a person looks for
 * the tab's own actions.
 */
function ShowInChat({ onShowInline }: Pick<CanvasOperationBarProps, 'onShowInline'>) {
  return (
    <Button
      size="sm"
      variant="secondary"
      className="pd-canvas-show-inline"
      aria-label="Show in chat"
      onClick={() => onShowInline?.()}
    >
      <IconInline size={14} />
      Show in chat
    </Button>
  );
}

/* ── Chart ──────────────────────────────────────────────────────────────── */

/**
 * The bar for a data visual: its name, "Show in chat" when it came from the
 * thread, the SVG download (the same drawing the `chart` tool wrote beside
 * the spec), Open/Reveal for the file on disk, expand and close.
 */
function ChartOps({
  tab,
  onMediaDownload,
  onMediaExpand,
  onShowInline,
  onClose,
  onOpen,
  onOpenWith,
  onReveal,
}: CanvasOperationBarProps) {
  return (
    <>
      <span className="pd-media-title">
        {mediaName(tab)} · <span className="pd-media-type">CHART</span>
      </span>
      <span className="pd-canvas-opbar-spacer" />
      {tab.inline === true ? <ShowInChat onShowInline={onShowInline} /> : null}
      <IconButton
        size="sm"
        aria-label="Download as SVG"
        title="Download as SVG"
        onClick={() => onMediaDownload?.('svg')}
      >
        <IconDownload size={16} />
      </IconButton>
      {tab.filePath ? (
        <OpenSplit tab={tab} onOpen={onOpen} onOpenWith={onOpenWith} onReveal={onReveal} />
      ) : null}
      <IconButton size="sm" aria-label="Expand" onClick={() => onMediaExpand?.()}>
        <IconExpand size={16} />
      </IconButton>
      <IconButton size="sm" aria-label="Close" onClick={() => onClose?.()}>
        <IconClose size={16} />
      </IconButton>
    </>
  );
}

/* ── Browser ────────────────────────────────────────────────────────────── */

function BrowserOps({
  tab,
  onBrowserBack,
  onBrowserForward,
  onBrowserReload,
  onBrowserNavigate,
  onBrowserOpenExternal,
  onBrowserMenu,
}: CanvasOperationBarProps) {
  const [draft, setDraft] = useState(tab.url ?? '');
  // Reflect app-driven navigation (browser-use) back into the URL bar.
  useEffect(() => {
    setDraft(tab.url ?? '');
  }, [tab.url]);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const value = draft.trim();
    if (value) onBrowserNavigate?.(value);
  };
  // Browser chrome scales up to the app's standard control size (round-10 #1) —
  // the icons render a touch larger (18px) and the CSS bar sizes the buttons +
  // URL field to `--pd-control-md`, matching inputs/buttons elsewhere.
  return (
    <>
      <div className="pd-browser-nav">
        <IconButton aria-label="Back" disabled={!tab.canGoBack} onClick={() => onBrowserBack?.()}>
          <IconArrowLeft size={18} />
        </IconButton>
        <IconButton
          aria-label="Forward"
          disabled={!tab.canGoForward}
          onClick={() => onBrowserForward?.()}
        >
          <IconArrowRight size={18} />
        </IconButton>
        <IconButton aria-label="Refresh" onClick={() => onBrowserReload?.()}>
          <IconRefresh size={18} />
        </IconButton>
      </div>
      <form className="pd-browser-urlform" onSubmit={submit}>
        <input
          className="pd-browser-url"
          type="text"
          inputMode="url"
          placeholder="Enter a URL"
          aria-label="Address bar"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        {tab.loading ? <span className="pd-browser-loading" aria-hidden="true" /> : null}
      </form>
      <IconButton aria-label="Open in external browser" onClick={() => onBrowserOpenExternal?.()}>
        <IconExternal size={18} />
      </IconButton>
      <IconButton aria-label="Browser menu" onClick={() => onBrowserMenu?.()}>
        <IconMore size={18} />
      </IconButton>
    </>
  );
}

/* ── Media (image | pdf) ────────────────────────────────────────────────── */

function MediaOps({
  tab,
  onMediaDownload,
  onMediaRefresh,
  onMediaExpand,
  onClose,
  onOpen,
  onOpenWith,
  onReveal,
}: CanvasOperationBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useOutsideClose(menuRef, menuOpen, () => setMenuOpen(false));

  const type = (
    tab.mediaType ?? (tab.kind === 'pdf' ? 'PDF' : tab.kind === 'model' ? '3D' : 'PNG')
  ).toUpperCase();
  const formats = tab.downloadFormats ?? [type];
  const primary = formats[0] ?? type;
  return (
    <>
      <span className="pd-media-title">
        {mediaName(tab)} · <span className="pd-media-type">{type}</span>
      </span>
      <span className="pd-canvas-opbar-spacer" />
      <div ref={menuRef} className="pd-media-download">
        <Button size="sm" variant="secondary" onClick={() => onMediaDownload?.(primary)}>
          <IconDownload size={14} />
          Download as {primary.toUpperCase()}
        </Button>
        {formats.length > 1 ? (
          <>
            <IconButton
              size="sm"
              variant="secondary"
              aria-label="Download options"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <IconChevronDown size={14} />
            </IconButton>
            {menuOpen ? (
              <div className="pd-menu pd-canvas-popmenu" role="menu">
                {formats.map((format) => (
                  <button
                    key={format}
                    type="button"
                    role="menuitem"
                    className="pd-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onMediaDownload?.(format);
                    }}
                  >
                    {format.toUpperCase()}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      <IconButton size="sm" aria-label="Refresh preview" onClick={() => onMediaRefresh?.()}>
        <IconRefresh size={16} />
      </IconButton>
      {/* A previewed file that lives on disk (opened from the tree / written by a
          tool) can be opened in its native app or revealed in Finder — same
          control the file tabs use. Generated media with no filePath omits it. */}
      {tab.filePath ? (
        <OpenSplit tab={tab} onOpen={onOpen} onOpenWith={onOpenWith} onReveal={onReveal} />
      ) : null}
      <IconButton size="sm" aria-label="Expand preview" onClick={() => onMediaExpand?.()}>
        <IconExpand size={16} />
      </IconButton>
      <IconButton size="sm" aria-label="Close preview" onClick={() => onClose?.()}>
        <IconClose size={16} />
      </IconButton>
    </>
  );
}
