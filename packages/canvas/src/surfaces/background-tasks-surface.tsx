/**
 * BACKGROUND TASKS — every command and subagent working while the chat goes on.
 *
 * The user (2026-11-27): "change subagents in the canvas to 'background tasks'
 * showing shell commands and such running in the background as well as
 * others", and "make your own decisions on how to order subagents and shells
 * in the panel and display them compact but with good info and easy stop and
 * view buttons with core info shown".
 *
 * THE ORDER IS BY WHAT NEEDS YOU, NOT BY KIND. A person opens this panel to
 * answer one of three questions — is anything waiting on me, what is still
 * going, how did it end — so those are the sections, in that order:
 *
 *   Needs you   a command waiting at a prompt (newest first)
 *   Running     commands and subagents at work (newest first, so the one you
 *               just sent here is in view)
 *   Queued      subagents waiting for a slot (their queue order)
 *   Finished    done, failed or stopped (latest to end first; six, then "more")
 *
 * Shells and subagents share every section. What KIND a row is shows in its
 * tile (a terminal or the subagent mark); its state shows twice, as a dot on the
 * tile and as the first word of the second line, so colour is never the only
 * signal.
 *
 * A ROW IS TWO LINES. The first: what it is (the command, in code; the
 * subagent's name) and how long it has run. The second: the state, the one fact
 * that matters for it (the port a server listens on, the exit code a failure
 * left), and its last line of output or current step. View and Stop stand at
 * the row's end, always there: View opens a subagent's own chat, or unfolds a
 * command's recent output, where a prompt can be answered and the full log
 * opened.
 *
 * Pure and props-driven, like the other surfaces: the app maps the harness's
 * job and subagent payloads onto {@link BackgroundTask} and handles the actions.
 */
import {
  IconCheck,
  IconClock,
  IconClose,
  IconExternal,
  IconEye,
  IconReturn,
  IconStopSolid,
  IconTerminal,
  IconWarning,
  ShimmerText,
  Spinner,
} from '@bobble/ui';
import { type FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { IconSubagent } from '../tab-icons.tsx';
import type { BackgroundTask, BackgroundTaskAction, SubagentItem } from '../tabs/tab-model.ts';

export type { BackgroundTask, BackgroundTaskAction };

export interface BackgroundTasksSurfaceProps {
  tasks: readonly BackgroundTask[];
  onAction?: (taskId: string, action: BackgroundTaskAction, text?: string) => void;
  className?: string;
}

export type BackgroundSectionId = 'needs-you' | 'running' | 'queued' | 'finished';

export interface BackgroundSection {
  readonly id: BackgroundSectionId;
  readonly title: string;
  readonly tasks: readonly BackgroundTask[];
}

const SECTION_TITLES: Record<BackgroundSectionId, string> = {
  'needs-you': 'Needs you',
  running: 'Running',
  queued: 'Queued',
  finished: 'Finished',
};

const sectionOf = (t: BackgroundTask): BackgroundSectionId =>
  t.state === 'waiting'
    ? 'needs-you'
    : t.state === 'running'
      ? 'running'
      : t.state === 'queued'
        ? 'queued'
        : 'finished';

/** The panel's sections, in order, each sorted — see the module note. Pure. */
export function orderBackgroundTasks(tasks: readonly BackgroundTask[]): BackgroundSection[] {
  const by: Record<BackgroundSectionId, BackgroundTask[]> = {
    'needs-you': [],
    running: [],
    queued: [],
    finished: [],
  };
  for (const t of tasks) by[sectionOf(t)].push(t);
  const newest = (a: BackgroundTask, b: BackgroundTask) => (b.startedAt ?? 0) - (a.startedAt ?? 0);
  by['needs-you'].sort(newest);
  by.running.sort(newest);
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
  waiting: 'Waiting for input',
  done: 'Finished',
  error: 'Failed',
  stopped: 'Stopped',
};

/** The second line's words: state, the one fact, then the live detail. */
export function taskSummary(t: BackgroundTask): { state: string; facts: string[] } {
  const state =
    t.state === 'running' && t.kind === 'command' && t.port !== undefined
      ? `Server on port ${t.port}`
      : STATE_WORD[t.state];
  const facts = [...(t.facts ?? [])];
  return { state, facts };
}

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

function Glyph({ task }: { task: BackgroundTask }) {
  return (
    <span className="pd-bgt-tile" aria-hidden="true">
      {task.kind === 'command' ? <IconTerminal size={14} /> : <IconSubagent size={14} />}
      <span className="pd-bgt-dot" data-state={task.state} />
    </span>
  );
}

function StateIcon({ state }: { state: BackgroundTask['state'] }) {
  if (state === 'running') return <Spinner size={10} />;
  if (state === 'waiting') return <IconWarning size={12} />;
  if (state === 'done') return <IconCheck size={12} />;
  if (state === 'error') return <IconClose size={12} />;
  if (state === 'stopped') return <IconStopSolid size={10} />;
  if (state === 'queued') return <IconClock size={12} />;
  return null;
}

/** The unfolded part of a command: recent output, a reply box, the log. */
function CommandDetail({
  task,
  onAction,
}: {
  task: BackgroundTask;
  onAction?: BackgroundTasksSurfaceProps['onAction'];
}) {
  const outRef = useRef<HTMLPreElement>(null);
  const [reply, setReply] = useState('');
  // Follow the output's end, the way a terminal does, unless the person scrolled up.
  const stick = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run as output arrives.
  useLayoutEffect(() => {
    const el = outRef.current;
    if (el !== null && stick.current) el.scrollTop = el.scrollHeight;
  }, [task.output]);
  const send = (e: FormEvent) => {
    e.preventDefault();
    onAction?.(task.id, 'input', reply);
    setReply('');
  };
  return (
    <div className="pd-bgt-detail-box" data-testid={`bg-task-detail-${task.id}`}>
      <pre
        ref={outRef}
        className="pd-bgt-output"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
        }}
      >
        {task.output !== undefined && task.output !== '' ? task.output : 'No output yet.'}
      </pre>
      {task.canInput === true ? (
        <form className="pd-bgt-reply" onSubmit={send}>
          <input
            className="pd-bgt-reply-input"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder={task.state === 'waiting' ? 'Type an answer' : 'Type into it'}
            aria-label="Type into this command"
            data-testid={`bg-task-reply-${task.id}`}
          />
          <button
            type="submit"
            className="pd-bgt-btn"
            title="Send (Return)"
            aria-label="Send"
            disabled={reply === '' && task.state !== 'waiting'}
          >
            <IconReturn size={14} />
          </button>
        </form>
      ) : null}
      <div className="pd-bgt-facts">
        {task.why !== undefined ? <span>{task.why}</span> : null}
        {task.where !== undefined ? <span title={task.where}>{task.where}</span> : null}
        {task.logPath !== undefined ? (
          <button
            type="button"
            className="pd-bgt-link"
            onClick={() => onAction?.(task.id, 'open-log')}
            data-testid={`bg-task-log-${task.id}`}
          >
            Open full log
            <IconExternal size={11} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function TaskRow({
  task,
  now,
  open,
  onToggle,
  onAction,
}: {
  task: BackgroundTask;
  now: number;
  open: boolean;
  onToggle: () => void;
  onAction?: BackgroundTasksSurfaceProps['onAction'];
}) {
  const live = task.state === 'running' || task.state === 'waiting';
  const ms =
    task.startedAt === undefined
      ? undefined
      : (live ? now : (task.endedAt ?? now)) - task.startedAt;
  const { state, facts } = taskSummary(task);
  const canStop = task.canStop === true && (live || task.state === 'queued');
  const view = () => {
    if (task.kind === 'command') onToggle();
    else onAction?.(task.id, 'view');
  };
  return (
    <li
      className="pd-bgt-item"
      data-state={task.state}
      data-kind={task.kind}
      data-open={open ? 'true' : undefined}
      data-testid={`bg-task-${task.id}`}
    >
      <div className="pd-bgt-row">
        <Glyph task={task} />
        <button
          type="button"
          className="pd-bgt-main"
          onClick={view}
          aria-expanded={task.kind === 'command' ? open : undefined}
        >
          <span className="pd-bgt-line1">
            {task.kind === 'command' ? (
              <code className="pd-bgt-title pd-bgt-title--code" title={task.title}>
                {task.title}
              </code>
            ) : (
              <span className="pd-bgt-title" title={task.title}>
                {task.title}
              </span>
            )}
            {ms !== undefined ? (
              <span className="pd-bgt-time" data-testid={`bg-task-time-${task.id}`}>
                {elapsedWords(ms)}
              </span>
            ) : null}
          </span>
          <span className="pd-bgt-line2">
            <span className="pd-bgt-state">
              <StateIcon state={task.state} />
              {state}
            </span>
            {facts.map((f) => (
              <span key={f} className="pd-bgt-fact">
                {f}
              </span>
            ))}
            {task.detail !== undefined && task.detail !== '' ? (
              <span className="pd-bgt-last" title={task.detail}>
                {task.state === 'running' && task.kind === 'subagent' ? (
                  <ShimmerText>{task.detail}</ShimmerText>
                ) : (
                  task.detail
                )}
              </span>
            ) : null}
          </span>
        </button>
        <span className="pd-bgt-actions">
          <button
            type="button"
            className="pd-bgt-btn"
            title={
              task.kind === 'command' ? (open ? 'Hide output' : 'Show output') : 'Open its chat'
            }
            aria-label={task.kind === 'command' ? (open ? 'Hide output' : 'Show output') : 'View'}
            aria-pressed={task.kind === 'command' ? open : undefined}
            onClick={view}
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
              <IconStopSolid size={16} />
            </button>
          ) : (
            /* The slot stays, so every row's clock and View line up. */
            <span className="pd-bgt-btn pd-bgt-btn--slot" aria-hidden="true" />
          )}
        </span>
      </div>
      {open && task.kind === 'command' ? <CommandDetail task={task} onAction={onAction} /> : null}
    </li>
  );
}

/** How many finished rows show before "Show N more". */
const FINISHED_SHOWN = 6;

export function BackgroundTasksSurface({
  tasks,
  onAction,
  className,
}: BackgroundTasksSurfaceProps) {
  const sections = useMemo(() => orderBackgroundTasks(tasks), [tasks]);
  const anyLive = tasks.some((t) => t.state === 'running' || t.state === 'waiting');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!anyLive) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [anyLive]);
  /* A command waiting for an answer opens by itself (once), so the reply box is
     right there; the person can fold it again. */
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const autoOpened = useRef(new Set<string>());
  useEffect(() => {
    const waiting = tasks.filter(
      (t) => t.kind === 'command' && t.state === 'waiting' && !autoOpened.current.has(t.id),
    );
    if (waiting.length === 0) return;
    for (const t of waiting) autoOpened.current.add(t.id);
    setOpen((prev) => new Set([...prev, ...waiting.map((t) => t.id)]));
  }, [tasks]);
  const [allFinished, setAllFinished] = useState(false);
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rootClass = ['pd-bgt', 'pd-scroll', className].filter(Boolean).join(' ');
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
    count('needs-you') > 0
      ? `${count('needs-you')} need${count('needs-you') === 1 ? 's' : ''} you`
      : '',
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
