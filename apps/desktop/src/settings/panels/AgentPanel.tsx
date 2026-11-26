/**
 * Agent settings: default permission mode + effort + the classifier preset. The
 * permission/effort segments drive the frozen harness through its `/harness`
 * slash commands (settings-store applies them); the preset picker sends
 * `/harness preset <x>` directly (pi-connect) and reflects the harness's live
 * active task class. The descriptions mirror what each level actually changes.
 */
import { SegmentedControl } from '@bobble/ui';
import type { EffortLevel, PermissionMode } from '../../../electron/settings/settings-contract';
import { PERMISSION_CHOICES } from '../../chat/permission-choices';
import { cancelAutoResume } from '../../state/pi-connect';
import { useSettingsStore } from '../../state/settings-store';
import { SettingRow, SettingSection } from '../parts';

const PERMISSION_HINT: Record<PermissionMode, string> = {
  bypass: 'Runs every tool call without review. Fastest, least safe.',
  reviewer:
    'Flags risky shell commands before they run, using regex rules plus a small model when one is loaded.',
  'review-all': 'Approve every tool call yourself.',
  'accept-edits': 'File edits go through without asking; every command asks first.',
  plan: 'Reads and plans, changes nothing: writes and commands that change files are refused.',
};

const EFFORT_HINT: Record<EffortLevel, string> = {
  low: 'Fewest repair passes. Fastest replies.',
  medium: 'Balanced repair + one self-review pass.',
  high: 'More repair attempts, extra review, adversarial checks.',
  max: 'Most reliability passes. Slowest.',
};

export function AgentPanel() {
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);

  return (
    <>
      <SettingSection description="How much oversight and effort the agent applies. Takes effect in the current session.">
        <SettingRow label="Permissions" hint={PERMISSION_HINT[settings.permissionMode]}>
          <SegmentedControl
            aria-label="Permission mode"
            data-testid="settings-permission"
            value={settings.permissionMode}
            onValueChange={(v) => void update({ permissionMode: v as PermissionMode })}
            options={PERMISSION_CHOICES.map((c) => ({ value: c.mode, label: c.name }))}
          />
        </SettingRow>

        <SettingRow label="Effort" hint={EFFORT_HINT[settings.effort]}>
          <SegmentedControl
            aria-label="Effort level"
            data-testid="settings-effort"
            value={settings.effort}
            onValueChange={(v) => void update({ effort: v as EffortLevel })}
            options={[
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
              { value: 'max', label: 'Max' },
            ]}
          />
        </SettingRow>

        {/*
         * "Task preset" REMOVED. The user: "task classification set hard? not needed".
         * The classifier picks a toolset per task and does it well; a pin was a way
         * to make it worse by hand, and it duplicated a decision the harness
         * already owns. The underlying `/harness preset` route is untouched for
         * anything that drives it directly.
         *
         * The computer-use status pill moved to Settings → Computer use with the
         * rest of that subject (on/off, the app grid).
         */}
      </SettingSection>
      <PauseSection />
    </>
  );
}

/*
 * PAUSING AND CARRYING ON (D22, the user 2026-11-26): closing Bobble mid-reply pauses
 * the reply, and the next launch carries it on by itself — "a setting in the settings
 * menu that stops this from automatically resuming and alternatively hides the pause
 * button". The first is the same switch as the stopped card's own (`autoResume`), so
 * an interrupted reply and a quit one behave alike.
 */
function PauseSection() {
  const resume = useSettingsStore((s) => s.settings.autoResume !== false);
  const showPause = useSettingsStore((s) => s.settings.showPauseButton !== false);
  const update = useSettingsStore((s) => s.update);
  return (
    <SettingSection
      title="Pausing"
      description="What happens to a reply that stops before it is finished."
    >
      <SettingRow
        label="When Bobble closes mid-reply"
        hint={
          resume
            ? 'The reply is paused and carries on by itself when Bobble opens again. A reply cut off by an error carries on the same way.'
            : 'The reply is paused. Bobble opens on it with Resume and waits for you.'
        }
      >
        <SegmentedControl
          aria-label="When Bobble closes mid-reply"
          data-testid="settings-auto-resume"
          value={resume ? 'on' : 'off'}
          onValueChange={(v) => {
            const on = v === 'on';
            void update({ autoResume: on });
            if (!on) cancelAutoResume();
          }}
          options={[
            { value: 'on', label: 'Resume by itself' },
            { value: 'off', label: 'Wait for me' },
          ]}
        />
      </SettingRow>
      <SettingRow
        label="Pause button"
        hint="Beside Stop while a reply is written. Pause keeps the reply to carry on later; Stop ends it."
      >
        <SegmentedControl
          aria-label="Pause button"
          data-testid="settings-pause-button"
          value={showPause ? 'show' : 'hide'}
          onValueChange={(v) => void update({ showPauseButton: v === 'show' })}
          options={[
            { value: 'show', label: 'Show' },
            { value: 'hide', label: 'Hide' },
          ]}
        />
      </SettingRow>
    </SettingSection>
  );
}
