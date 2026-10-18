/**
 * CONNECTING GOOGLE — through the Mac, with nothing to set up at Google.
 *
 * The user (2026-10-17): "we can't be asking a user to set up a google
 * anything, the point is simplicity and ease of use for this app, not asking
 * anyone to follow a tutorial". So the way in is the Mac's own: the Google
 * account goes into System Settings → Internet Accounts with Apple's sign-in
 * (verified by Google, one sheet), which puts Gmail, Google Calendar and
 * contacts into Mail, Calendar and Contacts — and Bobble reads them there
 * through the Apple apps connector. Nothing new is granted to anything, and
 * there is no Bobble app on Google's side to explain.
 *
 * A Google key of one's own (direct Drive, Docs, Sheets and Tasks; writing)
 * stays, folded under Advanced: offered, never asked for.
 */
import { enableApisUrl } from '@pi-desktop/google-workspace/scopes';
import {
  GOOGLE_SERVICES,
  type GoogleAccess,
  type GoogleService,
} from '@pi-desktop/google-workspace/tool-names';
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IconCheck,
  IconCopy,
  IconExternal,
  IconGlobe,
  IconLock,
  IconMonitor,
  SegmentedControl,
  Spinner,
} from '@pi-desktop/ui';
import { type DragEvent, type JSX, type ReactNode, useEffect, useRef, useState } from 'react';
import { topicForGoogleSignIn } from '../../electron/explain/explain-topic';
import { cx } from '../onboarding/cx';
import {
  PermissionHelpPanel,
  PermissionHelpToggle,
  usePermissionHelp,
} from '../permissions/PermissionHelp';
import { useSettingsStore } from '../state/settings-store';
import {
  GOOGLE_SERVICE_LABELS,
  googleThroughMac,
  listWords,
  turnOnGoogleThroughMac,
  useAppConnectorsStore,
} from './app-connectors';
import { GoogleConsentGuide } from './GoogleConsentGuide';

const LINK = {
  project: 'https://console.cloud.google.com/projectcreate',
  audience: 'https://console.cloud.google.com/auth/audience',
  clients: 'https://console.cloud.google.com/auth/clients',
  connections: 'https://myaccount.google.com/connections',
} as const;

/**
 * The name the person gives their key. Google's sign-in page says "<this> wants
 * access to your Google Account" and lists the key's own (their own) email as
 * the developer — so the "app" Google asks about reads as what it is: them, on
 * this Mac (the user, 2026-10-17: make sure it is never "wrongly implied that
 * this data is going somewhere else").
 */
export const SUGGESTED_APP_NAME = 'Bobble on this Mac';

function Step({
  n,
  done,
  title,
  folded = false,
  children,
}: {
  n: number;
  done: boolean;
  title: string;
  /** A finished step shows its title only — the sheet stays short once a key is in. */
  folded?: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <li className="flex gap-3" data-testid={`google-step-${n}`} data-done={done}>
      <span
        className={cx(
          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-caption font-medium tabular-nums',
          done ? 'bg-accent-primary text-text-on-accent' : 'bg-bg-inset text-text-secondary',
        )}
        aria-hidden="true"
      >
        {done ? <IconCheck size={12} /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-text-primary">{title}</p>
        {folded ? null : (
          <div className="mt-1 flex flex-col gap-2 text-footnote text-text-muted">{children}</div>
        )}
      </div>
    </li>
  );
}

function OpenLink({ url, children, testid }: { url: string; children: ReactNode; testid: string }) {
  const openLink = useAppConnectorsStore((s) => s.openLink);
  // The wrapper carries the optical offset (`.pd-btn` resets its own margin),
  // so the ghost button's label lines up with the step's text.
  return (
    <span className="-ml-2.5 self-start">
      <Button variant="ghost" size="sm" onClick={() => openLink(url)} data-testid={testid}>
        {children}
        <IconExternal size={14} />
      </Button>
    </span>
  );
}

/** The name to type, with a copy button (the person's click, never a probe's). */
function NameChip(): JSX.Element {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-bg-inset py-0.5 pr-0.5 pl-2 align-middle">
      <strong className="font-medium text-text-primary">{SUGGESTED_APP_NAME}</strong>
      <Button
        variant="ghost"
        size="sm"
        aria-label={copied ? 'Copied' : 'Copy the name'}
        data-testid="google-copy-name"
        onClick={() => {
          void navigator.clipboard?.writeText(SUGGESTED_APP_NAME).then(() => setCopied(true));
        }}
      >
        {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
      </Button>
    </span>
  );
}

/**
 * WHERE THE DATA GOES, said before Google's page says anything. Everyone has
 * seen "<app> wants access to your Google Account" a hundred times and knows
 * what it means: that company gets your data. Here the app is the person's own
 * key and the only place the data goes is this Mac — each line below is a fact
 * of the code (loopback sign-in, safeStorage, no server), not a reassurance.
 */
function DataPath({ compact }: { compact: boolean }): JSX.Element {
  if (compact) {
    return (
      <p className="flex items-center gap-2 text-text-secondary" data-testid="google-data-path">
        <IconLock size={14} />
        Connected on this Mac only. Nothing reaches Bobble’s makers or anyone else.
      </p>
    );
  }
  return (
    <section
      className="flex flex-col gap-2.5 rounded-lg bg-bg-inset px-4 py-3"
      data-testid="google-data-path"
      aria-label="Where your Google data goes"
    >
      <p className="m-0 font-medium text-text-primary">
        Your data goes from Google to this Mac, and nowhere else.
      </p>
      <div className="flex items-center gap-2 text-text-primary" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-bg-raised px-2 py-1 shadow-[var(--pd-shadow-hairline)]">
          <IconGlobe size={14} />
          Google
        </span>
        <span className="text-text-muted">⟶</span>
        <span className="inline-flex items-center gap-1.5 rounded-md bg-bg-raised px-2 py-1 shadow-[var(--pd-shadow-hairline)]">
          <IconMonitor size={14} />
          This Mac
        </span>
      </div>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-text-secondary">
        <li>
          Google’s page will say <b>{SUGGESTED_APP_NAME}</b> wants access. That is the key you make
          here, and the developer it lists is your own email.
        </li>
        <li>
          Signing in finishes on this Mac, and the pass Google gives back stays in its Keychain.
          Bobble has no server, so nothing reaches Bobble’s makers or anyone else.
        </li>
        <li>You can take access back at any time, in Bobble or in your Google Account.</li>
      </ul>
      <OpenLink url={LINK.connections} testid="google-open-connections">
        Your Google Account’s connected apps
      </OpenLink>
    </section>
  );
}

/**
 * THE WAY IN: two things, both the Mac's own. The account is there (Apple's
 * Internet Accounts), and Bobble may read Mail, Calendar and Contacts. The
 * account check reads Mail only once Bobble may — never as a surprise prompt
 * on opening the sheet.
 */
function MacRoute(): JSX.Element {
  const apple = useSettingsStore((s) => s.settings.appleApps);
  const reading = googleThroughMac(apple);
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [asked, setAsked] = useState(false);

  const check = async () => {
    setChecking(true);
    try {
      const res = await window.piDesktop.invoke('apple:google-accounts', undefined);
      setAccounts(res.accounts);
    } catch {
      setAccounts([]);
    } finally {
      setChecking(false);
    }
  };
  // Already reading Mail: look for the account straight away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per open, on the reading state
  useEffect(() => {
    if (reading) void check();
  }, [reading]);

  const found = accounts !== null && accounts.length > 0;
  return (
    <ol className="m-0 flex list-none flex-col gap-5 p-0" data-testid="google-mac-route">
      <Step n={1} done={found} title="Your Google account on this Mac">
        {found ? (
          <p className="flex items-center gap-1.5 text-text-secondary" data-testid="google-found">
            <IconCheck size={13} />
            {listWords(accounts ?? [])} in Mail.
          </p>
        ) : (
          <>
            <p>
              Add it once in the Mac’s settings, with Apple’s own Google sign-in. If your Gmail is
              already in the Mail app, this is done.
            </p>
            <span className="-ml-2.5 self-start">
              <Button
                variant="ghost"
                size="sm"
                data-testid="google-add-to-mac"
                onClick={() =>
                  void window.piDesktop.invoke('apple:open-pane', { pane: 'internet-accounts' })
                }
              >
                Add Google to this Mac
                <IconExternal size={14} />
              </Button>
            </span>
          </>
        )}
      </Step>
      <Step n={2} done={reading && found} title="Let Bobble read it">
        {reading ? (
          <div className="flex flex-col items-start gap-1.5">
            <p
              className="flex items-center gap-1.5 text-text-secondary"
              data-testid="google-reading"
            >
              <IconCheck size={13} />
              On: ask about your mail, calendar or contacts in any chat.
            </p>
            {found ? null : (
              <span className="-ml-2.5">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={checking}
                  onClick={() => void check()}
                  data-testid="google-check-again"
                >
                  {checking ? 'Looking…' : 'Look again'}
                </Button>
              </span>
            )}
            {accounts !== null && !found && !checking ? (
              <p className="text-text-muted" data-testid="google-not-found">
                No Google account in Mail yet. Add it in step 1, then look again.
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col items-start gap-1.5">
            <p>
              Bobble reads Gmail, Google Calendar and contacts through Mail, Calendar and Contacts.
              The Mac asks you once for each.
            </p>
            <span className="-ml-2.5">
              <Button
                variant="ghost"
                size="sm"
                disabled={asked}
                data-testid="google-read-mac-apps"
                onClick={() => {
                  setAsked(true);
                  void (async () => {
                    await turnOnGoogleThroughMac();
                    await window.piDesktop
                      .invoke('apple:check-access', { apps: ['mail', 'calendar', 'contacts'] })
                      .catch(() => undefined);
                    await check();
                    setAsked(false);
                  })();
                }}
              >
                Turn on Mail, Calendar and Contacts
              </Button>
            </span>
          </div>
        )}
      </Step>
    </ol>
  );
}

export function GoogleSetupDialog(): JSX.Element | null {
  const open = useAppConnectorsStore((s) => s.googleSetupOpen);
  const close = useAppConnectorsStore((s) => s.closeGoogleSetup);
  const status = useAppConnectorsStore((s) => s.google);
  const error = useAppConnectorsStore((s) => s.googleError);
  const busy = useAppConnectorsStore((s) => s.googleBusy);
  const setClient = useAppConnectorsStore((s) => s.setGoogleClient);
  const clearClient = useAppConnectorsStore((s) => s.clearGoogleClient);
  const signIn = useAppConnectorsStore((s) => s.signIn);
  const cancelSignIn = useAppConnectorsStore((s) => s.cancelSignIn);
  const signOut = useAppConnectorsStore((s) => s.signOut);
  const settings = useSettingsStore((s) => s.settings.googleWorkspace);
  const [services, setServices] = useState<GoogleService[]>(settings.services);
  const [access, setAccess] = useState<GoogleAccess>(settings.access);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Mounted once, at the app's root: learn the sign-in state for every surface.
  useEffect(() => {
    void useAppConnectorsStore.getState().refresh();
  }, []);

  // A fresh open starts from what Settings holds.
  useEffect(() => {
    if (open) {
      setServices(settings.services);
      setAccess(settings.access);
    }
  }, [open, settings.services, settings.access]);

  const hasClient = status?.hasClient === true;
  const signedIn = status?.signedIn === true;
  const signingIn = busy === 'sign-in';
  const help = usePermissionHelp();
  // What Google's page will list, in the person's words.
  const askedFor = services.map((s) =>
    s === 'mail' && (settings.mailReadOnly || access === 'read')
      ? 'Gmail (read only)'
      : access === 'read'
        ? `${GOOGLE_SERVICE_LABELS[s]} (read only)`
        : GOOGLE_SERVICE_LABELS[s],
  );

  const readFile = async (file: File | undefined) => {
    if (file === undefined) return;
    await setClient(await file.text());
  };
  const onDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDragging(false);
    void readFile(e.dataTransfer.files[0]);
  };
  const toggle = (s: GoogleService) =>
    setServices((cur) =>
      GOOGLE_SERVICES.filter((x) => (x === s ? !cur.includes(s) : cur.includes(x))),
    );

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : close())}>
      <DialogContent
        data-testid="google-setup"
        className="pdc-dialog"
        style={{ width: 'min(600px, calc(100vw - 32px))' }}
      >
        <DialogHeader>
          <div className="min-w-0">
            <DialogTitle>Connect Google</DialogTitle>
            <DialogDescription>
              {signedIn
                ? `Connected with your own key as ${status?.account ?? 'your Google account'}.`
                : 'Through this Mac’s own Mail, Calendar and Contacts. Nothing to set up at Google.'}
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          {signedIn ? null : <MacRoute />}
          <p className="flex items-center gap-2 text-text-secondary" data-testid="google-data-line">
            <IconLock size={14} />
            Read on this Mac, and nowhere else.
          </p>
          {signedIn ? null : (
            <p className="text-footnote text-text-muted" data-testid="google-drive-line">
              Google Drive: with Google Drive for desktop installed, its files are folders on this
              Mac that Bobble can open.
            </p>
          )}
          <details
            className="group rounded-lg bg-bg-inset px-4 py-3"
            open={signedIn || hasClient}
            data-testid="google-advanced"
          >
            <summary className="pd-focusable cursor-pointer text-footnote text-text-secondary">
              Advanced: your own Google Cloud key
            </summary>
            <div className="mt-3 flex flex-col gap-4">
              <DataPath compact={signedIn} />
              <ol className="m-0 flex list-none flex-col gap-5 p-0">
                <Step n={1} done={hasClient} folded={hasClient} title="Make a Google Cloud project">
                  <p>Any name will do. It is yours; nothing is shared with Bobble.</p>
                  <OpenLink url={LINK.project} testid="google-open-project">
                    Open Google Cloud
                  </OpenLink>
                </Step>
                <Step n={2} done={hasClient} folded={hasClient} title="Turn on the Google APIs">
                  <p>
                    One page turns on Gmail, Calendar, Drive, Docs, Sheets, Tasks and People for
                    that project.
                  </p>
                  <OpenLink
                    url={enableApisUrl(services.length > 0 ? services : [...GOOGLE_SERVICES])}
                    testid="google-open-apis"
                  >
                    Turn on the APIs
                  </OpenLink>
                </Step>
                <Step
                  n={3}
                  done={hasClient}
                  folded={hasClient}
                  title="Name it, and let yourself sign in"
                >
                  <p>
                    In Google Auth Platform press Get started. For the app name type <NameChip />{' '}
                    and choose your own email: Google’s sign-in page shows both, so it is plain the
                    app is you. Then under Audience choose External and press Publish app (or add
                    yourself as a test user — Google then signs Bobble out every 7 days). A company
                    account can choose Internal instead.
                  </p>
                  <OpenLink url={LINK.audience} testid="google-open-audience">
                    Open Audience
                  </OpenLink>
                </Step>
                <Step n={4} done={hasClient} title="Make a Desktop app key and bring it here">
                  {hasClient ? null : (
                    <>
                      <p>
                        In Clients press Create client, choose{' '}
                        <strong className="text-text-secondary">Desktop app</strong>, then download
                        its JSON and drop it below.
                      </p>
                      <OpenLink url={LINK.clients} testid="google-open-clients">
                        Open Clients
                      </OpenLink>
                    </>
                  )}
                  {hasClient ? (
                    <div
                      className="flex items-center justify-between gap-3 rounded-lg bg-bg-inset px-3 py-2"
                      data-testid="google-key-added"
                    >
                      <span className="text-text-secondary">
                        Key added
                        {status?.projectId !== undefined ? ` · project ${status.projectId}` : ''}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void clearClient()}
                        data-testid="google-remove-key"
                      >
                        Remove
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className={cx(
                        'pd-focusable flex h-16 w-full items-center justify-center rounded-lg border border-dashed text-footnote transition-colors',
                        dragging
                          ? 'border-border-focus bg-accent-subtle text-text-primary'
                          : 'border-border-default bg-bg-inset text-text-muted hover:text-text-secondary',
                      )}
                      onClick={() => fileRef.current?.click()}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragging(true);
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={onDrop}
                      data-testid="google-key-drop"
                    >
                      {busy === 'client' ? (
                        <Spinner size={16} />
                      ) : (
                        'Drop the key’s .json here, or click to choose it'
                      )}
                    </button>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      void readFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    data-testid="google-key-file"
                  />
                  {hasClient ? null : error !== null ? (
                    <p
                      className="text-status-danger-fg"
                      role="alert"
                      data-testid="google-setup-error"
                    >
                      {error}
                    </p>
                  ) : null}
                </Step>
                <Step n={5} done={signedIn} title="Sign in">
                  <fieldset className="m-0 flex flex-wrap gap-x-4 gap-y-2 border-0 p-0">
                    <legend className="sr-only">Google services</legend>
                    {GOOGLE_SERVICES.map((s) => (
                      <span key={s} className="flex items-center gap-2 text-text-secondary">
                        <Checkbox
                          id={`google-service-${s}`}
                          checked={services.includes(s)}
                          onCheckedChange={() => toggle(s)}
                          data-testid={`google-service-${s}`}
                        />
                        <label htmlFor={`google-service-${s}`}>{GOOGLE_SERVICE_LABELS[s]}</label>
                      </span>
                    ))}
                  </fieldset>
                  <div className="flex flex-col items-start gap-1.5">
                    <SegmentedControl
                      aria-label="What Bobble may do"
                      data-testid="google-access"
                      value={access}
                      onValueChange={(v) => setAccess(v === 'read' ? 'read' : 'read-write')}
                      options={[
                        { value: 'read', label: 'Read only' },
                        { value: 'read-write', label: 'Read and write' },
                      ]}
                    />
                    <span>
                      {access === 'read'
                        ? 'Bobble can read; it never changes anything.'
                        : 'Drafts, events and uploads too. Sending always asks you first.'}
                    </span>
                  </div>
                  <GoogleConsentGuide services={askedFor} live={signingIn} />
                  <div className="flex flex-col gap-2">
                    <span className="flex items-center gap-1.5 text-text-secondary">
                      <PermissionHelpToggle open={help.open} onToggle={help.toggle} />
                      Questions about what Google will ask? Ask here.
                    </span>
                    {help.open ? (
                      <PermissionHelpPanel
                        topic={topicForGoogleSignIn(askedFor, settings.mailReadOnly)}
                        onClose={help.close}
                      />
                    ) : null}
                  </div>
                  {hasClient ? (
                    error !== null ? (
                      <p
                        className="text-status-danger-fg"
                        role="alert"
                        data-testid="google-setup-error"
                      >
                        {error}
                      </p>
                    ) : null
                  ) : null}
                  {signedIn && (status?.missing.length ?? 0) > 0 ? (
                    <p className="text-status-warning-fg" data-testid="google-missing">
                      Google did not allow{' '}
                      {listWords((status?.missing ?? []).map((m) => GOOGLE_SERVICE_LABELS[m]))}.
                      Sign in again and leave those boxes ticked on Google’s page.
                    </p>
                  ) : null}
                </Step>
              </ol>
              {signedIn ? null : (
                <span className="self-start">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!hasClient || services.length === 0 || signingIn}
                    onClick={() => void signIn(services, access)}
                    data-testid="google-sign-in"
                  >
                    {signingIn ? 'Waiting for Google…' : 'Sign in with Google'}
                  </Button>
                </span>
              )}
            </div>
          </details>
        </DialogBody>
        <DialogFooter>
          {signedIn ? (
            <>
              <Button
                variant="ghost"
                className="pd-dialog-footer-aside"
                disabled={busy !== null}
                onClick={() => void signOut()}
                data-testid="google-setup-sign-out"
              >
                Sign out
              </Button>
              <Button
                variant="secondary"
                disabled={services.length === 0 || signingIn}
                onClick={() => void signIn(services, access)}
                data-testid="google-sign-in"
              >
                {signingIn ? 'Waiting for Google…' : 'Sign in again'}
              </Button>
              <Button variant="primary" onClick={close} data-testid="google-setup-close">
                Done
              </Button>
            </>
          ) : (
            <>
              {signingIn ? (
                <>
                  <span
                    className="pd-dialog-footer-aside flex items-center gap-2 text-footnote text-text-muted"
                    data-testid="google-waiting"
                  >
                    <Spinner size={14} /> Waiting for Google in your browser…
                  </span>
                  <Button
                    variant="ghost"
                    onClick={() => void cancelSignIn()}
                    data-testid="google-cancel-sign-in"
                  >
                    Cancel
                  </Button>
                </>
              ) : null}
              <Button variant="primary" onClick={close} data-testid="google-setup-close">
                Done
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
