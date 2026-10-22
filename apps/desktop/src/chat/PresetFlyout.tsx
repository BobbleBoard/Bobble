/**
 * ONE PRESET, CHANGED FROM THE MENU IT LIVES IN.
 *
 * The user (2026-10-20): "there's no collapsing or easily changing right there
 * the 'fast' 'balanced' and 'intelligent' presets or adding your own". The only
 * way to re-point Fast was a second mode at the foot of "More models": a text
 * box and a native <select> per slot, two hovers away from the row it changed.
 *
 * Now the Presets group has an Edit switch, and in edit mode each preset row
 * opens THIS flyout beside it: its name at the top (a rename is a label over a
 * binding — the field never touches which model runs), then the same model list
 * "More models" draws, where picking a row points the preset at it. A default
 * preset can be handed back to the app's own pick; an added one can be removed.
 * "New preset" opens the same flyout with an empty name.
 */
import { DropdownMenuItem, DropdownMenuSeparator, IconCheck } from '@bobble/ui';
import { type JSX, useState } from 'react';
import { ModelList } from './QuickMenuPanel';
import type { MenuModel, QuickSlot } from './quick-menu';

export interface PresetFlyoutProps {
  /** The preset being changed, or null for "New preset". */
  readonly slot: QuickSlot | null;
  readonly models: readonly MenuModel[];
  /** The app's own pick for a default preset's tier, for "Let the app choose". */
  readonly appPick: string | null;
  /** The label a new preset gets when its name is left blank. */
  readonly placeholder: string;
  readonly onRename: (label: string) => void;
  readonly onBind: (modelId: string | null) => void;
  readonly onCreate: (label: string, modelId: string) => void;
  readonly onRemove: () => void;
}

export function PresetFlyout({
  slot,
  models,
  appPick,
  placeholder,
  onRename,
  onBind,
  onCreate,
  onRemove,
}: PresetFlyoutProps): JSX.Element {
  const [draft, setDraft] = useState(slot?.label ?? '');
  const commit = (): void => {
    if (slot !== null && draft.trim() !== '' && draft.trim() !== slot.label) onRename(draft);
  };
  const fixed = slot?.tier !== undefined;

  return (
    <div
      className="pd-quickmenu pd-qm-flyout"
      data-testid={slot === null ? 'preset-flyout-body-new' : `preset-flyout-body-${slot.id}`}
    >
      <label className="pd-qm-namefield">
        <span className="pd-qm-namefield-label">Name</span>
        <input
          data-testid="preset-name"
          className="pd-qm-namefield-input"
          value={draft}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
          }}
        />
      </label>
      {slot === null ? <div className="pd-qm-flyout-hint">Pick the model it runs</div> : null}
      <ModelList
        mode="choose"
        models={models}
        activeModelId={slot?.modelId ?? null}
        testid={slot === null ? 'preset-models-new' : `preset-models-${slot.id}`}
        onPick={(id) => {
          if (slot === null) {
            onCreate(draft.trim() === '' ? placeholder : draft, id);
            return;
          }
          commit();
          onBind(id);
        }}
        leading={
          fixed ? (
            <DropdownMenuItem
              className="pd-quickmenu-pick"
              data-testid="preset-follow"
              onSelect={(e) => {
                e.preventDefault();
                commit();
                onBind(null);
              }}
            >
              <span className="pd-quickmenu-name">
                Let the app choose
                {appPick !== null ? <span className="pd-qm-follow-pick"> · {appPick}</span> : null}
              </span>
              <span className="pd-quickmenu-tick" aria-hidden="true">
                {slot?.modelId === null ? <IconCheck size={13} /> : null}
              </span>
            </DropdownMenuItem>
          ) : null
        }
      />
      {slot !== null && !fixed ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            danger
            data-testid="preset-delete"
            onSelect={(e) => {
              e.preventDefault();
              onRemove();
            }}
          >
            Remove preset
          </DropdownMenuItem>
        </>
      ) : null}
    </div>
  );
}
