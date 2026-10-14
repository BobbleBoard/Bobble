/**
 * CHANGES — what this chat did to files on disk: lines added and removed, and
 * how many files, with the folder one click away. There is no git workflow
 * here (no commit, no pull request), so the action is the one that is real:
 * show the folder in Finder. Hidden while the chat has changed nothing.
 */
import { Button } from '@pi-desktop/ui';
import { useMemo } from 'react';
import { usePiStore } from '../../state/pi-slice';
import { OverviewCard } from './OverviewCard';
import { chatChanges, formatCount } from './overview-logic';
import { useTranscriptKey } from './use-transcript-key';

export function ChangesCard({ cwd, folder }: { cwd: string | undefined; folder: string | null }) {
  const key = useTranscriptKey();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` changes exactly when a tool result lands or the chat changes (use-transcript-key.ts)
  const changes = useMemo(() => chatChanges(usePiStore.getState().messages, cwd), [key, cwd]);
  if (changes.files === 0) return null;

  return (
    <OverviewCard title="Changes" testid="overview-changes">
      <div className="pd-overview-changes">
        <span className="pd-overview-changes-stat" data-testid="overview-changes-stat">
          <span className="pd-overview-added">+{formatCount(changes.added)}</span>
          <span className="pd-overview-deleted">−{formatCount(changes.deleted)}</span>
          <span className="pd-overview-changes-files">
            {changes.files === 1 ? '1 file' : `${changes.files} files`}
          </span>
        </span>
        {folder !== null ? (
          <Button
            size="sm"
            variant="outline"
            className="pd-overview-changes-action"
            onClick={() => void window.piDesktop.invoke('canvas:reveal', { path: folder })}
            data-testid="overview-changes-reveal"
          >
            Show in Finder
          </Button>
        ) : null}
      </div>
    </OverviewCard>
  );
}
