import {
  ContextGauge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EffortSlider,
  IconCheck,
  IconChevronDown,
  IconClose,
  IconFolder,
  IconFolderPlus,
  IconGauge,
  IconSandboxComputer,
  IconShield,
  IconShieldAlert,
  MENU_GAP,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from '@bobble/ui';
import { type ReactNode, useState } from 'react';
import { navigate } from '../state/app-nav-store';
import { usePiStore } from '../state/pi-slice';
import { useProjectStore } from '../state/project-store';
import { useEffortMode, useSettingsStore } from '../state/settings-store';
import { useVmStore, vmInUse } from '../state/vm-store';
import { ContextPopoverBody } from './composer/ContextPopover';
import { contextLine } from './composer/context-words';
import {
  EFFORT_STEP_COUNT,
  effortSliderView,
  levelForIndex,
  usesSandbox,
} from './composer-bar-logic';
import { InstructionsChip } from './InstructionsChip';
import { PERMISSION_CHOICES, permissionChoice } from './permission-choices';
import { useContextGauge } from './use-context-gauge';

/** A folder as the person would say it: `~/…` under their home (macOS: /Users/<name>). */
function saidFolder(p: string): string {
  return p.replace(/\/+$/, '').replace(/^\/Users\/[^/]+(?=\/|$)/, '~');
}

function baseName(p: string): string {
  const clean = p.replace(/\/+$/, '');
  return clean.slice(clean.lastIndexOf('/') + 1) || clean;
}

/**
 * LEFT: WHERE THE MODEL MAY WORK — folders, not projects (the user, 2026-11-29: "why
 * don't we make instead of projects, 'add a folder' and then the user can add a
 * single or few folders that by default are the only placed the model can access,
 * by default it says 'Sandbox'"). No folder: the chat's own folder, "Sandbox". Add
 * one (or several at once): the first is the working folder, every command starts
 * there, and the rest are the model's too (the harness lets it write there and
 * says where they are). Full Access (the + menu) is red here for as long as it is
 * on, with the shield and its !: the mode that can touch anything on the Mac.
 */
function FolderRegion() {
  const activePath = useProjectStore((s) => s.activePath);
  const projectMissing = useProjectStore((s) => s.projectMissing);
  const usingSandbox = useProjectStore((s) => s.usingSandbox);
  const alsoFolders = useProjectStore((s) => s.alsoFolders);
  const fullAccess = useProjectStore((s) => s.fullAccess);
  const addFolders = useProjectStore((s) => s.addFolders);
  const removeFolder = useProjectStore((s) => s.removeFolder);
  const clearProject = useProjectStore((s) => s.clearProject);
  const sessionCwd = usePiStore((s) => s.session?.cwd);
  const sandbox = usesSandbox(activePath, sessionCwd, usingSandbox || projectMissing);
  const folders = sandbox || activePath === null ? [] : [activePath, ...alsoFolders];
  const first = folders[0];
  const named =
    first === undefined
      ? 'Sandbox'
      : `${baseName(first)}${folders.length > 1 ? ` +${folders.length - 1}` : ''}`;
  const label = fullAccess ? `Full access · ${named}` : named;
  /* The sandbox computer (2026-11-30): when it is set up and on, commands run in
     it — the chip wears its icon and the menu says so; when it is not, the menu
     offers it. Full Access runs commands on the Mac either way. */
  const vm = useVmStore((s) => s.status);
  const openSheet = useVmStore((s) => s.openSheet);
  const inVm = vmInUse(vm) && !fullAccess;
  return (
    <DropdownMenu>
      <Tooltip
        label={
          fullAccess
            ? 'Full access: the model can work anywhere on this Mac'
            : inVm
              ? 'Commands run in the sandbox computer, which sees only these folders'
              : folders.length === 0
                ? "The model works only in this chat's own folder"
                : 'The model works only in these folders'
        }
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={[
              'pd-project-chip',
              'pd-folder-chip',
              fullAccess ? 'pd-folder-chip--fullaccess' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            data-testid="composer-folders"
            data-full-access={fullAccess || undefined}
            data-vm={inVm || undefined}
            aria-label={`Folders: ${label}`}
          >
            {fullAccess ? (
              <IconShieldAlert size={14} />
            ) : inVm ? (
              <IconSandboxComputer size={14} />
            ) : (
              <IconFolder size={14} />
            )}
            <span className="pd-project-chip-label">{label}</span>
            <IconChevronDown size={11} className="pd-permission-caret" />
          </button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={MENU_GAP}
        className="pd-menu--instant pd-qm pd-folder-menu"
        data-testid="composer-folders-menu"
      >
        <DropdownMenuLabel>
          {folders.length === 0 ? 'Sandbox: this chat’s own folder' : 'The model works only in'}
        </DropdownMenuLabel>
        {folders.map((f, i) => (
          <DropdownMenuItem
            key={f}
            icon={<IconFolder size={16} />}
            description={i === 0 ? `${saidFolder(f)} · working folder` : saidFolder(f)}
            data-testid="composer-folder-row"
            onSelect={(e) => e.preventDefault()}
            hint={
              <button
                type="button"
                className="pd-folder-remove pd-focusable"
                aria-label={`Remove ${baseName(f)}`}
                data-testid="composer-folder-remove"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  void removeFolder(f);
                }}
              >
                <IconClose size={12} />
              </button>
            }
          >
            {baseName(f)}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem
          icon={<IconFolderPlus size={16} />}
          data-testid="composer-folders-add"
          onSelect={() => void pickFolders(addFolders)}
        >
          Add a folder…
        </DropdownMenuItem>
        {folders.length > 0 ? (
          <DropdownMenuItem
            icon={<IconFolder size={16} />}
            data-testid="composer-folders-sandbox"
            onSelect={() => void clearProject()}
          >
            Sandbox only
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        {vm === null ||
        vm.phase === 'absent' ||
        vm.phase === 'error' ||
        vm.phase === 'unsupported' ? (
          <DropdownMenuItem
            icon={<IconSandboxComputer size={16} />}
            description="Commands run in Linux"
            data-testid="composer-folders-vm-setup"
            disabled={vm?.phase === 'unsupported'}
            onSelect={openSheet}
          >
            Set up a sandbox computer…
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            icon={<IconSandboxComputer size={16} />}
            description={
              fullAccess
                ? 'Not used: Full Access runs commands on this Mac'
                : vm.phase === 'installing'
                  ? vm.line
                  : vm.enabled
                    ? vm.line
                    : 'Off: commands run on this Mac'
            }
            data-testid="composer-folders-vm"
            onSelect={() => {
              if (vm.phase === 'installing') openSheet();
              else navigate('settings:sandbox');
            }}
          >
            Sandbox computer
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The native picker (one or several folders), then add them. Exported for the + menu. */
export async function pickFolders(
  add: (paths: readonly string[]) => Promise<void> = useProjectStore.getState().addFolders,
): Promise<void> {
  const res = await window.piDesktop
    .invoke('project:pick-folders', undefined)
    .catch(() => ({ paths: [] as string[] }));
  if (res.paths.length > 0) await add(res.paths);
}

/**
 * RIGHT, left of Effort: the context-fullness ring (round-A #5). Relocated off the
 * input-bar footer to sit just LEFT of the Effort control. Prefers pi's OWN
 * per-turn context accounting (`HarnessStatus.contextPercent`, from
 * `ctx.getContextUsage()`) — which updates on every provider (local llama /
 * remote / AFM) — and only falls back to the launched-window token math when the
 * harness hasn't reported a percent yet. This is why the ring is no longer stuck.
 */
function ContextRegion() {
  // The reading — harness percent first, the corp run's usage during a run,
  // the window math as a fallback, held across a momentary null — is shared
  // with the overview panel's Context card (use-context-gauge.ts), so the two
  // never disagree.
  const { gauge, contextWindow } = useContextGauge();
  const [open, setOpen] = useState(false);
  if (gauge === null) return null;
  /*
   * HOVER FOR THE NUMBER, CLICK FOR A LITTLE MORE. The user (2026-11-13): "the context
   * button could be hover and clickable for more information rather than only hover";
   * then (2026-11-14) "too many words too much complexity and spacing in the context
   * area, hover can just show no visual just some text". So the hover is one line of
   * text, and the click opens the reading over a coloured bar, Compact, and how far
   * off auto-compaction is (composer/ContextPopover.tsx). The breakdown by part stays
   * in the Overview panel. The hover stands down while the panel is open.
   */
  const line = contextLine(gauge.usedTokens, contextWindow, gauge.value * 100);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip label={line} side="top" delayDuration={100} {...(open ? { open: false } : {})}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="pd-context-ring-btn pd-focusable"
            aria-label={line}
            data-testid="context-ring"
          >
            <ContextGauge value={gauge.value} tone={gauge.value > 0.85 ? 'warn' : 'muted'} />
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={MENU_GAP}
        className="pd-context-popover"
        data-testid="composer-context-popover"
      >
        <ContextPopoverBody
          value={gauge.value}
          usedTokens={gauge.usedTokens}
          window={contextWindow}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * RIGHT, beside Effort: the permission mode, as Claude's input bar has it (the user,
 * 2026-11-23: "permission mode in the bottom bar, like Claude's menu (Auto · Manual ·
 * Accept edits · Plan · Bypass, numbered, one line each)"). The chip names the mode;
 * the menu lists the five, each with what it does on the same line and its number,
 * which picks it while the menu is open.
 */
function PermissionRegion() {
  const mode = useSettingsStore((s) => s.settings.permissionMode);
  const update = useSettingsStore((s) => s.update);
  const current = permissionChoice(mode);
  return (
    <DropdownMenu>
      <Tooltip label={current.line}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="pd-permission-trigger"
            data-testid="composer-permission"
            data-mode={mode}
            aria-label={`Permissions: ${current.name}`}
          >
            {/* Bypass runs everything without asking: the same shield-with-! as Full Access. */}
            {mode === 'bypass' ? <IconShieldAlert size={14} /> : <IconShield size={14} />}
            <span>{current.name}</span>
            <IconChevronDown size={11} className="pd-permission-caret" />
          </button>
        </DropdownMenuTrigger>
      </Tooltip>
      {/* The model menu's recipe (pd-qm): its width, a name over a smaller line,
          and on the right the tick of the one in use or the row's number, which
          picks it while the menu is open (the user, 2026-11-25). */}
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={MENU_GAP}
        className="pd-menu--instant pd-qm pd-permission-menu"
        data-testid="composer-permission-menu"
      >
        {PERMISSION_CHOICES.map((c, i) => (
          <DropdownMenuItem
            key={c.mode}
            data-testid={`composer-permission-${c.mode}`}
            data-current={c.mode === mode || undefined}
            description={c.line}
            shortcut={String(i + 1)}
            hint={
              <span className="pd-qm-tick" data-on={c.mode === mode} aria-hidden="true">
                {c.mode === mode ? (
                  <IconCheck size={14} />
                ) : (
                  <span className="pd-qm-key">{i + 1}</span>
                )}
              </span>
            }
            onSelect={() => void update({ permissionMode: c.mode })}
          >
            {c.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** RIGHT: the "Effort" button that opens the effort slider in a popover. */
function EffortRegion() {
  const effortMode = useEffortMode();
  const effort = useSettingsStore((s) => s.settings.effort);
  const view = effortSliderView(effortMode, effort);

  // Dragging/keying to a detent pins an explicit level; the Auto affordance
  // returns to auto and leaves the level where it is. (It used to snap to the
  // active model tier's level,
  // which is how choosing a small model quietly capped thinking at `low`.)
  const onLevelChange = (index: number): void => {
    void useSettingsStore.getState().update({ effortMode: 'level', effort: levelForIndex(index) });
  };
  /*
   * A TOGGLE, both ways. It used to be a one-way "return to Auto", which was
   * survivable only because the slider stayed on screen in Auto and dragging it
   * pinned a level. The slider is gone in Auto now (the user), so a one-way control
   * would be a door that locks behind you.
   */
  const onToggleAuto = (): void => {
    const store = useSettingsStore.getState();
    void store.update({ effortMode: store.settings.effortMode === 'auto' ? 'level' : 'auto' });
  };

  /*
   * IT OPENS RIGHT ABOVE THE BUTTON.
   *
   * The user: "effort bar shows all the way up there rather than right above where
   * it should be." It was anchored to `.pd-composer-root` — the whole composer
   * CARD — so "above" meant above the text area too: with a few lines typed, or
   * an attachment row up, the panel floated a long way from the control that
   * opened it and read as belonging to nothing. Anchored to the trigger it sits
   * where a popover is supposed to sit, just over its own button; overlapping
   * the composer card on the way is what every other menu here already does.
   */
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="pd-effort-trigger"
          data-testid="composer-effort"
          aria-label="Effort"
        >
          <IconGauge size={14} />
          <span>{view.label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="pd-menu--instant pd-effort-popover"
        side="top"
        align="end"
        sideOffset={MENU_GAP}
        // The user #14: land the popover's initial focus on the slider thumb (not the
        // "?" help button) so arrow keys nudge effort immediately. The help button
        // is already out of the tab order (EffortSlider), but focus the track
        // explicitly for determinism across Radix focus-scope versions.
        onOpenAutoFocus={(e) => {
          const root = e.currentTarget as HTMLElement | null;
          // The thumb when there is one; the Auto switch when Auto has removed
          // it — either way, on the control the keyboard can actually work.
          const target =
            root?.querySelector<HTMLElement>('[role="slider"]') ??
            root?.querySelector<HTMLElement>('[role="switch"]');
          if (target !== null && target !== undefined) {
            e.preventDefault();
            target.focus();
          }
        }}
      >
        <EffortSlider
          steps={EFFORT_STEP_COUNT}
          value={view.index}
          fill={view.fill}
          auto={view.auto}
          label={view.label}
          valueText={view.valueText}
          onLevelChange={onLevelChange}
          onToggleAuto={onToggleAuto}
          data-testid="composer-effort-slider"
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * `modelChip`: in the outlined composer (settings ComposerStyle) the model is
 * named down here, beside the effort, as Claude's input bar has it — the user's
 * reference, 2026-11-21.
 */
export function ComposerBar({ modelChip }: { modelChip?: ReactNode } = {}) {
  return (
    <div className="pd-composer-bar" data-testid="composer-bar">
      <div className="pd-composer-bar-left">
        <FolderRegion />
        {/* What ELSE the model was told, next to the folder it was told it
            about. Absent when the project has no instruction files. */}
        <InstructionsChip />
      </div>
      {/* Empty flex spacer (round-15) — pushes the project chip left and the
          effort button right. The routed tier now lives on the footer chip. */}
      <div className="pd-composer-bar-center" />
      {/* Context-fullness ring sits to the LEFT of Effort (round-A #5). */}
      <div className="pd-composer-bar-right">
        <ContextRegion />
        {modelChip}
        <PermissionRegion />
        <EffortRegion />
      </div>
    </div>
  );
}
