/**
 * WHAT GOOGLE WILL SHOW, ANNOTATED — before and while the sign-in is open.
 *
 * The user (2026-10-11): "can we embed the grant google permissions dialog …
 * so that we can annotate it … pointing arrows at the checkboxes … 'Choose
 * what you want bobble to have access to' … popups are associated with
 * sketchiness". Google refuses its sign-in inside an app's own web view (an
 * embedded browser is exactly what OAuth phishing uses, so Google blocks it),
 * so the real page stays in the person's own browser — and the annotation
 * comes here instead: three small sketches of Google's screens, in order,
 * each with an arrow at what to do and a line saying why. The first also
 * says how to know the page is really Google's (the address bar).
 *
 * Sketches, not copies: neutral wireframes, no Google marks, and labelled as
 * a sketch — they show where to look, not what Google's page looks like
 * pixel for pixel.
 */
import type { JSX, ReactNode } from 'react';

function Browser({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="pd-gsketch-browser" aria-hidden="true">
      <div className="pd-gsketch-bar">
        <span className="pd-gsketch-address">accounts.google.com</span>
      </div>
      <div className="pd-gsketch-page">{children}</div>
    </div>
  );
}

/** A grey line where text is; `w` is its width in percent. */
function Line({ w, strong = false }: { w: number; strong?: boolean }): JSX.Element {
  return <i className="pd-gsketch-line" data-strong={strong} style={{ width: `${w}%` }} />;
}

function Arrow(): JSX.Element {
  return (
    <svg className="pd-gsketch-arrow" viewBox="0 0 40 28" aria-hidden="true">
      <path d="M38 4 C 24 4, 14 10, 8 22" />
      <path d="M3 16 L8 23 L15 18" />
    </svg>
  );
}

export function GoogleConsentGuide({
  services,
  live,
}: {
  /** What Bobble asks for, in the person's words ("Gmail (read only)", "Calendar"). */
  services: readonly string[];
  /** The sign-in is open in the browser now. */
  live: boolean;
}): JSX.Element {
  const rows = services.length > 0 ? services.slice(0, 4) : ['Gmail'];
  return (
    <figure
      className="pd-gsketch"
      data-live={live ? 'true' : 'false'}
      data-testid="google-consent-guide"
    >
      <figcaption className="pd-gsketch-head">
        {live ? 'Now, in your browser:' : 'What you will see in your browser'}
        <span className="pd-gsketch-tag">a sketch of Google’s pages</span>
      </figcaption>
      <ol className="pd-gsketch-steps">
        <li>
          <Browser>
            <Line w={46} strong />
            <div className="pd-gsketch-account" data-pick="true">
              <i className="pd-gsketch-avatar" />
              <span>
                <Line w={70} />
                <Line w={50} />
              </span>
            </div>
            <div className="pd-gsketch-account">
              <i className="pd-gsketch-avatar" />
              <span>
                <Line w={60} />
                <Line w={44} />
              </span>
            </div>
            <span className="pd-gsketch-callout" data-at="account">
              <Arrow />
            </span>
          </Browser>
          <p>
            <b>Pick your account.</b> Check the address bar says <code>accounts.google.com</code> —
            that is how you know it is really Google.
          </p>
        </li>
        <li>
          <Browser>
            <span className="pd-gsketch-warn">!</span>
            <Line w={80} strong />
            <Line w={90} />
            <Line w={70} />
            <span className="pd-gsketch-link" data-pick="true">
              Advanced
            </span>
            <span className="pd-gsketch-callout" data-at="advanced">
              <Arrow />
            </span>
          </Browser>
          <p>
            <b>“Google hasn’t verified this app.”</b> Expected: the key is your own, not a published
            app. Choose <b>Advanced</b>, then continue.
          </p>
        </li>
        <li>
          <Browser>
            <Line w={74} strong />
            {rows.map((s) => (
              <span key={s} className="pd-gsketch-check" data-pick="true">
                <i className="pd-gsketch-box" />
                {s}
              </span>
            ))}
            <span className="pd-gsketch-callout" data-at="checks">
              <Arrow />
            </span>
            <span className="pd-gsketch-button">Continue</span>
          </Browser>
          <p>
            <b>Choose what Bobble can access.</b> Tick the boxes for what you want it to use — leave
            any unticked you would rather not share.
          </p>
        </li>
      </ol>
    </figure>
  );
}
