/**
 * THE CHAT MENU'S TWO SETTINGS THAT ACT IN MAIN (chatView, the menu by the chat name).
 *
 *   OUTPUT STYLE   the line for the chosen style goes to a small sidecar file the
 *                  harness reads at the start of every turn (BOBBLE_OUTPUT_STYLE_FILE)
 *                  and adds after the person's message — so a change applies to the
 *                  next message, with no restart and nothing re-read: the line sits
 *                  at the END of the prompt, never in the cached prefix.
 *   KEEP AWAKE     while a reply is being worked on, the Mac does not sleep (an
 *                  Electron power-save blocker, `prevent-app-suspension`, held from
 *                  the first busy chat to the last idle one).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLogger } from '@bobble/shared';
import { powerSaveBlocker } from 'electron';
import { chatActivity } from '../activity/chat-activity';
import { registerPiEnvContributor } from '../pi/pi-env';
import { outputStyleLine } from '../settings/features/chat-view-settings';
import { readSettings, subscribeSettings } from '../settings/settings-main';

const log = createLogger('desktop:chat-view');

export function outputStyleFilePath(): string {
  return path.join(os.homedir(), '.bobble', 'output-style.json');
}

function writeStyle(): void {
  try {
    const line = outputStyleLine(readSettings().chatView);
    mkdirSync(path.dirname(outputStyleFilePath()), { recursive: true });
    writeFileSync(outputStyleFilePath(), `${JSON.stringify({ line })}\n`);
  } catch (e) {
    log.warn('output style write failed', { error: String(e) });
  }
}

let blocker: number | null = null;

function holdAwake(want: boolean): void {
  if (want && blocker === null) {
    blocker = powerSaveBlocker.start('prevent-app-suspension');
  } else if (!want && blocker !== null) {
    if (powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker);
    blocker = null;
  }
}

export function registerChatViewMain(): void {
  writeStyle();
  subscribeSettings('chatView', () => {
    writeStyle();
    holdAwake(readSettings().chatView.keepAwake && chatActivity.snapshot().busy);
  });
  registerPiEnvContributor(() => ({ BOBBLE_OUTPUT_STYLE_FILE: outputStyleFilePath() }));
  chatActivity.onChange((snap) => {
    holdAwake(readSettings().chatView.keepAwake && snap.busy);
  });
}
