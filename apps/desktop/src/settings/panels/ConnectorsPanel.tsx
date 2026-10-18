/**
 * Settings → Extensions.
 *
 * BUILT IN first: the two app connectors — Apple apps and Google Workspace —
 * the same rows onboarding's hands-on page draws (connectors/AppConnectorRows),
 * here with their status line ("On · Calendar, Mail and Notes · Messages
 * history needs Full Disk Access", "On · signed in as …"). A flip writes the
 * setting and re-opens this chat when it is idle, so the model has the change
 * on the next message.
 *
 * Then the MCP mode: lite (one generic proxy tool + tool-search, schemas kept
 * out of context) vs native (every server tool registered directly). Writes the
 * `mode` field of the mcp-lite registry (~/.pi/desktop/mcp-connectors.json),
 * preserving any configured servers.
 */
import { Button, SegmentedControl } from '@pi-desktop/ui';
import type { McpMode } from '../../../electron/settings/settings-contract';
import { AppleAppsRow, GoogleWorkspaceRow } from '../../connectors/AppConnectorRows';
import { setAppleApps, setGoogleWorkspace } from '../../connectors/app-connectors';
import { useSettingsStore } from '../../state/settings-store';
import { SettingRow, SettingSection } from '../parts';

const MODE_HINT: Record<McpMode, string> = {
  lite: 'Servers are proxied through one lightweight tool; schemas load on demand.',
  native: 'Every MCP tool is registered directly (heavier context, full fidelity).',
  'bash-cli': 'Extensions run as a `pi-tool` shell command in bash (best for small models).',
};

export function ConnectorsPanel({ onOpenConnectors }: { onOpenConnectors?: () => void }) {
  const mode = useSettingsStore((s) => s.settings.mcpMode);
  const appleApps = useSettingsStore((s) => s.settings.appleApps);
  const googleWorkspace = useSettingsStore((s) => s.settings.googleWorkspace);
  const update = useSettingsStore((s) => s.update);

  return (
    <div className="flex flex-col gap-8">
      <SettingSection
        title="Built in"
        description="Your own apps and accounts — off until you turn them on."
      >
        <div
          className="pd-setting-row flex flex-col gap-6 rounded-lg border border-border-default bg-bg-raised p-4"
          data-testid="settings-app-connectors"
        >
          <AppleAppsRow
            value={appleApps}
            onChange={(next) =>
              void setAppleApps({
                enabled: next.enabled,
                apps: next.apps,
                messagesReadOnly: next.messagesReadOnly,
              })
            }
            variant="settings"
          />
          <GoogleWorkspaceRow
            value={googleWorkspace}
            onChange={(next) =>
              void setGoogleWorkspace({ enabled: next.enabled, mailReadOnly: next.mailReadOnly })
            }
            apple={appleApps}
            onAppleChange={(next) => void setAppleApps({ enabled: next.enabled, apps: next.apps })}
            variant="settings"
          />
        </div>
      </SettingSection>
      <SettingSection
        title="MCP extensions"
        description="How extension (MCP) tools are exposed to the agent."
      >
        <SettingRow label="MCP mode" hint={MODE_HINT[mode]}>
          <SegmentedControl
            aria-label="MCP mode"
            data-testid="settings-mcp-mode"
            value={mode}
            onValueChange={(v) => void update({ mcpMode: v as McpMode })}
            options={[
              { value: 'lite', label: 'Lite' },
              { value: 'native', label: 'Native' },
              { value: 'bash-cli', label: 'Bash CLI' },
            ]}
          />
        </SettingRow>
        {onOpenConnectors !== undefined ? (
          <SettingRow label="Browse extensions" hint="Install and manage MCP extensions.">
            <Button
              variant="secondary"
              data-testid="settings-open-connectors"
              onClick={onOpenConnectors}
            >
              Open extensions
            </Button>
          </SettingRow>
        ) : null}
      </SettingSection>
    </div>
  );
}
