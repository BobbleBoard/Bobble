/**
 * TierPickerMenu (round-14 keystone) — the ONE model picker, shared by the
 * footer chip and the composer bar. Auto, the user's pins, the presets (the
 * capability tiers, editable) and "More models".
 *
 * Self-contained: it reads its own state (recommendation catalog, current
 * selection, the user's quick-menu config) so a consumer only supplies the
 * trigger element (children).
 *
 * THE SHAPE, after the user's notes of 2026-10-20 ("manage models has a > as if
 * it's a hover to expand … the whole dropdown becomes scrollable if too many
 * are pinned rather than just the pinned section"):
 *
 *   - The menu itself never scrolls. It is a column whose one flexible part is
 *     the PINNED list: that list takes the room there is and scrolls inside it,
 *     so Auto stays at the top and More models at the foot
 *     however many models are pinned.
 *   - Pins and presets say whether their model is on this Mac: a tick slot for one
 *     that is, the app's Download button for one that is not. Pins are sorted,
 *     downloaded first (quick-menu.ts › pinnedModels).
 *   - The Presets group has a header that folds it away (remembered) and an
 *     Edit switch that turns each preset into a flyout to re-point, rename or
 *     remove it, plus "New preset" (PresetFlyout.tsx).
 *   - No "Manage models" at the foot (the user, 2026-10-25: "remove the model
 *     manager link from the model selector modal and just clean it up"); the
 *     Models page is a sidebar click away.
 */

import { sayIfRaw } from '@bobble/shared';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  IconCheck,
  IconChevronDown,
  IconPlus,
} from '@bobble/ui';
import { type ReactNode, useState } from 'react';
import type { ModelTier } from '../../../../packages/harness/src/model/tier.ts';
import { DownloadBar } from '../models/DownloadBar';
import { compactBytes } from '../models/models-layout';
import { downloadFraction, type LlmDownloadState, useLlmStore } from '../state/llm-store';
import { useModelMenuStore } from '../state/model-menu-store';
import { selectionTier } from '../state/model-selection';
import { usePiStore } from '../state/pi-slice';
import { editQuickMenu, useModelSelection, useQuickMenu } from '../state/settings-store';
import { selectAuto, selectModel, selectTier } from './auto-router';
import { PresetFlyout } from './PresetFlyout';
import { riskBadge, worthWarning } from './prefill-risk';
import { prefillSeconds } from './prefill-speed';
import { QuickMenuPanel } from './QuickMenuPanel';
import {
  addSlot,
  bindSlot,
  nextPresetLabel,
  type QuickMenuRow,
  quickMenuRows,
  removeSlot,
  renameSlot,
  setPresetsCollapsed,
  toggleFavourite,
} from './quick-menu';
import { useMenuModels, useTierPicks } from './use-menu-models';
import { conversationTokens } from './use-reprefill-warning';
import './model-selector.css';

/*
 * NO GLYPHS ON THE MODEL ROWS. The user: "model picker doesn't have to have
 * icons." Every icon there was a decoration on a row whose LABEL already said
 * the whole thing. The two glyphs left are controls: the Presets disclosure and
 * the Models page button.
 */

/**
 * THE DOWNLOAD CONTROL FOR ONE MENU ROW — the app's blue button, and the bar it
 * becomes.
 *
 * The user: "instead of the little dot and download put the blue download button
 * that does the progressbar from the model manager." So this is the same
 * `DownloadBar` the Model hub uses, behind the same button, rather than a second
 * download affordance invented for a menu.
 *
 * IT MUST NOT SELECT THE ROW, and the row itself is what enforces that: a row
 * whose model is not on disk cancels its own `onSelect` (see below), because
 * picking it would be asking to run something there is nothing to run. That one
 * rule also keeps the menu OPEN while you press Download, which is what lets you
 * watch the bar you just started.
 */
function RowDownload({
  modelId,
  label,
  download,
  onStart,
  onCancel,
}: {
  modelId: string | null;
  label: string;
  download: LlmDownloadState | null;
  onStart: (id: string) => Promise<void>;
  onCancel: () => Promise<void>;
}): ReactNode {
  if (modelId === null) return undefined;
  const mine = download !== null && download.modelId === modelId;
  if (mine) {
    return (
      <span>
        <DownloadBar
          fraction={downloadFraction(download)}
          received={download.jobReceived ?? download.received}
          total={download.jobTotal ?? download.total}
          label={`Cancel ${label}`}
          testid={`tier-progress-${modelId}`}
          onCancel={() => void onCancel()}
        />
      </span>
    );
  }
  return (
    <button
      type="button"
      data-testid={`tier-download-${modelId}`}
      onClick={() => void onStart(modelId)}
      /* The app's one download button: blue ground, white text. In this menu it
         appears only under the pointer (model-selector.css › .pd-qm-swap), and
         when the pointer is ON it, it says so — darker, ringed — so the button
         and the row it sits in can never both look like the thing you are on. */
      className="pd-qm-dl pd-focusable"
    >
      Download
    </button>
  );
}

export interface TierPickerMenuProps {
  /** The trigger element (the footer chip, or a bar `.pd-tier-seg` button). */
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  /** Optional `data-testid` for the menu surface (e.g. the footer's). */
  menuTestId?: string;
}

/** The shared Auto + pins + presets picker. Opens instantly (no animation, round-10 #11). */
export function TierPickerMenu({
  children,
  side = 'top',
  align = 'start',
  menuTestId,
}: TierPickerMenuProps) {
  const recommendation = useLlmStore((s) => s.recommendation);
  const refreshCatalog = useLlmStore((s) => s.refreshCatalog);
  /* The download in flight, and the two actions the row's button drives. One
     download runs at a time, so a single state is all the menu needs to know
     whether THIS row is the one transferring. */
  const download = useLlmStore((s) => s.download);
  const downloadError = useLlmStore((s) => s.downloadError);
  const downloadModel = useLlmStore((s) => s.downloadModel);
  const cancelDownload = useLlmStore((s) => s.cancelDownload);
  const quickMenu = useQuickMenu();
  // Open from here, or from a card that offers another model (TurnProblemCard).
  const menuOpen = useModelMenuStore((s) => s.open);
  const setMenuOpen = useModelMenuStore((s) => s.setOpen);
  const selection = useModelSelection();
  const isAuto = selection.mode === 'auto';
  const activeTier = selectionTier(selection);
  /* Edit mode for the presets, and which preset's flyout is open in it. Both
     are this opening's: a menu that reopened mid-edit would be a surprise. */
  const [editing, setEditing] = useState(false);
  const [openPreset, setOpenPreset] = useState<string | null>(null);
  /*
   * WHAT A SWITCH FROM HERE WOULD COST. `conversationTokens` is the engine's own
   * prompt count for the last turn, so this is the real size of what a different
   * model would have to read — not an estimate from message lengths.
   */
  const liveModelId = useLlmStore((s) => s.status.model?.id ?? null);
  const chatTokens = conversationTokens(usePiStore((st) => st.messages));
  const describeRow = (
    secondary: string | undefined,
    rowModelId: string | null,
  ): string | undefined => {
    if (rowModelId === null || rowModelId === liveModelId || !worthWarning(chatTokens)) {
      return secondary;
    }
    const badge = riskBadge({
      tokens: chatTokens,
      cause: 'model-switch',
      seconds: prefillSeconds(rowModelId, chatTokens),
    });
    return secondary === undefined ? badge : `${secondary} · ${badge}`;
  };

  const menuModels = useMenuModels();
  const tierPicks = useTierPicks(menuModels);
  const rows = quickMenuRows(quickMenu, menuModels, tierPicks);
  const pins = rows.filter((r) => r.kind === 'favourite');
  const presets = rows.filter((r) => r.kind === 'slot');
  const collapsed = quickMenu.presetsCollapsed === true && !editing;
  /* WHICH model a row would fetch. A slot pinned to a model names it directly;
     one still following the app's choice has to ask the recommendation, because
     the row itself only knows the tier. */
  const downloadIdFor = (row: { modelId: string | null; tier?: ModelTier }): string | null =>
    row.modelId ??
    (row.tier === undefined ? null : (recommendation?.tierModels?.[row.tier]?.modelId ?? null));
  const downloading =
    download === null ? null : { modelId: download.modelId, fraction: downloadFraction(download) };

  /*
   * QUICK KEYS, as Claude's model menu has them (the user, 2026-11-21): every row
   * that can be picked right now gets a digit at its end, 1 for Auto then down the
   * list, and pressing it while the menu is open picks the row (the shared menu's
   * `shortcut`). The chosen row shows a blue check where its digit would be. Rows
   * that still need a download get none: there is nothing to pick yet.
   */
  const keyed = [
    'auto',
    ...pins.filter((r) => r.downloaded).map((r) => r.key),
    ...(collapsed ? [] : presets.filter((r) => r.downloaded).map((r) => r.key)),
  ].slice(0, 9);
  const keyOf = (key: string): string | undefined => {
    const i = keyed.indexOf(key);
    return i < 0 || editing ? undefined : String(i + 1);
  };
  const tickOrKey = (selected: boolean, key: string | undefined): ReactNode => (
    <span className="pd-qm-tick" data-on={selected} aria-hidden="true">
      {selected ? (
        <IconCheck size={14} />
      ) : key !== undefined ? (
        <span className="pd-qm-key">{key}</span>
      ) : null}
    </span>
  );

  const isSelected = (row: QuickMenuRow): boolean =>
    row.kind === 'favourite' || row.modelId !== null
      ? selection.mode === 'model' && selection.modelId === row.modelId
      : row.tier !== undefined && activeTier === row.tier;

  /*
   * A ROW'S STATE, in the hint column: nothing but the tick when its model is on
   * this Mac (no size: the user, 2026-11-14, "don't display sizes next to
   * downloaded models"), its size and the Download button when it is not. Both
   * carry `model-state`, so the probe can ask every row the same question.
   */
  const stateOf = (row: QuickMenuRow): ReactNode =>
    row.downloaded ? (
      <span className="pd-qm-state" data-testid="model-state" data-state="on-disk">
        {tickOrKey(isSelected(row), keyOf(row.key))}
      </span>
    ) : (
      <span
        className="pd-qm-state"
        data-testid="model-state"
        data-state="not-downloaded"
        data-busy={download !== null && download.modelId === downloadIdFor(row)}
      >
        {/* At rest the row says how big the model is; under the pointer the
            same place offers to fetch it. One cell, so nothing moves. */}
        <span className="pd-qm-swap">
          {row.bytes > 0 ? <span className="pd-qm-size">{compactBytes(row.bytes)}</span> : null}
          <RowDownload
            modelId={downloadIdFor(row)}
            label={row.secondary ?? row.label}
            download={download}
            onStart={downloadModel}
            onCancel={cancelDownload}
          />
        </span>
        <span className="pd-qm-tick" aria-hidden="true" />
      </span>
    );

  /* The refusal, where the button was pressed. The user: "clicking download on
     the model picker … does not download them or show any user indication …
     that there's not enough disk space". The bar flashed and vanished; the
     reason stayed in a log. */
  const errorFor = (row: QuickMenuRow): ReactNode =>
    downloadError !== null && downloadError.modelId === downloadIdFor(row) ? (
      <span className="pd-tier-download-error" data-testid="tier-download-error">
        {sayIfRaw(downloadError.error, 'download')}
      </span>
    ) : null;

  const pickRow = (row: QuickMenuRow, e: Event): void => {
    /* A row whose model is not downloaded selects NOTHING and keeps the menu
       open — its Download button is the only thing in it that does anything,
       and closing the menu on the press would hide the bar it just started. */
    if (!row.downloaded) {
      e.preventDefault();
      return;
    }
    // No preventDefault otherwise: the menu MUST close on selection (the user #3).
    if (row.modelId !== null) void selectModel(row.modelId);
    else if (row.tier !== undefined) void selectTier(row.tier);
  };

  /* The keyboard's way to the Download button, which a menu's arrow keys
     cannot reach: Enter on a row that needs a download starts it. */
  const downloadOnEnter = (row: QuickMenuRow, e: { key: string; preventDefault(): void }): void => {
    if (row.downloaded || (e.key !== 'Enter' && e.key !== ' ')) return;
    const id = downloadIdFor(row);
    if (id === null) return;
    e.preventDefault();
    void downloadModel(id);
  };

  const togglePresets = (): void => {
    void editQuickMenu((c) => setPresetsCollapsed(c, !(c.presetsCollapsed === true)));
  };

  return (
    <DropdownMenu
      open={menuOpen}
      onOpenChange={(open) => {
        setMenuOpen(open);
        if (!open) {
          setEditing(false);
          setOpenPreset(null);
        }
        // Refresh the catalog so tierModels + downloaded flags are current.
        if (open) void refreshCatalog();
      }}
    >
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        className="pd-menu--instant pd-qm"
        align={align}
        side={side}
        data-testid={menuTestId}
      >
        <DropdownMenuItem
          data-testid="footer-auto"
          description="The best model for each task"
          hint={tickOrKey(isAuto, keyOf('auto'))}
          shortcut={keyOf('auto')}
          onSelect={() => void selectAuto()}
        >
          Auto
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        {pins.length > 0 ? (
          <>
            <DropdownMenuLabel className="pd-qm-label">Pinned</DropdownMenuLabel>
            {/* THE ONE PART THAT SCROLLS (see the file docstring). */}
            <div className="pd-qm-pinned" data-testid="quick-pinned-list" data-count={pins.length}>
              {pins.map((row) => (
                <DropdownMenuItem
                  key={row.key}
                  data-testid="footer-favourite"
                  data-model={row.modelId ?? undefined}
                  data-downloaded={row.downloaded}
                  className="pd-qm-pin"
                  hint={stateOf(row)}
                  shortcut={keyOf(row.key)}
                  onSelect={(e) => pickRow(row, e)}
                  onKeyDown={(e) => downloadOnEnter(row, e)}
                >
                  <span className="pd-qm-pin-name" data-downloaded={row.downloaded}>
                    {row.label}
                  </span>
                  {errorFor(row)}
                </DropdownMenuItem>
              ))}
            </div>
            <DropdownMenuSeparator />
          </>
        ) : null}

        {/* PRESETS: a header that folds the group, and an Edit switch. Two items
            side by side, so the arrow keys reach both. */}
        <div className="pd-qm-head" role="none">
          <DropdownMenuItem
            data-testid="presets-collapse"
            className="pd-qm-head-toggle"
            aria-expanded={!collapsed}
            onSelect={(e) => {
              e.preventDefault();
              if (editing) return;
              togglePresets();
            }}
          >
            <span className="pd-qm-head-label">Presets</span>
            <span className="pd-qm-disclosure" data-collapsed={collapsed} aria-hidden="true">
              <IconChevronDown size={13} />
            </span>
            {/* Folded, the header still says the one thing worth knowing: which
                preset is in use, if one is ("Presets › Balanced ✓" without
                opening it). Otherwise how many are tucked away — never
                "Presets › 3 presets", which says "presets" twice. */}
            {collapsed ? (
              <span className="pd-qm-head-summary" data-testid="presets-summary">
                {presets.find((r) => r.downloaded && isSelected(r))?.label ?? presets.length}
              </span>
            ) : null}
          </DropdownMenuItem>
          <DropdownMenuItem
            data-testid="presets-edit"
            className="pd-qm-head-edit"
            data-editing={editing}
            onSelect={(e) => {
              e.preventDefault();
              if (!editing && quickMenu.presetsCollapsed === true) {
                void editQuickMenu((c) => setPresetsCollapsed(c, false));
              }
              setEditing((v) => !v);
              setOpenPreset(null);
            }}
          >
            {editing ? 'Done' : 'Edit'}
          </DropdownMenuItem>
        </div>

        {collapsed ? null : (
          <div className="pd-qm-presets" data-testid="quick-presets" data-editing={editing}>
            {editing
              ? presets.map((row) => {
                  const slotId = row.key.slice('slot:'.length);
                  const slot = quickMenu.slots.find((s) => s.id === slotId);
                  if (slot === undefined) return null;
                  const pick = row.tier === undefined ? undefined : tierPicks[row.tier];
                  return (
                    <DropdownMenuSub
                      key={row.key}
                      open={openPreset === slotId}
                      onOpenChange={(o) => setOpenPreset(o ? slotId : null)}
                    >
                      <DropdownMenuSubTrigger
                        data-testid={`preset-edit-${slotId}`}
                        className="pd-menu-item--descriptive pd-qm-edit-row"
                      >
                        <span className="pd-menu-item-body">
                          <span className="pd-menu-item-title">{row.label}</span>
                          <span className="pd-menu-item-description">
                            {row.secondary ?? 'No model yet'}
                            {row.following && row.secondary !== null ? ' · the app’s pick' : ''}
                            {!row.downloaded && row.secondary !== null ? ' · not downloaded' : ''}
                          </span>
                        </span>
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent
                        data-testid={`preset-flyout-${slotId}`}
                        alignOffset={-4}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <PresetFlyout
                          slot={slot}
                          models={menuModels}
                          appPick={pick?.displayName ?? null}
                          placeholder={slot.label}
                          onRename={(label) =>
                            void editQuickMenu((c) => renameSlot(c, slotId, label))
                          }
                          onBind={(id) => {
                            void editQuickMenu((c) => bindSlot(c, slotId, id));
                            setOpenPreset(null);
                          }}
                          onCreate={() => undefined}
                          onRemove={() => {
                            void editQuickMenu((c) => removeSlot(c, slotId));
                            setOpenPreset(null);
                          }}
                        />
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  );
                })
              : presets.map((row) => (
                  <DropdownMenuItem
                    key={row.key}
                    data-testid="footer-tier"
                    data-downloaded={row.downloaded}
                    /*
                     * The model's name, and — when switching would cost a full
                     * re-read of a long chat — what it would cost. The user:
                     * "flagged to the user to my face right there whenever
                     * anything threatens to cause a full re prefill (including
                     * model switches) at over 16k context." The moment of choice
                     * is the honest place for it.
                     */
                    description={
                      errorFor(row) ?? describeRow(row.secondary ?? undefined, row.runsModelId)
                    }
                    hint={stateOf(row)}
                    shortcut={keyOf(row.key)}
                    onSelect={(e) => pickRow(row, e)}
                    onKeyDown={(e) => downloadOnEnter(row, e)}
                  >
                    {row.label}
                  </DropdownMenuItem>
                ))}
            {editing ? (
              <DropdownMenuSub
                open={openPreset === '__new'}
                onOpenChange={(o) => setOpenPreset(o ? '__new' : null)}
              >
                <DropdownMenuSubTrigger
                  data-testid="preset-add-menu"
                  className="pd-qm-add"
                  icon={<IconPlus size={14} />}
                >
                  New preset
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent
                  data-testid="preset-flyout-new"
                  alignOffset={-4}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <PresetFlyout
                    slot={null}
                    models={menuModels}
                    appPick={null}
                    placeholder={nextPresetLabel(quickMenu)}
                    onRename={() => undefined}
                    onBind={() => undefined}
                    onRemove={() => undefined}
                    onCreate={(label, id) => {
                      void editQuickMenu((c) => addSlot(c, label, id));
                      setOpenPreset(null);
                    }}
                  />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : null}
          </div>
        )}

        <DropdownMenuSeparator />
        {/*
         * "More models" FLIES OUT TO THE SIDE — a real submenu, so its
         * chevron is honest. The user: "I need to hover on the more models >
         * and then have the stuff popup on the right side, not click and
         * have a menu within a menu."
         */}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger data-testid="footer-more-models">
            More models
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            data-testid="footer-more-models-panel"
            alignOffset={-4}
            /* The panel carries a search field, and Radix's menu typeahead
                   would otherwise eat the keystrokes and jump focus to whatever
                   row started with that letter. */
            onKeyDown={(e) => e.stopPropagation()}
          >
            <QuickMenuPanel
              models={menuModels}
              favourites={quickMenu.favourites}
              activeModelId={selection.mode === 'model' ? selection.modelId : null}
              onToggleFavourite={(id) => void editQuickMenu((c) => toggleFavourite(c, id))}
              onPick={(id) => void selectModel(id)}
              onDownload={(id) => void downloadModel(id)}
              downloading={downloading}
            />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
