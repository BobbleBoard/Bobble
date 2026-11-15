/**
 * Composer footer cluster: the current-model chip (with a menu that switches pi
 * models and downloads/starts local ones). The turn-stats info button beside it is
 * gone — the user (2026-11-14): "remove the info button totally". The
 * download progress that used to sit here lives in the task tray now (its
 * "Downloads" group, state/tray-transfers.ts) — the user: "remove all progressbar and
 * such from the input area". When nothing is set up it shows
 * a tasteful "pick a model" affordance that kicks off a download (full model
 * manager is W10).
 *
 * Round-A: the live tok/s readout moved off the input bar to the per-message
 * action bar (#2); the context-fullness ring moved to the sticking-out ComposerBar
 * (#5). Blind-test #1: ALL run
 * status (the harness stage/timer/repair cluster, the "switching…" pill) left the
 * footer for the ONE thread indicator, so the input bar shows no run state.
 */
import type { Model } from '@bobble/engine';
import { Button, IconChevronDown } from '@bobble/ui';
import { useLlmStore } from '../state/llm-store';
import { usePiStore } from '../state/pi-slice';
import { useModelSelection, useUserMode } from '../state/settings-store';
import { AutoDownloadPrompt } from './AutoDownloadPrompt';
import { chipLabel } from './footer-models';
import { TierPickerMenu } from './TierPickerMenu';

export function ComposerFooter({ piModels }: { piModels: Model[] }) {
  const agentModel = usePiStore((s) => s.agent.model);
  const status = useLlmStore((s) => s.status);
  const catalog = useLlmStore((s) => s.catalog);
  // Round-12 (W3): the model chip + its picker are mode-aware. The picker itself
  // (Auto + the three capability tiers) is the shared TierPickerMenu; here we
  // only decide the CHIP LABEL from the mode + selection.
  const userMode = useUserMode();
  const selection = useModelSelection();

  // Round-A (#3): the chip names the model ACTUALLY RESIDENT in the inference
  // server right now — "Auto · <loaded model>" under Auto (never the tier). Prefer
  // the local supervisor's loaded model (status.model), falling back to pi's active
  // provider model name. Falls back to a "pick a model" affordance when nothing is
  // named yet.
  const loadedModelName = status.model?.displayName ?? agentModel?.name ?? null;
  /* The PINNED model's own name, from the same catalog the picker's rows and
     its checkmark come from — so the chip and the menu cannot disagree. */
  const pinnedModelName =
    selection.mode === 'model'
      ? (catalog.find((e) => e.id === selection.modelId)?.displayName ?? null)
      : null;
  const label =
    chipLabel(userMode, selection, loadedModelName, pinnedModelName) ??
    (piModels.length > 0 ? 'Choose model' : 'Pick a model');

  /* No download bar here any more. The user (2026-09-13): "remove all progressbar
     and such from the input area, move it up to the top bar" — the task tray's
     "Downloads" group (top-left) is the one place. The span anchors the friendly
     auto-download card, which floats just above the model chip when Auto resolves
     to an un-downloaded tier. */
  return (
    <span className="relative flex items-center">
      <AutoDownloadPrompt />
      {/* The shared tier picker (Auto + the three capability tiers, + a power-mode
          "More models" deep-link). The chip is its trigger. */}
      <TierPickerMenu align="start" side="top" menuTestId="footer-model-menu">
        <Button
          variant="ghost"
          size="sm"
          className="pd-composer-chip gap-1"
          data-testid="footer-model-chip"
        >
          <span className="max-w-[180px] truncate">{label}</span>
          <IconChevronDown size={16} />
        </Button>
      </TierPickerMenu>
    </span>
  );
}
