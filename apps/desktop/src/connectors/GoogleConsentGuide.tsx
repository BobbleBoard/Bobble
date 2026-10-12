/**
 * WHAT GOOGLE WILL SHOW, ANNOTATED — before and while the sign-in is open.
 *
 * The user (2026-10-11): "can we embed the grant google permissions dialog …
 * so that we can annotate it … pointing arrows at the checkboxes … 'Choose
 * what you want bobble to have access to' … popups are associated with
 * sketchiness". Google refuses its sign-in inside an app's own web view (an
 * embedded browser is exactly what OAuth phishing uses), so the real page
 * stays in the person's own browser — and the annotation comes here instead.
 *
 * Then (same day): the first version "seems pretty coarse". So: one step per
 * row, the sketch beside its words rather than three cramped columns; the
 * sketches carry real words at a small size instead of grey bars, hairline
 * edges, and ONE ringed target each with a fine arrow at it.
 *
 * Sketches, not copies: no Google marks, the wording abridged, and labelled as
 * sketches. They show where to look; the page that counts opens in the browser.
 */
import type { JSX, ReactNode } from 'react';

/** A browser window, small: traffic lights, the address with its padlock, the page. */
function Browser({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="pd-gs-browser" aria-hidden="true">
      <div className="pd-gs-chrome">
        <span className="pd-gs-lights">
          <i />
          <i />
          <i />
        </span>
        <span className="pd-gs-address">
          <svg viewBox="0 0 10 12" className="pd-gs-lock" aria-hidden="true">
            <path d="M2.5 5V3.6a2.5 2.5 0 0 1 5 0V5" />
            <rect x="1" y="5" width="8" height="6" rx="1.4" />
          </svg>
          accounts.google.com
        </span>
      </div>
      <div className="pd-gs-page">{children}</div>
    </div>
  );
}

/**
 * A glyph in a circle, centred by geometry: SVG with the text anchored at the
 * circle's middle (`dominant-baseline: central`), so a letter or digit sits
 * dead centre whatever the font's ascent says. The first version centred these
 * with CSS and the letters sat low and to one side (the user, 2026-10-12).
 */
function Disc({
  size,
  label,
  className,
}: {
  size: number;
  label: string;
  className: string;
}): JSX.Element {
  const r = size / 2;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
    >
      <circle cx={r} cy={r} r={r} />
      {/* Capitals ride above the font's central line: lift them half a pixel
          (measured: the letters' ink sat 0.5px low; digits sit true). */}
      <text
        x={r}
        y={/[A-Z]/.test(label) ? r - 0.5 : r}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {label}
      </text>
    </svg>
  );
}

/** The warning mark: a circle with an exclamation drawn on its exact centre line. */
function WarnDisc(): JSX.Element {
  return (
    <svg className="pd-gs-warn" width="15" height="15" viewBox="0 0 15 15" aria-hidden="true">
      <circle cx="7.5" cy="7.5" r="7.5" />
      <path d="M7.5 4v4.4" />
      <circle className="pd-gs-warn-dot" cx="7.5" cy="10.9" r="0.95" />
    </svg>
  );
}

/** A fine arrow pointing left at what to press, laid at the end of its row. */
function Pointer({ side = 'right' }: { side?: 'right' | 'left' }): JSX.Element {
  return (
    <svg className="pd-gs-pointer" data-side={side} viewBox="0 0 26 12" aria-hidden="true">
      <path d="M25 6H5" />
      <path d="M9.5 1.8L4.2 6l5.3 4.2" />
    </svg>
  );
}

function Step({
  n,
  title,
  children,
  sketch,
}: {
  n: number;
  title: ReactNode;
  children: ReactNode;
  sketch: JSX.Element;
}): JSX.Element {
  return (
    <li className="pd-gs-step">
      {sketch}
      <div className="pd-gs-words">
        <p className="pd-gs-title">
          <Disc size={16} label={String(n)} className="pd-gs-n" />
          {title}
        </p>
        <p className="pd-gs-body">{children}</p>
      </div>
    </li>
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
  const rows = services.length > 0 ? services.slice(0, 3) : ['Gmail (read only)'];
  return (
    <figure
      className="pd-gs"
      data-live={live ? 'true' : 'false'}
      data-testid="google-consent-guide"
    >
      <figcaption className="pd-gs-head">
        <span className="pd-gs-head-title">
          {live ? 'Now, in your browser' : 'Sign in opens Google’s page in your browser'}
        </span>
        <span className="pd-gs-head-sub">
          {live
            ? 'Bobble finishes on its own as soon as you press Continue there.'
            : 'Click Sign in with Google below and it opens straight away. Bobble finishes on its own once you press Continue there.'}
        </span>
      </figcaption>
      <ol className="pd-gs-steps">
        <Step
          n={1}
          title="Pick your account"
          sketch={
            <Browser>
              <p className="pd-gs-h">Choose an account</p>
              <p className="pd-gs-sub">to continue to your project</p>
              <div className="pd-gs-account" data-target="true">
                <Disc size={13} label="Y" className="pd-gs-avatar" />
                <span>
                  <b>You</b>
                  <em>you@gmail.com</em>
                </span>
                <Pointer />
              </div>
              <div className="pd-gs-account">
                <Disc size={13} label="W" className="pd-gs-avatar pd-gs-avatar-2" />
                <span>
                  <b>Work</b>
                  <em>you@work.com</em>
                </span>
              </div>
            </Browser>
          }
        >
          Check the address bar says <code>accounts.google.com</code> — that is how you know the
          page is really Google’s.
        </Step>
        <Step
          n={2}
          title="The “not verified” warning"
          sketch={
            <Browser>
              <WarnDisc />
              <p className="pd-gs-h">Google hasn’t verified this app</p>
              <p className="pd-gs-sub">You’ve been given access to an app that’s being tested.</p>
              <div className="pd-gs-actions">
                <span className="pd-gs-link">Advanced</span>
                <Pointer side="left" />
                <span className="pd-gs-btn" data-target="true">
                  Continue
                </span>
              </div>
            </Browser>
          }
        >
          Expected: the key is your own, not a published app. Choose <b>Continue</b> — or{' '}
          <b>Advanced</b>, then go on to your project.
        </Step>
        <Step
          n={3}
          title="Tick what Bobble may use"
          sketch={
            <Browser>
              <p className="pd-gs-h">Your project wants access to your account</p>
              <p className="pd-gs-sub">Select what it can access</p>
              <div className="pd-gs-checks" data-target="true">
                {rows.map((s) => (
                  <span key={s} className="pd-gs-check">
                    <i />
                    {s}
                  </span>
                ))}
                <Pointer />
              </div>
              <div className="pd-gs-actions">
                <span className="pd-gs-link" data-muted="true">
                  Cancel
                </span>
                <span className="pd-gs-btn">Continue</span>
              </div>
            </Browser>
          }
        >
          Anything you leave unticked stays private. To change it later, sign in again.
        </Step>
      </ol>
    </figure>
  );
}
