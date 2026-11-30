/**
 * Appearance settings: the theme mode (light/dark/system), applied live and
 * persisted, and — new — CODE APPEARANCE: a code theme for each mode with a
 * live preview under each picker, and a custom monospace font for code and
 * the terminal. The claude/codex flavor toggle lives in Interface → Advanced
 * (round-5 #23) so this view stays about what a person sees every day.
 *
 * The user: "in terminal in the canvas in dark mode there's a dark red color
 * that's a bit unreadable, for the color coding please add a list of text
 * coloring styles as claude does … there's separate settings and a little
 * preview in the appearance settings menu." The reference is Claude's
 * desktop app: two dropdowns side by side, a searchable list in each, a diff
 * preview under each, then a code-font field.
 */
import { resolveCodeTheme } from '@bobble/code-themes';
import { Input, SegmentedControl } from '@bobble/ui';
import { useEffect, useRef, useState } from 'react';
import { UI_SCALES } from '../../../electron/settings/settings-contract';
import { useSettingsStore } from '../../state/settings-store';
import { SettingRow, SettingSection } from '../parts';
import { CodeThemePicker } from './code-theme/CodeThemePicker';
import { CodeThemePreview } from './code-theme/CodeThemePreview';

/** How long a pause in typing a font name is before it is saved. */
const FONT_SAVE_DELAY_MS = 350;

function CodeFontField() {
  const codeFont = useSettingsStore((s) => s.settings.codeFont);
  const update = useSettingsStore((s) => s.update);
  const [draft, setDraft] = useState(codeFont);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // A change from elsewhere (a reload, a reset) shows in the field.
  useEffect(() => {
    setDraft(codeFont);
  }, [codeFont]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const commit = (value: string): void => {
    clearTimeout(timer.current);
    if (value.trim() !== codeFont) void update({ codeFont: value.trim() });
  };

  return (
    <Input
      type="text"
      data-testid="settings-code-font"
      aria-label="Code font"
      placeholder="e.g. JetBrains Mono"
      spellCheck={false}
      autoComplete="off"
      className="pd-code-font-input"
      value={draft}
      onChange={(event) => {
        const value = event.target.value;
        setDraft(value);
        // Applied as you type, after a beat: the fences and the terminal
        // change font while the name is still being finished.
        clearTimeout(timer.current);
        timer.current = setTimeout(() => commit(value), FONT_SAVE_DELAY_MS);
      }}
      onBlur={() => commit(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit(draft);
      }}
    />
  );
}

/** WHETHER THE CANVAS FOLLOWS THE MODEL'S WORK (settings-contract canvasFollowsWork). */
function CanvasFollowSection() {
  const follows = useSettingsStore((st) => st.settings.canvasFollowsWork === true);
  const update = useSettingsStore((st) => st.update);
  return (
    <SettingSection description="What the canvas does while Bobble works.">
      <SettingRow
        label="Open the canvas as Bobble works"
        hint={
          follows
            ? 'The canvas slides open when Bobble writes a file, runs a command or browses, to show it happening.'
            : 'The canvas stays as you left it. What Bobble does still lands in its tabs; open the canvas to look.'
        }
      >
        <SegmentedControl
          aria-label="Open the canvas as Bobble works"
          data-testid="settings-canvas-follows-work"
          value={follows ? 'on' : 'off'}
          onValueChange={(v) => void update({ canvasFollowsWork: v === 'on' })}
          options={[
            { value: 'off', label: 'Stay closed' },
            { value: 'on', label: 'Open' },
          ]}
        />
      </SettingRow>
    </SettingSection>
  );
}

/**
 * STEP LABELS (settings-contract stepLabels) — stored, not wired yet: the small
 * model that writes them is still being chosen. Said so in the hint, so turning
 * it on promises nothing it does not do.
 */
function StepLabelsSection() {
  const on = useSettingsStore((st) => st.settings.stepLabels === true);
  const update = useSettingsStore((st) => st.update);
  return (
    <SettingSection description="Short names for long steps.">
      <SettingRow
        label="Step labels"
        hint="A tiny model on this Mac names a long command or a stretch of thinking in a few words, in the chat and in Background tasks. Coming soon: the model is still being chosen, so this does nothing yet."
      >
        <SegmentedControl
          aria-label="Step labels"
          data-testid="settings-step-labels"
          value={on ? 'on' : 'off'}
          onValueChange={(v) => void update({ stepLabels: v === 'on' })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'On' },
          ]}
        />
      </SettingRow>
    </SettingSection>
  );
}

/** THE COMPOSER'S LOOK (settings-contract ComposerStyle). */
function ComposerStyleSection() {
  const style = useSettingsStore((st) => st.settings.composerStyle ?? 'tucked');
  const update = useSettingsStore((st) => st.update);
  return (
    <SettingSection description="How the box you type into looks.">
      <SettingRow
        label="Composer"
        hint={
          style === 'outlined'
            ? 'A firm outline and a soft shadow all round; the model is named under the box, beside the effort.'
            : 'The box with its ledge tucked under it; the model sits inside the box.'
        }
      >
        <SegmentedControl
          aria-label="Composer"
          data-testid="settings-composer-style"
          value={style}
          onValueChange={(v) =>
            void update({ composerStyle: v === 'outlined' ? 'outlined' : 'tucked' })
          }
          options={[
            { value: 'tucked', label: 'Tucked' },
            { value: 'outlined', label: 'Outlined' },
          ]}
        />
      </SettingRow>
    </SettingSection>
  );
}

/**
 * THE SIZE OF EVERYTHING (settings `uiScale`; the user, 2026-11-29: "UI scale options
 * in settings"): text, controls and spacing grow and shrink together, as the window's
 * zoom — the same as ⌘+ and ⌘−, kept.
 */
function ScaleSection() {
  const scale = useSettingsStore((st) => st.settings.uiScale);
  const update = useSettingsStore((st) => st.update);
  return (
    <SettingSection description="How big Bobble draws everything: text, controls and the space between them.">
      <SettingRow label="Size" hint="The main window. 100% is the size Bobble was designed at.">
        <SegmentedControl
          aria-label="Size"
          data-testid="settings-ui-scale"
          value={String(scale)}
          onValueChange={(v) => {
            const next = UI_SCALES.find((s) => String(s) === v);
            if (next !== undefined) void update({ uiScale: next });
          }}
          options={UI_SCALES.map((s) => ({ value: String(s), label: `${Math.round(s * 100)}%` }))}
        />
      </SettingRow>
    </SettingSection>
  );
}

/**
 * HOW THE INTERFACE MOVES — the snappy trial's switch (settings-contract
 * MotionStyle; packages/ui styles/motion.css).
 */
function MotionSection() {
  const motion = useSettingsStore((st) => st.settings.motion);
  const update = useSettingsStore((st) => st.update);
  return (
    <SettingSection description="How quickly things move, and how much a hover or a click shows.">
      <SettingRow
        label="Motion"
        hint={
          motion === 'snappy'
            ? 'Quick and quiet: short transitions, a light hover, a barely-there click.'
            : 'The fuller motion: softer entrances, a lift on hover, a press you can see.'
        }
      >
        <SegmentedControl
          aria-label="Motion"
          data-testid="settings-motion"
          value={motion}
          onValueChange={(v) => void update({ motion: v === 'standard' ? 'standard' : 'snappy' })}
          options={[
            { value: 'snappy', label: 'Snappy' },
            { value: 'standard', label: 'Standard' },
          ]}
        />
      </SettingRow>
    </SettingSection>
  );
}

/**
 * HOW A WORKING BLOCK TELLS ITS WORK — named steps, or every call
 * (settings-contract ChainView). The user (2026-11-23): a setting picks the level
 * of abstraction, and the list of every call stays available.
 */
function ChainViewSection() {
  const chainView = useSettingsStore((st) => st.settings.chainView);
  const update = useSettingsStore((st) => st.update);
  return (
    <SettingSection description="How the model's work reads while it runs and afterwards.">
      <SettingRow
        label="Working blocks"
        hint={
          chainView === 'steps'
            ? 'Named steps ("Solving problem 8", then "Solved problem 8"), each opening into its calls. Naming a step asks the model one short question while its tools run.'
            : 'Every call in one list, as it happens. Nothing extra is asked of the model.'
        }
      >
        <SegmentedControl
          aria-label="Working blocks"
          data-testid="settings-chain-view"
          value={chainView}
          onValueChange={(v) => void update({ chainView: v === 'calls' ? 'calls' : 'steps' })}
          options={[
            { value: 'steps', label: 'Steps' },
            { value: 'calls', label: 'Every call' },
          ]}
        />
      </SettingRow>
    </SettingSection>
  );
}

export function AppearancePanel() {
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const light = resolveCodeTheme(settings.codeTheme.light, 'light');
  const dark = resolveCodeTheme(settings.codeTheme.dark, 'dark');

  return (
    <div className="flex flex-col gap-8">
      <SettingSection description="Choose light, dark, or match your system.">
        <SettingRow label="Mode" hint="System follows your macOS appearance setting.">
          <SegmentedControl
            aria-label="Theme mode"
            data-testid="settings-mode"
            value={settings.theme.mode}
            onValueChange={(v) =>
              void update({
                theme: { mode: v === 'light' ? 'light' : v === 'dark' ? 'dark' : 'system' },
              })
            }
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'system', label: 'System' },
            ]}
          />
        </SettingRow>
      </SettingSection>

      <ScaleSection />
      <MotionSection />
      <ComposerStyleSection />
      <ChainViewSection />
      <StepLabelsSection />
      <CanvasFollowSection />

      <SettingSection
        title="Code appearance"
        description="How code reads in replies, on the canvas and in the terminal. One theme for each mode; the app's own mode decides which is in use."
      >
        <div
          className="pd-setting-row flex flex-col rounded-lg border border-border-default bg-bg-raised p-4"
          data-testid="settings-code-theme"
        >
          <div className="pd-code-theme-grid">
            <div className="pd-code-theme-column">
              <span className="text-body font-medium text-text-primary">Light theme</span>
              <span className="mt-0.5 text-footnote text-text-muted">
                Used while the app is light.
              </span>
              <div className="mt-3 flex flex-col gap-3">
                <CodeThemePicker
                  mode="light"
                  value={light}
                  label="Light code theme"
                  testId="code-theme-light"
                  onChange={(id) => void update({ codeTheme: { light: id } })}
                />
                <CodeThemePreview theme={light} testId="code-theme-preview-light" />
              </div>
            </div>
            <div className="pd-code-theme-column">
              <span className="text-body font-medium text-text-primary">Dark theme</span>
              <span className="mt-0.5 text-footnote text-text-muted">
                Used while the app is dark.
              </span>
              <div className="mt-3 flex flex-col gap-3">
                <CodeThemePicker
                  mode="dark"
                  value={dark}
                  label="Dark code theme"
                  testId="code-theme-dark"
                  onChange={(id) => void update({ codeTheme: { dark: id } })}
                />
                <CodeThemePreview theme={dark} testId="code-theme-preview-dark" />
              </div>
            </div>
          </div>
        </div>

        <SettingRow
          label="Code font"
          hint="Set a custom monospace font for code and the terminal. Leave empty for the system's."
        >
          <CodeFontField />
        </SettingRow>
      </SettingSection>
    </div>
  );
}
