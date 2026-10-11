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
import { IconWarning } from '@pi-desktop/ui';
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
          <span className="pd-gs-n">{n}</span>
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
        <span>{live ? 'Now, in your browser' : 'What you’ll see in your browser'}</span>
        <span className="pd-gs-tag">Sketches of Google’s pages</span>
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
                <i className="pd-gs-avatar">Y</i>
                <span>
                  <b>You</b>
                  <em>you@gmail.com</em>
                </span>
                <Pointer />
              </div>
              <div className="pd-gs-account">
                <i className="pd-gs-avatar" data-tone="2">
                  W
                </i>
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
          title="“Google hasn’t verified this app”"
          sketch={
            <Browser>
              <span className="pd-gs-warn">
                <IconWarning size={11} />
              </span>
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
          title="Choose what Bobble can access"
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
          Tick what you want Bobble to use. Anything you leave unticked stays private.
        </Step>
      </ol>
    </figure>
  );
}
