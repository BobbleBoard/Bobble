/**
 * Syntax highlighting for the chat's code fences — highlight.js with a fixed
 * set of grammars, emitting `hljs-*` classes that `styles/syntax.css` maps onto
 * the `--pd-syntax-*` variables. The colours therefore come from the active
 * code theme (Appearance → Code appearance), the same variables the canvas
 * editor reads, so a fence in the chat and the file on the canvas agree.
 *
 * Grammars are registered explicitly rather than pulling `highlight.js` whole:
 * the full bundle is 190 languages and most of a megabyte, and a chat needs
 * the twenty or so a model actually writes.
 */
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import lua from 'highlight.js/lib/languages/lua';
import makefile from 'highlight.js/lib/languages/makefile';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import plaintext from 'highlight.js/lib/languages/plaintext';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scss from 'highlight.js/lib/languages/scss';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const GRAMMARS = {
  typescript,
  javascript,
  python,
  bash,
  shell,
  json,
  yaml,
  xml,
  css,
  scss,
  markdown,
  sql,
  go,
  rust,
  java,
  c,
  cpp,
  csharp,
  swift,
  kotlin,
  ruby,
  php,
  diff,
  dockerfile,
  ini,
  makefile,
  lua,
  plaintext,
} as const;

for (const [name, grammar] of Object.entries(GRAMMARS)) hljs.registerLanguage(name, grammar);

/**
 * Names the grammars do not already answer to. highlight.js registers the
 * common ones itself (`ts`, `js`, `sh`, `yml`, `html`, `py`, `rb`, `rs`, `kt`,
 * `md`, `c++`, `txt`, …); these are the fence labels seen in replies that it
 * does not.
 */
const ALIASES: Readonly<Record<string, string>> = {
  tsx: 'typescript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  mts: 'typescript',
  cts: 'typescript',
  node: 'javascript',
  zsh: 'bash',
  console: 'shell',
  shellsession: 'shell',
  terminal: 'shell',
  svg: 'xml',
  vue: 'xml',
  jsonc: 'json',
  json5: 'json',
  toml: 'ini',
  conf: 'ini',
  env: 'ini',
  dotenv: 'ini',
  docker: 'dockerfile',
  make: 'makefile',
  objc: 'c',
  'objective-c': 'c',
  h: 'c',
  hpp: 'cpp',
  cs: 'csharp',
  postgres: 'sql',
  postgresql: 'sql',
  mysql: 'sql',
  sqlite: 'sql',
  patch: 'diff',
  udiff: 'diff',
  // GDScript reads like Python closely enough to colour it as Python; Godot's
  // own config and scene files (project.godot, .tscn, .tres) are INI-shaped.
  gdscript: 'python',
  gd: 'python',
  godot: 'ini',
  tscn: 'ini',
  tres: 'ini',
  text: 'plaintext',
  plain: 'plaintext',
  none: 'plaintext',
  output: 'plaintext',
  log: 'plaintext',
};

/** The registered grammar a fence label names, or null when there is none. */
export function highlightLanguage(language: string | undefined): string | null {
  if (language === undefined) return null;
  const key = language.trim().toLowerCase();
  if (key === '') return null;
  const alias = ALIASES[key];
  if (alias !== undefined) return alias;
  const grammar = hljs.getLanguage(key);
  if (grammar === undefined) return null;
  // `getLanguage` resolves aliases but returns the grammar, not its name;
  // registered names are the keys above, so find which one it is.
  for (const name of Object.keys(GRAMMARS)) {
    if (hljs.getLanguage(name) === grammar) return name;
  }
  return null;
}

/**
 * Above this a fence is shown plain. highlight.js is linear in practice, but
 * a fence re-highlights on every streamed delta, and a model pasting a whole
 * file is a real case — this keeps that at a few milliseconds a keystroke.
 */
/*
 * A FENCE WITH NO LANGUAGE, NAMED FROM WHAT IS IN IT.
 *
 * The user (2026-10-25), on a project.godot shown in a bare ``` fence: "there's
 * no header on the coding block here for the language, it should indicate
 * godotscript". Models often leave the tag off. Only shapes that cannot be
 * anything else are named — a wrong label is worse than none — and Godot's
 * first, since a 4B writing a game names it least: its config and scene files
 * start with their own headers, and a script `extends` a class and has `func`s.
 */
export function inferLanguage(code: string): string | undefined {
  const head = code.slice(0, 4000);
  if (/^\s*(config_version=\d|\[gd_scene\b|\[gd_resource\b)/m.test(head)) return 'godot';
  if (/^\[(ext_resource|sub_resource|node)\b[^\]]*\]\s*$/m.test(head) && /\bres:\/\//.test(head)) {
    return 'godot';
  }
  if (/^\s*extends\s+[A-Z]\w*\s*$/m.test(head) && /^\s*func\s+\w+\s*\(/m.test(head))
    return 'gdscript';
  const t = head.trim();
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[{') && t.endsWith('}]'))) {
    try {
      JSON.parse(code);
      return 'json';
    } catch {
      /* not JSON after all */
    }
  }
  return undefined;
}

const MAX_HIGHLIGHT_CHARS = 120_000;

export interface Highlighted {
  /** Escaped HTML with `hljs-*` spans. Text content equals `code`. */
  html: string;
  /** The grammar used, or null when the code was left plain. */
  language: string | null;
}

/** Escape text for HTML the way highlight.js does for what it leaves plain. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

/**
 * Highlight `code` as `language`. An unknown or missing language, or a fence
 * too large to be worth it, comes back escaped and plain — never unhighlighted
 * AND unescaped, so the result is always safe to set as HTML.
 */
export function highlightCode(code: string, language?: string): Highlighted {
  const grammar = highlightLanguage(language);
  if (grammar === null || grammar === 'plaintext' || code.length > MAX_HIGHLIGHT_CHARS) {
    return { html: escapeHtml(code), language: null };
  }
  try {
    const { value } = hljs.highlight(code, { language: grammar, ignoreIllegals: true });
    return { html: value, language: grammar };
  } catch {
    return { html: escapeHtml(code), language: null };
  }
}

/**
 * Split highlighted HTML into one HTML string per line, re-opening at the
 * start of each line whichever spans were open at the end of the previous —
 * a block comment or a template string runs across lines, and a line-numbered
 * fence wraps every line in an element of its own.
 */
export function splitHighlightedLines(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let current = '';
  const tokens = html.split(/(<span[^>]*>|<\/span>)/);
  for (const token of tokens) {
    if (token === '') continue;
    if (token.startsWith('<span')) {
      open.push(token);
      current += token;
      continue;
    }
    if (token === '</span>') {
      open.pop();
      current += token;
      continue;
    }
    const parts = token.split('\n');
    for (let i = 0; i < parts.length; i++) {
      current += parts[i];
      if (i < parts.length - 1) {
        lines.push(current + '</span>'.repeat(open.length));
        current = open.join('');
      }
    }
  }
  lines.push(current + '</span>'.repeat(open.length));
  return lines;
}

/**
 * COLOUR WHAT THE BASH GRAMMAR LEAVES PLAIN. highlight.js colours a shell
 * command's built-ins (`ls`, `echo`), strings and variables, so `npm run dev` or
 * `python3 scrape.py --pages 40` came out with no colour at all — and the user
 * (2026-11-27) asked for the command "bordered and colored". This adds three
 * marks to the text highlight.js left outside its own spans: the program at the
 * start of each command (after `&&`, `||`, `|`, `;`, `(`) as a function, its
 * flags (`--pages`, `-q`) as attributes, a bare number as a number, and a
 * leading `NAME=value` as a variable.
 *
 * Input is highlight.js output (escaped text + its class spans); every word this
 * wraps is made only of `[A-Za-z0-9_./~@+:=,-]`, and entities (`&amp;`, `&quot;`)
 * are never split, so the result is as safe to set as HTML as what came in.
 */
export function colourShellCommand(html: string): string {
  let depth = 0;
  let expectCommand = true;
  let afterRedirect = false;
  const wrap = (cls: string, w: string) => `<span class="${cls}">${w}</span>`;
  const out: string[] = [];
  for (const token of html.split(/(<span[^>]*>|<\/span>)/)) {
    if (token === '') continue;
    if (token.startsWith('<span')) {
      // highlight.js already named this one (`echo`, a string, `$VAR`): it is the command.
      if (depth === 0 && expectCommand) expectCommand = false;
      depth += 1;
      out.push(token);
      continue;
    }
    if (token === '</span>') {
      depth = Math.max(0, depth - 1);
      out.push(token);
      continue;
    }
    if (depth > 0) {
      out.push(token);
      continue;
    }
    out.push(
      token.replace(
        /(&[a-z#0-9]+;)|([|;()]+)|(\s+)|([A-Za-z0-9_./~@+:=,-]+)|(.)/g,
        (m, ent, sep, ws, word) => {
          if (ent !== undefined) {
            if (ent === '&amp;') expectCommand = true;
            else if (ent === '&gt;' || ent === '&lt;') afterRedirect = true;
            return m;
          }
          if (sep !== undefined) {
            if (/[|;(]/.test(sep)) expectCommand = true;
            return m;
          }
          if (ws !== undefined) return m;
          if (word !== undefined) {
            if (afterRedirect) {
              afterRedirect = false;
              return m;
            }
            if (expectCommand && /^[A-Za-z_][A-Za-z0-9_]*=/.test(word))
              return wrap('hljs-variable', word);
            if (expectCommand) {
              expectCommand = false;
              return wrap('hljs-built_in', word);
            }
            if (/^--?[A-Za-z]/.test(word)) return wrap('hljs-attr', word);
            if (/^\d+(\.\d+)?$/.test(word)) return wrap('hljs-number', word);
            return m;
          }
          return m;
        },
      ),
    );
  }
  return out.join('');
}
