/**
 * THE BASH-vs-TOOL GATE the Activity terminal sits behind.
 *
 * In tool-CLI mode every tool is a command on PATH, so `mac snapshot` and
 * `ls -la` arrive through the SAME `bash` tool call. The user: "bash command? (once
 * verified they aren't a special cli tool, so if they don't start with any
 * registered tools) shows up in a terminal."
 *
 * The list is asserted against the REGISTRY rather than restated here — a test
 * that hard-codes the names would pass forever while a new capability quietly
 * started opening terminals.
 */
import { describe, expect, it } from 'vitest';
import { toolCliShimCommands } from '../../../../../packages/harness/src/tools/tool-cli-groups.ts';
import {
  firstCommandWord,
  isRegisteredCliCommand,
  isTerminalCommand,
  REGISTERED_CLI_COMMANDS,
  readCliLine,
} from './activity-cli';

describe('REGISTERED_CLI_COMMANDS', () => {
  it('is exactly the shim list the harness installs on PATH', () => {
    expect([...REGISTERED_CLI_COMMANDS].sort()).toEqual([...toolCliShimCommands()].sort());
  });

  it('carries the groups that really exist (a sanity check on the registry seam)', () => {
    // Named because a silently EMPTY set would make every command a terminal
    // command and this whole gate a no-op that still passed its other tests.
    for (const command of ['tools', 'browser', 'mac', 'media', 'web', 'file', 'coordinate']) {
      expect(REGISTERED_CLI_COMMANDS.has(command)).toBe(true);
    }
  });

  it('does NOT shadow real shell commands with the tools inside a group', () => {
    // `ls`, `read`, `write` and `edit` are tools in the `file` group — typed
    // `file ls`, never `ls`. If they were shims, the user's own example (`ls -la`
    // in a terminal) would be impossible.
    for (const tool of ['ls', 'read', 'write', 'edit', 'cat', 'grep']) {
      expect(REGISTERED_CLI_COMMANDS.has(tool)).toBe(false);
    }
  });
});

describe('firstCommandWord', () => {
  it('takes the program, not the arguments', () => {
    expect(firstCommandWord('ls -la')).toBe('ls');
    expect(firstCommandWord('  git   status  ')).toBe('git');
  });

  it('reduces a path to its basename', () => {
    expect(firstCommandWord('/usr/bin/ls -la')).toBe('ls');
    expect(firstCommandWord('./scripts/build.sh')).toBe('build.sh');
  });

  it('steps over leading environment assignments', () => {
    expect(firstCommandWord('FOO=1 ls')).toBe('ls');
    expect(firstCommandWord('NODE_ENV=test DEBUG="a b" npm test')).toBe('npm');
  });

  it('unwraps a quoted program name', () => {
    expect(firstCommandWord('"media" generate image')).toBe('media');
  });

  it('has no answer for an empty line', () => {
    expect(firstCommandWord('')).toBeUndefined();
    expect(firstCommandWord('   ')).toBeUndefined();
  });
});

describe('isRegisteredCliCommand', () => {
  it('recognises a tool invocation by its group shim', () => {
    expect(isRegisteredCliCommand('mac snapshot --app Notes')).toBe(true);
    expect(isRegisteredCliCommand('media generate image "a red fox"')).toBe(true);
    expect(isRegisteredCliCommand('file write notes.md --content hi')).toBe(true);
    expect(isRegisteredCliCommand('web search "electron webcontentsview"')).toBe(true);
    expect(isRegisteredCliCommand('tools search terminal')).toBe(true);
  });

  it('leaves ordinary shell commands alone', () => {
    expect(isRegisteredCliCommand('ls -la')).toBe(false);
    expect(isRegisteredCliCommand('npm run build')).toBe(false);
    expect(isRegisteredCliCommand('cat package.json')).toBe(false);
  });
});

describe('readCliLine', () => {
  it('names our commands, the real shell work beside them, and the one that speaks', () => {
    const line = readCliLine(
      'cd site && npm run build 2>&1 | tail -3 && browser navigate x && browser snapshot | head',
    );
    expect(line.tools.map((c) => c.text)).toEqual(['browser navigate x', 'browser snapshot']);
    expect(line.shell.map((c) => c.text)).toEqual(['npm run build', 'tail -3']);
    expect(line.primary?.text).toBe('browser snapshot');
  });

  it('counts a filter on a tool pipe as plumbing, and on a shell pipe as work', () => {
    expect(readCliLine('browser read | grep -i play').shell).toEqual([]);
    expect(readCliLine('cat log.txt | grep -i play').shell.map((c) => c.argv[0])).toEqual([
      'cat',
      'grep',
    ]);
  });
});

describe('isTerminalCommand', () => {
  it('is the inverse for a real command', () => {
    expect(isTerminalCommand('ls -la')).toBe(true);
    expect(isTerminalCommand('git log --oneline -5')).toBe(true);
    expect(isTerminalCommand('mac snapshot')).toBe(false);
  });

  /*
   * THE WHOLE LINE, NOT ITS FIRST WORD. This used to be the documented
   * opposite — "a line that begins by changing directory is a shell line
   * whatever follows" — and it is exactly what the user saw go wrong
   * (2026-10-20): "when commands contain && <custom eg. browser find> it shows
   * the terminal still and not the browser".
   */
  it('reads a line with one of ours ANYWHERE in it as that tool, never the terminal', () => {
    for (const line of [
      'cd /tmp && media generate image "x"',
      'cd wordle-clone && browser find "Play"',
      'browser snapshot 2>&1 | head -30',
      'browser click 2 2>&1 | head -2; browser click 3 2>&1 | head -2',
      'web fetch "http://x/two" 2>&1 || echo failed',
      'sleep 1 && browser read',
      'PAGER=cat browser snapshot 2>&1 | grep -i button',
      'echo building && ls > /dev/null && browser navigate http://x/two',
      'npm run build && browser navigate localhost:3000',
      '/tmp/pi-toolcli-x/browser read',
      'pi-tool time get_current_time',
      'open https://example.com',
    ]) {
      expect(isTerminalCommand(line), line).toBe(false);
    }
  });

  it('keeps a shell line with none of ours a terminal line', () => {
    for (const line of [
      'cd wordle-clone && echo "browser navigate is just words here" && pwd',
      'grep -rn browser src | head',
      'npm test 2>&1 | tail -20',
      'open -a Safari https://example.com',
      'cat <<EOF > notes.md\nbrowser navigate x\nEOF',
    ]) {
      expect(isTerminalCommand(line), line).toBe(true);
    }
  });

  it('holds the terminal back while a line could still become one of ours', () => {
    // `cd x && ` and `cd x && bro` are on their way to `cd x && browser …`.
    expect(isTerminalCommand('cd wordle-clone && ', undefined, true)).toBe(false);
    expect(isTerminalCommand('cd wordle-clone && bro', undefined, true)).toBe(false);
    expect(isTerminalCommand('sleep 1', undefined, true)).toBe(false);
    // A program name still being typed could become anything (MEASURED: each
    // of these flashed the terminal in the probe before the line became ours).
    expect(isTerminalCommand('slee', undefined, true)).toBe(false);
    expect(isTerminalCommand('PAGE', undefined, true)).toBe(false);
    expect(isTerminalCommand('PAGER=cat brow', undefined, true)).toBe(false);
    expect(isTerminalCommand('ech', undefined, true)).toBe(false);
    // Real shell work shows as it is typed; a finished line is never held.
    expect(isTerminalCommand('npm run bu', undefined, true)).toBe(true);
    expect(isTerminalCommand('ls -la', undefined, true)).toBe(true);
    expect(isTerminalCommand('cd wordle-clone', undefined, false)).toBe(true);
  });

  it('shows nothing for a half-streamed or empty command', () => {
    expect(isTerminalCommand('')).toBe(false);
    expect(isTerminalCommand('   \n ')).toBe(false);
  });

  it('takes an explicit name set, for a build whose registry differs', () => {
    const names = new Set(['tools', 'gizmo']);
    expect(isTerminalCommand('gizmo do-thing', names)).toBe(false);
    expect(isTerminalCommand('mac snapshot', names)).toBe(true);
  });
});
