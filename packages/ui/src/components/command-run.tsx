/**
 * A COMMAND AND WHAT IT PRINTED — the one way a shell (or python) call is shown,
 * in the chat's activity chain and in the canvas's Background tasks panel.
 *
 * The user (2026-11-27): "code blocks should still be bordered and colored, maybe
 * you show output below it uncolored without any code block, that can be how it
 * shows in chat too, instead of errors and outputs in a merged block with a -----
 * between them."
 *
 * So the command is CODE: a bordered block, highlighted from the code theme like
 * any fence (highlight.js classes → the `--pd-syntax-*` variables). What it
 * printed is TEXT: plain mono under the block, no frame, no syntax colour — an
 * error is printed output too and reads the same way, under the command that
 * produced it. A live command's output follows its newest line and ends in a
 * caret, so "printed nothing yet" and "finished with nothing" differ.
 */
import { clsx } from 'clsx';
import { useEffect, useMemo, useRef } from 'react';
import { colourShellCommand, highlightCode } from '../highlight.ts';

export interface CommandRunProps {
  command?: string;
  output?: string;
  /** `bash` (the default) or `python` — the command block's grammar. */
  language?: 'bash' | 'python';
  /** Still running: the output follows its end and shows a caret. */
  live?: boolean;
  /** Shown when there is no output and the command is not running. */
  emptyText?: string;
  className?: string;
}

export function CommandRun({
  command,
  output,
  language = 'bash',
  live = false,
  emptyText,
  className,
}: CommandRunProps) {
  const outRef = useRef<HTMLPreElement | null>(null);
  /* Follow the newest line while it runs — unless the reader scrolled up. */
  const stick = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `output` is the trigger; the element is read through the ref.
  useEffect(() => {
    if (!live) return;
    const el = outRef.current;
    if (el !== null && stick.current) el.scrollTop = el.scrollHeight;
  }, [live, output]);

  const hasCmd = command !== undefined && command.trim().length > 0;
  const hasOut = output !== undefined && output.length > 0;
  /*
   * highlight.js output: every character of the command is escaped by it (or by
   * escapeHtml when it gives up), and the only markup is its own class spans —
   * nothing the model wrote reaches the DOM as markup.
   */
  const html = useMemo(() => {
    if (!hasCmd) return '';
    const { html: h } = highlightCode(command ?? '', language);
    return language === 'bash' ? colourShellCommand(h) : h;
  }, [hasCmd, command, language]);
  if (!hasCmd && !hasOut && !live && emptyText === undefined) return null;
  return (
    <div className={clsx('pd-cmdrun', className)} data-live={live ? '' : undefined}>
      {hasCmd ? (
        <pre className="pd-cmdrun-code pd-scroll" data-language={language}>
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: highlight.js output, fully escaped */}
          <code dangerouslySetInnerHTML={{ __html: html }} />
        </pre>
      ) : null}
      {hasOut || live ? (
        <pre
          ref={outRef}
          className="pd-cmdrun-out pd-scroll"
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
          }}
        >
          {hasOut ? output : null}
          {live ? <span className="pd-term-caret" aria-hidden="true" /> : null}
        </pre>
      ) : emptyText !== undefined ? (
        <p className="pd-cmdrun-empty">{emptyText}</p>
      ) : null}
    </div>
  );
}
