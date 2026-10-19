/**
 * THE EMPTY ROOM, SHARED BY EVERY WORKSPACE EDITOR — Image, Video and Audio.
 *
 * One column centred above the composer: the Fraunces title, a line saying
 * what to do, a few compact starting cards and a quiet row of extra ways in.
 *
 * The cards replace the first editor's big white tiles, where a tiny icon sat
 * alone in a plate and the words floated underneath it — the user called that
 * "an absolute mess" on sight. Each card is now one object: a 24 px icon
 * on a small plate, with the title (14/500, primary ink) and its line (13,
 * secondary) INSIDE the card, as tall as its words. The cards sit in an even
 * grid — every column as wide as the widest card needs, no wider — so the set
 * reads as a block centred above the composer whatever words a workspace uses.
 *
 * The API is data, so a workspace only says what its cards are:
 *
 *   <EditorStart
 *     title="Start a video"
 *     line="Describe a shot below, or drop in a clip to trim and join."
 *     cards={[{ id: 'shot', icon: <IconVideo size={24} />, title: 'Describe a shot',
 *               line: 'One subject, one action, one place', onPick }]}
 *     actions={<EditorStartAction icon={…} onClick={…}>All presets</EditorStartAction>}
 *     bottom={composerClearance}
 *   />
 *
 * Two or four cards make two columns, three or more than four make three, one
 * makes one; a room too narrow for that stacks them (a container query, so it
 * answers to the room's width with the sidebar open or closed, not the window's).
 */
import { clsx } from 'clsx';
import type { CSSProperties, JSX, ReactNode } from 'react';

export interface StartCard {
  /** Stable id; also names the card's test id (`<testid>-<id>` by default). */
  readonly id: string;
  /** An icon from the app's set, drawn at 24 px on the card's plate. */
  readonly icon: ReactNode;
  readonly title: string;
  /** One short line under the title: what the card starts. */
  readonly line: string;
  readonly onPick: () => void;
  /** Overrides the default test id. */
  readonly testid?: string;
}

/** How many columns a set of cards takes: an even grid, never a lone orphan row of one. */
export function startColumns(count: number): number {
  if (count <= 1) return 1;
  if (count === 2 || count === 4) return 2;
  return 3;
}

export function EditorStart({
  title,
  line,
  cards,
  actions,
  bottom,
  testid = 'editor-start',
  cardTestid = 'editor-starter',
}: {
  title: string;
  line: string;
  cards: readonly StartCard[];
  /** The quiet row under the cards — EditorStartAction buttons. */
  actions?: ReactNode;
  /** The composer's clearance under the room, in px: the column centres above it. */
  bottom: number;
  testid?: string;
  /** Prefix of each card's test id. */
  cardTestid?: string;
}): JSX.Element {
  return (
    <div className="ed-start" data-testid={testid} style={{ bottom }}>
      <h2 className="pd-display-l ed-start-title">{title}</h2>
      <p className="ed-start-line">{line}</p>
      {cards.length > 0 ? (
        <div
          className="ed-start-cards"
          style={{ '--ed-start-cols': startColumns(cards.length) } as CSSProperties}
        >
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              className="ed-start-card pd-focusable"
              data-testid={c.testid ?? `${cardTestid}-${c.id}`}
              onClick={c.onPick}
            >
              <span className="ed-start-card-icon" aria-hidden="true">
                {c.icon}
              </span>
              <span className="ed-start-card-text">
                <span className="ed-start-card-title">{c.title}</span>
                <span className="ed-start-card-line">{c.line}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {actions !== undefined ? <div className="ed-start-actions">{actions}</div> : null}
    </div>
  );
}

/** One quiet way in under the cards: an icon and a few words. `strong` is the primary ink. */
export function EditorStartAction({
  icon,
  children,
  onClick,
  testid,
  strong = false,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick: () => void;
  testid?: string;
  strong?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      className={clsx('ed-start-action pd-focusable', strong && 'ed-start-action--strong')}
      data-testid={testid}
      onClick={onClick}
    >
      {icon !== undefined ? (
        <span className="ed-start-action-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {children}
    </button>
  );
}
