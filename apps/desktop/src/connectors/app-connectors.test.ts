import { describe, expect, it } from 'vitest';
import type { GoogleUiStatus } from '../../electron/google/google-contract';
import { DEFAULT_APPLE_APPS_SETTINGS } from '../../electron/settings/features/apple-apps-settings';
import { DEFAULT_GOOGLE_WORKSPACE_SETTINGS } from '../../electron/settings/features/google-workspace-settings';
import { switchableConnectors } from '../chat/composer-connectors';
import { allowNowLine } from './AppConnectorRows';
import {
  appleState,
  appleStatusLine,
  googleState,
  googleStatusLine,
  listWords,
} from './app-connectors';

const google = (over: Partial<GoogleUiStatus> = {}): GoogleUiStatus => ({
  hasClient: true,
  signedIn: true,
  account: 'you@example.com',
  services: ['mail', 'calendar'],
  access: 'read-write',
  missing: [],
  protection: 'os',
  signingIn: false,
  ...over,
});

describe('the app connectors, in words', () => {
  it('Apple: off, on with its apps, and the Messages history state', () => {
    expect(appleStatusLine(DEFAULT_APPLE_APPS_SETTINGS, null)).toBe('Off');
    const on = {
      ...DEFAULT_APPLE_APPS_SETTINGS,
      enabled: true,
      apps: ['calendar' as const, 'mail' as const, 'messages' as const],
    };
    expect(appleStatusLine(on, { mac: true, messagesHistory: 'needs-full-disk-access' })).toBe(
      'On · Calendar, Mail and Messages · Messages history needs Full Disk Access',
    );
    expect(appleStatusLine(on, { mac: true, messagesHistory: 'readable' })).toBe(
      'On · Calendar, Mail and Messages',
    );
    expect(appleState(on)).toBe('on');
    expect(appleState({ ...on, apps: [] })).toBe('off');
  });

  it('Google: off, through the Mac, waiting for Mail and Calendar, an own key signed in', () => {
    const on = { ...DEFAULT_GOOGLE_WORKSPACE_SETTINGS, enabled: true };
    const macApps = { enabled: true, apps: ['mail', 'calendar', 'contacts'] } as never;
    expect(googleStatusLine(DEFAULT_GOOGLE_WORKSPACE_SETTINGS, null)).toBe('Off');
    // No key, no Google sign-in: never "add your key" — the Mac's apps are the way.
    expect(googleStatusLine(on, google({ hasClient: false, signedIn: false }))).toBe(
      'On · finish: let Bobble read Mail and Calendar',
    );
    expect(googleStatusLine(on, google({ hasClient: false, signedIn: false }), macApps)).toBe(
      'On · through Mail, Calendar and Contacts',
    );
    expect(googleState(on, google({ hasClient: false, signedIn: false }), macApps)).toBe('on');
    expect(googleStatusLine(on, google({ missing: ['calendar'] }))).toBe(
      'On · signed in as you@example.com · Google did not allow Calendar',
    );
    expect(googleState(on, google({ signedIn: false }))).toBe('needs-setup');
    expect(googleState(on, google())).toBe('on');
    expect(googleState(DEFAULT_GOOGLE_WORKSPACE_SETTINGS, google())).toBe('off');
  });

  it('"Allow now" says who said yes, and where to fix a no', () => {
    expect(
      allowNowLine([
        { app: 'calendar', ok: true },
        { app: 'notes', ok: true },
      ]),
    ).toBe('Allowed: Calendar and Notes.');
    expect(
      allowNowLine([
        { app: 'calendar', ok: true },
        { app: 'mail', ok: false, message: 'x' },
      ]),
    ).toBe(
      'Allowed: Calendar. macOS said no for Mail — turn them on in System Settings › Privacy & Security › Automation, under Bobble.',
    );
    expect(listWords(['a', 'b', 'c'])).toBe('a, b and c');
  });
});

describe('+ › Connectors', () => {
  const empty = {
    registry: { version: 1 as const, mode: 'lite' as const, servers: [] },
    catalog: [],
    moduleConnectors: {},
  };
  it('lists the two app connectors first; Google without a sign-in is "needs setup", not a switch', () => {
    const list = switchableConnectors(empty, {
      'apple-apps': 'on',
      'google-workspace': 'needs-setup',
    });
    expect(list.map((c) => [c.id, c.kind, c.on, c.needsSetup ?? false])).toEqual([
      ['apple-apps', 'app', true, false],
      ['google-workspace', 'app', true, true],
    ]);
    expect(switchableConnectors(empty, { 'apple-apps': 'off' })[0]?.on).toBe(false);
  });
});
