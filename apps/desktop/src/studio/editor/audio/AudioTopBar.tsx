/**
 * The Audio editor's half of the top bar — the editors' shared pieces
 * (../EditorTopBar) over the audio's own store: the sound model at work on the
 * left; Send To, Export and the History and Clips toggle on the right. Both act
 * on the take on the card, which is always one file (every edit is kept as a
 * WAV of its own), so there is nothing to render first.
 */
import type { JSX } from 'react';
import { copyFile, exportFile, revealFile } from '../../../media/media-actions';
import { sendToChat } from '../../../media/send-to-chat';
import { EditorEngineChip, EditorTopBarActions } from '../EditorTopBar';
import { useAudioEditor, useEditorSound } from './audio-store';
import '../editor.css';
import './audio-editor.css';

function nameOf(path: string): string {
  return path.split('/').pop() ?? path;
}

export function AudioEditorTopBarControls(): JSX.Element {
  const { current } = useEditorSound();
  const panelOpen = useAudioEditor((s) => s.panelOpen);
  const setPanelOpen = useAudioEditor((s) => s.setPanelOpen);
  const path = current?.path ?? null;
  return (
    <EditorTopBarActions
      canAct={path !== null}
      panelOpen={panelOpen}
      onPanel={setPanelOpen}
      panelLabel="history and clips"
      onExport={() => {
        if (path !== null) exportFile(path, nameOf(path));
      }}
      onSendTo={(target) => {
        if (path === null) return;
        if (target === 'chat') void sendToChat({ path, name: nameOf(path), kind: 'audio' });
        else if (target === 'clipboard') void copyFile(path);
        else revealFile(path);
      }}
    />
  );
}

export function AudioEngineChip(): JSX.Element | null {
  const engine = useAudioEditor((s) => s.engine);
  return <EditorEngineChip engine={engine} modality="audio" unit="per-second" />;
}
