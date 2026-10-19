/**
 * The Image editor's half of the app's top bar: the engine at work on the
 * left (after the workspace's name and its Simple | Editor switch), and on the
 * right Send To, Export and the one toggle that opens History and Layers.
 *
 * Send To and Export are quiet — the one filled teal action on a screen is in
 * the room (the round send, or a strip's Done). Both act on the picture on the
 * canvas; with nothing there they are off.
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
} from '@pi-desktop/ui';
import { type JSX, useEffect, useState } from 'react';
import { copyFile, exportFile, revealFile } from '../../media/media-actions';
import { sendToChat } from '../../media/send-to-chat';
import { useStudioJobs } from '../../state/studio-jobs';
import { useEditorPicture, useImageEditor } from './editor-store';
import './editor.css';

function nameOf(path: string): string {
  return path.split('/').pop() ?? path;
}

export function ImageEditorTopBarControls(): JSX.Element {
  const { current } = useEditorPicture();
  const panelOpen = useImageEditor((s) => s.panelOpen);
  const setPanelOpen = useImageEditor((s) => s.setPanelOpen);
  const path = current?.path ?? null;
  return (
    <div className="ed-topbar-actions">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="pd-btn pd-btn--ghost pd-btn--sm ed-top-btn pd-focusable"
            data-testid="editor-send-to"
            disabled={path === null}
          >
            <IconShare size={15} />
            Send To
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="bottom" align="end" className="min-w-[220px]">
          <DropdownMenuItem
            icon={<Glyph name="chat" size={16} />}
            description="Attach it to a message"
            onSelect={() => {
              if (path !== null) void sendToChat({ path, name: nameOf(path), kind: 'image' });
            }}
          >
            Chat
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<IconCopy size={16} />}
            description="Paste it anywhere"
            onSelect={() => {
              if (path !== null) void copyFile(path);
            }}
          >
            Clipboard
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<IconFolderOpen size={16} />}
            description="Show the file"
            onSelect={() => {
              if (path !== null) revealFile(path);
            }}
          >
            Finder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        className="pd-btn pd-btn--ghost pd-btn--sm ed-top-btn pd-focusable"
        data-testid="editor-export"
        disabled={path === null}
        onClick={() => {
          if (path !== null) exportFile(path, nameOf(path));
        }}
      >
        <IconDownload size={15} />
        Export
      </button>
      <IconButton
        aria-label={panelOpen ? 'Hide history and layers' : 'Show history and layers'}
        aria-pressed={panelOpen}
        title="History and layers"
        className="ed-panel-toggle"
        data-testid="editor-panel-toggle"
        onClick={() => setPanelOpen(!panelOpen)}
      >
        <IconPanelRight />
      </IconButton>
    </div>
  );
}

/**
 * THE ENGINE AT WORK — the picture model, quiet, with a live dot and its rate
 * while a job runs. The chat model's dial does not belong here: nothing in
 * this room talks to it.
 */
export function ImageEngineChip(): JSX.Element | null {
  const engine = useImageEditor((s) => s.engine);
  const job = useStudioJobs((s) => s.slots.image.job);
  const busy = useStudioJobs((s) => s.slots.image.busy);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [busy]);
  if (engine === '') return null;
  const secs = job !== null ? (Date.now() - job.startedAt) / 1000 : 0;
  const rate =
    busy && job?.step !== undefined && job.step > 1 && secs > 0
      ? `${(job.step / secs).toFixed(2)} steps/s`
      : null;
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
