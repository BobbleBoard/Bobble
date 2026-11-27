/**
 * SETTINGS › PERMISSIONS — every macOS permission Bobble uses, in one place.
 *
 * Each row says what the permission lets Bobble do, whether it is on, and has
 * the one button that moves it forward: Turn on (Bobble's sheet, then macOS's
 * own dialog or System Settings with the guide), Restart (a grant that counts
 * after a restart), or Not working? (a grant made for an older copy of Bobble
 * shows as on and does nothing: forget it and ask again). The rows follow
 * changes live, including ones made in System Settings while this is open.
 */
import { Button } from '@bobble/ui';
import { type JSX, useEffect } from 'react';
import {
  PERMISSION_IDS,
  PERMISSIONS,
  type PermissionId,
} from '../../../electron/permissions/catalog';
import {
  askForPermission,
  fixPermission,
  usePermissionStore,
  wirePermissionEvents,
} from '../../permissions/permission-store';
import { SettingGroup, SettingSection } from '../parts';

/** Automation is asked per app, where it is used; it has no single switch to show here. */
const LISTED: readonly PermissionId[] = PERMISSION_IDS.filter((id) => id !== 'automation');

const ROW_WHY: Record<PermissionId, string> = {
  accessibility: 'Click, type and use menus in apps for you, and read the text you select.',
  'screen-recording': 'See the app it is working in, and windows or your screen when you ask.',
  microphone: 'Dictation, transcribed on this Mac.',
  automation: 'Work with Notes, Reminders, Mail, Finder and your browser.',
  'full-disk-access': 'Read your Messages history when you ask about it.',
};

export function PermissionsPanel(): JSX.Element {
  const states = usePermissionStore((s) => s.states);

  useEffect(() => {
    wirePermissionEvents();
    const refresh = () => void usePermissionStore.getState().refresh();
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  return (
    <div className="flex flex-col gap-8">
      <SettingSection description="macOS keeps these behind switches only you can turn on. Bobble explains each one before macOS asks, and everything else works without them.">
        <SettingGroup testId="settings-permissions">
          {LISTED.map((id) => {
            const info = PERMISSIONS[id];
            const st = states[id];
            const on = st?.state === 'granted';
            const restart = st?.restartPending === true;
            const word =
              st === undefined ? '' : restart ? 'On after a restart. ' : on ? 'On. ' : 'Off. ';
            return (
              <div
                key={id}
                className="flex items-start justify-between gap-4"
                data-testid={`permission-row-${id}`}
                data-state={st?.state ?? 'unknown'}
              >
                <div className="min-w-0">
                  <div className="text-body text-text-primary">{info.pane}</div>
                  <div className="mt-0.5 text-footnote text-text-muted">
                    <span className={on && !restart ? 'text-accent-primary' : undefined}>
                      {word}
                    </span>
                    {ROW_WHY[id]}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {restart ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void window.piDesktop.invoke('permissions:restart', undefined)}
                    >
                      Restart Bobble
                    </Button>
                  ) : on ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid={`permission-fix-${id}`}
                      onClick={() => fixPermission(id)}
                    >
                      Not working?
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      data-testid={`permission-turn-on-${id}`}
                      onClick={() => askForPermission(id)}
                    >
                      Turn on
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </SettingGroup>
      </SettingSection>
    </div>
  );
}
