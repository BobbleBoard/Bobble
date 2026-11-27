/**
 * THE TWO APP CONNECTOR ROWS — Apple apps and Google Workspace — drawn the same
 * on onboarding's hands-on page, in Settings → Extensions and in the Connectors
 * page's detail (the user, 2026-10-09: "these two can be offered along with
 * computer use during onboarding"). The anatomy is ComputerUseStep's: a title,
 * one muted line, and an On/Off control on the right; what On reveals sits
 * under it. In a connector's detail the page header already carries the name
 * and the switch, so only what On reveals is drawn (`variant="detail"`).
 *
 * Controlled: each row takes its setting and an onChange, so onboarding can
 * hold a draft (written on finish) while Settings writes through at once.
 * Nothing here is a macOS permission: "Allow now" raises Automation's
 * questions on purpose, and Full Disk Access is something the person turns on
 * in System Settings — said in plain words, with the button to get there.
 */
import { APPLE_APPS, type AppleApp } from '@bobble/mac-connectors/tool-names';
import {
  Button,
  IconApps,
  IconCheck,
  IconExternal,
  IconPlus,
  SegmentedControl,
  Switch,
} from '@bobble/ui';
import { type JSX, useCallback, useEffect, useState } from 'react';
import type { AppleAccessResult } from '../../electron/apple/apple-contract';
import type { AppleAppsSettings } from '../../electron/settings/features/apple-apps-settings';
import type { GoogleWorkspaceSettings } from '../../electron/settings/features/google-workspace-settings';
import { useAppIconStore } from '../chat/app-icons';
import { cx } from '../onboarding/cx';
import { askForPermission } from '../permissions/permission-store';
import { useSettingsStore } from '../state/settings-store';
import {
  APPLE_APP_BUNDLES,
  APPLE_APP_LABELS,
  APPLE_APPS_ID,
  appleStatusLine,
  GOOGLE_WORKSPACE_ID,
  googleStatusLine,
  googleThroughMac,
  listWords,
  setAppleApps,
  setGoogleWorkspace,
  useAppConnectorsStore,
} from './app-connectors';

type Variant = 'onboarding' | 'settings' | 'detail';

function OnOff({
  label,
  on,
  onChange,
  testid,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  testid: string;
}): JSX.Element {
  return (
    // Its own box that never shrinks: a long line beside it wraps instead.
    <div className="shrink-0">
      <SegmentedControl
        aria-label={label}
        data-testid={testid}
        value={on ? 'on' : 'off'}
        onValueChange={(v) => onChange(v === 'on')}
        options={[
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
      />
    </div>
  );
}

function RowHead({
  title,
  line,
  control,
}: {
  title: string;
  line: string;
  control: JSX.Element;
}): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        <span className="block text-body font-medium text-text-primary">{title}</span>
        <span className="mt-0.5 block text-footnote text-text-muted">{line}</span>
      </div>
      {control}
    </div>
  );
}

/**
 * READ ONLY, A STRICT SWITCH, ON BY DEFAULT (the user, 2026-10-10: "a strict by
 * default read only toggle on messages and emails specifically"). On, the send
 * command does not exist for the model at all; off, it exists and every send
 * still asks first.
 */
function ReadOnlyRow({
  what,
  on,
  onChange,
  onLine,
  offLine,
  testid,
}: {
  what: string;
  on: boolean;
  onChange: (on: boolean) => void;
  onLine: string;
  offLine: string;
  testid: string;
}): JSX.Element {
  return (
    <div
      className="flex items-center justify-between gap-4 rounded-lg bg-bg-inset px-3 py-2.5"
      data-testid={`${testid}-row`}
      data-on={on ? 'true' : 'false'}
    >
      <div className="min-w-0 flex-1">
        <span className="block text-footnote font-medium text-text-primary">{what}: read only</span>
        <span className="mt-0.5 block text-footnote text-text-muted">{on ? onLine : offLine}</span>
      </div>
      <Switch
        checked={on}
        onCheckedChange={(v) => onChange(v === true)}
        aria-label={`${what} read only`}
        data-testid={testid}
      />
    </div>
  );
}

/** A line of text with an action at its end; the text wraps, the action never does. */
function LineWithAction({
  children,
  action,
  testid,
}: {
  children: string;
  action?: JSX.Element | null;
  testid?: string;
}): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-4">
      <p className="min-w-0 flex-1 text-footnote text-text-muted" data-testid={testid}>
        {children}
      </p>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** One app as a tile: its real icon (a neutral glyph until it loads), its name, ticked or not. */
function AppTile({
  app,
  on,
  onToggle,
}: {
  app: AppleApp;
  on: boolean;
  onToggle: () => void;
}): JSX.Element {
  const bundle = APPLE_APP_BUNDLES[app];
  const icon = useAppIconStore((s) => s.icons[bundle]);
  useEffect(() => {
    useAppIconStore.getState().ensure(bundle);
  }, [bundle]);
  return (
    <button
      type="button"
      aria-pressed={on}
      data-testid={`apple-app-${app}`}
      title={APPLE_APP_LABELS[app]}
      onClick={onToggle}
      className={cx(
        'pd-focusable relative flex min-w-0 flex-col items-center gap-1.5 rounded-lg px-1 pt-2.5 pb-2 text-caption transition-colors',
        on
          ? 'bg-accent-subtle text-text-primary'
          : 'text-text-muted hover:bg-bg-hover hover:text-text-secondary',
      )}
    >
      {on ? (
        <span
          className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent-primary text-text-on-accent"
          aria-hidden="true"
        >
          <IconCheck size={10} />
        </span>
      ) : null}
      <span className="flex h-9 w-9 items-center justify-center">
        {typeof icon === 'string' ? (
          <img
            src={icon}
            alt=""
            width={36}
            height={36}
            className={cx(!on && 'opacity-45 grayscale')}
          />
        ) : (
          <span
            className={cx(
              'flex h-8 w-8 items-center justify-center rounded-lg',
              on ? 'bg-bg-raised text-accent-primary' : 'bg-bg-inset',
            )}
          >
            <IconApps size={16} />
          </span>
        )}
      </span>
      <span className="max-w-full truncate">{APPLE_APP_LABELS[app]}</span>
    </button>
  );
}

/** The result of "Allow now", in words. Pure. */
export function allowNowLine(results: readonly AppleAccessResult[]): string {
  const ok = results.filter((r) => r.ok).map((r) => APPLE_APP_LABELS[r.app]);
  const no = results.filter((r) => !r.ok).map((r) => APPLE_APP_LABELS[r.app]);
  if (no.length === 0) return ok.length > 0 ? `Allowed: ${listWords(ok)}.` : 'Nothing to ask.';
  return (
    `${ok.length > 0 ? `Allowed: ${listWords(ok)}. ` : ''}macOS said no for ${listWords(no)} — ` +
    'turn them on in System Settings › Privacy & Security › Automation, under Bobble.'
  );
}

export function AppleAppsRow({
  value,
  onChange,
  variant,
}: {
  value: AppleAppsSettings;
  onChange: (next: AppleAppsSettings) => void;
  variant: Variant;
}): JSX.Element {
  const status = useAppConnectorsStore((s) => s.apple);
  const refresh = useAppConnectorsStore((s) => s.refresh);
  const [asking, setAsking] = useState(false);
  const [allowed, setAllowed] = useState<string | null>(null);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleApp = (app: AppleApp) => {
    const has = value.apps.includes(app);
    const apps = APPLE_APPS.filter((a) => (a === app ? !has : value.apps.includes(a)));
    onChange({ ...value, apps });
  };
  const allowNow = async () => {
    setAsking(true);
    try {
      const r = await window.piDesktop.invoke('apple:check-access', { apps: value.apps });
      setAllowed(allowNowLine(r.results));
    } finally {
      setAsking(false);
    }
  };
  const fda = status?.messagesHistory;

  return (
    <div className="flex flex-col gap-3" data-testid="app-row-apple">
      {variant === 'detail' ? null : (
        <RowHead
          title="Apple apps"
          line="Mail, Calendar, Contacts, Reminders, Notes and Messages on this Mac."
          control={
            <OnOff
              label="Apple apps"
              on={value.enabled}
              onChange={(on) =>
                onChange({
                  ...value,
                  enabled: on,
                  apps: on && value.apps.length === 0 ? [...APPLE_APPS] : value.apps,
                })
              }
              testid="apple-apps-switch"
            />
          }
        />
      )}
      {value.enabled ? (
        <div className="flex flex-col gap-3" data-testid="apple-apps-detail">
          <fieldset className="m-0 grid grid-cols-6 gap-1.5 border-0 p-0">
            <legend className="sr-only">Apple apps Bobble may use</legend>
            {APPLE_APPS.map((app) => (
              <AppTile
                key={app}
                app={app}
                on={value.apps.includes(app)}
                onToggle={() => toggleApp(app)}
              />
            ))}
          </fieldset>
          <LineWithAction
            action={
              <Button
                variant="secondary"
                size="sm"
                disabled={asking || value.apps.length === 0}
                onClick={() => void allowNow()}
                data-testid="apple-allow-now"
              >
                {asking ? 'Asking…' : 'Allow now'}
              </Button>
            }
          >
            {allowed ?? 'macOS asks once for each app, the first time Bobble uses it.'}
          </LineWithAction>
          {value.apps.includes('messages') ? (
            <LineWithAction
              testid="apple-fda-line"
              action={
                fda === 'readable' || fda === 'no-database' ? null : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      askForPermission('full-disk-access', {
                        context: 'read your Messages history',
                      })
                    }
                    data-testid="apple-open-fda"
                  >
                    Turn on
                  </Button>
                )
              }
            >
              {fda === 'readable'
                ? 'Messages history: Full Disk Access is on.'
                : fda === 'no-database'
                  ? 'Messages has not been set up on this Mac yet, so there is no history to read.'
                  : 'To read past messages, turn on Full Disk Access for Bobble in System Settings. It also lets commands Bobble runs read your other files.'}
            </LineWithAction>
          ) : null}
          {value.apps.includes('messages') ? (
            <ReadOnlyRow
              what="Messages"
              on={value.messagesReadOnly}
              onChange={(on) => onChange({ ...value, messagesReadOnly: on })}
              onLine="Bobble reads your chats but cannot send a message. A reply it writes is yours to send."
              offLine="Bobble may send a message, and asks you every time, showing the exact text."
              testid="apple-messages-read-only"
            />
          ) : null}
          {value.apps.includes('mail') ? (
            <p className="text-footnote text-text-muted" data-testid="apple-mail-read-only-line">
              Mail is read only: Bobble searches and reads it, and never sends.
            </p>
          ) : null}
        </div>
      ) : variant === 'detail' ? (
        <p className="text-footnote text-text-muted">
          Off. Turn it on with the switch above, then choose the apps.
        </p>
      ) : null}
    </div>
  );
}

/** Open the Mac's Internet Accounts, where Apple's Google sign-in adds an account. */
function openInternetAccounts(): void {
  void window.piDesktop.invoke('apple:open-pane', { pane: 'internet-accounts' });
}

/**
 * THE ACCOUNTS, RIGHT IN THE CONNECTOR. The user (2026-10-22): "be able to
 * manage active account(s) in a list right there in the connector with an
 * easy + add account button".
 *
 * The accounts are the Google ones the Mac holds (Mail's, by server name), plus
 * the one signed in with the person's own key when there is one. Add opens
 * the Mac's Internet Accounts, whose Google button shows Google's own sign-in
 * page. Asking Mail starts Mail when it is closed, so the list is read when the
 * page opens and when Bobble comes back to the front (after the person adds an
 * account there), never on a timer.
 */
function GoogleAccounts({
  reading,
  keyAccount,
  onSignOut,
  onAdvanced,
  busy,
}: {
  /** Bobble may read Mail: only then is Mail asked. */
  reading: boolean;
  /** The account signed in with the person's own key, if any. */
  keyAccount: string | null;
  onSignOut: () => void;
  /** The setup sheet, for the own-key route (Drive and Docs through Google's API). */
  onAdvanced: () => void;
  busy: boolean;
}): JSX.Element {
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [checking, setChecking] = useState(false);
  const check = useCallback(async () => {
    setChecking(true);
    try {
      const res = await window.piDesktop.invoke('apple:google-accounts', undefined);
      setAccounts(res.accounts);
    } catch {
      setAccounts([]);
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => {
    if (!reading) return;
    void check();
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reading, check]);

  const onMac = (accounts ?? []).filter((a) => a !== keyAccount);
  const none = keyAccount === null && accounts !== null && onMac.length === 0;
  return (
    <section className="flex flex-col gap-2" data-testid="google-accounts">
      {onMac.length > 0 || keyAccount !== null ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {keyAccount !== null ? (
            <AccountRow
              address={keyAccount}
              line="Signed in to Bobble"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={onSignOut}
                  data-testid="google-sign-out"
                >
                  Sign out
                </Button>
              }
            />
          ) : null}
          {onMac.map((a) => (
            <AccountRow
              key={a}
              address={a}
              line="On this Mac"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={openInternetAccounts}
                  data-testid="google-account-manage"
                >
                  Manage
                </Button>
              }
            />
          ))}
        </ul>
      ) : null}
      {none ? (
        <p className="m-0 text-footnote text-text-muted" data-testid="google-no-accounts">
          No Google account on this Mac yet.
        </p>
      ) : null}
      {!reading ? (
        <p className="m-0 text-footnote text-text-muted">
          Turn on Mail, Calendar and Contacts in Apple apps: that is how Bobble reads Google.
        </p>
      ) : null}
      <span className="-ml-2.5 flex items-center gap-1 self-start">
        <Button
          variant="ghost"
          size="sm"
          onClick={openInternetAccounts}
          data-testid="google-add-account"
        >
          <IconPlus size={14} />
          Add account
          <IconExternal size={13} />
        </Button>
        {checking ? <span className="text-footnote text-text-muted">Looking…</span> : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={onAdvanced}
          data-testid="google-advanced-setup"
          className="text-text-muted"
        >
          Advanced
        </Button>
      </span>
    </section>
  );
}

/** One account in the list: its initial, its address, where it lives, an action. */
function AccountRow({
  address,
  line,
  action,
}: {
  address: string;
  line: string;
  action: JSX.Element;
}): JSX.Element {
  return (
    <li
      className="flex items-center gap-3 rounded-md px-1 py-1.5"
      data-testid="google-account"
      data-address={address}
    >
      <span
        aria-hidden
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-bg-inset text-footnote font-medium text-text-secondary"
      >
        {address.slice(0, 1).toUpperCase()}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body text-text-primary">{address}</span>
        <span className="text-footnote text-text-muted">{line}</span>
      </span>
      <span className="shrink-0">{action}</span>
    </li>
  );
}

export function GoogleWorkspaceRow({
  value,
  onChange,
  variant,
}: {
  value: GoogleWorkspaceSettings;
  onChange: (next: GoogleWorkspaceSettings) => void;
  variant: Variant;
}): JSX.Element {
  const status = useAppConnectorsStore((s) => s.google);
  const refresh = useAppConnectorsStore((s) => s.refresh);
  const openSetup = useAppConnectorsStore((s) => s.openGoogleSetup);
  const signOut = useAppConnectorsStore((s) => s.signOut);
  const busy = useAppConnectorsStore((s) => s.googleBusy);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const signedIn = status?.signedIn === true;
  const throughMac = googleThroughMac(value);
  /* On means it works: Google arrives through the Mac's Mail, Calendar and
     Contacts, which the chat is given for it — the Apple apps connector is
     left as the person set it (the user, 2026-10-22: "apple connected
     shouldn't be default"). Nothing to set up at Google. */
  const turn = (on: boolean) => onChange({ ...value, enabled: on });

  return (
    <div className="flex flex-col gap-3" data-testid="app-row-google">
      {variant === 'detail' ? null : (
        <RowHead
          title="Google"
          line="Gmail, Google Calendar and contacts, through this Mac’s Mail, Calendar and Contacts."
          control={
            <OnOff
              label="Google"
              on={value.enabled}
              onChange={turn}
              testid="google-workspace-switch"
            />
          }
        />
      )}
      {value.enabled && variant === 'detail' ? (
        <div data-testid="google-workspace-detail">
          <GoogleAccounts
            reading={throughMac}
            keyAccount={signedIn ? (status?.account ?? null) : null}
            onSignOut={() => void signOut()}
            onAdvanced={openSetup}
            busy={busy !== null}
          />
        </div>
      ) : value.enabled ? (
        <div data-testid="google-workspace-detail">
          <LineWithAction
            action={
              <div className="flex items-center gap-2">
                {signedIn && variant !== 'onboarding' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void signOut()}
                    data-testid="google-sign-out"
                  >
                    Sign out
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={openSetup}
                  data-testid="google-set-up"
                >
                  {signedIn ? 'Change' : 'Check'}
                </Button>
              </div>
            }
          >
            {signedIn
              ? `Signed in as ${status?.account ?? 'your Google account'}.${
                  (status?.missing.length ?? 0) > 0
                    ? ' Google did not allow every service — Change to fix it.'
                    : ''
                }`
              : throughMac
                ? 'If your Gmail is not in Mail yet, Check adds it with Apple’s own Google sign-in.'
                : 'Turn on Mail, Calendar and Contacts in Apple apps: that is how Bobble reads Google.'}
          </LineWithAction>
          {signedIn && value.services.includes('mail') ? (
            <div className="mt-3">
              <ReadOnlyRow
                what="Gmail"
                on={value.mailReadOnly}
                onChange={(on) => onChange({ ...value, mailReadOnly: on })}
                onLine="Bobble reads your mail but cannot draft or send, and Google is only asked to let it read."
                offLine={
                  signedIn
                    ? 'Bobble may draft and send, asking you every time. Sign in once more (Change) to let Google allow sending.'
                    : 'Bobble may draft and send, asking you every time.'
                }
                testid="google-mail-read-only"
              />
            </div>
          ) : null}
        </div>
      ) : variant === 'detail' ? (
        <p className="text-footnote text-text-muted">Off. Turn it on with the switch above.</p>
      ) : null}
    </div>
  );
}

/** The status line for an app connector's card or detail, or null for any other id. */
export function useAppStatusLine(id: string | null): string | null {
  const apple = useSettingsStore((s) => s.settings.appleApps);
  const google = useSettingsStore((s) => s.settings.googleWorkspace);
  const appleStatus = useAppConnectorsStore((s) => s.apple);
  const googleStatus = useAppConnectorsStore((s) => s.google);
  if (id === APPLE_APPS_ID) return appleStatusLine(apple, appleStatus);
  if (id === GOOGLE_WORKSPACE_ID) return googleStatusLine(google, googleStatus);
  return null;
}

/**
 * The Connectors page's detail body for an app connector: what the row reveals
 * when on (apps and permissions, or the sign-in), live against the setting —
 * the page header above already carries the name and the switch.
 */
export function AppConnectorDetail({ id }: { id: string }): JSX.Element | null {
  const apple = useSettingsStore((s) => s.settings.appleApps);
  const google = useSettingsStore((s) => s.settings.googleWorkspace);
  return (
    <div data-testid="connector-app-detail">
      {id === APPLE_APPS_ID ? (
        <AppleAppsRow
          value={apple}
          onChange={(next) =>
            void setAppleApps({
              enabled: next.enabled,
              apps: next.apps,
              messagesReadOnly: next.messagesReadOnly,
            })
          }
          variant="detail"
        />
      ) : id === GOOGLE_WORKSPACE_ID ? (
        <GoogleWorkspaceRow
          value={google}
          onChange={(next) =>
            void setGoogleWorkspace({ enabled: next.enabled, mailReadOnly: next.mailReadOnly })
          }
          variant="detail"
        />
      ) : null}
    </div>
  );
}
