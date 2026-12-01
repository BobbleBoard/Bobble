/**
 * Settings › Sandbox — the sandbox computer: a Linux VM the model's commands run in.
 *
 * Not set up: what it is, in two sentences, and Set up… (the sheet). Set up: where
 * it is (asleep, running, using how much), whether commands go to it, its memory
 * and processors for the next start, how much disk it really takes, and Remove.
 */
import { Button, Switch } from '@bobble/ui';
import { type JSX, useEffect, useState } from 'react';
import type { VmDesktopStatus } from '../../../electron/vm/vm-contract';
import { useVmStore } from '../../state/vm-store';
import { SettingGroup, SettingRow, SettingSection, SettingSlider } from '../parts';

const gb = (mib: number): string => `${Math.round(mib / 1024)} GB`;
const bytesGb = (b: number): string =>
  b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`;

export function SandboxPanel(): JSX.Element {
  const status = useVmStore((s) => s.status);
  const info = useVmStore((s) => s.info);
  const load = useVmStore((s) => s.load);
  const loadInfo = useVmStore((s) => s.loadInfo);
  const openSheet = useVmStore((s) => s.openSheet);
  const setEnabled = useVmStore((s) => s.setEnabled);
  const setSizes = useVmStore((s) => s.setSizes);
  const start = useVmStore((s) => s.start);
  const stop = useVmStore((s) => s.stop);
  const remove = useVmStore((s) => s.remove);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void load();
    void loadInfo();
  }, [load, loadInfo]);

  const phase = status?.phase ?? 'absent';
  const installed =
    phase === 'stopped' || phase === 'starting' || phase === 'running' || phase === 'stopping';

  if (!installed && phase !== 'installing') {
    return (
      <SettingSection description="A Linux computer of its own, inside this Mac. With it, the model's commands run there instead of on your Mac, and only the folders you give it are there.">
        <SettingRow
          label="Sandbox computer"
          hint={
            phase === 'error'
              ? (status?.error ?? status?.line)
              : phase === 'unsupported'
                ? status?.line
                : 'Not set up. Commands run on this Mac, inside the folders you allow.'
          }
        >
          <div className="mt-3">
            <Button
              variant="primary"
              onClick={openSheet}
              disabled={info !== null && !info.supported}
              data-testid="sandbox-panel-setup"
            >
              Set up…
            </Button>
          </div>
        </SettingRow>
      </SettingSection>
    );
  }

  if (phase === 'installing') {
    return (
      <SettingSection>
        <SettingRow label="Sandbox computer" hint={status?.line}>
          <div className="mt-3">
            <Button onClick={openSheet} data-testid="sandbox-panel-progress">
              Show progress
            </Button>
          </div>
        </SettingRow>
      </SettingSection>
    );
  }

  const sizes = status?.sizes;
  const bounds = info?.bounds;
  return (
    <div className="flex flex-col gap-8" data-testid="sandbox-panel">
      <SettingSection>
        <SettingGroup testId="sandbox-panel-state">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-body font-medium text-text-primary">
                Run the model's commands in it
              </div>
              <div className="text-footnote text-text-muted" data-testid="sandbox-panel-line">
                {status?.line}
              </div>
            </div>
            <Switch
              checked={status?.enabled ?? false}
              onCheckedChange={(v) => void setEnabled(v)}
              aria-label="Run the model's commands in the sandbox computer"
              data-testid="sandbox-panel-enabled"
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 text-footnote text-text-muted">
              {phase === 'running'
                ? `Sees ${status?.shared?.length ?? 0} folder${status?.shared?.length === 1 ? '' : 's'}. It sleeps after ten quiet minutes.`
                : 'It wakes by itself when a command needs it.'}
            </div>
            {phase === 'running' ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void stop().finally(() => setBusy(false));
                }}
                data-testid="sandbox-panel-stop"
              >
                Put to sleep
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={busy || phase !== 'stopped'}
                onClick={() => {
                  setBusy(true);
                  void start().finally(() => setBusy(false));
                }}
                data-testid="sandbox-panel-start"
              >
                Start now
              </Button>
            )}
          </div>
        </SettingGroup>
      </SettingSection>

      <DesktopSection running={phase === 'running'} />

      {sizes !== undefined && bounds !== undefined ? (
        <SettingSection title="Size" description="Memory and processors apply from its next start.">
          <SettingGroup testId="sandbox-panel-sizes">
            <SettingSlider
              label="Memory"
              value={sizes.memoryMiB}
              min={bounds.memoryMiB.min}
              max={bounds.memoryMiB.max}
              step={bounds.memoryMiB.step}
              format={gb}
              onChange={(v) => void setSizes({ memoryMiB: v })}
              testId="sandbox-panel-memory"
            />
            <SettingSlider
              label="Processors"
              value={sizes.cpus}
              min={bounds.cpus.min}
              max={bounds.cpus.max}
              step={1}
              onChange={(v) => void setSizes({ cpus: v })}
              testId="sandbox-panel-cpus"
            />
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-body font-medium text-text-primary">Storage</span>
              <span
                className="font-mono text-caption text-text-secondary tabular-nums"
                data-testid="sandbox-panel-disk"
              >
                {status?.diskBytes !== undefined ? `${bytesGb(status.diskBytes)} used of ` : ''}
                {sizes.diskGiB} GB
              </span>
            </div>
          </SettingGroup>
        </SettingSection>
      ) : null}

      <SettingSection title="Remove">
        <SettingRow
          label="Remove the sandbox computer"
          hint="Deletes its disk and everything installed in it. Your folders are not touched: they were only shared."
        >
          <div className="mt-3 flex gap-2">
            {confirming ? (
              <>
                <Button
                  variant="danger"
                  onClick={() => {
                    setBusy(true);
                    void remove().finally(() => {
                      setBusy(false);
                      setConfirming(false);
                    });
                  }}
                  disabled={busy}
                  data-testid="sandbox-panel-remove-confirm"
                >
                  Remove it
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  Keep it
                </Button>
              </>
            ) : (
              <Button onClick={() => setConfirming(true)} data-testid="sandbox-panel-remove">
                Remove…
              </Button>
            )}
          </div>
        </SettingRow>
      </SettingSection>
    </div>
  );
}

/**
 * ITS DESKTOP — computer use without the Mac's permissions. It installs itself
 * the first time the model uses it (a few minutes, about 400 MB); here it can be
 * installed ahead of time while the sandbox computer runs.
 */
function DesktopSection({ running }: { running: boolean }): JSX.Element {
  const [desk, setDesk] = useState<VmDesktopStatus | null>(null);
  useEffect(() => {
    if (!running) {
      setDesk(null);
      return;
    }
    let live = true;
    const read = async () => {
      const s = await window.piDesktop.invoke('vm:desktop', {}).catch(() => null);
      if (live) setDesk(s);
    };
    void read();
    const t = window.setInterval(() => void read(), 3000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, [running]);
  const hint = !running
    ? 'A Linux desktop (Firefox, a terminal, files) the model can see and use. It installs the first time the model needs it.'
    : desk?.job === 'installing'
      ? 'Installing (a few minutes)…'
      : desk?.installed === true
        ? desk.running === true
          ? 'Installed and running. The canvas shows it while the model uses it.'
          : 'Installed.'
        : desk?.job === 'error'
          ? `It could not be installed: ${desk.message ?? ''}`
          : 'Not installed yet: about 400 MB, a few minutes.';
  return (
    <SettingSection
      title="Desktop"
      description="Computer use inside the sandbox: nothing on your Mac to allow."
    >
      <SettingRow label="Sandbox desktop" hint={hint}>
        {running && desk?.installed !== true && desk?.job !== 'installing' ? (
          <div className="mt-3">
            <Button
              onClick={() => {
                void window.piDesktop
                  .invoke('vm:desktop', { install: true })
                  .then((s) => setDesk(s))
                  .catch(() => undefined);
              }}
              data-testid="sandbox-panel-desktop-install"
            >
              Install now
            </Button>
          </div>
        ) : null}
      </SettingRow>
    </SettingSection>
  );
}
