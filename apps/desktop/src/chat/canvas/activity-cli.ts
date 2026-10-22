/**
 * IS THIS LINE A SHELL COMMAND, OR IS IT ONE OF OUR TOOLS WEARING A COMMAND?
 *
 * In tool-CLI mode every tool is a command on PATH — `mac snapshot`, `media
 * generate image "a fox"`, `file write notes.md` — and they all arrive through
 * the SAME `bash` tool call as a genuine `ls -la`. The user, on the Activity tab:
 * "bash command? (once verified they aren't a special cli tool, so if they
 * don't start with any registered tools) shows up in a terminal".
 *
 * So this is the gate the terminal sits behind. A `media generate` line is the
 * media tool doing its job and belongs nowhere near a shell view; `ls -la` is a
 * shell command and belongs in one.
 *
 * THE LIST COMES FROM THE REGISTRY, never from a hand-written array here. The
 * harness writes one shim per capability GROUP into a directory it puts first on
 * PATH (`registerToolCli`), and `toolCliShimCommands` is the function that
 * decides that list — so what the terminal excludes is exactly what exists as a
 * shim, and a group added tomorrow is excluded without anyone remembering to
 * come back here.
 *
 * The group/tool distinction matters more than it looks: `ls` IS a registered
 * tool, but it lives inside the `file` group and is typed `file ls`. There is no
 * `ls` shim, precisely so the real one still works — which is what lets the user's
 * own example, `ls -la`, be a terminal command rather than a tool call.
 *
 * Deep source import of the PURE registry module (no runtime, no pi SDK) — the
 * same sanctioned seam `activity-mapping.ts` uses for connector-icons and
 * `auto-router.ts` uses for classify/tier.
 */
import { toolCliShimCommands } from '../../../../../packages/harness/src/tools/tool-cli-groups.ts';
import { parseShellLine, programOf, type ShellCommand } from '../shell-line';

/** Every command the tool-CLI installs on PATH (`tools`, plus one per group). */
export const REGISTERED_CLI_COMMANDS: ReadonlySet<string> = new Set(toolCliShimCommands());

/**
 * The program a command line STARTS with, or undefined when there isn't one.
 *
 * Deliberately shallow: leading `VAR=value` assignments are skipped (they are
 * environment, not the program) and a path is reduced to its basename
 * (`/usr/bin/ls` is `ls`). A `cd x && …` reports `cd`. That is the answer for
 * "what does this line open with" (the read-only check below) and the WRONG one
 * for "is this line one of our tools" — a `cd site && browser read` is the
 * browser's (the user, 2026-10-20) — which is what {@link readCliLine} answers.
 */
export function firstCommandWord(command: string): string | undefined {
  let rest = command.trim();
  if (rest === '') return undefined;
  // Skip leading environment assignments: `FOO=1 BAR=2 ls`.
  while (true) {
    const m = /^[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+/.exec(rest);
    if (m === null) break;
    rest = rest.slice(m[0].length);
  }
  const word = rest.split(/\s+/)[0];
  if (word === undefined || word === '') return undefined;
  // Strip a leading path and any quoting the model wrapped the program in.
  const bare = word.replace(/^['"]|['"]$/g, '');
  const seg = bare.split('/').filter(Boolean).pop();
  return seg === undefined || seg === '' ? undefined : seg;
}

/**
 * One of OURS: a group shim on PATH, the `pi-tool` connector dispatcher, or the
 * `open <url>` the shell wrapper turns into `browser navigate` (tool-cli-bridge
 * buildOpenWrapper — `open -a App …` is an app launch and stays a command).
 */
function isOurCommand(command: ShellCommand, names: ReadonlySet<string>): boolean {
  const program = programOf(command);
  if (names.has(program) || program === CONNECTOR_DISPATCHER) return true;
  if (program === 'open' && !command.argv.includes('-a')) {
    return command.argv.some((w) => /^[a-z][a-z0-9+.-]*:\/\//i.test(w));
  }
  return false;
}

/** The connector dispatcher mcp-lite puts on PATH (`pi-tool gmail search …`). */
const CONNECTOR_DISPATCHER = 'pi-tool';

/**
 * PLUMBING: commands that only move between, wait for, announce or trim the
 * real work. `cd site && …`, `sleep 1 && …`, `echo building && …`, `… || true`,
 * `… | head -40`. A line of nothing BUT plumbing is still a shell line (it is
 * what was asked for); next to one of our commands it is scaffolding.
 */
const PLUMBING = new Set([
  'cd',
  'pushd',
  'popd',
  'sleep',
  'echo',
  'printf',
  'true',
  'false',
  ':',
  'export',
  'set',
  'unset',
  'wait',
  'exit',
  'clear',
]);
/** What a pipe hands a tool's answer to, to trim or search it. */
const FILTERS = new Set([
  'head',
  'tail',
  'grep',
  'egrep',
  'fgrep',
  'rg',
  'wc',
  'cat',
  'sed',
  'awk',
  'cut',
  'sort',
  'uniq',
  'tr',
  'jq',
  'tee',
  'less',
  'more',
  'column',
  'fold',
  'nl',
]);

/** A bash line read for the one question every surface asks: whose is it? */
export interface CliLine {
  /** Every simple command, in order. */
  readonly commands: readonly ShellCommand[];
  /** Our commands, in order. */
  readonly tools: readonly ShellCommand[];
  /** The real shell work beside them — not ours, not plumbing (`npm run build`). */
  readonly shell: readonly ShellCommand[];
  /** The command that speaks for the line: the LAST of ours (see below). */
  readonly primary?: ShellCommand;
}

/**
 * THE RULE, for every bash line:
 *
 * 1. A line with NONE of our commands is a shell line — the terminal's.
 *    `ls -la`, `npm test`, `cd x && echo "browser navigate" && pwd` (a quoted
 *    word is an argument, never a command).
 * 2. A line with ANY of our commands is that TOOL's line, whatever surrounds
 *    it: `cd x && browser find "Play"`, `browser snapshot 2>&1 | head -30`,
 *    `sleep 1 && browser read`, `web fetch … || echo failed`. It never opens or
 *    shows the terminal and never becomes a terminal row. The user: "the user
 *    should never be shown results to these in the terminal and they should
 *    never appear as terminal tools from the user pov."
 * 3. That holds for a MIXED line too — `npm run build && browser navigate
 *    localhost:3000`. The build is there to get to the page, and the page is
 *    what the person watches for; the line's whole output (the build log
 *    included) is the tool's answer, kept behind its row, and shown on the row
 *    when the line fails. `shell` names the real work so a row can say so.
 * 4. With several of ours, the LAST one speaks for the line: it is where the
 *    line ends up (`browser click 2; browser click 3` leaves the page after the
 *    second click), and a surface shows the state it was left in.
 *
 * The program is found the way the shell finds it — past `VAR=value`
 * prefixes, `command`/`exec`/`nohup`/`time`/`env`/`timeout N`, `if`/`then` —
 * and a path is reduced to its name (`/tmp/shims/browser` is `browser`).
 */
export function readCliLine(
  line: string | undefined,
  names: ReadonlySet<string> = REGISTERED_CLI_COMMANDS,
): CliLine {
  const commands = parseShellLine(line);
  const tools: ShellCommand[] = [];
  const shell: ShellCommand[] = [];
  // Whether the pipeline a command sits in started with one of ours.
  let pipeFromTool = false;
  for (const c of commands) {
    const ours = isOurCommand(c, names);
    if (c.pipeIndex === 0) pipeFromTool = ours;
    if (ours) {
      tools.push(c);
      continue;
    }
    const program = programOf(c);
    if (PLUMBING.has(program)) continue;
    if (c.pipeIndex > 0 && pipeFromTool && FILTERS.has(program)) continue;
    shell.push(c);
  }
  const primary = tools.at(-1);
  return { commands, tools, shell, ...(primary === undefined ? {} : { primary }) };
}

/**
 * True when this bash line is really an invocation of a registered CLI tool —
 * anywhere in it, not only as its first word (see {@link readCliLine}).
 *
 * The set is injectable for the test; production always uses the registry's own
 * {@link REGISTERED_CLI_COMMANDS}.
 */
export function isRegisteredCliCommand(
  command: string,
  names: ReadonlySet<string> = REGISTERED_CLI_COMMANDS,
): boolean {
  return readCliLine(command, names).tools.length > 0;
}

/**
 * True when this bash line belongs in the Activity terminal — i.e. it is a real
 * shell command and not one of ours.
 *
 * An empty / whitespace-only command is nothing to show, so it is not a terminal
 * command either: a half-streamed `{"command": "` must not flash an empty prompt.
 *
 * `streaming`: the line is still arriving. A shell line is shown as it is typed,
 * but a line whose commands so far are only plumbing (`cd site && `) or whose
 * last word could still grow into one of ours (`b`, `brow`) is not a shell line
 * YET — showing a terminal for it would flash one up in front of every
 * `cd x && browser …` the model types.
 */
export function isTerminalCommand(
  command: string,
  names: ReadonlySet<string> = REGISTERED_CLI_COMMANDS,
  streaming = false,
): boolean {
  if (command.trim() === '') return false;
  const line = readCliLine(command, names);
  if (line.tools.length > 0) return false;
  if (!streaming) return true;
  /*
   * A shell command counts once its PROGRAM is whole — something follows its
   * name. `slee`, `PAGE` (on its way to `PAGER=cat browser …`) and `bro` are
   * still words being typed and could become anything; MEASURED in the
   * cli-surfaces probe, each flashed the terminal for a beat in front of a
   * line that turned out to be the browser's.
   */
  const last = line.commands.at(-1);
  const growing = !/\s$/.test(command);
  return line.shell.some((c) => c !== last || !growing || c.argv.length > 1);
}
