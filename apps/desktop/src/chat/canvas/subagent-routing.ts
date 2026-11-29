/**
 * Renderer half of the BACKGROUND TASKS canvas tab (it was "Subagents").
 *
 * The user (2026-11-27): "change subagents in the canvas to 'background tasks'
 * showing shell commands and such running in the background as well as others".
 * Two payloads feed it, both over the extension `setStatus` channel:
 *
 *   harness-jobs       commands the harness keeps running as jobs (a command
 *                      that hung, ran out of time, is a server, was asked to run
 *                      in the background, or the person moved there)
 *   harness-subagents  the subagents and their current step
 *
 * They are mapped onto one `BackgroundTask[]` and fed to a single tab under the
 * old key (`pi:subagents`), so a chat that had the tab keeps it. The tab opens
 * on the RISING edge of work (something starts), and never against a close
 * the person made mid-wave. A command waiting at a prompt is running work: the
 * model answers it, so it does not reopen the tab. Once open
 * it updates in place, so a ticking clock never steals focus.
 *
 * Subagent payloads carry no times, so the clock for one is kept here: the
 * moment it was first seen at work, and the moment it stopped.
 */
import type {
  BackgroundGenOutput,
  BackgroundTask,
  BackgroundTaskAction,
  CanvasController,
  SubagentItem,
} from '@bobble/canvas';
import type { ChatMsg } from '@bobble/engine';
import type { HarnessSubagentsStatus } from '@bobble/harness';
import type { HarnessJobsStatus, JobReason, JobStatusItem } from '@bobble/harness/tools/job-names';
import { useEffect, useRef } from 'react';
import {
  type BgGenRun,
  type BgGenRuns,
  runsDuring,
  useBackgroundGen,
} from '../../state/background-gen';
import { openCanvasFor } from '../../state/canvas-store';
import { useChildAgentStore } from '../../state/child-agent-store';
import { useCorpStore } from '../../state/corp-store';
import { usePiStore } from '../../state/pi-slice';
import { mirrorCommandText, shortCommandTitle } from './agent-surfaces';
import { type GenCommand, genCommandOf, genTitle, savedPaths } from './gen-command';

/** Mirror of `HARNESS_SUBAGENTS_STATUS_KEY` (type-only dependency on the harness). */
const SUBAGENTS_STATUS_KEY = 'harness-subagents';
/** Mirror of `HARNESS_JOBS_STATUS_KEY`. */
const JOBS_STATUS_KEY = 'harness-jobs';
/** Stable upsert key so the one tab is reused, never duplicated (the old key). */
export const BACKGROUND_TAB_KEY = 'pi:subagents';
export const BACKGROUND_TAB_TITLE = 'Background tasks';

/** Parse the published JSON, tolerating malformed/empty payloads. */
export function parseSubagentStatus(raw: string | undefined): HarnessSubagentsStatus | null {
  if (raw === undefined || raw.length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as HarnessSubagentsStatus;
    return Array.isArray(parsed.subagents) ? parsed : null;
  } catch {
    return null;
  }
}

/** Parse the job payload, tolerating malformed/empty payloads. */
export function parseJobStatus(raw: string | undefined): HarnessJobsStatus | null {
  if (raw === undefined || raw.length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as HarnessJobsStatus;
    return Array.isArray(parsed.jobs) ? parsed : null;
  } catch {
    return null;
  }
}

/** Map the harness wire items onto the canvas surface's `SubagentItem[]`. */
export function toSubagentItems(status: HarnessSubagentsStatus): SubagentItem[] {
  return status.subagents.map((s) => ({
    id: s.id,
    name: s.name,
    status: s.status,
    ...(s.step !== undefined ? { step: s.step } : {}),
    ...(s.activity !== undefined ? { activity: [...s.activity] } : {}),
    ...(s.output !== undefined ? { output: s.output } : {}),
  }));
}

/** `~/…`, not the whole home path. */
export function tildify(p: string): string {
  const m = p.match(/^\/Users\/[^/]+(\/.*)?$/);
  return m === null ? p : `~${m[1] ?? ''}`;
}

/** Why a command is in the background, as the person reads it. */
const WHY: Record<JobReason, string> = {
  clock: 'Moved here when its time ran out',
  server: 'Moved here: it is a server',
  prompt: 'Moved here: it asked a question',
  idle: 'Moved here: it went quiet',
  person: 'You moved it here',
  asked: 'Started in the background',
  waiting: 'Moved here: it is waiting for memory',
};

/** The last line a command printed. */
function lastLine(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  return (lines[lines.length - 1] ?? '').trim();
}

/** A job id as a task id, and back. */
export const jobTaskId = (id: number): string => `job:${id}`;
export function jobIdOf(taskId: string): number | null {
  const m = /^job:(\d+)$/.exec(taskId);
  return m === null ? null : Number(m[1]);
}

/** One job as a Background tasks row. Pure. */
export function jobToTask(j: JobStatusItem): BackgroundTask {
  const running = j.state === 'running';
  const last = lastLine(j.tail);
  const facts = j.state === 'error' ? [`exit ${j.exitCode ?? 'by a signal'}`] : [];
  return {
    id: jobTaskId(j.id),
    kind: 'command',
    title: j.command,
    command: j.command,
    /* A command at a prompt is running: the model answers it (`job input`), so it
       is not a state of its own (the user, 2026-11-27: "needs you is not needed"). */
    state: running ? 'running' : j.state,
    startedAt: j.startedAt,
    ...(j.endedAt !== undefined ? { endedAt: j.endedAt } : {}),
    ...(last !== '' ? { detail: last } : {}),
    ...(facts.length > 0 ? { facts } : {}),
    ...(running && j.port !== undefined ? { port: j.port } : {}),
    ...(j.reason !== undefined ? { why: WHY[j.reason] } : {}),
    where: tildify(j.cwd),
    output: j.tail,
    ...(j.log !== undefined ? { logPath: `${j.cwd.replace(/\/$/, '')}/${j.log}` } : {}),
    canStop: running,
    canInput: running,
    canView: true,
  };
}

/** A file's name, for a caption. */
const baseName = (p: string): string => p.split('/').pop() ?? p;

const OUTPUT_KIND: Record<string, BackgroundGenOutput['kind']> = {
  glb: 'model',
  gltf: 'model',
  obj: 'model',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  mp4: 'video',
  webm: 'video',
  mov: 'video',
  wav: 'audio',
  mp3: 'audio',
  m4a: 'audio',
  flac: 'audio',
  ogg: 'audio',
};

/**
 * What one run shows: a 3D run its newest model (the textured copy replaces the
 * geometry it was painted on), or, before there is a mesh, the picture it is
 * building from; anything else every file it made. Pure.
 */
export function runOutputs(run: BgGenRun): BackgroundGenOutput[] {
  const live = run.status === 'running';
  if (run.what === '3d') {
    const model = [...run.artifacts].reverse().find((a) => a.kind === 'model');
    const shown = model ?? [...run.artifacts].reverse().find((a) => a.kind === 'image');
    if (shown === undefined) return [];
    const path = shown.kind === 'model' ? (shown.previewPath ?? shown.path) : shown.path;
    return [
      {
        path,
        kind: shown.kind,
        name: baseName(shown.path),
        ...(live ? { live } : {}),
        ...(run.prompt !== undefined ? { prompt: run.prompt } : {}),
      },
    ];
  }
  return run.artifacts.map((a) => ({
    path: a.path,
    kind: a.kind,
    name: baseName(a.path),
    ...(run.prompt !== undefined ? { prompt: run.prompt } : {}),
  }));
}

/**
 * A background job that is one of our generations, as a generation row: what it
 * makes, the engine's stage and percentage for the one in flight, and every file
 * the runs inside it made, oldest first. When the engine's runs are not to hand
 * (a reload), the files the command's own output names stand in. Pure.
 */
export function genJobToTask(
  j: JobStatusItem,
  g: GenCommand,
  runs: readonly BgGenRun[],
): BackgroundTask {
  const base = jobToTask(j);
  const live = runs.filter((r) => r.status === 'running').at(-1);
  let outputs = runs.flatMap(runOutputs);
  if (outputs.length === 0) {
    outputs = savedPaths(j.tail).map((p) => ({
      path: p,
      kind: OUTPUT_KIND[p.split('.').pop()?.toLowerCase() ?? ''] ?? 'image',
      name: baseName(p),
    }));
  }
  const running = base.state === 'running';
  const made = outputs.filter((o) => o.live !== true).length;
  const prompt = g.prompt ?? live?.prompt ?? runs.at(-1)?.prompt;
  return {
    ...base,
    kind: 'generation',
    label: genTitle(g, running, made),
    ...(running && live?.stage !== undefined ? { detail: live.stage } : {}),
    gen: {
      what: g.what,
      ...(prompt !== undefined ? { prompt } : {}),
      ...(running && live?.percent !== undefined ? { percent: live.percent } : {}),
      ...(running && live?.stage !== undefined ? { stage: live.stage } : {}),
      outputs,
    },
    canView: true,
  };
}

/** When each subagent was first seen at work, and when it stopped. */
export type SubagentClock = Map<string, { startedAt?: number; endedAt?: number }>;

/** One subagent as a Background tasks row, keeping its clock in `clock`. */
export function subagentToTask(
  s: HarnessSubagentsStatus['subagents'][number],
  clock: SubagentClock,
  now: number,
  canStop: (id: string) => boolean,
  goalOf: (id: string) => string | undefined = () => undefined,
): BackgroundTask {
  const c = clock.get(s.id) ?? {};
  if (s.status === 'running' && c.startedAt === undefined) c.startedAt = now;
  // An end is only a span when its start was seen; one first seen finished shows no time.
  if ((s.status === 'done' || s.status === 'error') && c.endedAt === undefined) {
    if (c.startedAt !== undefined) c.endedAt = now;
  }
  clock.set(s.id, c);
  const live = s.status === 'running' || s.status === 'queued';
  return {
    id: s.id,
    kind: 'subagent',
    title: s.name,
    state: s.status,
    ...(c.startedAt !== undefined ? { startedAt: c.startedAt } : {}),
    ...(c.endedAt !== undefined ? { endedAt: c.endedAt } : {}),
    ...(s.step !== undefined ? { detail: s.step } : {}),
    ...(goalOf(s.id) !== undefined ? { goal: goalOf(s.id) } : {}),
    canStop: live && canStop(s.id),
    canView: true,
  };
}

/** Every row the tab shows: jobs and subagents, less the ones cleared. Pure. */
export function buildBackgroundTasks(
  jobsRaw: string | undefined,
  subagentsRaw: string | undefined,
  opts: {
    clock: SubagentClock;
    now: number;
    cleared: ReadonlySet<string>;
    canStopSubagent: (id: string) => boolean;
    /** What a subagent was asked (its child's opening message), when the app has it. */
    goalOf?: (id: string) => string | undefined;
    /** The generations agents started (background-gen.ts), to join to their jobs. */
    genRuns?: BgGenRuns;
    /** The chat these jobs belong to (its session file), for that join. */
    owner?: string | null;
  },
): BackgroundTask[] {
  const jobs = parseJobStatus(jobsRaw)?.jobs ?? [];
  const subagents = parseSubagentStatus(subagentsRaw)?.subagents ?? [];
  const asTask = (j: JobStatusItem): BackgroundTask => {
    const g = genCommandOf(j.command);
    if (g === null) return jobToTask(j);
    const runs = runsDuring(
      opts.genRuns ?? {},
      { startedAt: j.startedAt, ...(j.endedAt !== undefined ? { endedAt: j.endedAt } : {}) },
      opts.owner ?? null,
    );
    return genJobToTask(j, g, runs);
  };
  return [
    ...jobs.map(asTask),
    ...subagents.map((s) =>
      subagentToTask(s, opts.clock, opts.now, opts.canStopSubagent, opts.goalOf),
    ),
  ].filter((t) => !opts.cleared.has(t.id));
}

/** The count the tab opens on. */
export interface BackgroundEdge {
  readonly active: number;
}

/**
 * Feed the tab: open it on the RISING edge of work, else refresh it in place
 * (never focusing it). Returns the count to carry as `prev`. Pure of React, so
 * it unit-tests against a real controller.
 */
export function applyBackgroundTasks(
  controller: CanvasController,
  tasks: BackgroundTask[],
  prev: BackgroundEdge,
  onOpen?: () => void,
): BackgroundEdge {
  const active = tasks.filter(
    (t) => t.state === 'running' || t.state === 'queued' || t.state === 'waiting',
  ).length;
  const existing = controller.getState().tabs.find((t) => t.key === BACKGROUND_TAB_KEY);
  if (existing !== undefined) {
    controller.updateTab(existing.id, { backgroundTasks: tasks, title: BACKGROUND_TAB_TITLE });
    return { active };
  }
  if (tasks.length > 0 && active > 0 && prev.active === 0) {
    controller.upsertTab(BACKGROUND_TAB_KEY, {
      kind: 'subagent',
      title: BACKGROUND_TAB_TITLE,
      backgroundTasks: tasks,
    });
    onOpen?.();
  }
  return { active };
}

/** Legacy: a subagent payload alone, as before (kept for its callers' tests). */
export function applySubagentStatus(
  controller: CanvasController,
  raw: string | undefined,
  prevActive: number,
  onOpen?: () => void,
): number {
  const tasks = buildBackgroundTasks(undefined, raw, {
    clock: new Map(),
    now: Date.now(),
    cleared: new Set(),
    canStopSubagent: () => false,
  });
  return applyBackgroundTasks(controller, tasks, { active: prevActive }, onOpen).active;
}

/* The clocks and the cleared rows outlive a remount of the panel. */
const SUBAGENT_CLOCK: SubagentClock = new Map();
const CLEARED = new Set<string>();

/** The text the person typed, as one `/harness` argument. */
export function harnessArg(text: string): string {
  return JSON.stringify(text.replace(/\r?\n/g, ' '));
}

/**
 * What a row's button does. Commands go to the harness as `/harness job …`
 * (an extension command, which pi runs at once even mid-turn); a subagent's
 * Stop goes to the app, which owns its pi.
 */
export function backgroundTaskCommand(
  taskId: string,
  action: BackgroundTaskAction,
  text?: string,
): string | null {
  const id = jobIdOf(taskId);
  if (action === 'clear-finished') return '/harness job forget-finished';
  if (id === null) return null;
  if (action === 'stop') return `/harness job stop ${id}`;
  if (action === 'input') return `/harness job input ${id} ${harnessArg(text ?? '')}`;
  return null;
}

/** A child's brief: the text of its opening (user) message. */
export function childGoal(messages: readonly ChatMsg[] | undefined): string | undefined {
  const first = messages?.find((m) => m.kind === 'user');
  const text = first?.kind === 'user' ? first.text.trim() : '';
  return text === '' ? undefined : text;
}

/*
 * A COMMAND'S EYE OPENS A TERMINAL TAB WITH IT RUNNING. The user (2026-11-27):
 * "terminals should just open a tab showing them running". The tab is the
 * canvas's read-only mirror terminal (the same one a long command in the chat
 * opens), keyed by the job, and kept current from the job's output while it is
 * open.
 */
export const jobTabKey = (taskId: string): string => `bgjob:${taskId}`;

function jobMirror(task: BackgroundTask): string {
  return mirrorCommandText(
    task.command ?? task.title,
    task.output ?? '',
    task.state === 'running' || task.state === 'waiting',
    undefined,
    { failed: task.state === 'error', executing: true },
  );
}

/** Open (or focus) the terminal tab for one command. */
export function openJobTerminal(controller: CanvasController, task: BackgroundTask): void {
  controller.upsertTab(jobTabKey(task.id), {
    kind: 'terminal',
    title: task.label ?? shortCommandTitle(task.command ?? task.title),
    data: { mirror: true, mirrorText: jobMirror(task) },
  });
}

/** Keep every open job tab's text current. */
export function syncJobTerminalTabs(
  controller: CanvasController,
  tasks: readonly BackgroundTask[],
): void {
  for (const tab of controller.getState().tabs) {
    if (tab.key === undefined || !tab.key.startsWith('bgjob:')) continue;
    const task = tasks.find((t) => jobTabKey(t.id) === tab.key);
    if (task === undefined) continue;
    const mirrorText = jobMirror(task);
    if ((tab.data as { mirrorText?: string } | undefined)?.mirrorText === mirrorText) continue;
    controller.updateTab(tab.id, { data: { ...(tab.data ?? {}), mirror: true, mirrorText } });
  }
}

/** Hide the finished rows the panel shows (the harness forgets its own). */
export function clearFinishedRows(tasks: readonly BackgroundTask[]): void {
  for (const t of tasks) {
    if (t.state === 'done' || t.state === 'error' || t.state === 'stopped') CLEARED.add(t.id);
  }
}

export function useSubagentCanvasRouting(controller: CanvasController): void {
  const jobsRaw = usePiStore((s) => s.extensionStatus[JOBS_STATUS_KEY]);
  const subagentsRaw = usePiStore((s) => s.extensionStatus[SUBAGENTS_STATUS_KEY]);
  // A subagent can be stopped when the app owns its pi (the app bridge).
  const children = useChildAgentStore((s) => s.children);
  // During a corp run the corp SITUATION ROOM is the team surface; the corp
  // role-agents also publish harness-subagents status, which would open a stray
  // tab beside it. Suppress this routing while a corp task is active.
  const corpActive = useCorpStore((s) => s.taskId !== null);
  // A chat streaming in the BACKGROUND publishes to the global extensionStatus;
  // don't pop its tasks into the chat being viewed.
  const bgStreaming = usePiStore((s) => s.bgRun?.streaming === true);
  const genRuns = useBackgroundGen((s) => s.runs);
  const owner = usePiStore((s) => s.session?.sessionFile ?? null);
  const prev = useRef<BackgroundEdge>({ active: 0 });

  useEffect(() => {
    if (corpActive || bgStreaming) return;
    const tasks = buildBackgroundTasks(jobsRaw, subagentsRaw, {
      clock: SUBAGENT_CLOCK,
      now: Date.now(),
      cleared: CLEARED,
      canStopSubagent: (id) => children[id] !== undefined,
      goalOf: (id) => childGoal(children[id]?.messages),
      genRuns,
      owner,
    });
    prev.current = applyBackgroundTasks(controller, tasks, prev.current, () =>
      // The rail follows the work only when the person asked it to.
      openCanvasFor('work'),
    );
    syncJobTerminalTabs(controller, tasks);
  }, [jobsRaw, subagentsRaw, children, controller, corpActive, bgStreaming, genRuns, owner]);
}

/** Re-run the routing after a local change (Clear finished). */
export function refreshBackgroundTab(controller: CanvasController): void {
  const st = usePiStore.getState();
  const tasks = buildBackgroundTasks(
    st.extensionStatus[JOBS_STATUS_KEY],
    st.extensionStatus[SUBAGENTS_STATUS_KEY],
    {
      clock: SUBAGENT_CLOCK,
      now: Date.now(),
      cleared: CLEARED,
      canStopSubagent: (id) => useChildAgentStore.getState().children[id] !== undefined,
      goalOf: (id) => childGoal(useChildAgentStore.getState().children[id]?.messages),
      genRuns: useBackgroundGen.getState().runs,
      owner: st.session?.sessionFile ?? null,
    },
  );
  const tab = controller.getState().tabs.find((t) => t.key === BACKGROUND_TAB_KEY);
  if (tab !== undefined) controller.updateTab(tab.id, { backgroundTasks: tasks });
}
