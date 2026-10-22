/**
 * IS THIS CALL THE MODEL DRIVING AN APP ON THE MAC?
 *
 * The user (2026-09-13): "activity tab should be computer use page if the latest
 * command is something like 'mac snapshot'". Two spellings reach here: the
 * tool-CLI (`mac snapshot`, `chrome tabs` through the `bash` tool) and the
 * schema tools (`mac_click`, `chrome_snapshot`). A bare `mac` or `mac --help`
 * is the model reading the manual, not driving anything, and stays out.
 *
 * Chrome counts: the user's own Chrome is driven through the same phantom
 * cursor and shows on the same monitor.
 */
import {
  CHROME_TOOL_NAMES,
  MAC_COMPUTER_USE_TOOL_NAMES,
} from '@bobble/mac-computer-use/tool-names';
import { readCliLine } from './activity-cli';

const COMPUTER_USE_TOOLS: ReadonlySet<string> = new Set<string>([
  ...MAC_COMPUTER_USE_TOOL_NAMES,
  ...CHROME_TOOL_NAMES,
]);
const COMPUTER_USE_COMMANDS: ReadonlySet<string> = new Set(['mac', 'chrome']);

/**
 * The newest `mac …` / `chrome …` command in the line that names a verb, as
 * [group, verb] — anywhere in the line, so `sleep 1 && mac snapshot Notes` is
 * computer use as much as the bare command is (see readCliLine).
 */
function computerUseCommand(command: string): [string, string] | undefined {
  const tools = readCliLine(command).tools;
  for (let i = tools.length - 1; i >= 0; i--) {
    const argv = tools[i]?.argv ?? [];
    const group = (argv[0] ?? '').split('/').pop() ?? '';
    const verb = argv[1];
    if (!COMPUTER_USE_COMMANDS.has(group)) continue;
    if (verb === undefined || verb === '' || verb.startsWith('-')) continue;
    return [group, verb];
  }
  return undefined;
}

export function isComputerUseCall(toolName: string, command: string | undefined): boolean {
  if (COMPUTER_USE_TOOLS.has(toolName)) return true;
  if (command === undefined) return false;
  return computerUseCommand(command) !== undefined;
}

/** What the tab says under "Activity" until the session names the app. */
export function computerUseLabel(toolName: string, command: string | undefined): string {
  if (command !== undefined) {
    const found = computerUseCommand(command);
    if (found !== undefined) return `${found[0]} ${found[1]}`;
  }
  return toolName.replace(/_/g, ' ');
}
