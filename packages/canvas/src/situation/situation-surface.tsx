/**
 * The situation room — the live canvas view of the coordination harness
 * working (docs/harness-architecture.md §11). A CLEAN subagent navigator:
 * a header (phase gem + plain-language phase line + honest task progress +
 * ETA range + peek button over the progress rail) above exactly two
 * collapsible sections —
 *
 *  - "Subagents": one clickable row per subagent (bold name + its live
 *    current action, rendered with the chat's activity-row visual — the
 *    branded spinner + shimmering action while working, a soft check +
 *    muted "done" when finished, muted "queued" while waiting). Clicking a
 *    row routes that worker's live stream to the app's left pane.
 *  - "Plan": the checklist, checked off from real contract state.
 *
 * The room measures its own width and adapts: wide, the plan sits in a side
 * rail; narrow, it restacks into the column; tight, the plan auto-collapses
 * (a user toggle always wins). Collapsed sections keep an honest one-line
 * live summary.
 *
 * All user-facing copy says what is happening TO THE USER'S PROJECT — plain
 * language, never the harness's internal org vocabulary.
 *
 * Pure/props-driven: {@link SituationRoomSurface} renders a folded
 * {@link SituationState}; {@link SituationRoomHost} folds a live
 * `CoordinationEvent` stream (any engine — or the scripted mock) into it.
 */

import type {
  ArtifactRef,
  CoordinationEvent,
  ExerciseSessionView,
  OrgNodeView,
} from '@bobble/coordination';
import { plainError } from '@bobble/shared';
import { ActivityRow, IconCheck, IconChevronDown, ShimmerText, WorkingMark } from '@bobble/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ExercisePanel } from './exercise-panel.tsx';
import { PlanPanel } from './plan-panel.tsx';
import {
  contractProgress,
  formatClock,
  formatDuration,
  formatEta,
  initialSituation,
  type NodeTiming,
  nodeElapsedMs,
  reduceSituation,
  type SituationState,
} from './situation-model.ts';

/** The app's experience level (round-12 userMode): gates raw-path detail. */
export type SituationUserMode = 'user' | 'power';

export interface SituationRoomSurfaceProps {
  state: SituationState;
  /** Accepted for API stability; the simplified room has no raw-path detail to gate. */
  userMode?: SituationUserMode;
  /** Clicking a worker routes its live stream to the app (left chat area). */
  onSelectNode?: (node: OrgNodeView) => void;
  /** Back to the user's own chat — renders the `Main` button above the roster. */
  onSelectMain?: () => void;
  selectedNodeId?: string;
  /**
   * Per-node working timing (from the app's corp store) — each subagent row
   * shows a live `m:ss` timer while working and "finished in Nm Ns" once done.
   * Absent = no timers (the surface stays honest; nothing invented).
   */
  nodeTiming?: Record<string, NodeTiming>;
  className?: string;
}

/** The newest artifact — what "peek" opens. */
export function latestArtifact(state: SituationState): ArtifactRef | undefined {
  const fromResult = state.result?.artifacts;
  if (fromResult && fromResult.length > 0) return fromResult[fromResult.length - 1];
  return state.artifacts.length > 0 ? state.artifacts[state.artifacts.length - 1] : undefined;
}

/** Plain-language phase line: what is happening to the user's project. */
function phaseLabel(state: SituationState): string {
  switch (state.status) {
    case 'starting':
      return state.statusDetail ?? 'Getting started';
    case 'planning':
      return state.statusDetail ?? 'Forming a plan';
    case 'working':
      return state.statusDetail ?? 'Building it';
    case 'reviewing':
      return state.statusDetail ?? 'Checking the work';
    case 'blocked':
      return state.statusDetail ?? 'Waiting on you';
    case 'done':
      return state.result?.summary ?? 'Ready';
    case 'aborted':
      return 'Stopped';
    case 'error':
      return plainError(state.result?.error, 'run');
  }
}

const LIVE_STATUSES = new Set(['starting', 'planning', 'working', 'reviewing']);

/** The room's collapsible sections (each gets its own expand/collapse). */
type SectionId = 'agents' | 'plan';

/** Below this room width the plan restacks from the side rail into the column. */
const STACK_WIDTH = 640;
/** Below this room width the plan auto-collapses (a user toggle always wins). */
const TIGHT_WIDTH = 460;

/**
 * The team the navigator lists, ROOT FIRST.
 *
 * The root used to be filtered out on the reasoning that it is the "you" node —
 * the agent already answering in the chat pane, not one of its own subagents.
 * True, and it made the list start at the manager, so the hierarchy read as
 * though the manager were the top of it and there was no way back to the one you
 * were actually talking to. The user: "there's no way back to the CEO, the top of
 * the situation room shows the manager."
 *
 * So the root is listed, first, where it belongs — and selecting it routes back
 * to its stream, which is the chat. Everyone below it follows in order.
 *
 * The FIRST-ness is enforced in {@link orderSubagents}, not here: this list is
 * re-sorted by state on the way to the rows, so a root put first here would sink
 * the moment it stopped working.
 */
function teamNodes(nodes: readonly OrgNodeView[]): readonly OrgNodeView[] {
  return nodes;
}

/** The root of the hierarchy: the agent answering in the chat pane. */
function isRootNode(n: OrgNodeView): boolean {
  return n.parentId === undefined && (n.role === 'ceo' || n.role === 'solo');
}

/**
 * A `now` that ticks each second while `active` — the per-subagent timers read
 * from it (`now − startedAt`). Idle: no interval (frozen timers don't need it),
 * so nothing leaks. Mirrors apps/desktop HarnessStatus.tsx's `useElapsed`, but
 * kept surface-local since the canvas is a framework-lib.
 */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function SituationRoomSurface({
  state,
  onSelectNode,
  onSelectMain,
  selectedNodeId,
  nodeTiming,
  className,
}: SituationRoomSurfaceProps) {
  const progress = contractProgress(state);
  const live = LIVE_STATUSES.has(state.status);
  const eta = live ? formatEta(state.eta) : '';

  // Adaptive layout: the room watches its OWN width (it lives in a resizable
  // rail) and restacks/auto-collapses sections to stay legible at any size.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w !== undefined) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const stacked = width !== null && width < STACK_WIDTH;
  const tight = width !== null && width < TIGHT_WIDTH;

  // Per-section collapse: `undefined` = automatic (open, unless the room is
  // tight); a user toggle overrides the automatics until toggled back.
  const [secOverride, setSecOverride] = useState<Partial<Record<SectionId, boolean>>>({});
  const secOpen = (id: SectionId): boolean => {
    const auto = id === 'plan' ? !tight : true;
    return secOverride[id] ?? auto;
  };
  const toggleSec = (id: SectionId) => {
    const next = !secOpen(id);
    setSecOverride((prev) => ({ ...prev, [id]: next }));
  };

  // Honest live summaries for collapsed (and quiet) section headers.
  const team = teamNodes(state.chart.nodes);
  // The root answers in the chat, so it is listed but never COUNTED as a subagent.
  const subagents = team.filter((n) => !isRootNode(n));
  /*
   * PARKED IS NOT WORKING. The user: "how come there's '4 at work' with 4 timers
   * ticking up in the situation room". A lead blocked in talk_to is marked
   * `working` by the model — it has an open turn — but it is generating
   * nothing, and a clock beside it claims otherwise. `generating` is the honest
   * subset, and it drives BOTH the count and the timers.
   */
  const busy = subagents.filter(isGenerating).length;
  // A shared 1s clock drives every row's live timer. It ticks for the WHOLE time
  // the run is live (`live`) — not merely when THIS snapshot happens to show a
  // working node — so a subagent's `m:ss` keeps advancing across the gaps between
  // org-chart bursts (D4: the timer was freezing at its first reading whenever a
  // burst momentarily reported no `working` node). Once the run settles, `live`
  // goes false and the interval clears; frozen ("finished in") timers read
  // `finishedAt` and ignore the clock either way.
  const now = useNow(live || busy > 0);
  const agentsSummary = busy > 0 ? `${busy} at work` : undefined;
  const planSummary = progress.total > 0 ? `${progress.done}/${progress.total}` : undefined;

  // Exercise panel lifecycle: slide in while a session RUNS; on a terminal
  // status hold the verdict briefly, then slide away. A session that is
  // already terminal when first seen (history replay) never flashes in.
  const session = state.exercise;
  const [shownSession, setShownSession] = useState<ExerciseSessionView | undefined>(undefined);
  const [leaving, setLeaving] = useState(false);
  const seenRunning = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!session) return undefined;
    if (session.status === 'running') {
      seenRunning.current = session.id;
      setShownSession(session);
      setLeaving(false);
      return undefined;
    }
    if (seenRunning.current !== session.id) return undefined;
    setShownSession(session);
    const hold = setTimeout(() => setLeaving(true), 1600);
    const gone = setTimeout(() => {
      setShownSession(undefined);
      setLeaving(false);
    }, 2100);
    return () => {
      clearTimeout(hold);
      clearTimeout(gone);
    };
  }, [session]);

  const planSection = (
    <RoomSection
      id="plan"
      title="Plan"
      summary={planSummary}
      open={secOpen('plan')}
      onToggle={toggleSec}
    >
      <PlanPanel items={state.checklist} />
    </RoomSection>
  );

  const rootClass = ['pd-sitroom', className].filter(Boolean).join(' ');
  return (
    <div
      className={rootClass}
      ref={rootRef}
      data-status={state.status}
      data-stacked={stacked || undefined}
      data-testid="situation-room"
    >
      <header className="pd-sitroom-header">
        <span
          className="pd-sitroom-status pd-sitroom-gem"
          data-status={state.status}
          data-state={live ? 'working' : state.status === 'blocked' ? 'blocked' : 'idle'}
          aria-hidden="true"
        >
          {/* The app's own working mark while the run is live — the same one the
              chat's working row and the chain heads carry, so all three read as
              one thing happening. */}
          {state.status === 'done' ? (
            <IconCheck size={11} />
          ) : live ? (
            <WorkingMark size={12} />
          ) : (
            <span className="pd-sitroom-gem-core" />
          )}
        </span>
        <span className="pd-sitroom-phase">
          {live ? <ShimmerText>{phaseLabel(state)}</ShimmerText> : phaseLabel(state)}
        </span>
        <span className="pd-sitroom-header-spacer" />
        {progress.total > 0 ? (
          <span className="pd-sitroom-contracts">
            <strong>{progress.done}</strong>
            <span> of {progress.total} tasks</span>
          </span>
        ) : null}
        {eta !== '' ? (
          <span className="pd-sitroom-eta" data-confidence={state.eta?.confidence ?? 'low'}>
            {eta}
          </span>
        ) : null}
      </header>

      <div
        className="pd-sitroom-rail"
        role="progressbar"
        aria-valuenow={progress.done}
        aria-valuemin={0}
        aria-valuemax={progress.total > 0 ? progress.total : undefined}
        aria-label="Tasks finished"
      >
        {/* Honest by construction: the fill exists only once tasks do. */}
        <span
          className="pd-sitroom-rail-fill"
          style={
            progress.total > 0 ? { width: `${(progress.done / progress.total) * 100}%` } : undefined
          }
        />
      </div>

      <div className="pd-sitroom-body">
        <div className="pd-sitroom-main pd-scroll">
          {/*
           * A BUTTON BACK TO THE USER'S OWN CHAT, not a caption about it. This
           * was the line "Bobble — your chat, this is its team"; the user: "that
           * text is silly and just isn't what I asked for. just remove that."
           * What the user wanted was a way BACK: "pressing the manager chat in the
           * situation room bring me to the top level chat and there isn't a
           * 'main' button as I want above the 'the team'."
           */}
          {onSelectMain !== undefined ? (
            <button
              type="button"
              className="pd-sitroom-main-btn pd-focusable"
              data-testid="sitroom-main"
              data-selected={selectedNodeId === undefined || undefined}
              onClick={onSelectMain}
            >
              Main
            </button>
          ) : null}
          <RoomSection
            id="agents"
            title="Team"
            summary={agentsSummary}
            live={busy > 0}
            open={secOpen('agents')}
            onToggle={toggleSec}
          >
            <SubagentList
              nodes={team}
              onSelectNode={onSelectNode}
              {...(onSelectMain !== undefined ? { onSelectMain } : {})}
              selectedNodeId={selectedNodeId}
              nodeTiming={nodeTiming}
              now={now}
            />
          </RoomSection>
          {stacked ? planSection : null}
        </div>
        {!stacked ? <aside className="pd-sitroom-side">{planSection}</aside> : null}
        {/* The exercise panel overlays the BODY (not the scroll column), so the
            headline moment stays in view regardless of scroll or collapse. */}
        {shownSession !== undefined ? (
          <ExercisePanel session={shownSession} leaving={leaving} />
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Room sections — self-contained, collapsible, never-overlapping
// ---------------------------------------------------------------------------

interface RoomSectionProps {
  id: SectionId;
  title: string;
  /** One-line live summary shown beside the title (honest, never invented). */
  summary?: string;
  /** Puts the tiny live gem beside the title while work is actually running. */
  live?: boolean;
  open: boolean;
  onToggle: (id: SectionId) => void;
  children: ReactNode;
}

/** One collapsible slice of the room: a premium header row (chevron + title +
 * live summary) over a grid-rows 0fr↔1fr body roll (the app's signature). */
function RoomSection({ id, title, summary, live, open, onToggle, children }: RoomSectionProps) {
  return (
    <section className="pd-sitroom-sec" data-sec={id} data-testid={`sitroom-section-${id}`}>
      <button
        type="button"
        className="pd-sitroom-sec-head pd-focusable"
        aria-expanded={open}
        onClick={() => onToggle(id)}
      >
        {/* The sidebar's section heads: a grey caption, its count at the right,
            the fold chevron after it. The live gem that sat beside the title is
            gone — the rows below say who is working, and a third blue dot in
            one panel was noise. */}
        <span className="pd-sitroom-sec-title" data-live={live || undefined}>
          {title}
        </span>
        {summary !== undefined ? <span className="pd-sitroom-sec-summary">{summary}</span> : null}
        <span className="pd-sitroom-sec-chevron" data-open={open || undefined} aria-hidden="true">
          <IconChevronDown size={12} />
        </span>
      </button>
      <div className="pd-sitroom-sec-body" data-collapsed={!open || undefined}>
        <div className="pd-sitroom-sec-inner">{children}</div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Subagent navigator — one clickable row per subagent (bold name + the live
// current action, in the chat's activity-row visual)
// ---------------------------------------------------------------------------

/** The engine's raw "thinking" action reads as a live "thinking…" to a person. */
function actionText(action: string): string {
  return action === 'thinking' ? 'thinking…' : action;
}

/**
 * `<prefix> <duration>`, or the bare fallback when there is no duration worth
 * printing. `formatDuration` returns an empty string for zero (the user: "no 0s"),
 * so testing the FORMATTED value is what stops a row reading "finished in ".
 */
function durationOr(ms: number | undefined, prefix: string, fallback: string): string {
  const d = ms !== undefined ? formatDuration(ms) : '';
  return d !== '' ? `${prefix} ${d}` : fallback;
}

/** The one-line status a subagent row shows for its node's live state —
 * exactly the chat's wording (CorpInlineTurn's rowStatusLine). A finished node
 * with known timing reads "finished in Nm Ns" (Point 4c) instead of a bare "done". */

/**
 * Is this agent actually producing right now?
 *
 * `state === 'working'` only means it has an open turn. A lead parked in
 * talk_to waiting on its team has an open turn and produces nothing, so it gets
 * no clock and is not counted at work — see agentStatusLine's own wording,
 * "waiting for other subagents to finish", which is the case this excludes.
 */
export function isGenerating(node: OrgNodeView): boolean {
  if (node.state !== 'working') return false;
  const parked =
    (node.role === 'ceo' || node.role === 'manager') && node.currentAction === undefined;
  return !parked;
}

function agentStatusLine(
  node: OrgNodeView,
  elapsedMs?: number,
  waitingOn: readonly string[] = [],
): string {
  switch (node.state) {
    case 'working':
      // A lead's "work" is coordination — say so instead of echoing an action…
      if (node.role === 'ceo' || node.role === 'manager') {
        // …EXCEPT a manager mid-turn IS producing (writing the contracts): show its
        // live action so it reads as a real working role, not a bare name sitting on
        // "waiting" (D2). With no action it is coordinating its builders — say so.
        if (node.role === 'manager' && node.currentAction !== undefined) {
          return actionText(node.currentAction);
        }
        /* WHO, when it is known. "waiting for other subagents to finish" beside a
           "• waiting" badge said one thing twice and named nobody (the user,
           2026-10-25: the panel "has a ways to go"). */
        if (waitingOn.length > 0) {
          return waitingOn.length <= 2
            ? `waiting on ${waitingOn.join(' and ')}`
            : `waiting on ${waitingOn.length} of the team`;
        }
        return 'waiting for other subagents to finish';
      }
      return node.currentAction !== undefined ? actionText(node.currentAction) : 'working…';
    case 'done':
      return durationOr(elapsedMs, 'finished in', 'done');
    case 'blocked':
      return 'blocked';
    case 'retired':
      return durationOr(elapsedMs, 'finished in', 'stopped');
    /* Ran, and can be talked to again. Says how long it worked, because the
     * whole complaint was a row that hid the fact it had worked at all. */
    case 'waiting':
      return durationOr(elapsedMs, 'worked', '');
    default:
      // Not started: the badge beside it says "queued", once.
      return '';
  }
}

/**
 * THE TEAM AS A TREE — each lead with the people it briefed under it, the way
 * the sidebar hangs the subchats (the user, 2026-10-25: "a little 'tree sort of
 * thing' for subchats"). The root first; under each node its own reports,
 * active first (the old flat order's rule, kept per level).
 */
export function treeRows(
  nodes: readonly OrgNodeView[],
): readonly { node: OrgNodeView; depth: number; last: boolean }[] {
  const ids = new Set(nodes.map((n) => n.id));
  const kids = new Map<string | undefined, OrgNodeView[]>();
  for (const n of nodes) {
    const parent = n.parentId !== undefined && ids.has(n.parentId) ? n.parentId : undefined;
    const list = kids.get(parent) ?? [];
    list.push(n);
    kids.set(parent, list);
  }
  const out: { node: OrgNodeView; depth: number; last: boolean }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | undefined, depth: number): void => {
    const level = orderSubagents(kids.get(parent) ?? []);
    level.forEach((node, i) => {
      if (seen.has(node.id)) return;
      seen.add(node.id);
      out.push({ node, depth, last: i === level.length - 1 });
      walk(node.id, depth + 1);
    });
  };
  walk(undefined, 0);
  return out;
}

/** Active rows on top (the chat's order): working → blocked → waiting → queued → done → stopped. */
const STATE_RANK: Record<OrgNodeView['state'], number> = {
  working: 0,
  blocked: 1,
  waiting: 2,
  idle: 3,
  done: 4,
  retired: 5,
};

/** Stable ordering: the root always first, then rank by state, keeping the
 * chart's order within a rank.
 *
 * The root is pinned rather than ranked because it is not one of the workers
 * competing for attention — it is the top of the hierarchy and the way back to
 * the conversation the user is actually in, so it has to sit in the same place
 * whatever it happens to be doing. Sorted by state it sinks under the builders
 * the moment it hands off, which is exactly when somebody wants it. */
function orderSubagents(nodes: readonly OrgNodeView[]): readonly OrgNodeView[] {
  const rank = (n: OrgNodeView): number => (isRootNode(n) ? -1 : STATE_RANK[n.state]);
  return nodes
    .map((node, index) => ({ node, index }))
    .sort((a, b) => rank(a.node) - rank(b.node) || a.index - b.index)
    .map((entry) => entry.node);
}

/** The row's icon-slot glyph: the app's working mark while producing, a check
 * when done, a quiet hollow ring while parked / queued / blocked / stopped. */
function agentGlyph(state: OrgNodeView['state'], generating: boolean): ReactNode {
  // The mark only on a row that is PRODUCING; a lead parked on its team holds
  // the quiet ring, as its clock does not tick (see isGenerating).
  if (generating) return <WorkingMark size={12} />;
  if (state === 'done') return <IconCheck size={13} />;
  return <span className="pd-sitroom-agent-dot" />;
}

interface SubagentListProps {
  nodes: readonly OrgNodeView[];
  onSelectNode?: (node: OrgNodeView) => void;
  selectedNodeId?: string;
  /** Per-node working timing — drives each row's live/frozen timer. */
  nodeTiming?: Record<string, NodeTiming>;
  /** The shared 1s clock the live timers read from. */
  now: number;
}

/**
 * The subagent navigator: one {@link ActivityRow} per subagent — the SAME
 * component (icon slot + shimmering label) the chat thread renders activity
 * with — prefixed by the subagent's bold name. The whole row is the button:
 * clicking routes that worker's live stream to the app's left pane (the
 * row does not expand in place, so the expander chevron is suppressed in CSS).
 */

/**
 * WHY A ROW IS STILL — the word and the colour that go beside a stopped agent.
 *
 * The user: "they are stopped for a reason, so the reason could be red error, green
 * completed and waiting, and yellow paused." Working returns null: that state
 * already has a shimmer and a running clock, and a badge on top of them would
 * be noise on the only row that needs no explanation.
 */
export function agentStopped(
  state: OrgNodeView['state'],
): { readonly word: string; readonly tone: 'done' | 'error' | 'paused' | 'waiting' } | null {
  switch (state) {
    case 'done':
      return { word: 'done', tone: 'done' };
    case 'blocked':
      return { word: 'error', tone: 'error' };
    case 'retired':
      return { word: 'paused', tone: 'paused' };
    case 'waiting':
      return { word: 'waiting', tone: 'waiting' };
    case 'idle':
      return { word: 'queued', tone: 'waiting' };
    default:
      return null;
  }
}

function SubagentList({ nodes, onSelectNode, selectedNodeId, nodeTiming, now }: SubagentListProps) {
  const rows = treeRows(nodes);
  if (rows.length === 0) {
    return <div className="pd-sitroom-feed-empty">Waiting for the work to start…</div>;
  }
  return (
    <div className="pd-sitroom-agents" data-testid="subagent-list">
      {rows.map(({ node, depth, last }) => {
        const generating = isGenerating(node);
        const elapsed = nodeElapsedMs(nodeTiming?.[node.id], now);
        const waitingOn = nodes
          .filter((n) => n.parentId === node.id && isGenerating(n))
          .map((n) => n.name);
        const line = agentStatusLine(node, elapsed, waitingOn);
        return (
          <ActivityRow
            key={node.id}
            className="pd-sitroom-agent"
            data-testid="subagent-row"
            data-node-id={node.id}
            data-state={node.state}
            data-depth={Math.min(depth, 3)}
            data-last={last || undefined}
            data-generating={generating || undefined}
            data-selected={selectedNodeId === node.id || undefined}
            aria-expanded={undefined}
            title={onSelectNode !== undefined ? `Watch ${node.name} live` : undefined}
            icon={agentGlyph(node.state, generating)}
            label={
              <>
                <strong className="pd-sitroom-agent-name">{node.name}</strong>
                {line === '' ? null : generating ? (
                  <ShimmerText className="pd-sitroom-agent-action">{line}</ShimmerText>
                ) : (
                  <span className="pd-sitroom-agent-action">{line}</span>
                )}
                {/* The per-subagent timer: a live `m:ss` while working, frozen at
                    its final duration once done. Present only when the node has
                    actually started (honest — nothing invented for a queued row). */}
                {generating && elapsed !== undefined ? (
                  <span className="pd-sitroom-agent-timer" data-testid="subagent-timer">
                    {formatClock(elapsed)}
                  </span>
                ) : null}
                {/*
                 * WHY THIS ONE IS STOPPED. The user: "for each subagent, they are
                 * stopped for a reason, so the reason could be red error, green
                 * completed and waiting, and yellow paused… simple circles faint
                 * tint or glow maybe, very faint, nothing complicated, to the
                 * right of them and a 'waiting, done, error' whatever's
                 * applicable."
                 *
                 * A row that is not working looks identical to every other row
                 * that is not working, so "nothing is happening" has no answer on
                 * screen. Nothing is shown while it IS working — that already has
                 * the shimmer and the clock, and a badge there would be noise.
                 */}
                {/* A parked lead's line already says it is waiting and on whom,
                    so it carries no second "waiting" beside it. */}
                {agentStopped(node.state) !== null ? (
                  <span
                    className="pd-sitroom-agent-why"
                    data-why={agentStopped(node.state)?.tone}
                    data-testid="subagent-why"
                  >
                    <span className="pd-sitroom-agent-why-dot" aria-hidden />
                    {agentStopped(node.state)?.word}
                  </span>
                ) : null}
              </>
            }
            onClick={() => onSelectNode?.(node)}
          />
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Host — folds a live event stream into the renderable state
// ---------------------------------------------------------------------------

export interface SituationRoomHostProps {
  /**
   * The task's ordered event stream — `TaskHandle.events` from any
   * CoordinationEngine, or the scripted mock (`startMockCorpRun().events`).
   */
  events?: AsyncIterable<CoordinationEvent>;
  taskId?: string;
  userMode?: SituationUserMode;
  onSelectNode?: (node: OrgNodeView) => void;
  /** Back to the user's own chat — renders the `Main` button above the roster. */
  onSelectMain?: () => void;
  selectedNodeId?: string;
  /** Per-node working timing (from the app's corp store) — drives the row timers. */
  nodeTiming?: Record<string, NodeTiming>;
}

/**
 * Subscribes to the event stream and renders the surface live. One pass over
 * the iterable; unmounting stops consuming (the app owns stopping the engine).
 */
export function SituationRoomHost({
  events,
  taskId,
  userMode,
  onSelectNode,
  selectedNodeId,
  nodeTiming,
}: SituationRoomHostProps) {
  const [state, setState] = useState<SituationState>(() => initialSituation(taskId ?? ''));

  useEffect(() => {
    if (!events) return undefined;
    let cancelled = false;
    setState(initialSituation(taskId ?? ''));
    // Start consuming on a fresh task, not synchronously: the stream is
    // single-consumer, and under StrictMode's dev double-mount a synchronous
    // start would leave a dead first consumer whose pending `next()` steals
    // events from the real one. The cleared timeout guarantees a cancelled
    // effect never touches the iterable at all.
    const timer = setTimeout(() => {
      void (async () => {
        try {
          for await (const event of events) {
            if (cancelled) return;
            setState((s) => reduceSituation(s, event));
          }
        } catch {
          // A broken stream leaves the last good state on screen.
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [events, taskId]);

  if (!events) {
    return (
      <div className="pd-sitroom pd-sitroom--missing" data-testid="situation-room">
        <div className="pd-sitroom-chart-empty">No live run to watch.</div>
      </div>
    );
  }
  return (
    <SituationRoomSurface
      state={state}
      userMode={userMode}
      onSelectNode={onSelectNode}
      selectedNodeId={selectedNodeId}
      nodeTiming={nodeTiming}
    />
  );
}
