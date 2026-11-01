/**
 * WHAT IS IN THE WORKING FOLDER, SAID ONCE, SO NOBODY HAS TO LOOK.
 *
 * In the hidden note beside the message, not the frozen system prompt, so the warmed
 * prefix stays as it is. Dotfiles are the app's own (.bobble-chat) and are not news.
 */
import { readdirSync } from 'node:fs';

const NAMES_SHOWN = 20;

export function folderContentsLine(root: string): string {
  let names: string[];
  try {
    names = readdirSync(root, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.'))
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
      .sort();
  } catch {
    names = [];
  }
  if (names.length === 0) {
    return 'It is empty: there is nothing in it to read or look through yet.';
  }
  const shown = names.slice(0, NAMES_SHOWN).join(', ');
  const more = names.length > NAMES_SHOWN ? `, and ${names.length - NAMES_SHOWN} more` : '';
  return `It holds: ${shown}${more}.`;
}
