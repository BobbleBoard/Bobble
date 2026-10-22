/**
 * THE LINES MODELS TYPE, TAKEN APART THE WAY THE SHELL WOULD.
 *
 * Every shape here is one a real run typed (the cli-surfaces probe replays
 * them against the app): a tool behind `cd x &&`, piped into `head`, joined by
 * `;`, guarded by `|| echo failed`, with `2>&1` and `> /dev/null` in between.
 */
import { describe, expect, it } from 'vitest';
import { parseShellLine, programOf } from './shell-line';

const argvs = (line: string) => parseShellLine(line).map((c) => c.argv);

describe('parseShellLine', () => {
  it('reads one plain command', () => {
    expect(argvs('ls -la')).toEqual([['ls', '-la']]);
    expect(argvs('   ')).toEqual([]);
    expect(argvs('')).toEqual([]);
  });

  it('splits on && || ; | & and newlines, and says how each is joined', () => {
    const cmds = parseShellLine('cd x && browser read || echo failed; ls | head -2 & wait\npwd');
    expect(cmds.map((c) => [c.argv[0], c.join, c.pipeIndex])).toEqual([
      ['cd', 'start', 0],
      ['browser', '&&', 0],
      ['echo', '||', 0],
      ['ls', ';', 0],
      ['head', '|', 1],
      ['wait', '&', 0],
      ['pwd', ';', 0],
    ]);
  });

  it('keeps quoted joins, spaces and redirections as words', () => {
    expect(argvs('cd x && echo "browser navigate && done" \'a | b\'')).toEqual([
      ['cd', 'x'],
      ['echo', 'browser navigate && done', 'a | b'],
    ]);
    expect(argvs('browser find "Play"')).toEqual([['browser', 'find', 'Play']]);
    expect(argvs('echo "a \\"quoted\\" word" b\\ c')).toEqual([['echo', 'a "quoted" word', 'b c']]);
  });

  it('sets redirections aside, and notes a file the output goes to', () => {
    const [a, b] = parseShellLine('browser snapshot 2>&1 | head -30');
    expect(a?.argv).toEqual(['browser', 'snapshot']);
    expect(b?.argv).toEqual(['head', '-30']);
    expect(argvs('echo building && ls > /dev/null && browser navigate http://x/two')).toEqual([
      ['echo', 'building'],
      ['ls'],
      ['browser', 'navigate', 'http://x/two'],
    ]);
    const [snap] = parseShellLine('browser snapshot >out.txt 2>/dev/null');
    expect(snap?.argv).toEqual(['browser', 'snapshot']);
    expect(snap?.writesTo).toBe('out.txt');
    expect(parseShellLine('ls &> /dev/null')[0]?.writesTo).toBeUndefined();
    expect(parseShellLine('cat < in.txt >> log.md')[0]).toMatchObject({
      argv: ['cat'],
      writesTo: 'log.md',
    });
    // A file-descriptor number glued to the operator is not an argument.
    expect(argvs('browser click 2 2>&1 | head -2; browser click 3 2>&1')).toEqual([
      ['browser', 'click', '2'],
      ['head', '-2'],
      ['browser', 'click', '3'],
    ]);
  });

  it('steps over env assignments, prefix commands and reserved words', () => {
    const [c] = parseShellLine('PAGER=cat FOO="a b" browser snapshot');
    expect(c?.argv).toEqual(['browser', 'snapshot']);
    expect(c?.env).toEqual(['PAGER=cat', 'FOO=a b']);
    expect(argvs('timeout 30 browser read')).toEqual([['browser', 'read']]);
    expect(argvs('env -i X=1 nohup browser read')).toEqual([['browser', 'read']]);
    expect(argvs('time command browser read')).toEqual([['browser', 'read']]);
    expect(argvs('if browser read; then echo ok; else echo no; fi')).toEqual([
      ['browser', 'read'],
      ['echo', 'ok'],
      ['echo', 'no'],
    ]);
  });

  it('keeps $(…) and backticks whole inside their word', () => {
    expect(argvs('echo $(date && pwd) `ls | wc -l` "$(a; b)" && browser read')).toEqual([
      ['echo', '$(date && pwd)', '`ls | wc -l`', '$(a; b)'],
      ['browser', 'read'],
    ]);
    // A shell parameter, not a template: the `${…}` is the point of the test.
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell syntax under test.
    const param = 'echo ${HOME}/x';
    // biome-ignore lint/suspicious/noTemplateCurlyInString: shell syntax under test.
    expect(argvs(param)).toEqual([['echo', '${HOME}/x']]);
  });

  it('reads subshells and groups as the commands inside them', () => {
    expect(argvs('(cd site && browser read) || { echo failed; }')).toEqual([
      ['cd', 'site'],
      ['browser', 'read'],
      ['echo', 'failed'],
    ]);
  });

  it('skips a heredoc body and a comment', () => {
    expect(
      argvs("cat <<'EOF' > notes.md\nbrowser navigate x\nEOF\nls # browser read\npwd"),
    ).toEqual([['cat'], ['ls'], ['pwd']]);
  });

  it('reads a half-typed line without throwing (the call is still streaming)', () => {
    expect(argvs('cd wordle-clone && bro')).toEqual([['cd', 'wordle-clone'], ['bro']]);
    expect(argvs('browser find "Pla')).toEqual([['browser', 'find', 'Pla']]);
    expect(argvs('cd x && ')).toEqual([['cd', 'x']]);
    expect(argvs('echo $(unclosed')).toEqual([['echo', '$(unclosed']]);
  });

  it('re-quotes each command so a one-command reader gets it back intact', () => {
    const [, read] = parseShellLine('cd x && browser type 3 --text "hello world" 2>&1');
    expect(read?.text).toBe('browser type 3 --text "hello world"');
  });
});

describe('programOf', () => {
  it('is the program name, without its path', () => {
    expect(programOf(parseShellLine('/tmp/shims/browser read')[0] as never)).toBe('browser');
    expect(programOf(parseShellLine('ls')[0] as never)).toBe('ls');
  });
});
