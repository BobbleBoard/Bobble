/**
 * OUTPUTS — the files this chat wrote or edited and the media it generated,
 * newest first, each one click from the canvas. Five show; the rest are one
 * "Show more" away, so a long chat does not push every other card off screen.
 */
import { FileTypeGlyph } from '@pi-desktop/ui';
import { useMemo, useState } from 'react';
import { getCanvasController, useCanvasStore } from '../../state/canvas-store';
import { usePiStore } from '../../state/pi-slice';
import { openFileInCanvas } from '../canvas/file-tabs';
import { OverviewCard, OverviewRow } from './OverviewCard';
import { chatOutputs, type OutputRow } from './overview-logic';
import { useTranscriptKey } from './use-transcript-key';

const FIRST = 5;

function open(row: OutputRow, cwd: string | undefined): void {
  const controller = getCanvasController();
  if (controller === null) return;
  void openFileInCanvas(controller, row.path, cwd);
  useCanvasStore.getState().setCanvasOpen(true);
}

export function OutputsCard({ cwd }: { cwd: string | undefined }) {
  const key = useTranscriptKey();
  const artifacts = usePiStore((s) => s.artifacts);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` changes exactly when a tool result lands or the chat changes; reading messages per streamed token would redo this for nothing
  const rows = useMemo(
    () => chatOutputs(usePiStore.getState().messages, artifacts, cwd),
    [key, artifacts, cwd],
  );
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FIRST);
  const hidden = rows.length - FIRST;

  return (
    <OverviewCard title="Outputs" testid="overview-outputs">
      {rows.length === 0 ? (
        <p className="pd-overview-note">Files this chat makes will show here</p>
      ) : (
        <div className="pd-overview-rows">
          {shown.map((row) => (
            <OverviewRow
              key={row.path}
              icon={<FileTypeGlyph family={row.family} ext={row.ext} size={16} />}
              text={row.name}
              side={row.label}
              title={row.path}
              onClick={() => open(row, cwd)}
              testid="overview-output"
            />
          ))}
          {hidden > 0 ? (
            <button
              type="button"
              className="pd-overview-more pd-focusable"
              onClick={() => setAll((v) => !v)}
              data-testid="overview-outputs-more"
            >
              {all ? 'Show less' : `Show ${hidden} more`}
            </button>
          ) : null}
        </div>
      )}
    </OverviewCard>
  );
}
