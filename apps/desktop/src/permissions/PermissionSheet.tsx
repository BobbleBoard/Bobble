/**
 * THE PERMISSION SHEET — Bobble asks before macOS does.
 *
 * The user (2026-11-26): "everything needs to be clearly explained by a popup,
 * options (yes, what this grants. no, what this stops you from being able to do
 * with bobble) and then guide through the process seamlessly, UI button that
 * triggers the system popup so that the system popup isn't unexpected".
 *
 * One sheet for every macOS permission (electron/permissions/catalog.ts):
 *   ask      — the question, what yes lets Bobble do, what no stops, and what
 *              macOS will show next. "Continue" raises macOS's own dialog;
 *              "Not now" is always safe.
 *   macos    — macOS's dialog is up: which button to press.
 *   settings — System Settings is open with the guide beside it; this says the
 *              same, and follows the switch live.
 *   restart  — on, and counts once Bobble restarts: Restart now or Later.
 *   done     — on. Closes itself.
 *
 * The ? beside the question is the permission explainer (PermissionHelp).
 */
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconApps,
  IconCheck,
  IconCursor,
  IconEye,
  IconLock,
  IconMic,
  IconMinus,
  Spinner,
} from '@bobble/ui';
import { type JSX, useEffect } from 'react';
import { topicForMacPermission } from '../../electron/explain/explain-topic';
import { PERMISSIONS, type PermissionId } from '../../electron/permissions/catalog';
import { PermissionHelpPanel, PermissionHelpToggle, usePermissionHelp } from './PermissionHelp';
import { guideMe, startGrant, usePermissionStore, wirePermissionEvents } from './permission-store';

const ICONS: Record<PermissionId, (p: { size?: number }) => JSX.Element> = {
  accessibility: IconCursor,
  'screen-recording': IconEye,
  microphone: IconMic,
  automation: IconApps,
  'full-disk-access': IconLock,
};

export function PermissionSheet(): JSX.Element | null {
  const sheet = usePermissionStore((s) => s.sheet);
  const panes = usePermissionStore((s) => s.panes);
  const help = usePermissionHelp();

  useEffect(() => {
    wirePermissionEvents();
  }, []);

  // On, and nothing more to do: close after a moment to read it.
  useEffect(() => {
    if (sheet?.phase !== 'done') return;
    const t = setTimeout(() => usePermissionStore.getState().close(), 1800);
    return () => clearTimeout(t);
  }, [sheet?.phase]);

  if (sheet === null) return null;
  const info = PERMISSIONS[sheet.id];
  const Icon = ICONS[sheet.id];
  // The pane's name on this Mac (macOS 27 moved Accessibility's apps).
  const pane = panes[sheet.id] ?? info.pane;
  const bridge = window.piDesktop;
  const close = () => usePermissionStore.getState().close();
  const question =
    sheet.id === 'automation' && sheet.app !== undefined
      ? `Let Bobble work with ${sheet.app}?`
      : info.question;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent
        showClose
        data-testid="permission-sheet"
        data-permission={sheet.id}
        data-phase={sheet.phase}
      >
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start gap-3 pr-8">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-accent-subtle text-accent-primary">
              <Icon size={18} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-center gap-1">
                <DialogTitle>{question}</DialogTitle>
                {sheet.phase === 'ask' ? (
                  <PermissionHelpToggle open={help.open} onToggle={help.toggle} />
                ) : null}
              </div>
              {sheet.context !== undefined && sheet.phase === 'ask' ? (
                <p className="text-footnote text-text-secondary" data-testid="permission-context">
                  You asked Bobble to {sheet.context}. That needs this permission.
                </p>
              ) : null}
              <p className="text-footnote text-text-muted">{info.lede}</p>
            </div>
          </div>

          {sheet.phase === 'ask' ? (
            <>
              {help.open ? (
                <PermissionHelpPanel
                  topic={topicForMacPermission(info.pane, [...info.yes, ...info.no].join('. '))}
                  onClose={help.close}
                />
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice title="Yes" lines={info.yes} tone="yes" testid="permission-yes-list" />
                <Choice title="Not now" lines={info.no} tone="no" testid="permission-no-list" />
              </div>
              <p
                className="rounded-[10px] bg-bg-inset px-3 py-2 text-footnote text-text-secondary"
                data-testid="permission-next"
              >
                <span className="font-medium text-text-primary">Next: </span>
                {info.whatMacosShows}
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={close} data-testid="permission-not-now">
                  Not now
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void startGrant()}
                  data-testid="permission-continue"
                >
                  Continue
                </Button>
              </div>
              <p className="text-caption text-text-muted">
                You can change this any time in Settings › Permissions, or in System Settings ›
                Privacy & Security › {info.pane}.
              </p>
            </>
          ) : null}

          {sheet.phase === 'macos' ? <Waiting text={info.whatMacosShows} /> : null}

          {sheet.phase === 'settings' ? (
            <>
              <Waiting
                text={`System Settings is open at ${pane}. Switch Bobble on there; this updates by itself.`}
              />
              <ol className="list-decimal pl-5 text-footnote text-text-secondary">
                {info.settingsSteps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="ghost"
                  onClick={() => void bridge.invoke('permissions:reset', { id: sheet.id })}
                >
                  On, but still not working?
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => void bridge.invoke('permissions:open-settings', { id: sheet.id })}
                >
                  Open System Settings again
                </Button>
                <Button variant="secondary" onClick={close}>
                  Close
                </Button>
                <Button
                  variant="primary"
                  onClick={() => guideMe(sheet.id)}
                  data-testid="permission-guide-me"
                >
                  I’m stuck: show me where
                </Button>
              </div>
              <p className="text-caption text-text-muted">
                Bobble outlines what to click in System Settings, one step at a time. It never draws
                on macOS’s own permission dialogs, and it never clicks for you.
              </p>
            </>
          ) : null}

          {sheet.phase === 'restart' ? (
            <>
              <Done
                text={`Bobble is on in ${pane}. It takes effect once Bobble restarts; your chats and work are kept.`}
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={close}>
                  Later
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void bridge.invoke('permissions:restart', undefined)}
                  data-testid="permission-restart"
                >
                  Restart Bobble
                </Button>
              </div>
            </>
          ) : null}

          {sheet.phase === 'done' ? <Done text={`Done. Bobble is on in ${pane}.`} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Choice({
  title,
  lines,
  tone,
  testid,
}: {
  title: string;
  lines: readonly string[];
  tone: 'yes' | 'no';
  testid: string;
}): JSX.Element {
  return (
    <div
      className="flex flex-col gap-1.5 rounded-[12px] border border-border-default px-3 py-2.5"
      data-testid={testid}
    >
      <div className="text-footnote font-semibold text-text-primary">{title}</div>
      <ul className="flex flex-col gap-1">
        {lines.map((l) => (
          <li key={l} className="flex gap-2 text-footnote text-text-secondary">
            <span
              className={`mt-[3px] shrink-0 ${tone === 'yes' ? 'text-accent-primary' : 'text-text-muted'}`}
            >
              {tone === 'yes' ? <IconCheck size={13} /> : <IconMinus size={13} />}
            </span>
            <span>{l}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Waiting({ text }: { text: string }): JSX.Element {
  return (
    <div
      className="flex items-start gap-2.5 rounded-[10px] bg-bg-inset px-3 py-2.5 text-footnote text-text-secondary"
      data-testid="permission-waiting"
    >
      <span className="mt-[2px] text-accent-primary">
        <Spinner size={14} />
      </span>
      <span>{text}</span>
    </div>
  );
}

function Done({ text }: { text: string }): JSX.Element {
  return (
    <div
      className="flex items-start gap-2.5 rounded-[10px] bg-accent-subtle px-3 py-2.5 text-footnote text-text-primary"
      data-testid="permission-done"
    >
      <span className="mt-[2px] text-accent-primary">
        <IconCheck size={14} />
      </span>
      <span>{text}</span>
    </div>
  );
}
