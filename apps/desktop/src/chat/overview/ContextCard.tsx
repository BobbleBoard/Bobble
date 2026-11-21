/**
 * CONTEXT — how full the model's window is, and what fills it.
 *
 * The headline is the composer ring's own reading (use-context-gauge.ts), so
 * the two never disagree. Under it, one bar split by what the last request
 * carried — the conversation in the accent, Bobble's instructions and the
 * tool schemas in the design language's hues — with the reply's reserve
 * hatched at the far end: the bar reaching the hatch is where the provider
 * starts trimming older steps. The chevron opens the legend (each part in
 * tokens and as a share of the window), each tool's schema, and Compact.
 * Measuring and calibration live in context-breakdown.ts.
 */
import { replyReserveTokens } from '@bobble/provider-llamacpp/context-trim';
import { Button, IconChevronRight, Tooltip } from '@bobble/ui';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { useGroundTruth } from '../../state/advanced-store';
import { useCorpStore } from '../../state/corp-store';
import { compactSession } from '../../state/pi-connect';
import { usePiStore } from '../../state/pi-slice';
import { useContextGauge } from '../use-context-gauge';
import {
  type ContextBreakdown,
  type ContextPartId,
  type ContextRow,
  captureIsForChat,
  contextBreakdown,
  formatShare,
  formatTokens,
  type LegendRow,
  lastUserText,
  legendRows,
  measureRequest,
  promptTokensForCapture,
  type TrimState,
  windowRoom,
} from './context-breakdown';
import { OverviewCard } from './OverviewCard';
import { contextTone, formatCount } from './overview-logic';
import { WindowSlider } from './WindowSlider';

const PARTS: Record<ContextPartId, { label: string; about: string }> = {
  messages: {
    label: 'Messages',
    about: 'This conversation: what you wrote, the replies, and what the tools sent back',
  },
  user: { label: 'Your messages', about: 'What you wrote, with any files you attached' },
  replies: { label: 'Replies', about: 'The model’s answers, its thinking and its tool calls' },
  toolResults: {
    label: 'Tool results',
    about: 'What the tools sent back: file contents, command output, pictures',
  },
  system: { label: 'System prompt', about: 'Bobble’s own instructions to the model' },
  tools: { label: 'Tools', about: 'What the model can call, sent with every request' },
  skills: { label: 'Skills', about: 'Skill playbooks loaded into this chat' },
  notes: { label: 'Project notes', about: 'Instruction files from the folder, such as AGENTS.md' },
  reserve: { label: 'Reserved for the reply', about: 'Kept free so the answer is never cut off' },
  free: { label: 'Free space', about: 'Room left before older steps are trimmed' },
};

const OPEN_KEY = 'pd-overview-context-open-v1';

/** Whether the legend is open is a habit, kept across chats and launches. */
function useRememberedOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = (): void =>
    setOpen((was) => {
      try {
        localStorage.setItem(OPEN_KEY, was ? '0' : '1');
      } catch {
        // Blocked storage costs the remembered choice, nothing more.
      }
      return !was;
    });
  return [open, toggle];
}

/**
 * What fills the window, part by part — measured from the last request. The
 * Overview card and the composer's context popover read the same split, so the
 * two bars never disagree.
 */
export function useContextBreakdown() {
  const { gauge, contextWindow } = useContextGauge();
  const gt = useGroundTruth();
  const userText = usePiStore((s) => lastUserText(s.messages));
  const promptTokens = usePiStore((s) => promptTokensForCapture(s.messages));
  // A corp run fills the gauge with ITS usage; the capture is this chat's.
  const corpGauge = useCorpStore((s) => s.taskId !== null && s.contextPercent !== null);

  const chars = useMemo(
    () => (gt !== null && !corpGauge && captureIsForChat(gt, userText) ? measureRequest(gt) : null),
    [gt, userText, corpGauge],
  );
  const used = gauge?.usedTokens ?? 0;
  const reserve = contextWindow > 0 ? replyReserveTokens(contextWindow) : 0;
  const breakdown = useMemo(
    () =>
      chars !== null && contextWindow > 0 && used > 0
        ? contextBreakdown({
            chars,
            usedTokens: used,
            window: contextWindow,
            reserveTokens: reserve,
            promptTokens,
          })
        : null,
    [chars, used, contextWindow, reserve, promptTokens],
  );
  return { gauge, contextWindow, gt, used, reserve, breakdown };
}

export function ContextCard() {
  const { gauge, contextWindow, gt, used, reserve, breakdown } = useContextBreakdown();
  const [expanded, toggle] = useRememberedOpen();

  if (gauge === null) {
    return (
      <OverviewCard title="Context" testid="overview-context">
        <p className="pd-overview-note">Fills as the conversation grows</p>
        <WindowSlider />
      </OverviewCard>
    );
  }

  const legend = breakdown !== null ? legendRows(breakdown.rows) : null;
  const percent = Math.round(gauge.value * 100);
  const tone = contextTone(gauge.value);
  const counted = contextWindow > 0 && used > 0;
  const room = counted ? windowRoom(contextWindow, used, reserve) : null;
  const approx = breakdown?.calibration === 'estimate' ? '~' : '';

  return (
    <OverviewCard title="Context" expanded={expanded} onToggle={toggle} testid="overview-context">
      <div className="pd-overview-context">
        <div className="pd-ctx-summary">
          <span className="pd-ctx-used" data-tone={tone} data-testid="overview-context-percent">
            {percent}% used
          </span>
          {counted ? (
            <span
              className="pd-ctx-counts"
              title={`${formatCount(used)} of ${formatCount(contextWindow)} tokens`}
              data-testid="overview-context-tokens"
            >
              {formatTokens(used)} / {formatTokens(contextWindow)}
            </span>
          ) : null}
        </div>
        <ContextBar
          rows={legend}
          value={gauge.value}
          tone={tone}
          reserveShare={room !== null ? room.reserve / contextWindow : 0}
        />
        {!expanded && room !== null && room.trim !== 'clear' ? (
          <TrimLine trim={room.trim} untilTrim={room.untilTrim} red={tone === 'danger'} />
        ) : null}
        <WindowSlider />
        {expanded ? (
          <div className="pd-ctx-details" data-testid="overview-context-details">
            {breakdown !== null ? (
              <>
                <Legend breakdown={breakdown} rows={legend ?? []} approx={approx} />
                {breakdown.tools.length > 0 ? (
                  <ToolList tools={breakdown.tools} approx={approx} />
                ) : null}
              </>
            ) : counted ? (
              <p className="pd-overview-note">What fills it shows after the next reply</p>
            ) : null}
            <Footer room={room} gt={gt} red={tone === 'danger'} />
          </div>
        ) : null}
      </div>
    </OverviewCard>
  );
}

/**
 * The window as one bar: the request's parts left to right, then free track,
 * then the reply's reserve hatched at the end. Before there is a breakdown
 * the used part is one fill, amber and red as it fills. Decorative — the
 * headline and the legend say the same in words.
 */
export function ContextBar({
  rows,
  value,
  tone,
  reserveShare,
}: {
  rows: readonly ContextRow[] | null;
  value: number;
  tone: 'ok' | 'warn' | 'danger';
  reserveShare: number;
}) {
  const parts = rows?.filter((r) => r.id !== 'reserve' && r.id !== 'free') ?? null;
  return (
    <div className="pd-ctx-bar" aria-hidden data-testid="overview-context-bar">
      {parts !== null ? (
        parts.map((r) => (
          <span
            key={r.id}
            className="pd-ctx-seg"
            data-part={r.id}
            title={`${PARTS[r.id].label}: ${formatTokens(r.tokens)}`}
            style={{ width: `${r.share * 100}%` }}
          />
        ))
      ) : (
        <span
          className="pd-ctx-seg pd-ctx-seg--fill"
          data-tone={tone}
          style={
            {
              width: `${Math.min(100, value * 100)}%`,
              '--pd-fill': Math.min(100, Math.max(1, value * 100)),
            } as CSSProperties
          }
        />
      )}
      {reserveShare > 0 ? (
        <span
          className="pd-ctx-reserve"
          data-part="reserve"
          style={{ width: `${reserveShare * 100}%` }}
        />
      ) : null}
    </div>
  );
}

function Legend({
  breakdown,
  rows,
  approx,
}: {
  breakdown: ContextBreakdown;
  rows: readonly LegendRow[];
  approx: string;
}) {
  const how =
    breakdown.calibration === 'engine'
      ? 'Measured from the last request, at the engine’s own token count'
      : breakdown.calibration === 'measured'
        ? 'Measured from the last request, scaled to the tokens in use'
        : 'Estimated at four characters a token';
  return (
    <ul className="pd-ctx-legend" aria-label={`What fills the context. ${how}`}>
      {rows.flatMap((r) => [
        <LegendLine key={r.id} row={r} approx={approx} />,
        ...(r.children ?? []).map((c) => <LegendLine key={c.id} row={c} approx={approx} child />),
      ])}
    </ul>
  );
}

function LegendLine({ row, approx, child }: { row: ContextRow; approx: string; child?: boolean }) {
  const part = PARTS[row.id];
  return (
    <Tooltip label={part.about} side="left" delayDuration={300}>
      <li
        className="pd-ctx-row"
        data-part={row.id}
        data-level={child === true ? 'child' : undefined}
        data-tokens={row.tokens}
        data-testid="overview-context-row"
      >
        {child === true ? (
          <span aria-hidden />
        ) : (
          <span className="pd-ctx-swatch" data-part={row.id} aria-hidden />
        )}
        <span className="pd-ctx-label">
          {part.label}
          <span className="pd-visually-hidden">: {part.about}.</span>
        </span>
        <span className="pd-ctx-tokens">
          {approx}
          {formatTokens(row.tokens)}
        </span>
        <span className="pd-ctx-share">{formatShare(row.share)}</span>
      </li>
    </Tooltip>
  );
}

/** Each tool schema's size — which of them is heavy. */
function ToolList({ tools, approx }: { tools: ContextBreakdown['tools']; approx: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pd-ctx-group">
      <button
        type="button"
        className="pd-ctx-group-head pd-focusable"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        data-testid="overview-context-tools-toggle"
      >
        <span className="pd-overview-chevron" data-open={open} aria-hidden>
          <IconChevronRight size={12} />
        </span>
        <span className="pd-ctx-label">Each tool</span>
        <span className="pd-ctx-tokens">{tools.length}</span>
      </button>
      {open ? (
        <ul className="pd-ctx-tools" data-testid="overview-context-tools">
          {tools.map((t) => (
            <li key={t.name} className="pd-ctx-tool">
              <span className="pd-ctx-tool-name">{t.name}</span>
              <span className="pd-ctx-tokens">
                {approx}
                {formatTokens(t.tokens)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function trimWords(trim: TrimState, untilTrim: number): string {
  if (trim === 'trimming') return 'Older steps are being trimmed to fit';
  if (trim === 'soon') return 'Older steps will be trimmed soon';
  return `${formatTokens(untilTrim)} left before trimming`;
}

function TrimLine({ trim, untilTrim, red }: { trim: TrimState; untilTrim: number; red: boolean }) {
  return (
    <p
      className="pd-ctx-status"
      data-tone={trim}
      data-red={red || undefined}
      data-testid="overview-context-trim"
    >
      {trimWords(trim, untilTrim)}
    </p>
  );
}

/**
 * Where trimming stands, and Compact — pi's own compaction, the same call as
 * `/compact` (pi-connect `compactSession`; a person's Compact always runs past
 * the harness's gate). pi cannot count a compacted chat until the model
 * replies again, so after one the card says that instead of a stale number.
 */
function Footer({
  room,
  gt,
  red,
}: {
  room: ReturnType<typeof windowRoom> | null;
  gt: ReturnType<typeof useGroundTruth>;
  /** The headline is red (past nine tenths): the trimming line matches it. */
  red: boolean;
}) {
  const busy = usePiStore((s) => s.agent.isStreaming || s.promptInFlight);
  const compacting = usePiStore((s) => s.agent.isCompacting);
  const hasChat = usePiStore((s) => s.messages.some((m) => m.kind === 'user'));
  const [failed, setFailed] = useState<string | null>(null);
  const [compactedAt, setCompactedAt] = useState<typeof gt | undefined>(undefined);

  // A new request means the next reply is on its way: the note has done its job.
  useEffect(() => {
    if (compactedAt !== undefined && gt !== compactedAt) setCompactedAt(undefined);
  }, [gt, compactedAt]);
  useEffect(() => {
    if (failed === null) return;
    const t = window.setTimeout(() => setFailed(null), 8000);
    return () => window.clearTimeout(t);
  }, [failed]);

  const run = async (): Promise<void> => {
    setFailed(null);
    const res = await compactSession();
    if (res.ok) setCompactedAt(gt);
    else
      setFailed(
        /reply|streaming|busy|running/i.test(res.error ?? '')
          ? 'Not compacted. Wait for the reply to finish, then try again'
          : 'Not compacted. The model could not summarise it just now',
      );
  };

  let words: string | null = null;
  let tone: TrimState | 'note' = 'note';
  if (compacting) words = 'Summarising older steps…';
  else if (failed !== null) words = failed;
  else if (compactedAt !== undefined) words = 'Compacted. The new size shows after the next reply';
  else if (room !== null) {
    words = trimWords(room.trim, room.untilTrim);
    tone = room.trim;
  }

  return (
    <div className="pd-ctx-footer">
      <span
        className="pd-ctx-status"
        data-tone={tone}
        data-red={(red && (tone === 'soon' || tone === 'trimming')) || undefined}
        data-testid="overview-context-trim"
      >
        {words}
      </span>
      <Button
        size="sm"
        variant="outline"
        className="pd-ctx-compact"
        disabled={!hasChat || busy || compacting}
        title={
          busy
            ? 'Wait for the reply to finish'
            : 'Summarise the history so far to free up room, like /compact'
        }
        onClick={() => void run()}
        data-testid="overview-context-compact"
      >
        {compacting ? 'Compacting…' : 'Compact'}
      </Button>
    </div>
  );
}
