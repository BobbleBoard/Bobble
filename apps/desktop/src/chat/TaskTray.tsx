/**
 * THE TASK TRAY — the button beside the sidebar toggle, and its card.
 *
 * The user (2026-09-24): "implement a little notifications button in the top left
 * within the left sidebar or always simply to the right of the collapse sidebar
 * button, this only appears when you leave a running task, eg. chat,
 * generation etc. and clicking on it has a quick little card, examples shown,
 * examples are of course plagued by the similar design problems we have been
 * talking about."
 *
 * Their example was a stack of task cards — a big title each, a status PILL, the
 * same status again as text with a duration, a blue "View" link, flat dark
 * panels. What this does instead, point for point:
 *   - status said ONCE: the loader for running, otherwise a 5px dot in the
 *     sidebar's own vocabulary (blue done, orange needs you, red failed),
 *     beside one word. The time follows in the muted ink.
 *   - type sized for a list, not a poster: 13px title, 12px meta.
 *   - an ink ladder: title primary, state secondary, time muted and tabular.
 *   - the whole row is the way there — no separate "View".
 *   - one firm sheet (the shared .pd-menu surface: overlay fill, drawn edge,
 *     contact + cast shadow) rather than cards floating on nothing.
 *   - compact: a two-line row is 40px (our controls ran ~1.5× Claude's).
 *
 * What is listed and when it clears is decided in state/task-tray.ts; this
 * file only draws it.
 *
 * Downloads and loads (the user, 2026-09-24: "put downloads/model load progress
 * into aswell, eg. headers for 'Downloads' 'Loading'") list under their own
 * headers — the operation in words, a thin blue bar with how far, a red X when
 * it can be stopped. What those rows say is state/tray-transfers.ts.
 *
 * Every group sits under a grey head (the user, 2026-10-23: "a grey bar that
 * says Downloads, in slightly bigger text, and then a down arrow> (if there's
 * too much) that collapses/expands"): Needs your input, Alerts, Tasks,
 * Downloads, Loading. A long one folds from its head; which rows go where is
 * state/tray-sections.ts.
 */
import { sayIfRaw } from '@bobble/shared';
import {
  formatDuration,
  Glyph,
  type GlyphName,
  IconChevronDown,
  IconClose,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
} from '@bobble/ui';
import { type JSX, type ReactNode, useEffect, useMemo, useState } from 'react';
import { IconPause, IconPlay } from '../settings/icons';
import { type TrayNotice, useDownloadTray } from '../state/download-tray';
import { useGenModulesStore } from '../state/gen-modules-store';
import { useLlmStore } from '../state/llm-store';
import { useModalityStore } from '../state/modality-store';
import { useStoreModels } from '../state/store-models';
import {
  type TaskPlace,
  type TaskState,
  type TrayTask,
  trayRows,
  trayTone,
  useTaskTray,
} from '../state/task-tray';
import { trayProgress } from '../state/tray-progress';
import { type TraySection, type TraySectionId, traySections } from '../state/tray-sections';
import {
  expectedLoadMs,
  noticeTitle,
  type TransferCancel,
  type TransferRow,
  transferRows,
} from '../state/tray-transfers';

const WORD: Record<TaskState, string> = {
  running: 'Running',
  'needs-input': 'Needs your input',
  done: 'Done',
  failed: 'Failed',
};

/**
 * The word on the row itself. A question waiting sits under the "Needs your
 * input" head, which already says so; the row says only that it is waiting.
 */
const ROW_WORD: Record<TaskState, string> = { ...WORD, 'needs-input': 'Waiting' };

const STUDIO_NAME: Record<'image' | 'video' | 'audio' | '3d', string> = {
  image: 'Image Workspace',
  video: 'Video Workspace',
  audio: 'Audio Workspace',
  '3d': '3D Workspace',
};

/** The same glyph the sidebar puts on the place, so the row and the way there match. */
function glyphFor(place: TaskPlace): GlyphName {
  if (place.kind === 'chat') return 'chat';
  return place.modality === '3d' ? 'studio3d' : place.modality;
}

function placeName(place: TaskPlace): string {
  return place.kind === 'chat' ? 'Chat' : STUDIO_NAME[place.modality];
}

/** "just now" / "4m ago" / "2h ago" — when a finished task finished. */
export function agoText(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  if (secs < 45) return 'just now';
  const mins = Math.max(1, Math.round(secs / 60));
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/**
 * What follows the state word: how long it has been going while it runs; for
 * a failure, WHY (the part you can act on — "not enough memory" says close
 * something and try again, "2m ago" says nothing); when it ended otherwise.
 * Nothing for a question waiting on you — the word is the whole message there.
 */
export function detailText(task: TrayTask, now: number): string {
  if (task.state === 'running') return formatDuration(now - task.startedAt);
  if (task.state === 'needs-input') return '';
  if (task.state === 'failed' && task.error !== undefined && task.error.trim() !== '') {
    return task.error.trim();
  }
  return agoText(now - (task.endedAt ?? now));
}

/**
 * The time the card reads from: taken fresh whenever the card opens, and ticking
 * once a second while it is open with a clock on it — never while it is shut.
 */
function useNow(open: boolean, ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open, ticking]);
  return now;
}

function StateMark({ state }: { state: TaskState }): JSX.Element {
  if (state === 'running') return <Spinner size={10} className="pd-task-row-spinner" />;
  return <span className="pd-task-dot" data-tone={state} aria-hidden="true" />;
}

function TaskRow({
  task,
  now,
  onOpen,
  onDismiss,
}: {
  task: TrayTask;
  now: number;
  onOpen: () => void;
  onDismiss: () => void;
}): JSX.Element {
  const finished = task.state === 'done' || task.state === 'failed';
  const time = detailText(task, now);
  /* A failure's reason is what you act on, so it gets its own line, whole
     (two at most), rather than the end of the state line cut off; the state
     line keeps when it happened. */
  const why =
    task.state === 'failed' && task.error !== undefined && task.error.trim() !== ''
      ? task.error.trim()
      : null;
  const shownTime = why !== null ? agoText(now - (task.endedAt ?? now)) : time;
  return (
    <li className="pd-task-row" data-state={task.state} data-testid="task-row" data-key={task.key}>
      <button
        type="button"
        /* No `pd-focusable` ring: the sheet would clip it. Keyboard focus is the
           row highlight instead (global.css). */
        className="pd-task-row-open"
        onClick={onOpen}
        aria-label={`${placeName(task.place)}: ${task.title}. ${WORD[task.state]}${time !== '' ? `, ${time}` : ''}.`}
        {...(task.error !== undefined ? { title: task.error } : {})}
      >
        <span className="pd-task-row-glyph" aria-hidden="true">
          <Glyph name={glyphFor(task.place)} size={16} />
        </span>
        <span className="pd-task-row-text">
          <span className="pd-task-row-title" data-testid="task-row-title">
            {task.title}
          </span>
          <span className="pd-task-row-meta" data-testid="task-row-meta">
            <StateMark state={task.state} />
            <span className="pd-task-row-word">{ROW_WORD[task.state]}</span>
            {shownTime !== '' ? (
              <>
                <span className="pd-task-row-sep" aria-hidden="true">
                  ·
                </span>
                <span className="pd-task-row-time" data-kind="time">
                  {shownTime}
                </span>
              </>
            ) : null}
          </span>
          {why !== null ? (
            <span className="pd-tray-why" data-testid="task-row-why">
              {why}
            </span>
          ) : null}
        </span>
      </button>
      {finished ? (
        <button
          type="button"
          className="pd-task-row-x pd-focusable"
          aria-label={`Dismiss ${task.title}`}
          data-testid="task-row-dismiss"
          onClick={onDismiss}
        >
          <IconClose size={12} />
        </button>
      ) : null}
    </li>
  );
}

/** "2 tasks — 1 running, 1 done", for the button's label. */
function summary(rows: readonly TrayTask[]): string {
  const counts = new Map<TaskState, number>();
  for (const r of rows) counts.set(r.state, (counts.get(r.state) ?? 0) + 1);
  const parts = (['needs-input', 'running', 'failed', 'done'] as const)
    .filter((s) => (counts.get(s) ?? 0) > 0)
    .map((s) => `${counts.get(s)} ${WORD[s].toLowerCase()}`);
  return `${rows.length === 1 ? '1 task' : `${rows.length} tasks`} you left — ${parts.join(', ')}`;
}

/** The button's label with the downloads and loads counted in. */
function trayLabel(
  rows: readonly TrayTask[],
  transfers: readonly TransferRow[],
  notices: number,
): string {
  const parts: string[] = [];
  if (rows.length > 0) parts.push(summary(rows));
  const downloads = transfers.filter((t) => t.section === 'downloads').length;
  if (downloads > 0) parts.push(downloads === 1 ? '1 download' : `${downloads} downloads`);
  const load = transfers.find((t) => t.section === 'loading');
  if (load !== undefined) parts.push(`Loading ${load.title}`);
  if (notices > 0)
    parts.push(notices === 1 ? '1 download to look at' : `${notices} downloads to look at`);
  return parts.join(' · ');
}

const MODULE_GLYPH: Readonly<Record<string, GlyphName>> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  dictation: 'audio',
  '3d': 'studio3d',
};

/** Every row has its glyph, so every row's words start on one line. */
function transferGlyph(row: TransferRow): GlyphName {
  if (row.section === 'loading') return 'engine';
  if (row.key.startsWith('module:')) return MODULE_GLYPH[row.key.slice(7)] ?? 'extensions';
  return 'models';
}

/**
 * One download or load: what is moving and how far on one line, the bar under
 * it, and its buttons (pause, the red X that stops it) at the row's end.
 */
function TransferItem({ row, onCancel }: { row: TransferRow; onCancel: () => void }): JSX.Element {
  const known = row.fraction !== null;
  const paused = row.pause?.paused === true;
  return (
    <li
      className="pd-transfer"
      data-testid="transfer-row"
      data-key={row.key}
      data-paused={paused ? 'true' : undefined}
    >
      <span className="pd-task-row-glyph" aria-hidden="true">
        <Glyph name={transferGlyph(row)} size={16} />
      </span>
      <span className="pd-transfer-main">
        <span className="pd-transfer-head">
          <span
            className="pd-transfer-title"
            data-testid="transfer-title"
            title={row.fullTitle ?? row.title}
          >
            {row.title}
          </span>
          <span className="pd-transfer-amount" data-testid="transfer-amount">
            {row.amount}
          </span>
        </span>
        <span className="pd-transfer-line">
          <span
            className="pd-transfer-bar"
            role="progressbar"
            aria-label={row.title}
            aria-valuemin={0}
            aria-valuemax={100}
            {...(known ? { 'aria-valuenow': Math.floor((row.fraction ?? 0) * 100) } : {})}
            data-indeterminate={known ? undefined : 'true'}
          >
            <span
              className="pd-transfer-fill"
              {...(known ? { style: { width: `${(row.fraction ?? 0) * 100}%` } } : {})}
            />
          </span>
          {row.note !== undefined ? (
            <span className="pd-transfer-note" data-testid="transfer-note">
              {row.note}
            </span>
          ) : null}
        </span>
      </span>
      {/* Always there, even empty, so every bar ends on the same line. */}
      <span className="pd-transfer-actions">
        {row.pause !== undefined ? (
          <button
            type="button"
            className="pd-transfer-pause pd-focusable"
            aria-label={`${paused ? 'Resume' : 'Pause'} ${row.title}`}
            title={paused ? 'Resume' : 'Pause'}
            data-testid="transfer-pause"
            onClick={() => {
              const llm = useLlmStore.getState();
              void (paused ? llm.resumeDownload() : llm.pauseDownload());
            }}
          >
            {paused ? <IconPlay size={14} /> : <IconPause size={14} />}
          </button>
        ) : null}
        {row.cancel !== undefined ? (
          <button
            type="button"
            className="pd-transfer-x pd-focusable"
            aria-label={`Stop ${row.title}`}
            title="Stop"
            data-testid="transfer-cancel"
            onClick={onCancel}
          >
            <IconClose size={12} />
          </button>
        ) : null}
      </span>
    </li>
  );
}

/**
 * A download that ended: the model's name, then a task row's state line — the
 * dot and the word ("Downloaded", "Not downloaded") and, for a refusal, why.
 */
function NoticeItem({
  notice,
  onDismiss,
}: {
  notice: TrayNotice;
  onDismiss: () => void;
}): JSX.Element {
  const failed = notice.kind === 'failed';
  const why =
    notice.detail === undefined ? '' : failed ? sayIfRaw(notice.detail, 'download') : notice.detail;
  return (
    <li
      className="pd-transfer-notice"
      data-kind={notice.kind}
      data-testid="transfer-notice"
      aria-label={noticeTitle(notice)}
    >
      <span className="pd-task-row-glyph" aria-hidden="true">
        <Glyph name="models" size={16} />
      </span>
      <span className="pd-task-row-text">
        <span className="pd-task-row-title">{notice.name}</span>
        <span className="pd-task-row-meta">
          <span className="pd-task-dot" data-tone={failed ? 'failed' : 'done'} aria-hidden="true" />
          <span className="pd-task-row-word">{failed ? 'Not downloaded' : 'Downloaded'}</span>
        </span>
        {why !== '' ? <span className="pd-tray-why">{why}</span> : null}
      </span>
      <button
        type="button"
        className="pd-task-row-x pd-focusable"
        aria-label={`Dismiss ${notice.name}`}
        onClick={onDismiss}
      >
        <IconClose size={12} />
      </button>
    </li>
  );
}

/**
 * One group: its grey head, then its rows. A head with more rows under it than
 * fit at a glance is a button that folds them away; folded, the rows stay
 * mounted (a download's bar keeps moving) and are only shut out of view.
 */
function TraySectionView({
  section,
  folded,
  onFold,
  children,
}: {
  section: TraySection;
  folded: boolean;
  onFold: () => void;
  children: ReactNode;
}): JSX.Element {
  const bodyId = `pd-tray-body-${section.id}`;
  const head = (
    <>
      <span className="pd-tray-head-title">{section.title}</span>
      {section.foldable ? (
        <>
          <span className="pd-tray-head-count">{section.count}</span>
          <IconChevronDown size={14} className="pd-tray-head-chevron" aria-hidden="true" />
        </>
      ) : null}
    </>
  );
  return (
    <section
      className="pd-tray-section"
      aria-label={section.title}
      data-testid={`tray-${section.id}`}
    >
      {section.foldable ? (
        <button
          type="button"
          className="pd-tray-head"
          data-section={section.id}
          data-testid={`tray-section-head-${section.id}`}
          aria-expanded={!folded}
          aria-controls={bodyId}
          onClick={onFold}
        >
          {head}
        </button>
      ) : (
        <div
          className="pd-tray-head"
          data-section={section.id}
          data-testid={`tray-section-head-${section.id}`}
        >
          {head}
        </div>
      )}
      <div
        id={bodyId}
        className="pd-tray-body"
        data-section-body={section.id}
        data-folded={folded ? 'true' : undefined}
        inert={folded}
      >
        <div className="pd-tray-body-inner">{children}</div>
      </div>
    </section>
  );
}

function cancelTransfer(cancel: TransferCancel): void {
  if (cancel.kind === 'llm-download') void useLlmStore.getState().cancelDownload();
  else if (cancel.kind === 'store-download') void useStoreModels.getState().cancel(cancel.repo);
  else void useLlmStore.getState().stopServer();
}

export function TaskTray({
  onOpenChat,
}: {
  /** Take the person to a chat (whatever route is up at the time). */
  onOpenChat: (sessionFile: string) => void;
}): JSX.Element {
  const live = useTaskTray((s) => s.live);
  const ended = useTaskTray((s) => s.ended);
  const surface = useTaskTray((s) => s.surface);
  const dismiss = useTaskTray((s) => s.dismiss);
  const clearFinished = useTaskTray((s) => s.clearFinished);
  const rows = useMemo(() => trayRows({ live, ended, surface }), [live, ended, surface]);
  const tone = trayTone(rows);
  const [open, setOpen] = useState(false);

  const llmDownload = useLlmStore((s) => s.download);
  const catalog = useLlmStore((s) => s.catalog);
  const status = useLlmStore((s) => s.status);
  const storeProgress = useStoreModels((s) => s.progress);
  const modules = useGenModulesStore((s) => s.modules);
  const notices = useDownloadTray((s) => s.notices);
  const unseen = useDownloadTray((s) => s.unseen);
  const dismissNotice = useDownloadTray((s) => s.dismiss);
  const markSeen = useDownloadTray((s) => s.markSeen);
  const loadingNow = status.phase === 'starting' && status.loading !== undefined;
  const moving =
    llmDownload !== null ||
    Object.keys(storeProgress).length > 0 ||
    modules.some((m) => m.installing) ||
    loadingNow;

  const now = useNow(open, moving || rows.some((r) => r.state === 'running' || r.state === 'done'));
  const transfers = useMemo(
    () =>
      transferRows({
        llmDownload,
        llmName:
          llmDownload === null
            ? ''
            : (catalog.find((c) => c.id === llmDownload.modelId)?.displayName ??
              llmDownload.modelId),
        store: Object.values(storeProgress),
        modules,
        status,
        now,
        expectedLoadMs:
          status.loading === undefined ? undefined : expectedLoadMs(status.loading.modelId),
      }),
    [llmDownload, catalog, storeProgress, modules, status, now],
  );
  const downloads = transfers.filter((t) => t.section === 'downloads');
  const shown = rows.length + transfers.length + notices.length;
  const sections = useMemo(
    () => traySections({ rows, transfers, notices }),
    [rows, transfers, notices],
  );
  // Which heads are folded — kept while the app runs, across opens of the card.
  const [folded, setFolded] = useState<ReadonlySet<TraySectionId>>(() => new Set());
  const fold = (id: TraySectionId): void =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Nothing left to show closes the card rather than leaving an empty sheet up.
  useEffect(() => {
    if (shown === 0) setOpen(false);
  }, [shown]);
  const finishedCount = rows.filter((r) => r.state === 'done' || r.state === 'failed').length;
  /* The dot on the button: a task's tone first; otherwise news about a download
     nobody has looked at yet — blue for finished, red for could-not. */
  const newsTone =
    unseen && notices.length > 0 ? (notices[0]?.kind === 'failed' ? 'failed' : 'done') : null;
  const dot = tone ?? newsTone;
  const progress = trayProgress(transfers, rows);
  const percent = progress.kind === 'fraction' ? Math.round(progress.value * 100) : null;

  const go = (task: TrayTask): void => {
    setOpen(false);
    if (task.place.kind === 'chat') onOpenChat(task.place.sessionFile);
    else useModalityStore.getState().setView(task.place.modality);
  };

  return (
    /*
     * THE SLOT OPENS WITH THE BUTTON. The corner cluster is measured
     * (chrome-corner.ts) and the collapsed top bar's title starts after it. A
     * slot reserved all the time left an unexplained 34px gap between the
     * toggle and the title whenever there was nothing in the tray; a button that
     * simply appeared would shove the title. So the slot's width eases open when
     * a task is left and closed when the last one clears, and the title slides
     * with it (global.css).
     */
    <div
      className="pd-task-tray-slot"
      data-testid="task-tray-slot"
      data-open={shown > 0 ? 'true' : undefined}
    >
      {shown > 0 ? (
        <Popover
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            if (o) markSeen();
          }}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              className="[-webkit-app-region:no-drag] pd-focusable pd-task-tray-button"
              data-testid="task-tray"
              data-tone={dot ?? 'running'}
              data-progress={progress.kind}
              aria-label={`${trayLabel(rows, transfers, notices.length)}${percent !== null ? ` ${percent}%.` : ''}`}
              title={
                percent !== null
                  ? `${downloads.length > 0 ? 'Downloading' : 'Loading'}: ${percent}%`
                  : rows.length > 0
                    ? 'Tasks you left'
                    : 'Downloads and loading'
              }
            >
              {progress.kind !== 'none' ? (
                <svg
                  className="pd-task-tray-ring"
                  data-kind={progress.kind}
                  viewBox="0 0 32 32"
                  aria-hidden="true"
                  data-testid="task-tray-ring"
                >
                  <circle className="pd-task-tray-ring-track" cx="16" cy="16" r="13" />
                  <circle
                    className="pd-task-tray-ring-fill"
                    cx="16"
                    cy="16"
                    r="13"
                    pathLength={100}
                    strokeDasharray={
                      progress.kind === 'fraction'
                        ? `${Math.max(2, progress.value * 100)} 100`
                        : '28 100'
                    }
                  />
                </svg>
              ) : null}
              <Glyph name="notifications" size={16} />
              {dot !== null ? (
                <span className="pd-task-tray-dot" data-tone={dot} aria-hidden="true" />
              ) : null}
            </button>
          </PopoverTrigger>
          <PopoverContent
            className="pd-task-tray"
            side="bottom"
            align="start"
            sideOffset={6}
            data-testid="task-tray-panel"
            aria-label="Tasks you left"
          >
            {sections.map((section) => (
              <TraySectionView
                key={section.id}
                section={section}
                folded={section.foldable && folded.has(section.id)}
                onFold={() => fold(section.id)}
              >
                {section.tasks.length > 0 ? (
                  <ul className="pd-task-tray-list">
                    {section.tasks.map((task) => (
                      <TaskRow
                        key={task.key}
                        task={task}
                        now={now}
                        onOpen={() => go(task)}
                        onDismiss={() => dismiss(task.key)}
                      />
                    ))}
                  </ul>
                ) : null}
                {section.transfers.length + section.notices.length > 0 ? (
                  <ul className="pd-transfer-list">
                    {section.transfers.map((t) => (
                      <TransferItem
                        key={t.key}
                        row={t}
                        onCancel={() => {
                          if (t.cancel !== undefined) cancelTransfer(t.cancel);
                        }}
                      />
                    ))}
                    {section.notices.map((n) => (
                      <NoticeItem key={n.key} notice={n} onDismiss={() => dismissNotice(n.key)} />
                    ))}
                  </ul>
                ) : null}
              </TraySectionView>
            ))}
            {finishedCount > 0 ? (
              <div className="pd-task-tray-foot">
                <button
                  type="button"
                  className="pd-task-tray-clear pd-focusable"
                  data-testid="task-tray-clear"
                  onClick={clearFinished}
                >
                  {finishedCount === rows.length ? 'Clear all' : 'Clear finished'}
                </button>
              </div>
            ) : null}
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  );
}
