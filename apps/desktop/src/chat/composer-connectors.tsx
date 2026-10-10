/**
 * "+ › CONNECTORS": THE ONES THIS MAC HAS, EACH WITH ITS SWITCH.
 *
 * The user (2026-10-07), with Claude's own menu as the reference: "sample UI from
 * the + menu provided for how it should look to be able to turn (installed) on
 * and off … except replace the left icon with their actual app / connector
 * icon". So: Browse connectors, Manage connectors, a rule, then one row per
 * installed connector — its real mark, its name, a switch.
 *
 * What a switch can turn: the two app connectors (Apple apps, Google
 * Workspace — their settings), an MCP server in the registry (its `enabled`)
 * and a module connector whose engine is on this Mac (Bobble 3D, its setting).
 * The built-ins are always on and have nothing to switch; a model connector's
 * "off" deletes its files, which is not a switch. Google switched on without a
 * sign-in is not a switch either: its row reads "Finish Google setup" and opens
 * the sheet.
 *
 * A SWITCH APPLIES TO THIS CHAT (../connectors/apply-to-chat.ts): the chat's own
 * session is re-opened once the person stops flipping and no reply is running.
 */
import { type AddMenuEntry, IconCompass, IconConnector, IconSettings } from '@pi-desktop/ui';
import { useEffect, useMemo } from 'react';
import {
  APPLE_APPS_ID,
  GOOGLE_WORKSPACE_ID,
  setAppConnector,
  useAppConnectorStates,
  useAppConnectorsStore,
} from '../connectors/app-connectors';
import { applyToThisChat } from '../connectors/apply-to-chat';
import { ConnectorIcon } from '../connectors/ConnectorIcon';
import { navigate } from '../state/app-nav-store';
import { useConnectorsStore } from '../state/connectors-store';

/** One switchable connector as the menu shows it. */
export interface SwitchableConnector {
  readonly id: string;
  readonly name: string;
  readonly on: boolean;
  readonly icon?: string;
  readonly iconSvg?: string;
  readonly kind: 'server' | 'module' | 'app';
  /** An app connector that is on but cannot work yet (Google with no sign-in). */
  readonly needsSetup?: boolean;
}

/** The installed, switchable connectors, in registry order then modules. Pure. */
export function switchableConnectors(
  state: Pick<
    ReturnType<typeof useConnectorsStore.getState>,
    'registry' | 'catalog' | 'moduleConnectors'
  >,
  apps: Readonly<Record<string, 'on' | 'off' | 'needs-setup'>> = {},
): SwitchableConnector[] {
  const byId = new Map(state.catalog.map((c) => [c.id, c]));
  /* The app connectors first: they are the person's own apps and accounts,
     and they are there whether or not anything was installed. */
  const appRows = [APPLE_APPS_ID, GOOGLE_WORKSPACE_ID]
    .filter((id) => apps[id] !== undefined)
    .map((id): SwitchableConnector => {
      const known = byId.get(id);
      const st = apps[id];
      return {
        id,
        name: known?.name ?? (id === APPLE_APPS_ID ? 'Apple apps' : 'Google Workspace'),
        on: st !== 'off',
        kind: 'app',
        ...(st === 'needs-setup' ? { needsSetup: true } : {}),
        ...(known?.iconSvg !== undefined ? { iconSvg: known.iconSvg } : {}),
        ...(known?.icon !== undefined ? { icon: known.icon } : {}),
      };
    });
  const servers = state.registry.servers.map((srv): SwitchableConnector => {
    const known = byId.get(srv.id);
    const iconSvg = known?.iconSvg;
    const icon = known?.icon ?? srv.icon;
    return {
      id: srv.id,
      name: known?.name ?? srv.name ?? srv.id,
      on: srv.enabled !== false,
      kind: 'server',
      ...(iconSvg !== undefined ? { iconSvg } : {}),
      ...(icon !== undefined ? { icon } : {}),
    };
  });
  const modules = Object.entries(state.moduleConnectors)
    .filter(([, m]) => m.ready)
    .map(([id, m]): SwitchableConnector => {
      const known = byId.get(id);
      return {
        id,
        name: known?.name ?? id,
        on: m.on,
        kind: 'module',
        ...(known?.iconSvg !== undefined ? { iconSvg: known.iconSvg } : {}),
        ...(known?.icon !== undefined ? { icon: known.icon } : {}),
      };
    });
  return [...appRows, ...servers, ...modules];
}

async function flip(c: SwitchableConnector): Promise<void> {
  if (c.kind === 'app') {
    if (c.needsSetup === true) {
      useAppConnectorsStore.getState().openGoogleSetup();
      return;
    }
    await setAppConnector(c.id, !c.on);
    return;
  }
  const store = useConnectorsStore.getState();
  if (c.kind === 'server') {
    await store.setEnabled(c.id, !c.on);
    applyToThisChat();
    return;
  }
  // A module connector's switch is its setting; the store respawns pi itself.
  if (c.on) await store.remove(c.id);
  else await store.install(c.id);
}

/** The "Connectors ›" row for the composer's + menu. */
export function useConnectorsMenuEntry(): AddMenuEntry {
  const loaded = useConnectorsStore((s) => s.loaded);
  const registry = useConnectorsStore((s) => s.registry);
  const catalog = useConnectorsStore((s) => s.catalog);
  const moduleConnectors = useConnectorsStore((s) => s.moduleConnectors);
  const apps = useAppConnectorStates();
  useEffect(() => {
    if (!loaded) void useConnectorsStore.getState().load();
  }, [loaded]);
  return useMemo(() => {
    const list = switchableConnectors({ registry, catalog, moduleConnectors }, apps);
    const children: AddMenuEntry[] = [
      {
        key: 'connectors-browse',
        label: 'Browse connectors',
        icon: <IconCompass size={16} />,
        testid: 'add-connectors-browse',
        onSelect: () => navigate({ kind: 'view', view: 'connectors' }),
      },
      {
        key: 'connectors-manage',
        label: 'Manage connectors',
        icon: <IconSettings size={16} />,
        testid: 'add-connectors-manage',
        onSelect: () => navigate({ kind: 'view', view: 'connectors' }),
      },
      ...(list.length > 0 ? [{ key: 'connectors-rule', label: '', separator: true } as const] : []),
      ...list.map((c): AddMenuEntry => {
        const icon = (
          <ConnectorIcon
            key={c.id}
            connector={{
              name: c.name,
              icon: c.icon ?? '',
              ...(c.iconSvg !== undefined ? { iconSvg: c.iconSvg } : {}),
            }}
            size={16}
          />
        );
        // On but not signed in: not a switch — the row is the way to finish.
        return c.needsSetup === true
          ? {
              key: `connector-${c.id}`,
              label: 'Finish Google setup',
              icon,
              testid: `add-connector-${c.id}`,
              onSelect: () => void flip(c),
            }
          : {
              key: `connector-${c.id}`,
              label: c.name,
              icon,
              switchOn: c.on,
              testid: `add-connector-${c.id}`,
              onSelect: () => void flip(c),
            };
      }),
    ];
    return {
      key: 'connectors',
      label: 'Connectors',
      icon: <IconConnector size={16} />,
      testid: 'add-connectors',
      children,
    };
  }, [registry, catalog, moduleConnectors, apps]);
}
