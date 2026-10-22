/**
 * THE QUICK MENU, EDITED BY HAND — on the Models page, above the chat models.
 *
 * The user (2026-10-20): "in the model manager these should be readily
 * accessible I think to just some sort of circle with - in it in the corner of
 * each or drag them off and drag other models in that the user wants there,
 * some simple visual editor like that."
 *
 * So each preset is a SLOT holding one model, drawn as a chip. A chip has a
 * minus badge in its corner; pressing it takes the model off. A chip can be
 * dragged off the slot (same result), or onto another slot (it moves there).
 * Any chat model in the list below can be dragged onto a slot to put it there,
 * or into Pinned to pin it. "New preset" adds a slot and puts its name under
 * the cursor.
 *
 * What taking the model off means for the three shipped presets is decided in
 * quick-menu.ts › clearSlot: they cannot be deleted, so they go back to the
 * app's own pick for their tier (drawn as a dashed chip, "app's pick"); an
 * added preset is left empty, ready for a drop. An added preset can also be
 * deleted (its bin). A rename is a label over a binding — the name field never
 * touches which model runs.
 *
 * EVERY DRAG HAS A KEYBOARD AND CLICK PATH: a slot's chevron opens a list to
 * choose its model, the Pinned tray's "Pin a model" does the same for pins, and
 * every minus badge is a button. Edits go through `editQuickMenu`, which reads
 * the live config at apply time (the stale-config clobber).
 */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconCheck,
  IconChevronDown,
  IconDownload,
  IconMinus,
  IconPlus,
  IconTrash,
} from '@bobble/ui';
import { type JSX, type KeyboardEvent, type PointerEvent, useEffect, useState } from 'react';
import { ModelList } from '../chat/QuickMenuPanel';
import {
  addFavourite,
  addSlot,
  bindSlot,
  clearSlot,
  isDefaultSlot,
  type MenuModel,
  nextPresetLabel,
  type QuickMenuRow,
  quickMenuRows,
  removeFavourite,
  removeSlot,
  renameSlot,
  slotIdFor,
} from '../chat/quick-menu';
import { useMenuModels, useTierPicks } from '../chat/use-menu-models';
import { OrgAvatar } from '../settings/brand-icons';
import { editQuickMenu, useQuickMenu, useSettingsStore } from '../state/settings-store';
import { compactBytes } from './models-layout';
import type { QuickDrag } from './use-quick-drag';
import './preset-editor.css';

/** A model as a chip: its mark, its name, and whether it is on this Mac. */
function Chip({
  name,
  org,
  downloaded,
  bytes,
  testid,
  dragging,
  onPointerDown,
  onRemove,
  removeLabel,
  removeTestid,
}: {
  name: string;
  org: string;
  downloaded: boolean;
  bytes: number;
  testid: string;
  dragging: boolean;
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onRemove: () => void;
  removeLabel: string;
  removeTestid: string;
}): JSX.Element {
  return (
    <div
      className="pd-qe-chip"
      data-testid={testid}
      data-dragging={dragging}
      data-downloaded={downloaded}
      onPointerDown={onPointerDown}
    >
      <OrgAvatar org={org} size={20} />
      <span className="pd-qe-chip-body">
        <span className="pd-qe-chip-name">{name}</span>
        <span className="pd-qe-chip-state" data-testid="model-state">
          {downloaded ? (
            bytes > 0 ? (
              compactBytes(bytes)
            ) : (
              'On this Mac'
            )
          ) : (
            <>
              <IconDownload size={11} />
              Not downloaded
            </>
          )}
        </span>
      </span>
      {/* THE MINUS BADGE. A button in its own right (the keyboard path for a
          drag off), and marked so a press on it never starts a drag. */}
      <button
        type="button"
        className="pd-qe-minus"
        data-no-drag
        data-testid={removeTestid}
        aria-label={removeLabel}
        title={removeLabel}
        onClick={onRemove}
      >
        <IconMinus size={10} />
      </button>
    </div>
  );
}

/** Choose a slot's model from a list: the click and keyboard path for a drop. */
function SlotChooser({
  label,
  slotId,
  fixed,
  current,
  appPick,
  models,
}: {
  label: string;
  slotId: string;
  fixed: boolean;
  current: string | null;
  appPick: string | null;
  models: readonly MenuModel[];
}): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="pd-qe-iconbtn"
          data-testid={`preset-choose-${slotId}`}
          aria-label={`Choose the model for ${label}`}
          title="Choose a model"
        >
          <IconChevronDown size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        data-testid={`preset-choose-menu-${slotId}`}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="pd-quickmenu">
          <ModelList
            mode="choose"
            models={models}
            activeModelId={current}
            testid={`preset-choose-list-${slotId}`}
            onPick={(id) => {
              void editQuickMenu((c) => bindSlot(c, slotId, id));
              setOpen(false);
            }}
            leading={
              fixed ? (
                <DropdownMenuItem
                  className="pd-quickmenu-pick"
                  data-testid="preset-follow"
                  onSelect={() => void editQuickMenu((c) => bindSlot(c, slotId, null))}
                >
                  <span className="pd-quickmenu-name">
                    Let the app choose
                    {appPick !== null ? (
                      <span className="pd-qm-follow-pick"> · {appPick}</span>
                    ) : null}
                  </span>
                  <span className="pd-quickmenu-tick" aria-hidden="true">
                    {current === null ? <IconCheck size={13} /> : null}
                  </span>
                </DropdownMenuItem>
              ) : null
            }
          />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The slot's name: a label over the binding, saved on Enter or on leaving it. */
function NameField({
  slotId,
  label,
  focus,
  onFocused,
}: {
  slotId: string;
  label: string;
  focus: boolean;
  onFocused: () => void;
}): JSX.Element {
  const [draft, setDraft] = useState(label);
  useEffect(() => setDraft(label), [label]);
  const commit = (): void => {
    const next = draft.trim();
    if (next === '' || next === label) {
      setDraft(label);
      return;
    }
    void editQuickMenu((c) => renameSlot(c, slotId, next));
  };
  return (
    <input
      ref={(el) => {
        if (el !== null && focus) {
          el.focus();
          el.select();
          onFocused();
        }
      }}
      className="pd-qe-name"
      data-testid={`preset-name-${slotId}`}
      aria-label={`Name of the ${label} preset`}
      value={draft}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(label);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function PresetEditor({ drag }: { drag: QuickDrag }): JSX.Element {
  const quickMenu = useQuickMenu();
  const models = useMenuModels();
  const tierPicks = useTierPicks(models);
  const rows = quickMenuRows(quickMenu, models, tierPicks);
  const presets = rows.filter((r) => r.kind === 'slot');
  const pins = rows.filter((r) => r.kind === 'favourite');
  const [focusSlot, setFocusSlot] = useState<string | null>(null);
  const dragging = drag.active;

  const isDragged = (row: QuickMenuRow, kind: 'preset' | 'pinned'): boolean => {
    const s = dragging?.source;
    if (s === undefined) return false;
    if (kind === 'preset') return s.kind === 'preset' && `slot:${s.slotId}` === row.key;
    return s.kind === 'pinned' && s.modelId === row.modelId;
  };

  const addPreset = (): void => {
    const live = useSettingsStore.getState().settings.modelQuickMenu ?? quickMenu;
    const label = nextPresetLabel(live);
    setFocusSlot(slotIdFor(live, label));
    void editQuickMenu((c) => addSlot(c, label, null));
  };

  return (
    <section
      className="pd-qe"
      data-testid="preset-editor"
      data-dragging={dragging !== null}
      aria-label="The chat's model menu"
    >
      <h2 className="pd-models-h2">
        Quick menu
        <small>What the chat’s model menu offers</small>
      </h2>

      <div className="pd-qe-sub">Presets</div>
      <div className="pd-qe-slots">
        {presets.map((row) => {
          const slotId = row.key.slice('slot:'.length);
          const fixed = isDefaultSlot(slotId);
          const over = drag.over === `preset:${slotId}`;
          const pick = row.tier === undefined ? undefined : tierPicks[row.tier];
          return (
            <div
              key={row.key}
              className="pd-qe-slot"
              data-testid={`preset-slot-${slotId}`}
              data-qe-drop={`preset:${slotId}`}
              data-over={over}
              data-state={
                row.modelId !== null ? 'bound' : row.following && fixed ? 'following' : 'empty'
              }
            >
              <div className="pd-qe-slot-head">
                <NameField
                  slotId={slotId}
                  label={row.label}
                  focus={focusSlot === slotId}
                  onFocused={() => setFocusSlot(null)}
                />
                <SlotChooser
                  label={row.label}
                  slotId={slotId}
                  fixed={fixed}
                  current={row.modelId}
                  appPick={pick?.displayName ?? null}
                  models={models}
                />
                {fixed ? null : (
                  <button
                    type="button"
                    className="pd-qe-iconbtn"
                    data-testid={`preset-delete-${slotId}`}
                    aria-label={`Delete the ${row.label} preset`}
                    title="Delete preset"
                    onClick={() => void editQuickMenu((c) => removeSlot(c, slotId))}
                  >
                    <IconTrash size={13} />
                  </button>
                )}
              </div>
              {row.modelId !== null ? (
                <Chip
                  name={row.secondary ?? row.modelId}
                  org={row.org}
                  downloaded={row.downloaded}
                  bytes={row.bytes}
                  testid={`preset-chip-${slotId}`}
                  dragging={isDragged(row, 'preset')}
                  onPointerDown={drag.begin({
                    source: { kind: 'preset', slotId, modelId: row.modelId },
                    name: row.secondary ?? row.modelId,
                    org: row.org,
                  })}
                  onRemove={() => void editQuickMenu((c) => clearSlot(c, slotId))}
                  removeLabel={`Take ${row.secondary ?? 'the model'} off ${row.label}`}
                  removeTestid={`preset-remove-${slotId}`}
                />
              ) : row.following && fixed ? (
                <div className="pd-qe-follow" data-testid={`preset-following-${slotId}`}>
                  <OrgAvatar org={row.org} size={20} />
                  <span className="pd-qe-chip-body">
                    <span className="pd-qe-chip-name">{row.secondary ?? 'Not chosen yet'}</span>
                    <span className="pd-qe-chip-state" data-testid="model-state">
                      {row.downloaded ? 'The app’s pick' : 'App’s pick · not downloaded'}
                    </span>
                  </span>
                </div>
              ) : (
                <div className="pd-qe-empty" data-testid={`preset-empty-${slotId}`}>
                  Drop a model here
                </div>
              )}
            </div>
          );
        })}
        <button type="button" className="pd-qe-new" data-testid="preset-add" onClick={addPreset}>
          <IconPlus size={14} />
          New preset
        </button>
      </div>

      <div className="pd-qe-sub">Pinned</div>
      <div
        className="pd-qe-pinned"
        data-testid="preset-pinned"
        data-qe-drop="pinned"
        data-over={drag.over === 'pinned'}
      >
        {pins.map((row) => (
          <Chip
            key={row.key}
            name={row.label}
            org={row.org}
            downloaded={row.downloaded}
            bytes={row.bytes}
            testid={`pinned-chip-${row.modelId}`}
            dragging={isDragged(row, 'pinned')}
            onPointerDown={drag.begin({
              source: { kind: 'pinned', modelId: row.modelId ?? '' },
              name: row.label,
              org: row.org,
            })}
            onRemove={() => {
              const id = row.modelId;
              if (id !== null) void editQuickMenu((c) => removeFavourite(c, id));
            }}
            removeLabel={`Unpin ${row.label}`}
            removeTestid={`pinned-remove-${row.modelId}`}
          />
        ))}
        <PinChooser models={models} pinned={quickMenu.favourites} empty={pins.length === 0} />
      </div>

      <p className="pd-qe-hint">
        Drag a chat model from the list below onto a preset, or into Pinned. Drag one off to take it
        out.
      </p>
      {drag.ghost}
    </section>
  );
}

/** "Pin a model": the click and keyboard path for a drop into Pinned. */
function PinChooser({
  models,
  pinned,
  empty,
}: {
  models: readonly MenuModel[];
  pinned: readonly string[];
  empty: boolean;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const unpinned = models.filter((m) => !pinned.includes(m.id));
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="pd-qe-pin-add" data-testid="pinned-add">
          <IconPlus size={13} />
          {empty ? 'Drag a model here, or pick one' : 'Pin a model'}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" onKeyDown={(e) => e.stopPropagation()}>
        <div className="pd-quickmenu">
          <ModelList
            mode="choose"
            models={unpinned}
            activeModelId={null}
            testid="pinned-add-list"
            onPick={(id) => {
              void editQuickMenu((c) => addFavourite(c, id));
              setOpen(false);
            }}
          />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
