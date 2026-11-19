/**
 * "MORE MODELS", and the model list every quick-menu flyout shares.
 *
 * The user asked for favouriting, a configurable quick menu, and a "more
 * models" surface that reveals a search box once the list is long enough plus
 * a scrollable list of everything, largest to smallest, with org icons and
 * model names. Then (2026-10-20): "no distinction between downloaded or not in
 * the more. the search bar is akward".
 *
 * So the list now holds EVERY model, in two quiet groups — "On this Mac" first,
 * then "Not downloaded" — and a row that is not on the disk says so in the size
 * column: a download glyph beside the size it would fetch. One on the disk shows
 * no size (the user, 2026-11-14). The search is a ROW of the menu rather than a
 * text box set inside it: the row's height, the glyph in the column where a
 * row's glyph sits, no fill, an inset hairline under it. It reads as the first
 * line of the list, which is what it is.
 *
 * The same list is what a preset's flyout offers when the user re-points it
 * ("choose" mode), so picking a model looks the same wherever it happens.
 *
 * The sort and search rules live in quick-menu.ts with their reasoning; this
 * file only draws them. Rows are menu items, so the arrow keys walk them; the
 * search field hands ArrowDown to the first row.
 */
import {
  DropdownMenuItem,
  IconCheck,
  IconDownload,
  IconMonitor,
  IconPin,
  IconSearch,
} from '@bobble/ui';
import { type JSX, type KeyboardEvent, type ReactNode, useMemo, useState } from 'react';
import { compactBytes } from '../models/models-layout';
import { OrgAvatar } from '../settings/brand-icons';
import {
  bySizeDownloadedFirst,
  filterModels,
  type MenuModel,
  shouldShowSearch,
} from './quick-menu';

/** A download in flight, as much of it as a row needs to draw itself. */
export interface RowDownloadState {
  readonly modelId: string;
  /** 0–1, or null before the size is known. */
  readonly fraction: number | null;
}

export interface ModelListProps {
  readonly models: readonly MenuModel[];
  /**
   * `browse`: More models — picking a downloaded model runs it, picking one
   * that is not starts its download, and each row has a pin.
   * `choose`: a preset's flyout — picking any model points the preset at it
   * (a preset may name a model not fetched yet; the menu then offers Download).
   */
  readonly mode: 'browse' | 'choose';
  /** The row to tick: the model in use (browse) or the preset's binding (choose). */
  readonly activeModelId: string | null;
  readonly favourites?: readonly string[];
  readonly onPick: (modelId: string) => void;
  readonly onToggleFavourite?: (modelId: string) => void;
  readonly onDownload?: (modelId: string) => void;
  readonly downloading?: RowDownloadState | null;
  /** Rows drawn above the list (choose mode: "Let the app choose"). */
  readonly leading?: ReactNode;
  readonly testid?: string;
}

/** The size column: where a row says whether its model is on this Mac. */
function StateChip({
  m,
  downloading,
}: {
  m: MenuModel;
  downloading: RowDownloadState | null | undefined;
}): JSX.Element {
  if (downloading !== null && downloading !== undefined && downloading.modelId === m.id) {
    const pct = downloading.fraction === null ? null : Math.round(downloading.fraction * 100);
    return (
      <span className="pd-quickmenu-size" data-testid="model-state" data-state="downloading">
        {pct === null ? 'Starting…' : `${pct}%`}
      </span>
    );
  }
  if (m.downloaded) {
    /* No size for a model already here (the user, 2026-11-14: "don't display sizes
       next to downloaded models"); the group heading says where it is. */
    return (
      <span
        className="pd-quickmenu-size"
        data-testid="model-state"
        data-state="on-disk"
        title="On this Mac"
      />
    );
  }
  return (
    <span
      className="pd-quickmenu-size"
      data-testid="model-state"
      data-state="not-downloaded"
      title={m.bytes > 0 ? `Not downloaded · ${compactBytes(m.bytes)} to fetch` : 'Not downloaded'}
    >
      <IconDownload size={12} />
      {m.bytes > 0 ? compactBytes(m.bytes) : null}
    </span>
  );
}

/** From the search field, ArrowDown moves into the list (the menu's own keys take over). */
function intoList(e: KeyboardEvent<HTMLInputElement>): void {
  e.stopPropagation();
  if (e.key !== 'ArrowDown') return;
  const menu = e.currentTarget.closest('[role="menu"]');
  const first = menu?.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])');
  if (first !== null && first !== undefined) {
    e.preventDefault();
    first.focus();
  }
}

export function ModelList({
  models,
  mode,
  activeModelId,
  favourites = [],
  onPick,
  onToggleFavourite,
  onDownload,
  downloading,
  leading,
  testid = 'quick-menu-list',
}: ModelListProps): JSX.Element {
  const [query, setQuery] = useState('');
  const sorted = useMemo(() => bySizeDownloadedFirst(models), [models]);
  const shown = useMemo(() => filterModels(sorted, query), [sorted, query]);
  const searchable = shouldShowSearch(sorted.length);
  const onDisk = shown.filter((m) => m.downloaded && m.remote !== true);
  const notYet = shown.filter((m) => !m.downloaded && m.remote !== true);
  const elsewhere = shown.filter((m) => m.remote === true);

  const row = (m: MenuModel): JSX.Element => {
    const starred = favourites.includes(m.id);
    const active = activeModelId === m.id;
    return (
      <div
        key={m.id}
        className="pd-quickmenu-row"
        data-testid="quick-menu-row"
        data-model={m.id}
        data-downloaded={m.downloaded}
        data-active={active}
      >
        <DropdownMenuItem
          className="pd-quickmenu-pick"
          data-testid="quick-menu-pick"
          data-model={m.id}
          aria-label={
            mode === 'browse' && !m.downloaded
              ? `Download ${m.displayName}${m.bytes > 0 ? `, ${compactBytes(m.bytes)}` : ''}`
              : m.displayName
          }
          onSelect={(e) => {
            if (mode === 'browse' && !m.downloaded) {
              // Keep the menu open: the row's own size column becomes the progress.
              e.preventDefault();
              onDownload?.(m.id);
              return;
            }
            if (mode === 'choose') e.preventDefault();
            onPick(m.id);
          }}
        >
          {m.remote === true ? (
            // Another computer runs it: a computer, not a publisher's mark.
            <IconMonitor size={18} aria-hidden="true" />
          ) : (
            <OrgAvatar org={m.org} size={18} />
          )}
          <span className="pd-quickmenu-name">{m.displayName}</span>
          <StateChip m={m} downloading={downloading} />
          <span className="pd-quickmenu-tick" aria-hidden="true">
            {active ? <IconCheck size={13} /> : null}
          </span>
        </DropdownMenuItem>
        {mode === 'browse' && onToggleFavourite !== undefined ? (
          /* Pinning is a separate hit target from picking: the two are
             different intentions and merging them would make every pin a model
             switch. (The keyboard path to a pin is the Models page's Pinned
             tray; this is the pointer's shortcut.) */
          <button
            type="button"
            tabIndex={-1}
            className="pd-quickmenu-star"
            data-testid="quick-menu-star"
            data-starred={starred}
            aria-label={starred ? `Unpin ${m.displayName}` : `Pin ${m.displayName}`}
            title={starred ? 'Unpin from the menu' : 'Pin to the menu'}
            onClick={() => onToggleFavourite(m.id)}
          >
            <IconPin size={13} />
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <>
      {searchable ? (
        <div className="pd-quickmenu-search">
          <IconSearch size={14} />
          <input
            data-testid="quick-menu-search"
            className="pd-quickmenu-search-input"
            placeholder={`Search ${sorted.length} models`}
            aria-label="Search models"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            // A menu's typeahead treats every printable key as "jump to the row
            // starting with this", which is the opposite of what a search field
            // is for; ArrowDown still walks into the list.
            onKeyDown={intoList}
          />
        </div>
      ) : null}
      <div className="pd-quickmenu-list pd-scroll" data-testid={testid}>
        {leading}
        {shown.length === 0 ? (
          <p className="pd-quickmenu-empty" data-testid="quick-menu-empty">
            {sorted.length === 0 ? 'No chat models yet.' : `Nothing matches “${query.trim()}”.`}
          </p>
        ) : (
          <>
            {elsewhere.length > 0 ? (
              <div className="pd-quickmenu-group" data-testid="quick-menu-group-elsewhere">
                On other computers
              </div>
            ) : null}
            {elsewhere.map(row)}
            {onDisk.length > 0 && (notYet.length > 0 || elsewhere.length > 0) ? (
              <div className="pd-quickmenu-group">On this Mac</div>
            ) : null}
            {onDisk.map(row)}
            {notYet.length > 0 ? (
              <div className="pd-quickmenu-group" data-testid="quick-menu-group-remote">
                Not downloaded
              </div>
            ) : null}
            {notYet.map(row)}
          </>
        )}
      </div>
    </>
  );
}

export interface QuickMenuPanelProps {
  readonly models: readonly MenuModel[];
  readonly favourites: readonly string[];
  readonly activeModelId: string | null;
  readonly onToggleFavourite: (modelId: string) => void;
  readonly onPick: (modelId: string) => void;
  readonly onDownload: (modelId: string) => void;
  readonly downloading: RowDownloadState | null;
}

/** The "More models" flyout: every model, pins, and the download for the rest. */
export function QuickMenuPanel(props: QuickMenuPanelProps): JSX.Element {
  return (
    <div className="pd-quickmenu" data-testid="quick-menu-panel">
      <ModelList
        mode="browse"
        models={props.models}
        favourites={props.favourites}
        activeModelId={props.activeModelId}
        onPick={props.onPick}
        onToggleFavourite={props.onToggleFavourite}
        onDownload={props.onDownload}
        downloading={props.downloading}
      />
    </div>
  );
}
