/**
 * ComposerBar (round-12 W2, the user #6) — the thin "sticking-out" bar fused to the
 * bottom edge of the input card and protruding below it. Two regions pushed to
 * opposite ends by an empty flex spacer in the middle:
 *   LEFT   — the active-folder (project) button, relocated here from above the
 *            composer and slimmed (reuses the canvas ProjectPicker verbatim).
 *   CENTER — an empty flex spacer (round-15): the routed tier now lives entirely
 *            on the footer model chip ("Auto · <tier>"), so the bar no longer
 *            renders a center tier control.
 *   RIGHT  — the context-fullness ring (round-A #5, moved here from the input-bar
 *            footer so it sits just LEFT of Effort) followed by the "Effort"
 *            button; the effort SLIDER (blue→hot temperature pill) opens in a
 *            popover (round-14 #2). The button reads the labeled "Effort · <Level>"
 *            ("Effort · Balanced" by default, mirroring the model chip); a drag
 *            pins an explicit level (max only reachable by an explicit drag).
 *
 * Reads harness status (`useHarnessStatus`), the project store, and settings;
 * writes effort through the existing settings-store `update` (which persists +
 * pushes `/harness effort`). Imports the tier/effort mapping — it does not
 * redefine it (state/model-selection + composer-bar-logic own that).
 */
import { ProjectPicker } from '@bobble/canvas';
import {
  ContextGauge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EffortSlider,
  IconCheck,
  IconChevronDown,
  IconGauge,
  IconShield,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from '@bobble/ui';
import { type ReactNode, useMemo, useState } from 'react';
import { assignChat, createProject, useChatOrg } from '../state/chat-org';
import { restartPi } from '../state/pi-connect';
import { usePiStore } from '../state/pi-slice';
import { useProjectStore } from '../state/project-store';
import { useEffortMode, useSettingsStore } from '../state/settings-store';
import {
  activeVisibleProjectId,
  autoProjectPath,
  useVisibleProjects,
} from '../state/visible-projects';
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

/** LEFT: the relocated project (working-folder) chip, slimmed for the bar. When
 * the selected project folder is MISSING and pi fell back to the conversation
 * sandbox, the chip drops the stale name for a subtle "Sandbox" warn state
 * (The user #13) instead of pretending the dead folder is the working dir. */
function ProjectRegion() {
  const activePath = useProjectStore((s) => s.activePath);
  // The user #6: drive the sandbox/"No project" chip off the STORE FLAG, not a stale
  // folder name. The project store already tracks `projectMissing` (the selected
  // project's folder is gone on disk → pi ran in the conversation sandbox); the
  // CRITICAL wave may also expose an explicit `usingSandbox`. Prefer the explicit
  // flag, fall back to `projectMissing`, and only then to the session-cwd sniff.
  const projectMissing = useProjectStore((s) => s.projectMissing);
  const sandboxFlag = useProjectStore(
    (s) => (s as unknown as { usingSandbox?: boolean }).usingSandbox,
  );
  const sessionCwd = usePiStore((s) => s.session?.cwd);
  const sessionFile = usePiStore((s) => s.session?.sessionFile);
  const selectProjectPath = useProjectStore((s) => s.selectPath);
  const clearProject = useProjectStore((s) => s.clearProject);
  // FULL ACCESS (the user): offered only when a real project is selected, because
  // the mode belongs to a folder — there is nothing to grant it to in a sandbox.
  const fullAccess = useProjectStore((s) => s.fullAccess);
  const activeProjectId = useProjectStore((s) => s.activeId);
  const setFullAccess = useProjectStore((s) => s.setFullAccess);

  // When the viewed chat belongs to a sidebar chat-org project, the chip shows
  // that project's NAME (the user: "just named their project name as far as the user
  // is concerned") — this is what turns the "Sandbox" placeholder into the project
  // name for a projectless project's shared-sandbox chats.
  const chatOrg = useChatOrg();
  // The sidebar's user-made projects (e.g. "mac") are ALSO selectable here, so
  // the picker lists everything the user thinks of as a project — not just the
  // electron working folders (the user: "mac project doesn't show as selectable").
  const orgProjectId = useMemo(() => {
    if (sessionFile === undefined || sessionFile.length === 0) return null;
    const pid = chatOrg.assignments[sessionFile];
    return pid !== undefined && chatOrg.projects.some((p) => p.id === pid) ? pid : null;
  }, [chatOrg, sessionFile]);
  const orgProjectName =
    orgProjectId === null
      ? null
      : (chatOrg.projects.find((p) => p.id === orgProjectId)?.name ?? null);

  /*
   * EXACTLY WHAT THE SIDEBAR LISTS. This used to be the electron project store —
   * every working folder the app had ever been pointed at — unioned with the
   * sidebar's manual projects. After a day of probe runs that meant eight
   * throwaway `unify-*` directories in the dropdown, none of them in the sidebar.
   * The user: "nothing should be in this dropdown if it isn't in the left sidebar."
   * One derivation now, shared, so the two cannot drift apart again.
   */
  const visible = useVisibleProjects();
  const items = useMemo(() => visible.map((p) => ({ id: p.id, name: p.name })), [visible]);
  /** An auto folder is selected by its PATH; a real project by its id. The path
   * is decoded by the list that encoded it, so only one module knows the shape. */
  const autoPathById = useMemo(() => {
    const out = new Map<string, string>();
    for (const p of visible) {
      const path = autoProjectPath(p);
      if (path !== null) out.set(p.id, path);
    }
    return out;
  }, [visible]);
  const orgIds = useMemo(() => new Set(chatOrg.projects.map((p) => p.id)), [chatOrg.projects]);

  /** Create a sidebar project by name and put this chat in it. */
  const createNamedProject = async (name: string) => {
    const id = await createProject(name);
    if (sessionFile !== undefined && sessionFile.length > 0) {
      await assignChat(sessionFile, id);
    }
  };

  /** Selecting a FOLDER makes it this chat's project too. The rows are radios, so
   * a manual assignment left behind would keep ITS check mark and the click would
   * again look ignored; dropping it also lets the chat's sidebar row follow the
   * folder it now lives in. */
  const selectAutoFolder = async (path: string) => {
    if (orgProjectId !== null && sessionFile !== undefined && sessionFile.length > 0) {
      await assignChat(sessionFile, null);
    }
    await selectProjectPath(path);
  };

  // Selecting a sidebar project = put THIS chat in it (assign + root at its
  // folder / shared sandbox) — the same "this chat's project" meaning the chip
  // already has for working folders.
  const selectOrgProject = async (id: string) => {
    const project = chatOrg.projects.find((p) => p.id === id);
    if (project === undefined) return;
    if (sessionFile !== undefined && sessionFile.length > 0) {
      await assignChat(sessionFile, project.id);
    }
    let cwd = project.cwd;
    if (cwd === undefined || cwd.length === 0) {
      const res = await window.piDesktop
        .invoke('project:project-sandbox', { id: project.id })
        .catch(() => null);
      cwd = res?.path ?? undefined;
    }
    if (typeof cwd === 'string' && cwd.length > 0) {
      await restartPi({
        cwd,
        ...(sessionFile !== undefined && sessionFile.length > 0
          ? { sessionPath: sessionFile }
          : {}),
      });
    }
    if (project.cwd !== undefined && project.cwd.length > 0) {
      await window.piDesktop.invoke('project:set', { path: project.cwd }).catch(() => null);
      await useProjectStore
        .getState()
        .load()
        .catch(() => {});
    }
  };

  const sandbox = usesSandbox(activePath, sessionCwd, sandboxFlag ?? projectMissing);
  /** The working folder's own name, for when it has no row of its own yet. Not
   * used in a sandbox: there is genuinely no project then, and "No project" is
   * the honest answer. */
  const workingFolderName = useMemo(() => {
    if (sandbox) return null;
    const dir = (activePath ?? '').replace(/\/+$/, '');
    if (dir.length === 0) return null;
    const base = dir.slice(dir.lastIndexOf('/') + 1);
    return base.length > 0 ? base : null;
  }, [activePath, sandbox]);
  const className = [
    'pd-project-picker--bar',
    sandbox && orgProjectName === null ? 'pd-project-picker--sandbox' : '',
    // Red for as long as it is on — the user asked for the mode to be unmissable,
    // and a switch buried in a menu is exactly the kind of thing left on.
    fullAccess ? 'pd-project-picker--fullaccess' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <ProjectPicker
      className={className}
      projects={items}
      // The active entry is the chat's org project (if it's in one), else the
      // selected working folder (unless pi fell back to the sandbox) — resolved
      // against the LIST's ids, not the electron project store's, which is a
      // different id space that no row could ever match (activeVisibleProjectId).
      active={activeVisibleProjectId(visible, {
        orgProjectId,
        workingPath: sandbox ? null : activePath,
      })}
      // The list holds exactly two kinds of id: a directory-derived folder,
      // selected by its PATH, and a project the user made, selected by its id.
      onSelect={(id) => {
        const autoPath = autoPathById.get(id);
        if (autoPath !== undefined) void selectAutoFolder(autoPath);
        else if (orgIds.has(id)) void selectOrgProject(id);
      }}
      /* A NAMED project, in both places at once. This used to call the electron
         `project:new` folder picker, which registered a working directory that the
         sidebar never listed — the source of the clutter the user found. Creating a
         real chat-org project puts it in `org.projects`, which IS the sidebar's
         list and now the picker's, and assigns this chat to it. */
      onNew={(name) => {
        if (name === undefined || name.trim().length === 0) return;
        void createNamedProject(name.trim());
      }}
      onClear={() => void clearProject()}
      /* "Sandbox" and "No project" were two labels for one state — a chat with
         no working folder, whose files go to its own private folder. The user: call
         it "No project". The distinction only ever mattered internally. */
      /* The chip must never name a different place from where the work lands.
       *
       * MEASURED: with pi rooted at ~/bobble-testbed/corp-godot — project:set
       * returning that project, the store's activePath holding it — the chip
       * read "No project". The LIST is derived from the chats that exist, so a
       * folder with no chats in it yet has no row, nothing matches, and the
       * label falls through to the placeholder. corp-headed-run refused to
       * start over it, correctly: the guard is there because a run once went to
       * the previous session's folder while the log claimed otherwise.
       *
       * The dropdown keeps the user's rule ("nothing should be in this dropdown if
       * it isn't in the left sidebar") — this changes only the LABEL, which is
       * a status readout of the working folder, not a list entry. A folder with
       * no chats yet is exactly the case where a user most needs to be told
       * where their first message is about to write. */
      placeholder={orgProjectName ?? workingFolderName ?? 'No project'}
      fullAccess={fullAccess}
      {...(activeProjectId !== null && !sandbox
        ? { onToggleFullAccess: (next: boolean) => void setFullAccess(next) }
        : {})}
    />
  );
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
        sideOffset={8}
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
            <IconShield size={14} />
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
        sideOffset={8}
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
        sideOffset={8}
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
        <ProjectRegion />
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
