import { clsx } from 'clsx';
import type { HTMLAttributes } from 'react';
import { forwardRef, useMemo } from 'react';
import { highlightCode, inferLanguage, splitHighlightedLines } from '../highlight.ts';
import { useCopyFeedback } from './copy-button.tsx';
import { IconCheck, IconCopy } from './icons.tsx';

export type ProseProps = HTMLAttributes<HTMLDivElement>;

/**
 * Prose container — spec-markdown.md. Voice/width from response tokens;
 * flavor rhythm lives in prose.css. W3 renders markdown into it.
 */
export const Prose = forwardRef<HTMLDivElement, ProseProps>(function Prose(
  { className, ...rest },
  ref,
) {
  return <div ref={ref} className={clsx('pd-prose', className)} {...rest} />;
});

export interface CodeBlockProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onCopy'> {
  code: string;
  language?: string;
  showLineNumbers?: boolean;
  onCopy?: (code: string) => void;
}

/**
 * Code block — spec-markdown.md. Claude's zero-width sticky copy rail adopted
 * for both flavors; panel chrome on the code theme's surface; line numbers are
 * copy-safe (attr() pseudo-content).
 *
 * SYNTAX HIGHLIGHTED, from the code theme. The fence is run through
 * highlight.js (see ../highlight.ts) and its `hljs-*` classes resolve to the
 * `--pd-syntax-*` variables in styles/syntax.css — the same variables the
 * canvas editor reads, so a fence and the file it came from agree, and the
 * Appearance settings' choice of theme lands here without this component
 * knowing a single colour. A `diff` fence gets the theme's added/removed row
 * tints. Pass pre-rendered `children` to skip all of it.
 */
export const CodeBlock = forwardRef<HTMLDivElement, CodeBlockProps>(function CodeBlock(
  { code, language: given, showLineNumbers = false, onCopy, className, children, ...rest },
  ref,
) {
  // A fence with no tag is named from its contents, when that is certain.
  const language = given !== undefined && given.trim() !== '' ? given : inferLanguage(code);
  const { copied, copy } = useCopyFeedback({ onCopy });
  const handleCopy = () => copy(code);

  const highlighted = useMemo(
    () => (children === undefined ? highlightCode(code, language) : null),
    [children, code, language],
  );
  const lines = useMemo(
    () =>
      highlighted !== null && showLineNumbers ? splitHighlightedLines(highlighted.html) : null,
    [highlighted, showLineNumbers],
  );

  /*
   * The HTML set below is highlight.js output: every character of the source
   * is escaped by it (or by escapeHtml for a plain fence), and the only markup
   * is `<span class="hljs-…">`. Nothing the model wrote reaches the DOM as
   * markup.
   */
  let body = children;
  if (body === undefined && highlighted !== null) {
    body =
      lines !== null ? (
        lines.map((line, index) => {
          const lineNumber = index + 1;
          return (
            <span
              key={lineNumber}
              className="pd-code-line"
              data-line-number={lineNumber}
              // biome-ignore lint/security/noDangerouslySetInnerHtml: highlight.js output — the source is fully escaped, the only markup is its own class spans
              dangerouslySetInnerHTML={{ __html: `${line}\n` }}
            />
          );
        })
      ) : (
        <span
          // biome-ignore lint/security/noDangerouslySetInnerHtml: highlight.js output — the source is fully escaped, the only markup is its own class spans
          dangerouslySetInnerHTML={{ __html: highlighted.html }}
        />
      );
  }

  /*
   * THE CARD'S HEAD: the type at the top left, the actions at the top right —
   * the shape of the reference the user sent (2026-09-17): "type in top left and
   * copy in top right". Always visible, not revealed on hover; the same head
   * the inline svg/html card wears (canvas InlineWidget), so a fence and a
   * drawing read as the same kind of thing.
   */
  return (
    <div
      ref={ref}
      className={clsx(
        'pd-code-block',
        highlighted?.language === 'diff' && 'pd-code-block--diff',
        className,
      )}
      data-language={highlighted?.language ?? undefined}
      {...rest}
    >
      <div className="pd-code-block-head">
        <span className="pd-code-block-lang">{language ?? ''}</span>
        <span className="pd-code-block-actions">
          {/* The default 28px square with a 16px glyph — the user (2026-09-21):
              the inline blocks' corner buttons were too small. */}
          <button
            type="button"
            className="pd-btn pd-btn--ghost pd-icon-btn pd-code-block-copy"
            aria-label={copied ? 'Copied' : 'Copy code'}
            title={copied ? 'Copied' : 'Copy'}
            onClick={handleCopy}
          >
            {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
          </button>
        </span>
      </div>
      <pre className="pd-scroll">
        <code className={highlighted !== null ? 'hljs' : undefined}>{body}</code>
      </pre>
    </div>
  );
});
