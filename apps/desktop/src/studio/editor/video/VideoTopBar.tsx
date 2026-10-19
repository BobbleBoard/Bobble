/**
 * The Video editor's half of the top bar — the editors' shared pieces
 * (../EditorTopBar) over the video's own store: the video model at work on the
 * left; Send To, Export and the History and Shots toggle on the right.
 *
 * Export and Send To act on the VIDEO, not on one take: a take that is not cut
 * is its own file, and a cut is saved as one first (video-store `videoFile`,
 * AVFoundation through the Mac helper). While that runs, Export says so.
 */
import type { JSX } from 'react';
import { copyFile, revealFile } from '../../../media/media-actions';
import { sendToChat } from '../../../media/send-to-chat';
import { EditorEngineChip, EditorTopBarActions } from '../EditorTopBar';
import '../editor.css';
import './video-editor.css';
import { totalLength } from './video-model';
import { exportVideo, useVideoDoc, useVideoEditor, videoFile } from './video-store';

export function VideoEditorTopBarControls(): JSX.Element {
  const { shots, take, cut } = useVideoDoc();
  const panelOpen = useVideoEditor((s) => s.panelOpen);
  const setPanelOpen = useVideoEditor((s) => s.setPanelOpen);
  const exporting = useVideoEditor((s) => s.exporting);
  const canAct = take !== null && (take.kind === 'image' || totalLength(shots) > 0);
  return (
    <EditorTopBarActions
      canAct={canAct}
      {...(exporting ? { working: 'Exporting…' } : {})}
      panelOpen={panelOpen}
      onPanel={setPanelOpen}
      panelLabel="history and shots"
      {...(cut ? { exportTitle: 'Saves the trimmed and joined video as one file' } : {})}
      onExport={() => void exportVideo()}
      onSendTo={(target) => {
        void videoFile().then((file) => {
          if (file === null) return;
          if (target === 'chat')
            void sendToChat({ path: file.path, name: file.name, kind: 'video' });
          else if (target === 'clipboard') void copyFile(file.path);
          else revealFile(file.path);
        });
      }}
    />
  );
}

export function VideoEngineChip(): JSX.Element | null {
  const engine = useVideoEditor((s) => s.engine);
  return <EditorEngineChip engine={engine} modality="video" unit="per-step" />;
}
