/**
 * Desktop settings IPC contract. Composed into the app-wide maps in
 * ../ipc-contract.ts. The renderer Settings view reads/writes `settings:get` /
 * `settings:set`; the main-process handler (./settings-main.ts) owns the single
 * on-disk source of truth (`~/.bobble/settings.json`) and the side effects
 * that make the frozen extensions observe a change (search-key env, mcp-lite
 * registry `mode`). Trusted-sender gated exactly like every other app channel:
 * settings carry API keys + drive an exec-capable agent, so only the main frame
 * of an app-created window may reach them.
 */
import { REASONING_BUDGET_MESSAGE } from '@bobble/inference/reasoning-budget';
import type { FeatureSettings, FeatureSettingsPatch } from './features';

export type ThemeFlavor = 'claude' | 'codex' | 'bobble';
/** Settings-level mode adds `system` (resolved to light/dark via the OS pref at
 * apply time; the theme store itself only knows light/dark). */
export type ThemeModePref = 'light' | 'dark' | 'system';
/** The harness's permission modes; the app names them Auto, Manual, Accept edits, Plan, Bypass
 * (src/chat/permission-choices.ts). */
export type PermissionMode = 'bypass' | 'reviewer' | 'review-all' | 'accept-edits' | 'plan';
export type EffortLevel = 'low' | 'medium' | 'high' | 'max';
/**
 * Experience level for the model-selection UI (round-12 #4). `user` = simple,
 * automatic model selection (the friendly tier names + Auto); `power` = full
 * control (real model names front-and-center). Read by the model-dropdown /
 * model-manager waves via the settings-store `selectUserMode` selector.
 */
export type UserMode = 'user' | 'power';
/** Valid user modes, in UI (segmented) order. */
export const USER_MODES = ['user', 'power'] as const satisfies readonly UserMode[];
/** Connector surfacing mode; mirrors @bobble/mcp-lite's McpMode. `bash-cli`
 * exposes connectors through the real bash tool via a generated `pi-tool`. */
/**
 * HOW TOOLS ARE OFFERED TO THE MODEL.
 *
 * `schemas` is the way it has always worked: each tool is a JSON tool
 * definition in the request, and the harness decides which ones to include this
 * turn. `bash-cli` is the user's experiment — every tool becomes a command on PATH,
 * the advertised surface shrinks to `bash`, and the whole registry is
 * discoverable with `tools`, `tools search` and `--help` at no per-turn cost.
 *
 * Default stays `schemas`. The experiment is measured in
 * `tests/e2e/tool-cli-eval.mjs`, and the short version is that the CLI only
 * matches schemas once the command list is in the system prompt — a model given
 * a bare terminal answers "I only have access to shell commands" and never goes
 * looking.
 */
export type ToolInterface = 'schemas' | 'bash-cli';

/**
 * CHAT or WORK — which half of the app is on screen.
 *
 * `chat` is a chat box and nothing else. `work` adds the ledge under the
 * composer: the project folder, the instruction files in effect, how full the
 * context is, and the effort dial.
 *
 * THE SECOND SEGMENT IS LABELLED "Project", not "Work" — the stored value keeps
 * its name so nobody's settings.json changes under them, but the word on screen
 * does not. The tester, who writes marketing copy for a living: "Chat and Work
 * aren't opposites. When I ask this thing to draft a launch email, that IS my
 * work. Sitting in 'Chat' while doing my job quietly tells me I'm messing
 * about — and it tells the nervous first-time user that the serious mode is the
 * other one." The actual difference between the two is that one has a folder on
 * your Mac attached to the conversation, which is what "Project" says.
 *
 * WHY IT EXISTS. A blind tester's rule, which is the best one anybody has given
 * this project: "if a word on the opening screen needs a sentence of explanation
 * to me, it isn't on the opening screen." "No project" and "Effort · Adaptive"
 * both need one. The user's answer was better than hiding them behind a gear — put
 * them behind a MODE, one click away, with a control that says which of the two
 * things this app is you are currently doing.
 *
 * Default `chat`, because that is what someone opening it for the first time is
 * here for, and because a control you can see is not the same as a control you
 * are made to read.
 */
export type WorkMode = 'chat' | 'work';
export const WORK_MODES = ['chat', 'work'] as const satisfies readonly WorkMode[];

export type McpMode = 'lite' | 'native' | 'bash-cli';
/** Valid MCP modes, in UI order. */
export const MCP_MODES = ['lite', 'native', 'bash-cli'] as const satisfies readonly McpMode[];

export const TOOL_INTERFACES = ['schemas', 'bash-cli'] as const satisfies readonly ToolInterface[];

/**
 * How hard the app may push this machine.
 *
 * The user: "ensuring we leave a certain amount of memory available as a buffer so
 * the user can use computer as normal while generation and such occurs … this
 * could be dynamic even tracking what the current user memory/cpu/gpu usage is."
 *
 *   'auto' — the dynamic one: watch the machine and ease off when it is
 *            actually struggling, come back when it is not.
 *   'full' — never ease off. For a run you are watching and want finished.
 *   'low'  — always ease off, even on an idle machine. THE DEFAULT (the user,
 *            after the 2026-09-11 freeze): the Mac stays a Mac first.
 *
 * What "ease off" MEANS depends on which wall the machine is nearest — see
 * packages/inference/src/power-policy.ts, which is where that decision lives.
 */
export type PowerMode = 'auto' | 'full' | 'low';
export const POWER_MODES = ['auto', 'full', 'low'] as const satisfies readonly PowerMode[];

/**
 * How the interface moves (Settings → Appearance). The user (2026-10-22):
 * "making all hover animations much more subtle, and make everything
 * animations and all really snappy and not much click animation … quicker
 * everything, much more subtle everything, not non existing though. we just
 * try this, ensure it's revertible". 'snappy' is the trial: shorter
 * durations, no overshoot, a whisper of hover and press (packages/ui
 * styles/motion.css, one block keyed on <html data-motion>). 'standard' is
 * the motion as it was.
 */
export type MotionStyle = 'snappy' | 'standard';

/**
 * THE COMPOSER'S LOOK. The user (2026-11-21), beside Claude's input bar: "put it
 * on the map to try one style copying this input bar styling and layout … maybe
 * even have variable styles". 'tucked' is the card with its ledge tucked under
 * it, as it was; 'outlined' is a firm hairline and a soft all-round shadow, with
 * the model named in plain words under the card beside the effort. One attribute
 * on <html> (global.css keys on <html data-composer-style>).
 */
export type ComposerStyle = 'tucked' | 'outlined';
/**
 * The chat's system prompt (2026-11-22). 'minimal': ~2K characters (each command in
 * a few words, act-and-correct, which command makes what, present), the rest of the
 * rules one `guide <topic>` away; 'full': the long prompt. Measured headed on Spark 4B
 * with the same harness fixes: 38/44 in 1,470 s with the first call at 2 s (median),
 * against 40/44 in 1,206 s at 20 s. Subagents and corp roles keep the full prompt.
 */
export type PromptStyle = 'minimal' | 'full';
export const PROMPT_STYLES = ['minimal', 'full'] as const satisfies readonly PromptStyle[];
/**
 * HOW A WORKING BLOCK TELLS ITS WORK (2026-11-25). The user (2026-11-23): "Ran a
 * command / used the browser / read the page" says almost nothing. 'steps': the
 * named steps a turn went through ("Solving problem 8" → "Solved problem 8"),
 * each opening into its calls; 'calls': every call in one list, as it was. 'calls'
 * also turns off the short ask that names a step (`/harness steps off`).
 */
export type ChainView = 'steps' | 'calls';
export const CHAIN_VIEWS = ['steps', 'calls'] as const satisfies readonly ChainView[];
export const COMPOSER_STYLES = ['tucked', 'outlined'] as const satisfies readonly ComposerStyle[];
export const MOTION_STYLES = ['snappy', 'standard'] as const satisfies readonly MotionStyle[];

/**
 * How big the whole interface is drawn — text, controls and spacing together, as
 * the window's zoom (the user, 2026-11-29: "UI scale options in settings"). 1 is
 * the size it was designed at. The main window only: the quick panel keeps its own
 * measured frame.
 */
export const UI_SCALES = [0.9, 1, 1.1, 1.25] as const;
export type UiScale = (typeof UI_SCALES)[number];

/**
 * Preferred local inference engine (round-12 #4 — the Model Manager's "Prefer MLX
 * (experimental)" toggle). `llamacpp` = the default GGUF backend; `mlx` opts into
 * the Apple-Silicon MLX backend (its foundation lands in a later wave — this is
 * the persisted USER PREFERENCE + the engine badge/note only). Mirrors the
 * catalog `Engine` type, inlined so this contract stays dependency-free. */
export type EnginePreference = 'llamacpp' | 'mlx';
/** Valid engine preferences. */
export const ENGINE_PREFERENCES = [
  'llamacpp',
  'mlx',
] as const satisfies readonly EnginePreference[];

/** The model-capability tier a pinned selection targets. Structural mirror of
 * `ModelTier` in @bobble/harness (inlined so this contract stays dependency-free). */
export type ModelSelectionTier = 'fast' | 'balanced' | 'intelligent';
export const MODEL_SELECTION_TIERS = [
  'fast',
  'balanced',
  'intelligent',
] as const satisfies readonly ModelSelectionTier[];

/**
 * How the app chooses the local model (round-12 model-selection UX). Persisted as
 * the user's DEFAULT and re-applied on each fresh pi session:
 *   - `auto`  → the Auto router picks a tier per-turn (from the harness activeTier);
 *   - `tier`  → pinned to a capability tier (router disabled);
 *   - `model` → pinned to a specific catalog/HF model id (router disabled).
 */
/** One configurable row of the quick menu. Mirrors QuickSlot in quick-menu.ts;
 * inlined so this contract stays dependency-free. */
export interface QuickSlotSettings {
  id: string;
  label: string;
  /** The model this slot runs, or null to let the app keep choosing. */
  modelId: string | null;
  tier?: ModelSelectionTier;
}

export interface QuickMenuSettings {
  /** Model ids in the order the user arranged them. */
  favourites: string[];
  slots: QuickSlotSettings[];
  /** The menu's Presets group folded to its header. */
  presetsCollapsed?: boolean;
}

export type ModelSelection =
  | { mode: 'auto' }
  | { mode: 'tier'; tier: ModelSelectionTier }
  | { mode: 'model'; modelId: string };

/** Effort resolution: `auto` derives the level from the active tier (fast→low,
 * balanced→medium, intelligent→high); `level` pins the explicit {@link EffortLevel}. */
export type EffortMode = 'auto' | 'level';
export const EFFORT_MODES = ['auto', 'level'] as const satisfies readonly EffortMode[];

export interface GenerationCapabilities {
  image: boolean;
  video: boolean;
  audio: boolean;
  threeD: boolean;
  /**
   * On-device training (the Training row and view). OFF by default, and with no
   * toggle yet: TR-5 adds the fifth row to the Capabilities panel when the view
   * ships. Added by the W0-A pre-wire so the key exists before its lane forks.
   */
  training: boolean;
}

/**
 * Power-user advanced inference knobs (the "brain/gear" panel). Split by WHERE
 * each applies:
 *   - `sampling`  → per-REQUEST body params (temperature/top_p/…). Take effect on
 *     the NEXT turn, no server relaunch. Defaults mirror the llama-server CLI
 *     defaults in `assembleServerArgs`, so an untouched install is identical.
 *   - `reasoning` → LAUNCH args (`--reasoning-*`). Changing them needs a server
 *     relaunch to take effect.
 * Everything defaults to the current behaviour, so this whole block is inert
 * until a power user touches a control.
 */
export interface AdvancedSamplingSettings {
  temperature: number;
  topP: number;
  topK: number;
  minP: number;
  /** llama.cpp `repeat_penalty`; 1.0 = disabled (DRY does the anti-loop work). */
  repetitionPenalty: number;
  presencePenalty: number;
  /** Per-request output cap; 0 = unset (omit `max_tokens`, use the server/model default). */
  maxTokens: number;
}
export interface AdvancedReasoningSettings {
  /** `--reasoning-preserve`: keep <think> across the whole history. */
  preserve: boolean;
  /** `--reasoning-budget`: -1 unrestricted, 0 = end immediately, N>0 = token cap. */
  budget: number;
  /** `--reasoning-budget-message`: injected before the end-of-thinking tag. */
  budgetMessage: string;
}
export interface AdvancedSettings {
  sampling: AdvancedSamplingSettings;
  reasoning: AdvancedReasoningSettings;
}

/** The single source of truth for advanced defaults (mirrors the server CLI). */
export const DEFAULT_ADVANCED: AdvancedSettings = {
  sampling: {
    temperature: 0.8,
    topP: 0.9,
    topK: 50,
    minP: 0,
    repetitionPenalty: 1.0,
    presencePenalty: 0,
    maxTokens: 0,
  },
  reasoning: {
    preserve: true,
    budget: -1,
    budgetMessage: REASONING_BUDGET_MESSAGE,
  },
};

/**
 * ENGINE LAUNCH SETTINGS — the flags a user wants on an engine's command line.
 *
 * The user: "expose absolutely everything in an organized good gui manner … a
 * pinned apply button that restarts the server and applies changes … a tab
 * for also just pasting args/a llama-server command".
 *
 * `flags` is keyed by the flag's long form (`--reasoning-budget`) with the
 * value as typed (`true` for a bare switch); `rawArgs` are tokens the command
 * tab could not match to a known flag, appended verbatim. Both are launch-time:
 * nothing here reaches a running server until Apply restarts it. Bobble's own
 * arguments are assembled first and the user's after, so a repeated flag is
 * the user's (llama.cpp takes the last value), except the few the launch
 * cannot survive changing (see MANAGED_LLAMA_FLAGS), which are refused.
 */
export type EngineFlagValue = string | number | boolean;
export interface EngineLaunchConfig {
  flags: Record<string, EngineFlagValue>;
  rawArgs: string[];
}
/** Per engine id (`llamacpp`, `rapid-mlx`, …). */
export type EngineLaunchSettings = Record<string, EngineLaunchConfig>;

/**
 * The user's own choice of speculative method for a model, over the calibrated
 * or default one. `auto` = whatever calibration chose (or the catalogue's
 * default); a named method runs it on llama.cpp with the drafter the catalogue
 * fetched; `custom` runs the user's own draft GGUF with the `--spec-type`
 * they picked. `none` switches speculation off.
 */
export interface ModelSpecChoice {
  method: 'auto' | 'none' | 'mtp' | 'eagle3' | 'dflash' | 'dspark' | 'ngram' | 'custom';
  /** `custom`: absolute path of the draft GGUF. */
  draftPath?: string;
  /** `custom`: the llama.cpp spec type for that draft (`draft-simple`, `draft-eagle3`, …). */
  specType?: string;
}

/** Web-search backend keys. Sensitive — persisted to settings.json (mode 0600)
 * and mirrored into the main process env so a (re)spawned pi's web-tools
 * extension reads them (`PI_BRAVE_API_KEY` / `PI_TAVILY_API_KEY`). Empty string
 * means "unset". */
export interface SearchKeys {
  brave: string;
  tavily: string;
}

/** A user-created chat project (Codex-style group of chats). */
export interface ChatProject {
  id: string;
  name: string;
  /** Optional working folder for the project: new chats created in it are rooted
   * here (pi cwd → bash/file tools/canvas tree). When absent the project's chats
   * share a per-project sandbox dir named after the project (see project-main
   * `project:project-sandbox`), so the user only ever sees the project name. */
  cwd?: string;
}

/** Chat organization state: named projects + per-chat assignment/pin/rename.
 * Keyed by session FILE path so it survives without touching the session JSONL
 * (the fs read path stays read-only). */
export interface ChatOrganization {
  /** User-created projects, in display order. */
  projects: ChatProject[];
  /** sessionFile → projectId (manual assignment; absent = ungrouped). */
  assignments: Record<string, string>;
  /** Pinned session files (pinned chats float to the top of their group). */
  pinned: string[];
  /** sessionFile → user rename (overrides the first-message-derived title). */
  titles: Record<string, string>;
  /**
   * Archived session files: out of the list, in the sidebar's Archived section,
   * still whole on disk (the user, 2026-11-28: the menu by the chat's name has
   * "archive, delete"). Absent in a document written before it existed.
   */
  archived?: string[];
}

/** The whole live desktop-settings document. Seeded from onboarding.json on the
 * first read, authoritative thereafter. */
/** One app the person has allowed Bobble to drive without asking. */
export interface ComputerUseApp {
  /** The bundle identifier — stable across renames and localisation. */
  id: string;
  /** The name Finder shows, which is also what the model names. */
  name: string;
}

export interface ComputerUseSettings {
  /** Off: every Mac-driving action is refused, naming this setting. */
  enabled: boolean;
  /** Apps used without the per-app question. Others ask first. */
  apps: ComputerUseApp[];
}

/**
 * The code colour theme, one per mode — the light one applies while the app
 * is light, the dark one while it is dark, so the mode toggle switches both.
 * Ids are `@bobble/code-themes` registry ids (`bobble-dark`, `dracula`);
 * an id of the wrong mode or of no theme resolves to the house theme.
 */
export interface CodeThemeChoice {
  light: string;
  dark: string;
}

/**
 * The feature groups (`memory`, `training`, `devices`, `design`, `workflows`,
 * `editor`) come from ./features — one file per group, so a lane adds its keys
 * there and never here (deliverables/research/PLAN.md R6).
 */
export interface DesktopSettings extends FeatureSettings {
  version: 1;
  theme: { flavor: ThemeFlavor; mode: ThemeModePref };
  /** Code appearance (Settings → Appearance): the code theme per mode. */
  codeTheme: CodeThemeChoice;
  /**
   * A custom monospace font for code and the terminal, by family name
   * ("JetBrains Mono"). Empty = the flavour's own stack. Applied as an inline
   * `--pd-font-mono` on the document root, ahead of the same stack as a
   * fallback, so a name that is not installed costs nothing.
   */
  codeFont: string;
  permissionMode: PermissionMode;
  effort: EffortLevel;
  /** Experience level driving the model-selection UI (default `user`). */
  userMode: UserMode;
  /** Preferred local inference engine (default `llamacpp`). Set to `mlx` by the
   * Model Manager's "Prefer MLX (experimental)" toggle. */
  enginePreference: EnginePreference;
  /** The model-selection mode (default `{ mode: 'auto' }`). */
  modelSelection: ModelSelection;
  /**
   * The user's quick menu: favourites, and the tier slots they have renamed,
   * rebound or added. Absent on settings written before this existed, which the
   * reader treats as "the defaults" — see quick-menu.ts.
   */
  modelQuickMenu?: QuickMenuSettings;
  /** Effort resolution mode (default `auto`). `effort` stays the explicit level +
   * the last-resolved level for display. */
  effortMode: EffortMode;
  search: SearchKeys;
  mcpMode: McpMode;
  /** How tools are offered to the model (see {@link ToolInterface}). */
  toolInterface: ToolInterface;
  /**
   * How tools are offered to SPECIALISTS and subagents — its own switch, not
   * the chat's. The user: "ensure there is a cli connector for the specialists that
   * is by default there and enabled, cli tools are a good context saver so it's
   * important that they're just the same power as schemas." A specialist runs
   * one job with a pinned kit; the CLI keeps its prompt small and loses nothing
   * (every tool it may have is a command — see the harness's coverage test).
   */
  specialistToolInterface: ToolInterface;
  /** Chat box, or chat box plus the working ledge (see {@link WorkMode}). */
  workMode: WorkMode;
  /** How hard the app may push this machine (see {@link PowerMode}). */
  powerMode: PowerMode;
  /** How the interface moves (see {@link MotionStyle}). */
  motion: MotionStyle;
  /** How big the interface is drawn (see {@link UI_SCALES}). */
  uiScale: UiScale;
  /** How the chat's composer looks (see {@link ComposerStyle}). */
  composerStyle: ComposerStyle;
  /** How a working block tells its work (see {@link ChainView}). */
  chainView: ChainView;
  /** The chat's system prompt (see {@link PromptStyle}); read when a chat's pi starts. */
  promptStyle: PromptStyle;
  /**
   * The canvas slides open by itself when the model's work puts something in it
   * (a file it writes, a page it browses, a command, an app it drives). Off by
   * default — the user (2026-11-22): "by default don't open the canvas when tools
   * are run anymore". The work still lands in the canvas's tabs; the person opens
   * the rail when they want to look.
   */
  canvasFollowsWork: boolean;
  /**
   * STEP LABELS (not wired yet): a tiny model on this Mac names a long command or
   * a thinking block in a few words ("Formatting and testing sources"), for the
   * chat's steps and the Background tasks panel. The user (2026-11-27): "add a
   * setting, dummy for now maybe, that will use a small model, we'll find this
   * later". The model is being chosen (deliverables/…/step-label-model-research.md);
   * until then this is only stored.
   */
  stepLabels: boolean;
  /**
   * A turn cut off by something other than the person (the model server died, the
   * remote box dropped, the model was switched or relaunched mid-reply) carries on
   * by itself once it can. On by default — the user (2026-11-22): "Session Stopped
   * … Auto resume on interruptions". A pause or a Stop the person pressed is never
   * resumed for them.
   */
  autoResume: boolean;
  /**
   * The composer's Pause beside Stop while a reply is written (D22, the user
   * 2026-11-26: a setting that hides the pause button). On by default.
   */
  showPauseButton: boolean;
  /**
   * Draw the status pill beside the phantom cursor during computer use.
   *
   * The user: "remove the pill entirely via a setting 'show computer use status
   * pill'". It is the one part of the overlay that sits ON TOP of the user's own
   * windows saying words, so it is the one part somebody might not want.
   */
  showComputerUseStatusPill: boolean;
  /**
   * GB of memory the app promises never to take, so the machine stays usable
   * while it works. `undefined`/0 ⇒ derived from the machine's size (a sixth,
   * floored at 2 GB and capped at 8 — see `defaultReserveGB`). A NUMBER rather
   * than a fraction because that is what people mean by "leave me some room".
   */
  powerReserveGB?: number;
  /**
   * THE MEMORY GUARD (Settings → Experimental). The user (2026-09-16), after a
   * restart under a 3D job: "these memory safeguards should just not let ooms
   * happen for sure … always 100% reserve enough memory … if it does anyways,
   * have safeguards in place to stop generations/runs of any sort ideally
   * pausing them rather than terminating where possible … kernel level hangs
   * are 100% unacceptable." On (the default): every heavy run — a picture, a
   * video, a 3D stage, the ComfyUI server while a job is in it, a chat's
   * tools — is paused in place the moment the machine crosses the pause
   * line, resumed when it has breathed, and terminated if the pause does not
   * bring the memory back; nothing heavy is admitted without its footprint
   * fitting beside the reserve. Off: the older behaviour — admission holds
   * and the generation queue sheds at the wall, nothing is paused.
   */
  memoryGuard: boolean;
  capabilities: GenerationCapabilities;
  /** User system-instructions prepended to the first prompt of each NEW session
   * (see pi-connect's session-instructions seam). Empty = none. */
  customInstructions: string;
  /** Global SVG icon stroke width, in PIXELS (every stroked shape is
   * non-scaling); applied to `--pd-icon-stroke` on <html>. Defaults to the
   * token value (1). */
  iconStroke: number;
  /** Which icon-stroke default the file was saved under (ICON_STROKE_REV);
   * absent on a file from before the move to 1px. */
  iconStrokeRev: number;
  /** Global icon size, a multiplier on every icon's own size; applied to
   * `--pd-icon-scale` on <html>. Default 1.0 (no-op). */
  iconScale: number;
  /** Element-size scale for the sidebar (rows, icons, text, rail); applied to
   * `--pd-sidebar-scale` on <html>. Default 1.0 (no-op). */
  sidebarScale: number;
  /** Element-size scale for the shared dropdown-menu option rows (model dropup +
   * "+" menu); applied to `--pd-menu-scale` on <html>. Default 1.0 (no-op). */
  menuScale: number;
  /** Starred model ids (curated or discovered-HF), surfaced in a Favorites
   * section of the Model Manager. */
  favoriteModels: string[];
  /** Per-model default effort; applied to the effort setting when that model is
   * set active (keyed by model id). */
  modelEffortDefaults: Record<string, EffortLevel>;
  /** Hugging Face access token for gated/private repos (search + gated
   * downloads). Sensitive — persisted to the 0600 settings.json. Empty = unset. */
  hfToken: string;
  /**
   * EXPERIMENTAL (default FALSE): route a submitted prompt through the
   * production coordination harness (the CorpEngine → situation room) instead of
   * the normal solo pi chat turn. Off = the app is byte-for-byte its current
   * self. Also force-enabled for a dev launch via `BOBBLE_CORP=1` (surfaced
   * to the renderer as a `?corp=1` query param). Gates ALL corp wiring.
   */
  experimentalProductionHarness: boolean;
  /**
   * EXPERIMENTAL (default FALSE): wire the on-device GENERATION stack live — the
   * generation socket bridge (`registerGenIpc`), the `generate_image` /
   * `generate_video` pi tools, and the live gen-image canvas surface. Off = the
   * app is byte-for-byte its current self (no gen bridge, no gen tools, no gen
   * surface), so a signed /Applications build stays clean. Also force-enabled for
   * a dev launch via `BOBBLE_GEN=1` (surfaced to the renderer as a `?gen=1`
   * query param). Sibling to {@link experimentalProductionHarness}.
   */
  experimentalGeneration: boolean;
  /**
   * VISION, ON UNLESS SAID OTHERWISE. The user (2026-09-23): "mmproj/vision should
   * always be loaded and usable by default unless explicitly turned off, put
   * this in the engines option and leave a setting to not load vision by
   * default." True: every launch is one that can read an image — llama.cpp
   * attaches the model's projector, rapid-mlx serves its vision lane, and an
   * engine that cannot see hands the launch to one that can. False: text-only
   * launches (a little less memory; rapid-mlx keeps MTP), and an image a tool
   * produces is described to the model as "vision is switched off".
   */
  loadVision: boolean;
  /** Launch flags per engine (see EngineLaunchSettings). Empty by default. */
  engineLaunch: EngineLaunchSettings;
  /**
   * The settings that mean the same thing on every engine (context window, KV
   * cache quantization, …), kept once and spelled out per engine at launch —
   * see `@bobble/inference/portable-knobs`. Keyed by knob id. An engine's
   * own explicit flag for the same thing wins; an engine with no spelling for a
   * knob ignores it and the value stays for the ones that have one.
   */
  portableKnobs: Record<string, EngineFlagValue>;
  /** Per-model speculative choice (see ModelSpecChoice), keyed by catalogue id. */
  modelSpec: Record<string, ModelSpecChoice>;
  /**
   * The user's context window per model id, in tokens (the Context card's
   * slider). Absent = the app's own choice. Honoured up to what fits.
   */
  contextOverrides: Record<string, number>;
  /**
   * Where the model library lives — `null` for the default (`~/Bobble/Models`).
   * Applied to the environment before any engine reads a path; changing it
   * moves the library (see storage-main). The user (2026-09-12): the models are not
   * to be hidden in `~/.cache`.
   */
  modelsRoot: string | null;
  /** Power-user advanced inference knobs (sampling + reasoning). Defaults to
   * {@link DEFAULT_ADVANCED} — inert until touched. */
  advanced: AdvancedSettings;
  /** Chat organization (projects, assignments, pins, renames). Empty by default. */
  chatOrg: ChatOrganization;
  /** Skip the delete-chat confirmation dialog (set via its "don't ask again"). */
  hideDeleteChatConfirm: boolean;
  /** Manage Storage's delete confirmation, once "don't show again" is ticked. */
  hideDeleteModelConfirm: boolean;
  /**
   * Mac computer use — whether Bobble may drive apps at all, and which apps it
   * may drive without asking. The user (2026-09-15): "a UI on onboarding for
   * computer use on/off and then if on choose what apps to allow control of
   * … editable later in settings via a similar UI." Off refuses every `mac`
   * action with a sentence naming the setting; an app on the list is used
   * without the per-app question; any other app still asks first (the
   * denylist — Bobble itself, Keychain Access, System Settings — is never
   * askable). See mac/computer-use-policy.ts.
   */
  computerUse: ComputerUseSettings;
  /**
   * The studios' engines the CHAT may use as tools — the module connectors
   * (Connectors → Bobble 3D), keyed by gen module id (`'3d'`). A studio module
   * installs an engine; turning its connector on is what puts the engine's
   * tools in every chat (read at pi's spawn, like a model connector's). Off
   * by default, so installing the 3D studio changes nothing in the chat until
   * the person says so. The user (2026-09-17): "3d should be a connector that gets
   * recommended for install upon installing the 3d studio module".
   */
  moduleConnectors: Record<string, boolean>;
  /**
   * Which pi drives the chat (Settings -> Harness). `pi-bundled` is the default
   * and means "whatever ships in the app"; `pi-system` resolves the one on PATH;
   * `pi-custom` uses {@link harnessConfigPath}. External agents (Claude Code,
   * Codex, ...) are never stored here — they are not something the app runs, so
   * they cannot be a value for "the harness the app runs".
   */
  harnessId: string;
  /** Absolute path to a custom pi config, used only when harnessId is pi-custom. */
  harnessConfigPath: string;
}

/** A partial patch merged over the current document (one level deep on the
 * nested `theme` / `search` / `capabilities` objects and on every feature
 * group from ./features). */
export interface DesktopSettingsPatch extends FeatureSettingsPatch {
  theme?: Partial<DesktopSettings['theme']>;
  /** One slot or both; the other keeps its current theme. */
  codeTheme?: Partial<CodeThemeChoice>;
  codeFont?: string;
  permissionMode?: PermissionMode;
  effort?: EffortLevel;
  userMode?: UserMode;
  enginePreference?: EnginePreference;
  /** Full replacement of the selection union (no deep-merge). */
  modelSelection?: ModelSelection;
  modelQuickMenu?: QuickMenuSettings;
  effortMode?: EffortMode;
  search?: Partial<SearchKeys>;
  mcpMode?: McpMode;
  toolInterface?: ToolInterface;
  specialistToolInterface?: ToolInterface;
  workMode?: WorkMode;
  powerMode?: PowerMode;
  motion?: MotionStyle;
  uiScale?: UiScale;
  composerStyle?: ComposerStyle;
  chainView?: ChainView;
  promptStyle?: PromptStyle;
  canvasFollowsWork?: boolean;
  stepLabels?: boolean;
  autoResume?: boolean;
  showPauseButton?: boolean;
  /** Full replacement per engine id; an absent id keeps its current config. */
  engineLaunch?: EngineLaunchSettings;
  portableKnobs?: Record<string, EngineFlagValue>;
  /** Full replacement per model id. */
  modelSpec?: Record<string, ModelSpecChoice>;
  /** Per model id; a value of 0 clears that model's override (back to automatic). */
  contextOverrides?: Record<string, number>;
  modelsRoot?: string | null;
  showComputerUseStatusPill?: boolean;
  powerReserveGB?: number;
  capabilities?: Partial<GenerationCapabilities>;
  customInstructions?: string;
  iconStroke?: number;
  iconStrokeRev?: number;
  iconScale?: number;
  sidebarScale?: number;
  menuScale?: number;
  /** Full replacement list (renderer read-modify-writes the whole array). */
  favoriteModels?: string[];
  /** Full replacement map (renderer read-modify-writes the whole record). */
  modelEffortDefaults?: Record<string, EffortLevel>;
  hfToken?: string;
  /** Experimental production-harness toggle (default FALSE). */
  experimentalProductionHarness?: boolean;
  /** Experimental generation-stack toggle (default FALSE). */
  experimentalGeneration?: boolean;
  /** Load each model's vision (default TRUE) — see SettingsState.loadVision. */
  loadVision?: boolean;
  /** Full replacement of the advanced knobs (renderer read-modify-writes the
   * whole object; deep-merged one level over the two nested groups in the store). */
  advanced?: Partial<AdvancedSettings>;
  /** Full replacement of chat organization (renderer read-modify-writes it whole). */
  chatOrg?: ChatOrganization;
  harnessId?: string;
  harnessConfigPath?: string;
  /** Skip the delete-chat confirmation dialog. */
  hideDeleteChatConfirm?: boolean;
  hideDeleteModelConfirm?: boolean;
  /** Full replacement (the chooser read-modify-writes the whole object). */
  computerUse?: ComputerUseSettings;
  memoryGuard?: boolean;
  /** Per-id map: a patch names the modules it changes and leaves the rest. */
  moduleConnectors?: Record<string, boolean>;
}

/**
 * Icon-stroke bounds, in pixels — mirrors the IconStrokeControl slider range.
 * The user (2026-09-20): "a more realistic range of stroke thickness none of which
 * look absolutely excessive, make sure the user can't make the app just 'look
 * bad'". LOOKED AT on the rail: 1.0 is a hairline that still reads, 1.75 is
 * bold and still crisp; 2.0 clogs the calendar's rows and the file glyphs'
 * letters, 2.5 was a blob. So 1.0–1.75.
 */
export const ICON_STROKE_MIN = 1;
export const ICON_STROKE_MAX = 1.75;
export const ICON_STROKE_DEFAULT = 1;
/**
 * The default before 2026-10-08. Every save writes the whole settings object, so
 * an install that never touched the slider holds this value explicitly; once,
 * it is read as "the default" and moves to the new one (ICON_STROKE_REV marks
 * the file as moved, so a 1.25 chosen after that is kept).
 */
export const ICON_STROKE_LEGACY_DEFAULT = 1.25;
export const ICON_STROKE_REV = 2;
/** Icon-size bounds: 0.85× keeps a 16px glyph legible (13.6px); 1.25× (20px)
 * is as large as the rows and toolbars take without crowding their labels. */
export const ICON_SCALE_MIN = 0.85;
export const ICON_SCALE_MAX = 1.25;
export const ICON_SCALE_DEFAULT = 1.0;

/** Element-size scale bounds — shared by the sidebar + menu scale sliders.
 * Both default to 1.0 so an untouched install is byte-identical to today. */
export const UI_SCALE_MIN = 0.8; // FEEL — owner may retune
export const UI_SCALE_MAX = 1.5; // FEEL
export const UI_SCALE_DEFAULT = 1.0;

export type SettingsInvokeMap = {
  /** Current settings, seeded from onboarding.json + the mcp registry on first read. */
  'settings:get': { request: undefined; response: DesktopSettings };
  /** Merge a patch, persist, apply side effects (env + mcp registry mode); returns
   * the full new document. */
  'settings:set': { request: { patch: DesktopSettingsPatch }; response: DesktopSettings };
};

export const SETTINGS_INVOKE_CHANNELS = [
  'settings:get',
  'settings:set',
] as const satisfies readonly (keyof SettingsInvokeMap)[];
