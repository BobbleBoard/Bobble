/**
 * BACKGROUND TASKS — every command and subagent working while the chat goes on.
 *
 * The user (2026-11-27): "change subagents in the canvas to 'background tasks'
 * showing shell commands and such running in the background as well as
 * others", then, looking at the first version: "needs you is not needed, the
 * model should be able to give input to running shells anyways … ideally we
 * just show this title with time and then there's a > on the left of it,
 * clicking anywhere in this state expands it, besides a eye icon or stop button
 * on the right that eye opens the thing with the back button and the stop stops
 * it, clicking anywhere else can expand it and show the actual command and live
 * output in the small area still".
 *
 * THREE SECTIONS: Running (newest first, so the one just sent here is in view),
 * Queued (subagents waiting for a slot, in queue order) and Finished (latest to
 * end first; six, then "Show N more"). A command waiting at a prompt is running:
 * the model answers it (`job input`), so it is not a section of its own.
 *
 * A ROW IS ONE LINE: a chevron, the kind tile with its state dot, the title (the
 * step-label model's few words when there are some, else the command or the
 * subagent's name) and its time; View and Stop at the end. Clicking the row
 * anywhere else unfolds it in place: a command shows itself as a highlighted
 * block and its live output as plain text under it (CommandRun, the same as the
 * chat); a subagent shows what it was asked and its current step.
 *
 * VIEW (the eye): a subagent's chat opens HERE, compact, under a Back button —
 * the app renders it (`renderTaskView`), since only the app has the transcript.
 * A command's View opens a terminal tab with it running (the app does that).
 *
 * Pure and props-driven, like the other surfaces: the app maps the harness's job
 * and subagent payloads onto {@link BackgroundTask} and handles the actions.
 */
import {
  CommandRun,
  IconChevronLeft,
  IconChevronRight,
  IconExternal,
  IconEye,
  IconStopSolid,
  IconTerminal,
  ShimmerText,
} from '@bobble/ui';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { IconSubagent } from '../tab-icons.tsx';
import type { BackgroundTask, BackgroundTaskAction, SubagentItem } from '../tabs/tab-model.ts';

export type { BackgroundTask, BackgroundTaskAction };

export interface BackgroundTasksSurfaceProps {
  tasks: readonly BackgroundTask[];
  onAction?: (taskId: string, action: BackgroundTaskAction, text?: string) => void;
  /**
   * A subagent's own chat, compact, for the panel's full view (the eye). The
   * panel draws the Back bar above it. Without it, View is the app's
   * `onAction(id, 'view')`.
   */
  renderTaskView?: (task: BackgroundTask) => ReactNode;
  className?: string;
}

export type BackgroundSectionId = 'running' | 'queued' | 'finished';

export interface BackgroundSection {
  readonly id: BackgroundSectionId;
  readonly title: string;
  readonly tasks: readonly BackgroundTask[];
}

const SECTION_TITLES: Record<BackgroundSectionId, string> = {
  running: 'Running',
  queued: 'Queued',
  finished: 'Finished',
};

const isLive = (t: BackgroundTask) => t.state === 'running' || t.state === 'waiting';

const sectionOf = (t: BackgroundTask): BackgroundSectionId =>
  isLive(t) ? 'running' : t.state === 'queued' ? 'queued' : 'finished';

/** The panel's sections, in order, each sorted — see the module note. Pure. */
export function orderBackgroundTasks(tasks: readonly BackgroundTask[]): BackgroundSection[] {
  const by: Record<BackgroundSectionId, BackgroundTask[]> = {
    running: [],
    queued: [],
    finished: [],
  };
  for (const t of tasks) by[sectionOf(t)].push(t);
  by.running.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
  by.finished.sort((a, b) => (b.endedAt ?? b.startedAt ?? 0) - (a.endedAt ?? a.startedAt ?? 0));
  return (Object.keys(by) as BackgroundSectionId[])
    .filter((id) => by[id].length > 0)
    .map((id) => ({ id, title: SECTION_TITLES[id], tasks: by[id] }));
}

/** "12s", "4m 05s", "1h 02m". */
export function elapsedWords(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

const STATE_WORD: Record<BackgroundTask['state'], string> = {
  queued: 'Queued',
  running: 'Running',
  waiting: 'Running',
  done: 'Finished',
  error: 'Failed',
  stopped: 'Stopped',
};

/** The unfolded part's first words: state, then the facts that matter. */
export function taskSummary(t: BackgroundTask): { state: string; facts: string[] } {
  const state =
    isLive(t) && t.kind === 'command' && t.port !== undefined
      ? `Server on port ${t.port}`
      : STATE_WORD[t.state];
  return { state, facts: [...(t.facts ?? [])] };
}

/** What the row's one line says: the label, else the command or name. */
export const rowTitle = (t: BackgroundTask): string =>
  t.label !== undefined && t.label.trim() !== '' ? t.label : t.title;

/** A legacy subagent list (the gallery, older payloads) as tasks. */
export function subagentsAsTasks(items: readonly SubagentItem[]): BackgroundTask[] {
  return items.map((s) => ({
    id: s.id,
    kind: 'subagent' as const,
    title: s.name,
    state: s.status ?? 'queued',
    ...(s.step !== undefined ? { detail: s.step } : {}),
    canView: true,
  }));
}

function Tile({ task }: { task: BackgroundTask }) {
  return (
    <span className="pd-bgt-tile" aria-hidden="true">
      {task.kind === 'command' ? <IconTerminal size={13} /> : <IconSubagent size={13} />}
      <span className="pd-bgt-dot" data-state={task.state === 'waiting' ? 'running' : task.state} />
    </span>
  );
}

function Facts({
  task,
  onAction,
}: {
  task: BackgroundTask;
  onAction?: BackgroundTasksSurfaceProps['onAction'];
}) {
  const { state, facts } = taskSummary(task);
  return (
    <div className="pd-bgt-facts">
      <span className="pd-bgt-facts-state">{state}</span>
      {facts.map((f) => (
        <span key={f}>{f}</span>
      ))}
      {task.why !== undefined ? <span>{task.why}</span> : null}
      {task.where !== undefined ? (
        <span className="pd-bgt-facts-where" title={task.where}>
          {task.where}
        </span>
      ) : null}
      {task.logPath !== undefined ? (
        <button
          type="button"
          className="pd-bgt-link"
          onClick={() => onAction?.(task.id, 'open-log')}
          data-testid={`bg-task-log-${task.id}`}
        >
          Full log
          <IconExternal size={11} />
        </button>
      ) : null}
    </div>
  );
}

/** The unfolded row: the command and its live output, or a subagent's brief. */
function Detail({
  task,
  onAction,
}: {
  task: BackgroundTask;
  onAction?: BackgroundTasksSurfaceProps['onAction'];
}) {
  return (
    <div className="pd-bgt-detail" data-testid={`bg-task-detail-${task.id}`}>
      {task.kind === 'command' ? (
        <CommandRun
          command={task.command ?? task.title}
          output={task.output}
          live={isLive(task)}
          emptyText="No output."
        />
      ) : (
        <div className="pd-bgt-brief">
          {task.goal !== undefined && task.goal !== '' ? (
            <p className="pd-bgt-goal">{task.goal}</p>
          ) : null}
          {task.detail !== undefined && task.detail !== '' ? (
            <p className="pd-bgt-step">
              {isLive(task) ? <ShimmerText>{task.detail}</ShimmerText> : task.detail}
            </p>
          ) : null}
          {task.output !== undefined && task.output !== '' && !isLive(task) ? (
            <pre className="pd-cmdrun-out pd-scroll">{task.output}</pre>
          ) : null}
        </div>
      )}
      <Facts task={task} onAction={onAction} />
    </div>
  );
}

function TaskRow({
  task,
  now,
  open,
  onToggle,
  onView,
  onAction,
}: {
  task: BackgroundTask;
  now: number;
  open: boolean;
  onToggle: () => void;
  onView: () => void;
  onAction?: BackgroundTasksSurfaceProps['onAction'];
}) {
  const live = isLive(task);
  const ms =
    task.startedAt === undefined
      ? undefined
      : (live ? now : (task.endedAt ?? now)) - task.startedAt;
  const canStop = task.canStop === true && (live || task.state === 'queued');
  const title = rowTitle(task);
  const asCode = task.kind === 'command' && title === task.title;
  return (
    <li
      className="pd-bgt-item"
      data-state={task.state}
      data-kind={task.kind}
      data-open={open ? 'true' : undefined}
      data-testid={`bg-task-${task.id}`}
    >
      <div className="pd-bgt-row">
        <button
          type="button"
          className="pd-bgt-main"
          onClick={onToggle}
          aria-expanded={open}
          data-testid={`bg-task-toggle-${task.id}`}
        >
          <span className="pd-bgt-chev" aria-hidden="true">
            <IconChevronRight size={12} />
          </span>
          <Tile task={task} />
          {asCode ? (
            <code className="pd-bgt-title pd-bgt-title--code" title={task.command ?? task.title}>
              {title}
            </code>
          ) : (
            <span className="pd-bgt-title" title={task.command ?? task.title}>
              {title}
            </span>
          )}
          {ms !== undefined ? (
            <span className="pd-bgt-time" data-testid={`bg-task-time-${task.id}`}>
              {elapsedWords(ms)}
            </span>
          ) : null}
        </button>
        <span className="pd-bgt-actions">
          <button
            type="button"
            className="pd-bgt-btn"
            title={task.kind === 'command' ? 'Open in a terminal tab' : 'Open its chat'}
            aria-label={task.kind === 'command' ? 'Open in a terminal tab' : 'Open its chat'}
            onClick={onView}
            data-testid={`bg-task-view-${task.id}`}
          >
            <IconEye size={15} />
          </button>
          {canStop ? (
            <button
              type="button"
              className="pd-bgt-btn pd-bgt-btn--stop"
              title="Stop"
              aria-label="Stop"
              onClick={() => onAction?.(task.id, 'stop')}
              data-testid={`bg-task-stop-${task.id}`}
            >
              <IconStopSolid size={14} />
            </button>
          ) : (
            /* The slot stays, so every row's clock and View line up. */
            <span className="pd-bgt-btn pd-bgt-btn--slot" aria-hidden="true" />
          )}
        </span>
      </div>
      {open ? <Detail task={task} onAction={onAction} /> : null}
    </li>
  );
}

/** A subagent's chat, in the panel, under a Back bar. */
function TaskView({
  task,
  now,
  body,
  onBack,
  onAction,
}: {
  task: BackgroundTask;
  now: number;
  body: ReactNode;
  onBack: () => void;
  onAction?: BackgroundTasksSurfaceProps['onAction'];
}) {
  const live = isLive(task);
  const ms =
    task.startedAt === undefined
      ? undefined
      : (live ? now : (task.endedAt ?? now)) - task.startedAt;
  const canStop = task.canStop === true && (live || task.state === 'queued');
  return (
    <div className="pd-bgt-view" data-testid={`bg-task-viewing-${task.id}`}>
      <div className="pd-bgt-viewhead">
        <button
          type="button"
          className="pd-bgt-back"
          onClick={onBack}
          aria-label="Back to background tasks"
          title="Back"
          data-testid="bg-task-back"
        >
          <IconChevronLeft size={15} />
        </button>
        <Tile task={task} />
        <span className="pd-bgt-title" title={task.title}>
          {rowTitle(task)}
        </span>
        {ms !== undefined ? <span className="pd-bgt-time">{elapsedWords(ms)}</span> : null}
        {canStop ? (
          <button
            type="button"
            className="pd-bgt-btn pd-bgt-btn--stop"
            title="Stop"
            aria-label="Stop"
            onClick={() => onAction?.(task.id, 'stop')}
            data-testid={`bg-task-view-stop-${task.id}`}
          >
            <IconStopSolid size={14} />
          </button>
        ) : null}
      </div>
      <div className="pd-bgt-viewbody pd-scroll">{body}</div>
    </div>
  );
}

/** How many finished rows show before "Show N more". */
const FINISHED_SHOWN = 6;

export function BackgroundTasksSurface({
  tasks,
  onAction,
  renderTaskView,
  className,
}: BackgroundTasksSurfaceProps) {
  const sections = useMemo(() => orderBackgroundTasks(tasks), [tasks]);
  const anyLive = tasks.some(isLive);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!anyLive) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [anyLive]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [viewing, setViewing] = useState<string | null>(null);
  const [allFinished, setAllFinished] = useState(false);
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const view = (t: BackgroundTask) => {
    if (t.kind === 'subagent' && renderTaskView !== undefined) setViewing(t.id);
    else onAction?.(t.id, 'view');
  };

  const rootClass = ['pd-bgt', 'pd-scroll', className].filter(Boolean).join(' ');
  const viewed = viewing === null ? undefined : tasks.find((t) => t.id === viewing);
  if (viewed !== undefined && renderTaskView !== undefined) {
    return (
      <div className={`${rootClass} pd-bgt--viewing`} data-testid="bg-tasks">
        <TaskView
          task={viewed}
          now={now}
          body={renderTaskView(viewed)}
          onBack={() => setViewing(null)}
          onAction={onAction}
        />
      </div>
    );
  }
  if (tasks.length === 0) {
    return (
      <div className={rootClass} data-testid="bg-tasks">
        <div className="pd-bgt-empty">
          <span className="pd-bgt-empty-icon" aria-hidden="true">
            <IconTerminal size={22} />
          </span>
          <p className="pd-bgt-empty-title">Nothing in the background</p>
          <p className="pd-bgt-empty-sub">
            Long commands, servers and subagents show here while the chat carries on.
          </p>
        </div>
      </div>
    );
  }
  const count = (id: BackgroundSectionId) => sections.find((s) => s.id === id)?.tasks.length ?? 0;
  const finished = count('finished');
  const summary = [
    count('running') > 0 ? `${count('running')} running` : '',
    count('queued') > 0 ? `${count('queued')} queued` : '',
    finished > 0 ? `${finished} finished` : '',
  ].filter(Boolean);
  return (
    <div className={rootClass} data-testid="bg-tasks">
      <div className="pd-bgt-head">
        <span className="pd-bgt-summary" data-testid="bg-tasks-summary">
          {summary.join(' · ')}
        </span>
        {finished > 0 ? (
          <button
            type="button"
            className="pd-bgt-link"
            onClick={() => onAction?.('', 'clear-finished')}
            data-testid="bg-tasks-clear"
          >
            Clear finished
          </button>
        ) : null}
      </div>
      {sections.map((section) => {
        const shown =
          section.id === 'finished' && !allFinished
            ? section.tasks.slice(0, FINISHED_SHOWN)
            : section.tasks;
        const hidden = section.tasks.length - shown.length;
        return (
          <section
            key={section.id}
            className="pd-bgt-section"
            data-section={section.id}
            aria-label={section.title}
            data-testid={`bg-tasks-section-${section.id}`}
          >
            <h3 className="pd-bgt-section-head">
              <span>{section.title}</span>
              <span className="pd-bgt-section-count">{section.tasks.length}</span>
            </h3>
            <ul className="pd-bgt-list">
              {shown.map((t) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  now={now}
                  open={open.has(t.id)}
                  onToggle={() => toggle(t.id)}
                  onView={() => view(t)}
                  onAction={onAction}
                />
              ))}
            </ul>
            {hidden > 0 ? (
              <button type="button" className="pd-bgt-more" onClick={() => setAllFinished(true)}>
                Show {hidden} more
              </button>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
