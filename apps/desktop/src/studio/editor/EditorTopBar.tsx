/**
 * The editors' half of the app's top bar: the engine at work on the left
 * (after the workspace's name and its Simple | Editor switch), and on the
 * right Send To, Export and the one toggle that opens the panel.
 *
 * Send To and Export are quiet — the one filled teal action on a screen is in
 * the room (the round send, or a strip's Done). Both act on what is on the
 * canvas; with nothing there they are inert, not dim: the app's own disabled
 * rule (global.css `.pd-studio-run-btn:disabled`), so the words stay legible.
 *
 * The shared pieces are `EditorTopBarActions` and `EditorEngineChip`; each
 * workspace wraps them with its own store (the Image ones are below, the Video
 * ones in video/VideoTopBar.tsx).
 */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Glyph,
  IconButton,
  IconCopy,
  IconDownload,
  IconFolderOpen,
  IconPanelRight,
  IconShare,
} from '@bobble/ui';
import { type JSX, useEffect, useState } from 'react';
import { copyFile, exportFile, revealFile } from '../../media/media-actions';
import { sendToChat } from '../../media/send-to-chat';
import { useStudioJobs } from '../../state/studio-jobs';
import type { StudioModality } from '../../state/studio-runs';
import { engineRate, type RateUnit } from './editor-model';
import { useEditorPicture, useImageEditor } from './editor-store';
import './editor.css';

export type SendTarget = 'chat' | 'clipboard' | 'finder';

export function EditorTopBarActions({
  canAct,
  working,
  onSendTo,
  onExport,
  panelOpen,
  onPanel,
  panelLabel,
  exportTitle,
}: {
  /** There is something on the canvas to send or export. */
  canAct: boolean;
  /** Export is busy ("Exporting…"): it says so and waits. */
  working?: string;
  onSendTo: (target: SendTarget) => void;
  onExport: () => void;
  panelOpen: boolean;
  onPanel: (open: boolean) => void;
  /** What the panel holds, for its toggle's name: "history and layers". */
  panelLabel: string;
  /** Export's hover words, when it does more than save the file as it is. */
  exportTitle?: string;
}): JSX.Element {
  const busy = working !== undefined;
  return (
    <div className="ed-topbar-actions">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="pd-btn pd-btn--ghost pd-btn--sm ed-top-btn pd-focusable"
            data-testid="editor-send-to"
            disabled={!canAct || busy}
          >
            <IconShare size={15} />
            Send To
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="bottom" align="end" className="min-w-[220px]">
          <DropdownMenuItem
            icon={<Glyph name="chat" size={16} />}
            description="Attach it to a message"
            data-testid="editor-send-chat"
            onSelect={() => onSendTo('chat')}
          >
            Chat
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<IconCopy size={16} />}
            description="Paste it anywhere"
            data-testid="editor-send-clipboard"
            onSelect={() => onSendTo('clipboard')}
          >
            Clipboard
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<IconFolderOpen size={16} />}
            description="Show the file"
            data-testid="editor-send-finder"
            onSelect={() => onSendTo('finder')}
          >
            Finder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        className="pd-btn pd-btn--ghost pd-btn--sm ed-top-btn pd-focusable"
        data-testid="editor-export"
        data-working={busy ? 'true' : undefined}
        disabled={!canAct || busy}
        title={exportTitle}
        onClick={onExport}
      >
        <IconDownload size={15} />
        {working ?? 'Export'}
      </button>
      <IconButton
        aria-label={panelOpen ? `Hide ${panelLabel}` : `Show ${panelLabel}`}
        aria-pressed={panelOpen}
        title={panelLabel[0]?.toUpperCase() + panelLabel.slice(1)}
        className="ed-panel-toggle"
        data-testid="editor-panel-toggle"
        onClick={() => onPanel(!panelOpen)}
      >
        <IconPanelRight />
      </IconButton>
    </div>
  );
}

/**
 * THE ENGINE AT WORK — the workspace's model, quiet, with a live dot and its
 * rate while a job runs. The chat model's dial does not belong here: nothing
 * in these rooms talks to it.
 */
export function EditorEngineChip({
  engine,
  modality,
  unit,
}: {
  engine: string;
  modality: StudioModality;
  /** A picture's steps are seconds apart, a clip's minutes: each says it its own way. */
  unit: RateUnit;
}): JSX.Element | null {
  const job = useStudioJobs((s) => s.slots[modality].job);
  const busy = useStudioJobs((s) => s.slots[modality].busy);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [busy]);
  if (engine === '') return null;
  const secs = job !== null ? (Date.now() - job.startedAt) / 1000 : 0;
  const rate = busy && job?.step !== undefined ? engineRate(job.step, secs, unit) : null;
  return (
    <span
      className="tp-engine-chip ed-engine-chip"
      data-state={busy ? 'running' : 'idle'}
      data-testid="editor-engine-chip"
    >
      <span className="ed-dot" aria-hidden="true" />
      <span className="tp-engine-chip-name">{engine}</span>
      {rate !== null ? <span className="tp-engine-chip-rate">{rate}</span> : null}
    </span>
  );
}

// ── the Image editor's ─────────────────────────────────────────────────────

function nameOf(path: string): string {
  return path.split('/').pop() ?? path;
}

export function ImageEditorTopBarControls(): JSX.Element {
  const { current } = useEditorPicture();
  const panelOpen = useImageEditor((s) => s.panelOpen);
  const setPanelOpen = useImageEditor((s) => s.setPanelOpen);
  const path = current?.path ?? null;
  return (
    <EditorTopBarActions
      canAct={path !== null}
      panelOpen={panelOpen}
      onPanel={setPanelOpen}
      panelLabel="history and layers"
      onExport={() => {
        if (path !== null) exportFile(path, nameOf(path));
      }}
      onSendTo={(target) => {
        if (path === null) return;
        if (target === 'chat') void sendToChat({ path, name: nameOf(path), kind: 'image' });
        else if (target === 'clipboard') void copyFile(path);
        else revealFile(path);
      }}
    />
  );
}

export function ImageEngineChip(): JSX.Element | null {
  const engine = useImageEditor((s) => s.engine);
  return <EditorEngineChip engine={engine} modality="image" unit="per-second" />;
}
