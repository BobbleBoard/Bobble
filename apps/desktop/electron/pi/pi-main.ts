/**
 * Main-process pi wiring: one PiBridge child per window (WebContents), every
 * bridge event multiplexed to that window over the shared event wire.
 *
 * The engine never imports electron; session lifecycle/handler logic lives in
 * the electron-free ./pi-sessions module, and this module is the seam where
 * Electron specifics (app path, ipcMain, webContents) are injected.
 */

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import type { PiBridgeEvent } from '@bobble/engine';
import { PiBridge } from '@bobble/engine/main';
// The NAME-ONLY subpath, not the barrel. Importing `@bobble/harness` here
// drags the whole extension — and pi-coding-agent with it — into this CJS main
// bundle, where an ESM-only package compiles to `require()` and hangs boot with
// no window and no visible error. Same trap `loadPi` documents; this module is
// dependency-free for exactly this reason.
import { FORBID_TOOLS_ENV, OUTWARD_TOOLS } from '@bobble/harness/permissions/forbidden';
import { createIpcEventSender, createLogger } from '@bobble/shared';
import { app, type IpcMainInvokeEvent, ipcMain, nativeImage, type WebContents } from 'electron';
import { resolveBundledPackageAsset } from '../app-paths';
import { noteMainWork } from '../diagnostics/stall-log';
import { registerDiagramLiveIpc } from '../gen/diagram-live';
import { renderDiagram } from '../gen/diagram-render';
import { guardRun } from '../gen/guardian-main';
import { openStillWindow } from '../gen/hyperframes-window';
import { motionComposerFiles } from '../gen/motion-compose';
import { omniSvgFiles } from '../gen/omnisvg';
import { vfigFiles } from '../gen/vfig';
import { registerGen3dBridge } from '../gen3d/gen3d-bridge';
import { model3dReady, run3dJob, runImageJob, runStage3dJob } from '../gen3d/gen3d-main';
import { readChatEndpoint } from '../harness/chat-endpoint';
import { ClaudeCodeBridge, claudeCodeConfigDir } from '../harness/claude-code-bridge';
import { CodexBridge, codexHomeDir } from '../harness/codex-bridge';
import { findBinary } from '../inference/harness-main';
import {
  engineStateFilePath,
  getInferenceUtility,
  getInferenceVisionReady,
  utilityStateFilePath,
  visionStateFilePath,
} from '../inference/llm-main';
import type { AppEventMap } from '../ipc-contract';
import { releaseMacBrake } from '../mac/mac-agent';
import { officeGenEnv, primeOfficeGen } from '../office/office-gen-env';
import { regionIsBlank } from '../office/office-grid';
import {
  activeProjectAlsoFolders,
  activeProjectFullAccess,
  activeProjectPath,
  currentWorkspaceDir,
} from '../project/project-main';
import { resolveSessionCwd } from '../sandbox';
import { designKitEnv } from '../settings/features/design-settings';
import {
  advancedSamplingFilePath,
  generationExperimentEnabled,
  readSettings,
} from '../settings/settings-main';
import { bundledSkillsDir } from '../skills/skills-main';
import { isTrustedIpcEvent } from '../trusted-senders';
import { type ChildAgents, createChildAgents } from './child-agents';
import type { PiInvokeMap } from './contract';
import { extensionPackageDirs, toolExtensionPackageDirs } from './extension-dirs';
import { piEnvContributions, registerPiEnvContributor } from './pi-env';
import { createPiSessions, type PiSessionHandlers } from './pi-sessions';
import { registerPrefillIpc } from './prefill-main';
import { pictureSheetHtml, registerPresentBridge } from './present-bridge';
import { installPiQuitHold } from './quit-hold';
import { renderPageFile } from './render-page';
import { registerResumeIpc } from './resume-main';
import { type ScopedPiBridgeOptions, scopedPiBridgeOptions } from './scoped-bridge';
import { registerSubagentBridge } from './subagent-bridge';

/**
 * The pi binary the user chose, or undefined for the bundled one.
 *
 * `pi-system` deliberately resolves through the SAME search as harness
 * detection rather than bare `pi`: a GUI app inherits launchd's PATH, so a bare
 * name fails for exactly the user who has pi installed and working.
 */
function harnessBinPath(): string | undefined {
  try {
    const s = readSettings();
    if (s.harnessId === 'pi-system') {
      return findBinary('pi');
    }
    // pi-custom points at a CONFIG, not a binary: the bundled pi still runs, it
    // just reads the user's config. Handled via args, not binPath.
    return undefined;
  } catch {
    return undefined;
  }
}

const log = createLogger('desktop:pi');
const events = createIpcEventSender<AppEventMap>();

/**
 * The bundled pi extension packages, loaded via repeated `-e` flags. The list is
 * built by the pure {@link extensionPackageDirs} helper: always-on providers +
 * tools (provider-llamacpp/afm/mlx, harness, web-tools, browser-use,
 * mac-connectors, mac-computer-use, mcp-lite), PLUS the `gen-tools` generation
 * tools ONLY when the EXPERIMENTAL generation flag / `BOBBLE_GEN=1` is on —
 * so a default build never exposes the generation tools. Each dir is resolved to
 * its `<pkg>/src/index.ts` — repo-relative in dev, bundle-relative (in the asar)
 * when packaged — and only those that actually `export default` an activate are
 * included, so an absent/placeholder extension is tolerated and lands
 * automatically once its workstream ships.
 *
 * The flag is read once at module load (whenReady). A mid-session toggle applies
 * on the NEXT app launch — matching how an experimental extension-loading flag
 * behaves (the dev `BOBBLE_GEN=1` override is the immediate path).
 */
const EXTENSION_PACKAGE_DIRS = extensionPackageDirs(generationExperimentEnabled());

function resolveExtensionPaths(): string[] {
  const out: string[] = [];
  for (const pkgDir of EXTENSION_PACKAGE_DIRS) {
    const abs = resolveBundledPackageAsset(pkgDir, 'src/index.ts');
    try {
      if (/export\s+default/.test(readFileSync(abs, 'utf8'))) out.push(abs);
    } catch {
      // Absent — tolerated; the workstream building it hasn't shipped yet.
    }
  }
  log.info('pi extensions resolved', { count: out.length, paths: out, packaged: app.isPackaged });
  return out;
}

const EXTENSION_PATHS: string[] = resolveExtensionPaths();

/**
 * The TOOL extension paths (no providers) — the same surface the chat loads,
 * exported so a corp role's session can load exactly it.
 *
 * Resolved lazily and cached: this module's top-level resolve already ran for the
 * child's `-e` flags, and repeating the file reads per role would be waste.
 */
let toolExtensionPaths: string[] | undefined;
export function piToolExtensionPaths(): string[] {
  if (toolExtensionPaths !== undefined) return toolExtensionPaths;
  const wanted = new Set(
    toolExtensionPackageDirs(generationExperimentEnabled()).map((d) =>
      resolveBundledPackageAsset(d, 'src/index.ts'),
    ),
  );
  // Reuse the already-verified list, so a placeholder extension stays excluded.
  toolExtensionPaths = EXTENSION_PATHS.filter((p) => wanted.has(p));
  log.info('corp role tool extensions', { count: toolExtensionPaths.length });
  return toolExtensionPaths;
}

/** SIGTERM → SIGKILL grace for every bridge; the quit hold caps at this plus
 * a margin, so the two must not drift apart. */
const KILL_GRACE_MS = 1500;

/**
 * Env for the pi child, augmented (task #54) with the harness reliability
 * engine's utility endpoint when a local model server is running at spawn — so
 * the fixer / reviewer / adversarial / classifier-escalation actually fire,
 * pointed at the SAME local server pi uses. Read fresh on every spawn: a model
 * switch respawns pi (local-model.ts → restartPi), so a server that comes up
 * later is picked up on the next spawn. If no server is up, the vars are left
 * unset and the harness degrades to its heuristic fallback (never a hardcoded
 * URL). Dynamic gap: a server that starts WITHOUT a subsequent pi respawn won't
 * re-point the already-running child until the next spawn.
 *
 * A FEATURE'S OWN KEYS come from `registerPiEnvContributor` (./pi-env.ts), not
 * from edits here: they land after the inherited environment and before the
 * app's own keys below, so a contributor can never change one of those.
 */
/** The Bobble 3D connector can be honoured: an engine on disk AND the switch on. */
function bobble3dOn(): boolean {
  return model3dReady() && readSettings().moduleConnectors['3d'] === true;
}

function buildPiEnv(cwd: string | undefined): Record<string, string | undefined> {
  const utility = getInferenceUtility();
  // Whether the server this child will talk to can SEE. Read by the provider so
  // an image is never sent to a text-only server as undecodable tokens.
  const vision = getInferenceVisionReady() ? '1' : '0';
  return {
    ...process.env,
    ...piEnvContributions({ cwd }, (error) =>
      log.warn('pi env contributor failed', { error: String(error) }),
    ),
    // File-spill containment (blind-test round-2 #2): turn ON the harness's
    // sandbox-fenced write/edit/read/ls override (packages/harness sandbox-fs.ts)
    // for every desktop-spawned pi, and hand it the resolved sandbox/project cwd
    // so a RELATIVE path the model writes lands there — never HOME. Set even when
    // `cwd` is undefined (a resumed session restores its own cwd; the override
    // falls back to pi's per-session ctx.cwd, still never HOME).
    /*
     * …UNLESS THE USER ASKED FOR FULL ACCESS. The user: "in projects, add a 'full
     * access' mode — red, with an ! in a circle — that gives the model full
     * reign and full access … no sandboxing." Off by default and per project,
     * so it applies only to the folder it was deliberately switched on for; the
     * composer shows a red warning for as long as it is on. Read at SPAWN, which
     * is why the renderer restarts pi when it is flipped.
     */
    BOBBLE_FS_FENCE: activeProjectFullAccess() ? '0' : '1',
    /* The folders added beside the working folder (Add a folder…, 2026-11-29): the
       harness lets the model write there too and tells it where they are. */
    BOBBLE_ALSO_FOLDERS: JSON.stringify(activeProjectAlsoFolders()),
    // The sampling-override sidecar the provider's advanced-params hook reads for
    // live per-request sampling (power-user panel). Pointing at a stable path;
    // the file may not exist yet (default profile) — the hook no-ops then.
    PI_ADV_SAMPLING_FILE: advancedSamplingFilePath(),
    BOBBLE_VISION: vision,
    /*
     * THE TOOL INTERFACE. '1' turns on the user's bash-CLI experiment: the harness
     * advertises `bash` and little else, installs a shim per capability group on
     * PATH, and puts the command list in the system prompt. Default is off, so
     * this is '0' unless the Harness settings panel says otherwise.
     */
    BOBBLE_TOOL_CLI: readSettings().toolInterface === 'bash-cli' ? '1' : '0',
    /* The chat's system prompt (settings-contract PromptStyle): minimal unless the
       Harness panel says Full. Read at spawn, so a change applies to the next chat. */
    BOBBLE_PROMPT: readSettings().promptStyle === 'full' ? 'full' : 'minimal',
    /* Which gen-tools register: the media tools only under the experiment, and
       `svg` only once the OmniSVG connector's model is on disk — a command that
       can only fail costs prompt and invites a dead end. Read at spawn; the
       connector install restarts pi so the change is live at once. */
    BOBBLE_GEN_MEDIA: generationExperimentEnabled() ? '1' : '0',
    PI_OMNISVG_READY: omniSvgFiles().ready ? '1' : '0',
    /* The motion composer (Orqo Hype) and the motion module both on disk: a
       motion-graphics `generate_video` is composed from the brief, not set up
       from a block. Off unless asked for while it is being tuned: MEASURED, two
       of six videos in the last pass had hero text the colour of its background. */
    PI_MOTION_COMPOSER_READY:
      process.env.BOBBLE_MOTION_COMPOSER === '1' && motionComposerFiles().ready ? '1' : '0',
    /* VFIG — figures to SVG code, and SVG edits — beside OmniSVG: `svg` is
       there when either is on disk, and sends each job to the one that can do it. */
    PI_VFIG_READY: vfigFiles().ready ? '1' : '0',
    /* The 3D connector's tools: only once an engine that can make a mesh is on
       this machine AND the connector is on (Connectors → Bobble 3D). The user
       (2026-09-17): "3d should be a connector that gets recommended for
       install upon installing the 3d studio module". '0' — the app has 3D but
       it is off: `3d generate` is there and says how to turn it on (harness
       model-tools registerNotSetUp3d; MEASURED, a 4B with no tool denied 3D). */
    PI_BOBBLE_3D_READY: bobble3dOn() ? '1' : '0',
    /* Bobble motion turned off (Connectors): its commands are not offered even
       where the module is on disk. Unset or on, they are there wherever it is. */
    PI_BOBBLE_MOTION: readSettings().moduleConnectors.motion === false ? '0' : '1',
    /* The bundled skills, for the ones the harness attaches itself (teach —
       packages/harness teach-skill.ts), installed or not. */
    BOBBLE_SKILLS_DIR: bundledSkillsDir(),
    /* The document pipeline — where `office.py` is, a Python that has its
       libraries, and a scratch dir — so the harness's `office` tool registers
       and runs in every chat, not only inside a corp run. See office-gen-env.ts. */
    ...officeGenEnv(),
    // …and the live file, which children re-read. The env value above is a
    // spawn-time snapshot and a subagent outlives it — see serverCanSeeImages.
    BOBBLE_VISION_FILE: visionStateFilePath(),
    BOBBLE_ENGINE_FILE: engineStateFilePath(),
    ...(cwd !== undefined ? { BOBBLE_WORKSPACE_ROOT: cwd } : {}),
    ...(utility !== null
      ? { BOBBLE_UTILITY_BASE_URL: utility.baseUrl, BOBBLE_UTILITY_MODEL: utility.model }
      : {}),
    // …and the LIVE file, always. The env pair above is a spawn-time snapshot and
    // on app open pi starts BEFORE the server, so without this the harness never
    // learns there is an endpoint at all — which is what kept the system-prompt
    // warm-up from ever running outside a probe.
    BOBBLE_UTILITY_FILE: utilityStateFilePath(),
  };
}

/**
 * CLAUDE CODE IN THE CHAT (Settings → Harness). When it is the chosen agent and
 * installed, the chat runs it instead of pi, through a bridge that speaks pi's
 * commands and events (harness/claude-code-bridge.ts). Not installed → pi, as before.
 */
function externalChatBridge(
  req: { sessionPath?: string },
  cwd: string | undefined,
  env: NodeJS.ProcessEnv,
  onEvent: (event: PiBridgeEvent) => void,
): ClaudeCodeBridge | CodexBridge | null {
  let id: string;
  try {
    id = readSettings().harnessId;
  } catch {
    return null;
  }
  if (id === 'codex') {
    const codex = findBinary('codex');
    if (codex === undefined) {
      log.warn('Codex is the chosen agent but was not found; using pi');
      return null;
    }
    const h = homedir();
    const dir = join(h, '.pi', 'agent');
    return new CodexBridge(
      {
        cwd: cwd ?? join(h, 'Bobble'),
        ...(req.sessionPath !== undefined ? { sessionPath: req.sessionPath } : {}),
        sessionsDir: join(dir, 'sessions'),
        bin: codex,
        home: codexHomeDir(h),
        idsFile: join(h, '.bobble', 'codex-threads.json'),
        endpoint: (sel) => readChatEndpoint(join(dir, 'models.json'), sel),
        env,
        permissionMode: () => readSettings().permissionMode,
      },
      onEvent,
    );
  }
  if (id !== 'claude-code') return null;
  const bin = findBinary('claude');
  if (bin === undefined) {
    log.warn('Claude Code is the chosen agent but was not found; using pi');
    return null;
  }
  const home = homedir();
  const agentDir = join(home, '.pi', 'agent');
  return new ClaudeCodeBridge(
    {
      // A resumed chat runs where its file says (the bridge reads its header).
      cwd: cwd ?? join(home, 'Bobble'),
      ...(req.sessionPath !== undefined ? { sessionPath: req.sessionPath } : {}),
      sessionsDir: join(agentDir, 'sessions'),
      bin,
      configDir: claudeCodeConfigDir(home),
      idsFile: join(home, '.bobble', 'claude-code-sessions.json'),
      endpoint: (sel) => readChatEndpoint(join(agentDir, 'models.json'), sel),
      env,
      permissionMode: () => readSettings().permissionMode,
    },
    onEvent,
  );
}

const sessions = createPiSessions<WebContents>({
  createBridge: (req, onEvent, opts) => {
    // No project/working-folder + no session to resume → root this conversation
    // at its dedicated `~/.bobble/sandbox/<id>/` sandbox (created on demand)
    // rather than letting pi fall back to HOME. An explicit project cwd still
    // wins; resuming a session defers to its recorded cwd. See electron/sandbox.ts.
    // Also published to the pi child (buildPiEnv) as BOBBLE_WORKSPACE_ROOT so
    // the harness file-tool override roots relative writes here, not HOME (#2).
    // Root EVERY spawn at the active project when one is selected: a resume /
    // model-switch respawn carries no explicit cwd, so without this the session's
    // stale recorded cwd (the sandbox) wins and bash/file ops silently leave the
    // project. An explicit request cwd (a fresh start already carrying the project)
    // still takes precedence.
    const cwd = resolveSessionCwd({ ...req, cwd: req.cwd ?? activeProjectPath() ?? undefined });
    const external = externalChatBridge(req, cwd, buildPiEnv(cwd), onEvent);
    if (external !== null) return external;
    const bridge = new PiBridge(
      {
        cwd,
        sessionPath: req.sessionPath,
        env: buildPiEnv(cwd),
        // A large line (a resident conversation with its screenshots) is named in the
        // stall log when main stalls around it.
        onLargeLine: ({ bytes, ms, at, head }) =>
          noteMainWork({
            what: `pi line ${head}`,
            at,
            blockMs: ms,
            info: { mb: +(bytes / 1e6).toFixed(1) },
          }),
        // Extensions are skipped on a post-crash retry (a broken/WIP extension
        // that exits pi at startup degrades to a working extension-free session).
        extensionPaths: opts?.extensionsDisabled === true ? [] : EXTENSION_PATHS,
        // Load ONLY our bundled `-e` extensions; never pi's auto-discovered
        // `~/.pi/agent/extensions/*.ts` (and `<cwd>/.pi/extensions`). A stale
        // user copy of any tool (e.g. web-tools.ts) there registers a duplicate
        // tool name → pi exits 1 at startup → the self-heal respawns
        // extension-free, which leaves models.json's `llamacpp-stream` api
        // UNHANDLED and dead-ends chat. `--no-extensions` (pi 0.68.1) disables
        // discovery only; explicit `-e` paths still load, so this guarantees the
        // primary path and makes the extension-free respawn a true last resort.
        //
        // `--no-skills`: SAME discipline for skills. pi auto-discovers
        // `~/.pi/agent/skills/*` and injects an `<available_skills>` catalog into
        // EVERY turn's system prompt. That leaks a user's UNRELATED global skills
        // (The user saw `coding` / `isaac` / `plan` / `unity` from other projects) into
        // this app's chat — bloat the app never asked for, and skills aren't a
        // designed feature here yet. Off until we surface a curated set from our
        // own bundled dir on purpose.
        extraArgs: ['--no-extensions', '--no-skills'],
        killGraceMs: KILL_GRACE_MS,
        // Spawn pi as its own process-group leader so quit/dispose reaps its
        // subagent grandchildren too, not just the direct child (task #55): a
        // hard-kill otherwise strands orphaned subagent pi processes.
        detached: true,
        /*
         * WHICH pi (Settings -> Harness). `binPath` wins over PI_BIN and over
         * the bundled CLI inside resolvePiSpawn, so setting it is the whole of
         * "use a different pi" — no separate spawn path, no second code route
         * that could drift from the bundled one.
         *
         * Resolved fresh on every bridge construction rather than captured at
         * module load, so switching harness and starting a new chat picks the
         * new binary up without a relaunch.
         */
        binPath: harnessBinPath(),
        // Bundled resolution root; PI_BIN (E2E/mock) and explicit binPath
        // still take precedence inside the engine.
        appRoot: app.getAppPath(),
      },
      onEvent,
    );
    /*
     * UNDER THE MEMORY GUARD, lightly. A pi child and whatever its tools spawn
     * (a script the model wrote, a build) are paused with the heavy runs when
     * the machine is tight and never terminated by the guard — their memory
     * is the model server's, which is parked on its own. `light`: a chat
     * alone does not put the guard on its fast cadence.
     */
    const off = guardRun({
      id: `pi:${bridge.pid}`,
      label: 'the chat',
      kind: 'agent',
      light: true,
      neverTerminate: true,
      pid: () => (bridge.alive ? bridge.pid : undefined),
    });
    void bridge.whenExited().then(off, off);
    return bridge;
  },
  sendEvent: (sender, event) => events.send(sender, 'pi:event', event),
  sendVisionWanted: (sender) => events.send(sender, 'llm:vision-wanted', {}),
  // The person asking again is what releases a latched Stop / take-over.
  onUserPrompt: () => releaseMacBrake(),
  sendExtensionsDisabled: (sender, reason) =>
    events.send(sender, 'pi:extensions-disabled', { reason }),
  log,
});

/**
 * A pi the app owns beside the chat — sessionless, our extensions only, its own
 * process group — with `opts.env` on top of the chat's environment. The one
 * constructor behind a subagent (`createChildBridge`), a scheduled run
 * (`createScheduledRunBridge`) and the scoped Bobble help pi (BH-6), which
 * passes its own `extensionPaths`. See ./scoped-bridge.ts for the shared base.
 */
export function createScopedPiBridge(
  opts: ScopedPiBridgeOptions & { cwd?: string },
  onEvent: (event: PiBridgeEvent) => void,
): PiBridge {
  /*
   * A CHILD INHERITS THE CHAT'S WORKSPACE. Without `currentWorkspaceDir()` this
   * had no cwd and no conversationId whenever no project was selected, so every
   * subagent and corp role landed in the shared sandbox `default` — a different
   * directory from the chat that spawned it.
   */
  const cwd = resolveSessionCwd({
    cwd: opts.cwd ?? currentWorkspaceDir() ?? activeProjectPath() ?? undefined,
  });
  return new PiBridge(
    scopedPiBridgeOptions(
      {
        cwd,
        env: buildPiEnv(cwd),
        extensionPaths: EXTENSION_PATHS,
        killGraceMs: KILL_GRACE_MS,
        appRoot: app.getAppPath(),
      },
      opts,
    ),
    onEvent,
  );
}

/**
 * Build an app-owned CHILD pi instance (a subagent / role as its own first-class
 * `pi --mode rpc`, driven by the app exactly like the main chat). Same base
 * config as the main bridge, but a fresh `--no-session` and a bumped subagent
 * depth so the child's own harness won't register spawn_subagent — no runaway
 * recursion of children spawning children.
 */
function createChildBridge(
  opts: { cwd?: string; specialist?: string; agentId?: string },
  onEvent: (event: PiBridgeEvent) => void,
): PiBridge {
  return createScopedPiBridge(
    {
      cwd: opts.cwd,
      env: {
        // Matches SUBAGENT_DEPTH_ENV (packages/harness subagent/types.ts): a child
        // at depth >= 1 does NOT register the spawn tool.
        BOBBLE_SUBAGENT_DEPTH: '1',
        /*
         * WHO IS ASKING, on every job this child starts (gen-tools' GEN_AGENT_ENV).
         * The renderer maps it back to the chat that owns the child, so deleting
         * that chat stops the picture, the clip or the mesh it was making.
         */
        ...(opts.agentId !== undefined ? { BOBBLE_AGENT_ID: opts.agentId } : {}),
        /*
         * A SPECIALIST CHILD IS PINNED TO ITS OWN TOOLS. The user: "with just these
         * tools loaded, those subagents are only for that purpose, we aren't
         * putting any of this as 'capability suites'." The child's harness reads
         * this and REPLACES its preset with exactly that role's kit — no
         * activation step, nothing else reachable. Keyed to SPECIALIST_ENV in
         * packages/harness subagent/specialist-env.ts.
         */
        ...(opts.specialist !== undefined ? { BOBBLE_SPECIALIST: opts.specialist } : {}),
        /*
         * A CHILD'S TOOL INTERFACE IS ITS OWN SETTING. The user: "ensure there is
         * a cli connector for the specialists that is by default there and
         * enabled, cli tools are a good context saver". The chat may run
         * schemas; a specialist running one pinned job takes the CLI (the
         * default) and pays a fraction of the prompt for the same reach —
         * `cliVisibleTools` narrows the commands to its kit, and the harness's
         * coverage test guarantees every tool it may hold has a command.
         */
        BOBBLE_TOOL_CLI: readSettings().specialistToolInterface === 'bash-cli' ? '1' : '0',
        /* Subagents and corp roles keep the full prompt they were tuned against; the
           minimal one is measured on the chat only (settings-contract PromptStyle). */
        BOBBLE_PROMPT: 'full',
      },
    },
    onEvent,
  );
}

/**
 * A bridge for a HEADLESS SCHEDULED RUN.
 *
 * Unlike `createChildBridge`, this is a TOP-LEVEL agent: no subagent-depth bump,
 * so a scheduled run can delegate to specialists exactly as a normal chat can —
 * "make me a news video and a portrait" may well want the video and image
 * specialists. It is still sessionless (`noSession`), so it never writes a
 * session JSONL and thus never appears in the sidebar; the run's trace lives in
 * its own run record instead (scheduled-runner.ts).
 *
 * Full base config — same extensions and env as the main chat — because a
 * scheduled run must be able to do anything the user could do by hand.
 */
/**
 * What a scheduled run may never call.
 *
 * Every tool that puts something in front of another person — an iMessage, a
 * Gmail send, under their current and old names (harness OUTWARD_TOOLS).
 * Creating a calendar event or a reminder is deliberately NOT here — "remind
 * me to…" is a thing people want a scheduled task to do, and it only ever
 * writes to the user's own devices. (A Google event WITH attendees mails
 * invitations, so it asks first — and in a run with nobody to ask, it is not
 * sent: tool-bus confirmOutward answers 'nobody'.)
 */
const SCHEDULED_FORBIDDEN_TOOLS = [...OUTWARD_TOOLS];

export function createScheduledRunBridge(
  opts: { cwd?: string },
  onEvent: (event: PiBridgeEvent) => void,
): PiBridge {
  return createScopedPiBridge(
    {
      cwd: opts.cwd,
      /*
       * NOTHING GOES OUT FROM AN UNATTENDED RUN.
       *
       * A scheduled task runs at 07:30 with nobody watching. Reading the user's
       * mail and calendar to write them a brief is the whole point; sending a
       * message on their behalf while they are asleep is not, and a prompt
       * saying "do not send" is a request, not a fence. The harness blocks these
       * at `tool_call`, the one place every dispatch path passes through — an
       * advertised call, `use`, or a bash-CLI command.
       */
      env: { [FORBID_TOOLS_ENV]: SCHEDULED_FORBIDDEN_TOOLS.join(',') },
    },
    onEvent,
  );
}

const childAgents: ChildAgents<WebContents> = createChildAgents<WebContents>({
  createChildBridge,
  sendChildEvent: (sender, msg) => events.send(sender, 'pi:child-event', msg),
  log,
});

/** Senders whose child-agent reap-on-destroy hook is already installed. */
const childReapHooked = new Set<number>();

/** Register the pi:child-* handlers (guarded like the main pi channels). A child
 * pi is exec-capable, so only trusted main frames may spawn/drive one; children
 * are reaped when their owning window is destroyed and in the quit hold. */
function registerChildAgentIpc(): void {
  const guard = (event: IpcMainInvokeEvent, channel: string): void => {
    if (!isTrustedIpcEvent(event)) {
      log.warn('rejected child-agent invoke from untrusted sender', {
        channel,
        wcId: event.sender.id,
      });
      throw new Error(`[pi] rejected "${channel}": untrusted sender`);
    }
  };
  ipcMain.handle('pi:child-spawn', (event, req: PiInvokeMap['pi:child-spawn']['request']) => {
    guard(event, 'pi:child-spawn');
    const sender = event.sender;
    if (!childReapHooked.has(sender.id)) {
      childReapHooked.add(sender.id);
      sender.once('destroyed', () => {
        childAgents.disposeForSender(sender.id);
        childReapHooked.delete(sender.id);
      });
    }
    return childAgents.spawn(sender, req);
  });
  ipcMain.handle('pi:child-dispose', (event, req: PiInvokeMap['pi:child-dispose']['request']) => {
    guard(event, 'pi:child-dispose');
    return childAgents.disposeChild(req.childId);
  });
  ipcMain.handle('pi:child-stop', (event, req: PiInvokeMap['pi:child-stop']['request']) => {
    guard(event, 'pi:child-stop');
    return childAgents.stopChild(req.childId);
  });
  ipcMain.handle('pi:child-list', (event) => {
    guard(event, 'pi:child-list');
    return { children: childAgents.list(event.sender.id) };
  });
}

/** Sender-aware variant of the shared register helper: pi channels route to a
 * per-window bridge, so handlers need event.sender. Exhaustive by type, and
 * gated on the trusted-sender registry — pi is an exec-capable agent, so only
 * main frames of app-created windows may reach a bridge. */
function registerAll(handlers: PiSessionHandlers<WebContents>): void {
  for (const [channel, handler] of Object.entries(handlers) as Array<
    [string, (sender: WebContents, request: unknown) => unknown]
  >) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, request: unknown) => {
      if (!isTrustedIpcEvent(event)) {
        log.warn('rejected invoke from untrusted sender', { channel, wcId: event.sender.id });
        throw new Error(`[pi] rejected "${channel}": untrusted sender`);
      }
      return handler(event.sender, request);
    });
  }
}

/**
 * @param opts.extraTeardown Non-pi child processes to reap in the SAME held quit
 *   window as the pi bridges — the inference utilityProcess+llama-server, the
 *   pi-mac helper, and terminal PTYs. Composed in main.ts (the wiring root) and
 *   awaited (bounded by the quit grace) before `app.exit()`.
 */
export function registerPiIpc(
  opts: {
    extraTeardown?: () => Promise<void>;
    /** Before any pi is disposed on quit: the window pauses its running reply (D22). */
    beforeQuitDispose?: () => Promise<void>;
    /** The app window subagents run under (spawn_subagent → app bridge). When
     * given, the subagent socket bridge stands up + publishes its env before the
     * first pi spawn, so the child's harness routes spawn_subagent to the app. */
    getWindow?: () => WebContents | null;
  } = {},
): void {
  registerAll(sessions.handlers);
  registerChildAgentIpc();
  registerResumeIpc();
  registerPrefillIpc();
  if (opts.getWindow !== undefined) registerSubagentBridge(opts.getWindow, childAgents);
  /*
   * `present` — the top-level model's last act. Its bridge shows the artefact in
   * the canvas AND renders a preview back to the model, so nothing can be handed
   * over unlooked-at. HTML is captured with the same offscreen window HyperFrames
   * uses; env must be live before the first pi spawn, like its siblings.
   */
  /* Find (or build) the interpreter the office pipeline runs on. Async and
     never awaited: the first pi spawn may see only the `python3` default, which
     is what the harness falls back to anyway. */
  void primeOfficeGen();
  /* The design kit a chat's diagrams (and, once the Design panel ships, its
     charts) wear — from the Design setting, while that setting is on; off, the
     harness falls back to the project's brand.md or the house default. Read at
     every spawn (settings/features/design-settings.ts). */
  registerPiEnvContributor(() => ({ BOBBLE_DESIGN_KIT: designKitEnv(readSettings().design) }));
  /* A diagram call's card, drawn as its Mermaid arrives — the same renderer
     as the tool's own drawing, frame by frame (gen/diagram-live.ts). */
  registerDiagramLiveIpc();
  if (opts.getWindow !== undefined) {
    registerPresentBridge({
      getWindow: opts.getWindow,
      // The `diagram` tool's drawing: bundled Mermaid in a hidden window (VQ-10).
      renderDiagram,
      /* An SVG as a picture, framed on a neutral ground at a size a vision
         model reads well. Inlined as a data: URI because the still window is a
         data: page, which cannot load a file:// image. */
      renderSvg: async (filePath) => {
        const side = 768;
        const inner = Math.round(side * 0.86);
        const win = await openStillWindow(side, side);
        try {
          const svg = readFileSync(filePath);
          const src = `data:image/svg+xml;base64,${svg.toString('base64')}`;
          await win.load(
            `<!doctype html><html><body style="margin:0;width:${side}px;height:${side}px;display:grid;place-items:center;background:#f2f2f4"><img src="${src}" style="width:${inner}px;height:${inner}px;object-fit:contain"></body></html>`,
            side,
            side,
          );
          return (await win.capture()).toString('base64');
        } catch {
          return null;
        } finally {
          await win.dispose().catch(() => {});
        }
      },
      /* A folder of pictures as one sheet (present-bridge picturesOf): each
         picture shrunk to a small data: URI — a raster through nativeImage, an
         SVG as it is — so the one page stays well under a data: URL's limit. */
      renderSheet: async (files) => {
        const items = files.map((f) => {
          const name = basename(f);
          if (/\.svg$/i.test(f)) {
            return { name, src: `data:image/svg+xml;base64,${readFileSync(f).toString('base64')}` };
          }
          const img = nativeImage.createFromPath(f);
          const small = img.isEmpty() ? img : img.resize({ width: 380, quality: 'good' });
          return { name, src: small.toDataURL() };
        });
        const { html, width, height, boxes } = pictureSheetHtml(items);
        const win = await openStillWindow(width, height);
        try {
          await win.load(html, width, height);
          const png = await win.capture();
          // Which pictures drew nothing: their boxes on the capture are all white.
          const pic = nativeImage.createFromBuffer(png);
          const size = pic.getSize();
          const cell = { data: pic.toBitmap(), width: size.width, height: size.height };
          const blank = files
            .filter((_, i) =>
              regionIsBlank(cell, boxes[i] as (typeof boxes)[number], size.width / width),
            )
            .map((f) => basename(f));
          return { png: png.toString('base64'), blank };
        } catch {
          return null;
        } finally {
          await win.dispose().catch(() => {});
        }
      },
      // The page itself, loaded and photographed — see render-page.ts for why
      // the old data: stub was blank every time.
      renderPage: (filePath) => renderPageFile(filePath),
    });
  }
  // The chat's image tools (`generate_image` / `edit_image`) reach the gen3d
  // engine through their own socket bridge, for the same reason and with the
  // same timing constraint as the subagent one: its env must be published
  // BEFORE the first pi spawn, or the harness sees no bridge and (by design)
  // never registers the tools.
  registerGen3dBridge(runImageJob, { generate: run3dJob, stage: runStage3dJob }, async (file) => {
    // A small look for the model (gen3d-bridge withPreview): ~384 px JPEG.
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return null;
    const small = img.getSize().width > 384 ? img.resize({ width: 384, quality: 'good' }) : img;
    return { data: small.toJPEG(80).toString('base64'), mimeType: 'image/jpeg' };
  });

  installPiQuitHold(app, {
    // Reap child-agent pi instances in the same held quit window as the main
    // bridges, so no orphaned subagent/role pi processes leak on quit.
    bridges: () => [...sessions.bridges(), ...childAgents.bridges()],
    disposeAll: () => {
      sessions.disposeAll();
      childAgents.disposeAll();
    },
    graceMs: KILL_GRACE_MS,
    extraTeardown: opts.extraTeardown,
    ...(opts.beforeQuitDispose !== undefined ? { beforeDispose: opts.beforeQuitDispose } : {}),
  });
}
