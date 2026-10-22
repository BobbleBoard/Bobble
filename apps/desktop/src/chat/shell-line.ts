/**
 * A BASH LINE, TAKEN APART INTO THE COMMANDS IT RUNS.
 *
 * The user (2026-10-20): "when commands contain && <custom eg. browser find> it
 * shows the terminal still and not the browser … the user should never be
 * shown results to these in the terminal and they should never appear as
 * terminal tools from the user pov."
 *
 * Every reader of a bash call used to look at its FIRST WORD. That is the right
 * question for `browser click 4` and the wrong one for the lines models really
 * type — `cd site && browser read "#board"`, `browser snapshot 2>&1 | head -30`,
 * `sleep 1 && browser read`, `web fetch … || echo failed` — where the first word
 * is `cd`, `sleep` or the tool itself followed by plumbing. So this splits a
 * line into its simple commands the way the shell would: quotes and escapes
 * respected, `&&` `||` `;` `|` `&` and newlines as joins, `VAR=value` prefixes
 * and redirections (`2>&1`, `> /dev/null`, `> out.txt`) set aside, `$(…)` and
 * backticks kept whole inside the word they are part of, heredoc bodies
 * skipped, comments dropped.
 *
 * It is NOT a shell. It never expands anything and never needs to: the question
 * it answers is "which programs does this line run, and how are they joined",
 * and that is decided by the characters on the line. Anything it cannot follow
 * (an unclosed quote while the call is still streaming, a `case` statement)
 * still yields its best reading rather than throwing. Pure.
 */

/** How a command is joined to the one before it. */
export type ShellJoin = 'start' | '&&' | '||' | ';' | '|' | '&';

/** One simple command of a line. */
export interface ShellCommand {
  /** The program and its arguments, quotes removed — what the program receives. */
  readonly argv: readonly string[];
  /** `FOO=1` assignments in front of the program (environment, not the program). */
  readonly env: readonly string[];
  /** How it is joined to the previous command. */
  readonly join: ShellJoin;
  /** Its place in its pipeline: 0 for the first command (or one not piped at all). */
  readonly pipeIndex: number;
  /** The file its output goes to, when it is redirected into one (not /dev/null). */
  readonly writesTo?: string;
  /**
   * The command again as one line, from its argv — re-quoted, without the
   * redirections and env prefix. What a reader that understands ONE command
   * (`cliCommandLabel`) is handed.
   */
  readonly text: string;
}

/** Words that run the program after them, rather than being the program. */
const PREFIX_WORDS = new Set(['command', 'exec', 'nohup', 'time', 'builtin', 'noglob']);
/** Reserved words that open or close a compound command; the program follows. */
const RESERVED = new Set(['if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', '!']);

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** A word as `cliCommandLabel` reads it back: bare when safe, else quoted. */
function requote(word: string): string {
  if (word !== '' && /^[^\s"'\\]+$/.test(word)) return word;
  if (!word.includes('"')) return `"${word}"`;
  if (!word.includes("'")) return `'${word}'`;
  return `"${word.replace(/"/g, "'")}"`;
}

interface Token {
  readonly kind: 'word' | 'op' | 'redir';
  readonly value: string;
  /** For a word: whether any part of it was quoted (a quoted `&&` is not a join). */
  readonly quoted?: boolean;
}

/**
 * The line as words, joins and redirections. Heredoc bodies are skipped;
 * `#` at the start of a word comments out the rest of its line.
 */
function tokenize(line: string): Token[] {
  const out: Token[] = [];
  const heredocs: string[] = [];
  let i = 0;
  let word = '';
  let inWord = false;
  let quoted = false;

  const flush = () => {
    if (inWord) {
      // A heredoc's delimiter is the word right after `<<`; its body starts at
      // the next newline (`<<<` is a here-string, which has no body).
      const prev = out.at(-1);
      if (prev?.kind === 'redir' && /^\d*<<-?$/.test(prev.value)) heredocs.push(word);
      out.push({ kind: 'word', value: word, quoted });
    }
    word = '';
    inWord = false;
    quoted = false;
  };

  /** `$(…)` / `(…)` / backticks: kept whole, nesting and quotes respected. */
  const readBalanced = (open: string, close: string): string => {
    if (open === close) {
      // Backticks: to the next unescaped one.
      let s = line[i] as string;
      i += 1;
      while (i < line.length && line[i] !== close) {
        if (line[i] === '\\' && i + 1 < line.length) {
          s += line[i];
          i += 1;
        }
        s += line[i];
        i += 1;
      }
      if (i < line.length) {
        s += close;
        i += 1;
      }
      return s;
    }
    let depth = 0;
    let s = '';
    while (i < line.length) {
      const c = line[i] as string;
      s += c;
      i += 1;
      if (c === '\\' && i < line.length) {
        s += line[i];
        i += 1;
      } else if (c === "'" && open !== "'") {
        const end = line.indexOf("'", i);
        const stop = end === -1 ? line.length : end + 1;
        s += line.slice(i, stop);
        i = stop;
      } else if (c === open && open !== close) {
        depth += 1;
      } else if (c === close) {
        depth -= 1;
        if (depth <= 0) break;
      }
    }
    return s;
  };

  while (i < line.length) {
    const c = line[i] as string;
    const next = line[i + 1];

    if (c === '\\') {
      // A backslash-newline joins lines; any other escaped character is literal.
      if (next === '\n') {
        i += 2;
        continue;
      }
      word += next ?? '';
      inWord = true;
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      const stop = end === -1 ? line.length : end;
      word += line.slice(i + 1, stop);
      inWord = true;
      quoted = true;
      i = stop + 1;
      continue;
    }
    if (c === '"') {
      i += 1;
      while (i < line.length && line[i] !== '"') {
        const d = line[i] as string;
        if (d === '\\' && i + 1 < line.length && '"\\$`\n'.includes(line[i + 1] as string)) {
          if (line[i + 1] !== '\n') word += line[i + 1];
          i += 2;
          continue;
        }
        if (d === '$' && line[i + 1] === '(') {
          word += readBalanced('(', ')');
          continue;
        }
        if (d === '`') {
          word += readBalanced('`', '`');
          continue;
        }
        word += d;
        i += 1;
      }
      inWord = true;
      quoted = true;
      i += 1;
      continue;
    }
    if (c === '$' && (next === '(' || next === '{')) {
      word += '$';
      i += 1;
      word += readBalanced(next, next === '(' ? ')' : '}');
      inWord = true;
      continue;
    }
    if (c === '`') {
      word += readBalanced('`', '`');
      inWord = true;
      continue;
    }
    if (c === '#' && !inWord) {
      while (i < line.length && line[i] !== '\n') i += 1;
      continue;
    }
    if (c === '\n') {
      flush();
      out.push({ kind: 'op', value: ';' });
      i += 1;
      // Heredoc bodies start on the next line and end at their delimiter line.
      while (heredocs.length > 0) {
        const delim = heredocs.shift() as string;
        while (i < line.length) {
          const eol = line.indexOf('\n', i);
          const stop = eol === -1 ? line.length : eol;
          const body = line.slice(i, stop);
          i = stop + 1;
          if (body.replace(/^\t+/, '') === delim) break;
        }
      }
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      flush();
      i += 1;
      continue;
    }
    /*
     * REDIRECTIONS. `2>&1`, `&>`, `>>`, `<`, `<<EOF`, `>|`: a file-descriptor
     * number glued in front belongs to the operator, not to the word before.
     */
    if (c === '>' || c === '<' || (c === '&' && next === '>')) {
      const fd = inWord && /^\d+$/.test(word) && !quoted ? word : '';
      if (fd !== '') {
        word = '';
        inWord = false;
      } else {
        flush();
      }
      let op = fd;
      if (c === '&') {
        op += '&>';
        i += 2;
        if (line[i] === '>') {
          op += '>';
          i += 1;
        }
      } else {
        op += c;
        i += 1;
        while (i < line.length && /[<>&|-]/.test(line[i] as string)) {
          // `>&` / `<&` / `>>` / `<<` / `<<-` / `>|` / `<>`, but not a following `&&`.
          if (line[i] === '&' && line[i + 1] === '&') break;
          op += line[i];
          i += 1;
          if (op.length >= 4) break;
        }
      }
      out.push({ kind: 'redir', value: op });
      continue;
    }
    if (c === '&' || c === '|' || c === ';') {
      flush();
      if ((c === '&' && next === '&') || (c === '|' && next === '|')) {
        out.push({ kind: 'op', value: `${c}${c}` });
        i += 2;
      } else if (c === '|' && next === '&') {
        out.push({ kind: 'op', value: '|' });
        i += 2;
      } else if (c === ';' && next === ';') {
        out.push({ kind: 'op', value: ';' });
        i += 2;
      } else {
        out.push({ kind: 'op', value: c });
        i += 1;
      }
      continue;
    }
    /*
     * A subshell or a group: its commands are this line's commands. `(` and
     * `)` always end a word; `{` and `}` are words of their own only when they
     * stand alone (`{a,b}` is brace expansion, a word).
     */
    if (c === '(' || c === ')') {
      flush();
      out.push({ kind: 'op', value: ';' });
      i += 1;
      continue;
    }
    if ((c === '{' || c === '}') && !inWord && (next === undefined || /[\s;]/.test(next))) {
      out.push({ kind: 'op', value: ';' });
      i += 1;
      continue;
    }
    word += c;
    inWord = true;
    i += 1;
  }
  flush();
  return out;
}

/**
 * Split a bash line into its simple commands, in order.
 *
 * Empty commands (a trailing `;`, two joins in a row) are dropped; the join a
 * command carries is the operator that came right before it.
 */
export function parseShellLine(line: string | undefined): ShellCommand[] {
  if (line === undefined || line.trim() === '') return [];
  const tokens = tokenize(line);
  const commands: ShellCommand[] = [];
  let join: ShellJoin = 'start';
  let pipeIndex = 0;
  let words: Token[] = [];
  let writesTo: string | undefined;

  const finish = () => {
    const env: string[] = [];
    let k = 0;
    // Leading assignments and reserved words, then the prefix commands.
    for (;;) {
      const w = words[k];
      if (w === undefined) break;
      if (ASSIGNMENT.test(w.value) && w.value.indexOf('=') > 0 && !w.value.startsWith('=')) {
        env.push(w.value);
        k += 1;
        continue;
      }
      if (!w.quoted && RESERVED.has(w.value)) {
        k += 1;
        continue;
      }
      break;
    }
    let argv = words.slice(k).map((w) => w.value);
    for (;;) {
      const head = argv[0];
      if (head === undefined) break;
      if (PREFIX_WORDS.has(head)) {
        argv = argv.slice(1).filter((w, idx) => !(idx === 0 && w.startsWith('-')));
        continue;
      }
      if (head === 'env') {
        let j = 1;
        while (
          j < argv.length &&
          (ASSIGNMENT.test(argv[j] as string) || (argv[j] as string).startsWith('-'))
        ) {
          if (ASSIGNMENT.test(argv[j] as string)) env.push(argv[j] as string);
          j += 1;
        }
        argv = argv.slice(j);
        continue;
      }
      if (head === 'timeout' && argv[1] !== undefined && /^\d/.test(argv[1])) {
        argv = argv.slice(2);
        continue;
      }
      break;
    }
    if (argv.length > 0) {
      commands.push({
        argv,
        env,
        join,
        pipeIndex,
        ...(writesTo === undefined ? {} : { writesTo }),
        text: argv.map(requote).join(' '),
      });
    }
    words = [];
    writesTo = undefined;
  };

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t] as Token;
    if (tok.kind === 'word') {
      words.push(tok);
      continue;
    }
    if (tok.kind === 'redir') {
      // `2>&1`, `>&2`, `<&0`: a descriptor, no target word follows.
      if (/&\d*-?$/.test(tok.value) && !/^&>/.test(tok.value) && !/^\d*&>/.test(tok.value)) {
        if (/&$/.test(tok.value)) {
          const target = tokens[t + 1];
          if (target?.kind === 'word' && /^(\d+|-)$/.test(target.value)) t += 1;
        }
        continue;
      }
      const target = tokens[t + 1];
      if (target?.kind === 'word') {
        t += 1;
        if (/>/.test(tok.value) && !/^\d*</.test(tok.value) && !/^2>/.test(tok.value)) {
          if (target.value !== '/dev/null' && !/^&?\d+$/.test(target.value)) {
            writesTo = target.value;
          }
        }
      }
      continue;
    }
    // A join.
    finish();
    if (tok.value === '|') {
      pipeIndex += 1;
      join = '|';
    } else {
      pipeIndex = 0;
      join = tok.value as ShellJoin;
    }
  }
  finish();
  return commands;
}

/** The program a command runs, as a name: `/usr/bin/ls` is `ls`. */
export function programOf(command: ShellCommand): string {
  const head = command.argv[0] ?? '';
  const seg = head.split('/').filter(Boolean).pop();
  return seg ?? head;
}
