/**
 * BACKGROUND — what is working for THIS chat right now: the reply itself, a
 * generation it asked for, its subagents, and messages queued behind the
 * reply. Another chat's work is not listed; the task tray beside the sidebar
 * toggle is where a chat you left is followed.
 */
import { IconClock, Spinner } from '@pi-desktop/ui';
import { useMemo, useState } from 'react';
import { showsInViewedChat } from '../../state/chat-jobs';
import { useChildAgentStore } from '../../state/child-agent-store';
import { liveGenJob, useGenLive } from '../../state/gen-live';
import { usePiStore } from '../../state/pi-slice';
import { OverviewCard, OverviewRow } from './OverviewCard';
import { backgroundRows, backgroundSummary } from './overview-logic';

export function BackgroundCard() {
  // A turn still streaming for a chat the person LEFT is that chat's reply,
  // not this one's (pi-slice `bgRun`).
  const replying = usePiStore(
    (s) => (s.agent.isStreaming || s.promptInFlight) && s.bgRun?.streaming !== true,
  );
  const queued = usePiStore((s) => s.queuedSends);
  const sessionFile = usePiStore((s) => s.session?.sessionFile ?? null);
  const children = useChildAgentStore((s) => s.children);
  const job = useGenLive(liveGenJob);
  const [expanded, setExpanded] = useState(true);

  const rows = useMemo(
    () =>
      backgroundRows({
        replying,
        generation:
          job !== null && job.status === 'generating' && showsInViewedChat(job.jobId) ? job : null,
        subagents:
          sessionFile === null
            ? []
            : Object.values(children).filter((c) => c.parentId === sessionFile),
        queued,
      }),
    [replying, job, children, sessionFile, queued],
  );

  return (
    <OverviewCard
      title="Background"
      meta={backgroundSummary(rows)}
      {...(rows.length > 0 ? { expanded, onToggle: () => setExpanded((v) => !v) } : {})}
      testid="overview-background"
    >
      {rows.length > 0 && expanded ? (
        <div className="pd-overview-rows">
          {rows.map((row) => (
            <OverviewRow
              key={row.id}
              icon={row.state === 'running' ? <Spinner size={12} /> : <IconClock size={16} />}
              text={row.title}
              side={row.status}
              title={row.title}
              testid="overview-background-row"
            />
          ))}
        </div>
      ) : null}
    </OverviewCard>
  );
}
