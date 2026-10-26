/**
 * The overview panel's two building blocks: a card (a bold title, sometimes a
 * readout and a disclosure chevron beside it) and a row (a 16px icon, a line
 * of text, an optional muted word on the right and an optional line under).
 * Every card is made of these, so the five of them cannot drift apart.
 */
import { IconChevronRight } from '@bobble/ui';
import type { ReactNode } from 'react';

export function OverviewCard({
  title,
  meta,
  metaTone,
  expanded,
  onToggle,
  testid,
  children,
}: {
  title: string;
  /** A readout on the right of the title: "62%", "1 running". */
  meta?: ReactNode;
  metaTone?: 'warn' | 'danger';
  /** With `onToggle`, the whole head is a disclosure button. */
  expanded?: boolean;
  onToggle?: () => void;
  testid: string;
  children?: ReactNode;
}) {
  const head = (
    <>
      <span className="pd-overview-card-title">{title}</span>
      {meta !== undefined ? (
        <span className="pd-overview-card-meta" data-tone={metaTone}>
          {meta}
        </span>
      ) : null}
      {onToggle !== undefined ? (
        <span className="pd-overview-chevron" data-open={expanded === true} aria-hidden>
          <IconChevronRight size={14} />
        </span>
      ) : null}
    </>
  );
  return (
    <section className="pd-overview-card" data-testid={testid} aria-label={title}>
      {onToggle !== undefined ? (
        <button
          type="button"
          className="pd-overview-card-head pd-overview-card-head--button pd-focusable"
          aria-expanded={expanded === true}
          onClick={onToggle}
          data-testid={`${testid}-toggle`}
        >
          {head}
        </button>
      ) : (
        <div className="pd-overview-card-head">{head}</div>
      )}
      {children}
    </section>
  );
}

export function OverviewRow({
  icon,
  text,
  side,
  sub,
  onClick,
  title,
  control,
  disabled,
  testid,
}: {
  icon: ReactNode;
  text: ReactNode;
  /** A muted word or path on the right of the line. */
  side?: ReactNode;
  /** A muted line under the text. */
  sub?: ReactNode;
  onClick?: () => void;
  /** The tooltip: the full path when the row shows a short one. */
  title?: string;
  /** A control on the far right (a switch); the row itself is then not a button. */
  control?: ReactNode;
  /**
   * The control cannot be used here (a model that cannot see): the whole row
   * greys with its switch — icon and words too, not the switch alone.
   */
  disabled?: boolean;
  testid?: string;
}) {
  const body = (
    <>
      <span className="pd-overview-row-icon" aria-hidden>
        {icon}
      </span>
      <span className="pd-overview-row-main">
        <span className="pd-overview-row-line">
          <span className="pd-overview-row-text">{text}</span>
          {side !== undefined && side !== null ? (
            <span className="pd-overview-row-side">{side}</span>
          ) : null}
        </span>
        {sub !== undefined && sub !== null ? (
          <span className="pd-overview-row-sub">{sub}</span>
        ) : null}
      </span>
      {control}
    </>
  );
  if (onClick !== undefined && control === undefined) {
    return (
      <button
        type="button"
        className="pd-overview-row pd-overview-row--button pd-focusable"
        onClick={onClick}
        title={title}
        data-testid={testid}
      >
        {body}
      </button>
    );
  }
  if (control !== undefined) {
    /* The whole row is the switch's target and lights on hover, the way the
       effort popover's Auto toggle does (the user, 2026-10-17). A click that
       lands on the switch itself is the switch's own. */
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: the switch inside is the keyboard target; the row only widens its pointer target
      <div
        className="pd-overview-row pd-overview-row--control"
        title={title}
        data-disabled={disabled === true ? 'true' : undefined}
        data-testid={testid}
        onClick={(e) => {
          const sw = e.currentTarget.querySelector<HTMLButtonElement>('.pd-switch');
          if (sw === null || sw.disabled || sw.contains(e.target as Node)) return;
          sw.click();
        }}
      >
        {body}
      </div>
    );
  }
  return (
    <div className="pd-overview-row" title={title} data-testid={testid}>
      {body}
    </div>
  );
}
