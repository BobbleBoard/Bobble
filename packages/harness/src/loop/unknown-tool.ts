/**
 * A REPLY CUT OFF FOR CALLING A TOOL THAT DOES NOT EXIST.
 *
 * MEASURED 2026-11-21 (Inkling-2-Mini on llama-server, a code task in the app):
 * the model wrote a tool call named `coordinate`. In the CLI mode `coordinate`
 * is a COMMAND the model runs through bash, not a tool, and llama-server's tool
 * grammar only holds the real tool names, so the server stopped the stream —
 * "Unexpected empty grammar stack after accepting piece: coordinate". The turn
 * ended in an error, the person saw it in words, and nothing told the MODEL why
 * its reply vanished. pi retries only errors that look transient, and a blind
 * retry would write the same call again.
 *
 * So the turn goes on with the one fact the model was missing: that name is a
 * command (run it through bash), or it is nothing at all (use a tool you have).
 * The grammar's "piece" is a token, so it can be the start of a longer word:
 * `coord` still names `coordinate`.
 */

interface MessageLike {
  readonly role?: unknown;
  readonly stopReason?: unknown;
  readonly errorMessage?: unknown;
}

/** The turn ended because the model called a tool that does not exist. */
export interface UnknownToolEnd {
  /** The name it wrote, as the server reported it. */
  readonly name: string;
  /** The command it meant, when the name is (the start of) one of ours. */
  readonly command: string | null;
}

/** Both the server's raw words and the plain words the provider puts on them. */
const PATTERNS = [
  /tool that does not exist \("([^"]+)"\)/i,
  /empty grammar stack after accepting piece: (\S+)/i,
];

/**
 * How the turn ended, if it was a call to a tool that does not exist. Null for
 * any other ending, a stopped turn included. `commands` are the words on PATH
 * (tool-cli-groups' `toolCliShimCommands`).
 */
export function unknownToolEnd(
  messages: readonly unknown[],
  commands: readonly string[],
): UnknownToolEnd | null {
  const last = [...messages].reverse().find((m) => (m as MessageLike)?.role === 'assistant') as
    | MessageLike
    | undefined;
  if (last?.stopReason !== 'error' || typeof last.errorMessage !== 'string') return null;
  for (const re of PATTERNS) {
    const m = re.exec(last.errorMessage);
    if (m === null) continue;
    const name = (m[1] ?? '').replace(/^["'`{(]+|["'`,:})]+$/g, '');
    if (name === '') return null;
    const command =
      commands.find((c) => c === name) ??
      (name.length >= 3 ? commands.find((c) => c.startsWith(name)) : undefined) ??
      null;
    return { name, command };
  }
  return null;
}

/** What the model is told: what that name is, and to carry on. */
export function unknownToolNudge(end: UnknownToolEnd): string {
  if (end.command !== null) {
    return (
      `Your last reply was cut off: you called \`${end.name}\` as a tool, and there is no tool ` +
      `by that name. \`${end.command}\` is a command — run it with your bash tool ` +
      `(\`${end.command} …\`). Carry on from where you were.`
    );
  }
  return (
    `Your last reply was cut off: you called a tool named \`${end.name}\`, and there is none. ` +
    'Use one of the tools you have, or run a command with your bash tool. Carry on from where ' +
    'you were.'
  );
}
