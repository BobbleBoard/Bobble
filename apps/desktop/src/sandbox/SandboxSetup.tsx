/**
 * SET UP A SANDBOX COMPUTER — the sheet.
 *
 * The user (2026-11-28): "really smooth setup where they say 'allocate <slider>
 * storage, <slider> memory, OS <dropdown win/linux>, w/ reccomended already put,
 * and then a download button". So: the system, three sliders at the values this
 * Mac can spare, what will happen in a sentence, and Download. Then the same
 * sheet shows it happening — the download, the check, the first start — and says
 * when it is ready. Closing it mid-way leaves the work going; the settings panel
 * and the folder chip show where it is.
 */

import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogField,
  DialogFooter,
  DialogHeader,
  DialogSummary,
  DialogTitle,
  IconDownload,
  ProgressBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@bobble/ui';
import type { VmSizes } from '@bobble/vm';
import { type JSX, useEffect, useId, useState } from 'react';
import { SettingSlider } from '../settings/parts';
import { useVmStore } from '../state/vm-store';

const gb = (mib: number): string => `${Math.round(mib / 1024)} GB`;

export function SandboxSetupDialog(): JSX.Element | null {
  const open = useVmStore((s) => s.sheetOpen);
  const close = useVmStore((s) => s.closeSheet);
  if (!open) return null;
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        className="pd-sandbox-sheet"
        data-testid="sandbox-sheet"
        /* The setup restarts the chat onto the new computer when it is ready, and
           the composer takes focus then: a sheet that closed on focus leaving it
           vanished at the very moment it had "Ready" to say (MEASURED, the live
           run of 2026-11-30). It closes by its buttons, Escape or a click away. */
        onFocusOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <div className="min-w-0">
            <DialogTitle>Set up a sandbox computer</DialogTitle>
            <DialogDescription>
              A Linux computer of its own, inside this Mac. The model's commands run there, and your
              Mac's files stay out of reach except the folders you give it.
            </DialogDescription>
          </div>
        </DialogHeader>
        <SheetBody />
      </DialogContent>
    </Dialog>
  );
}

function SheetBody(): JSX.Element {
  const status = useVmStore((s) => s.status);
  const phase = status?.phase;
  if (phase === 'installing') return <Progress />;
  if (phase === 'running' || phase === 'stopped' || phase === 'starting') return <Ready />;
  return <Form />;
}

function Form(): JSX.Element {
  const info = useVmStore((s) => s.info);
  const status = useVmStore((s) => s.status);
  const install = useVmStore((s) => s.install);
  const close = useVmStore((s) => s.closeSheet);
  const [image, setImage] = useState('debian-13-arm64');
  const [sizes, setSizes] = useState<VmSizes | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const systemId = useId();

  useEffect(() => {
    if (info !== null && sizes === null) setSizes(info.recommended);
  }, [info, sizes]);

  if (info === null || sizes === null) {
    return (
      <DialogBody>
        <span className="text-footnote text-text-muted">Looking at this Mac…</span>
      </DialogBody>
    );
  }
  const chosen = info.images.find((i) => i.id === image);
  const rec = info.recommended;
  const recNote = (v: number, r: number, fmt: (n: number) => string) =>
    v === r ? 'Recommended' : `Recommended: ${fmt(r)}`;
  const download = async () => {
    setProblem(null);
    const r = await install(image, sizes);
    if (!r.ok) setProblem(r.message ?? 'It could not start.');
  };

  return (
    <>
      <DialogBody data-testid="sandbox-form">
        {!info.supported ? (
          <span className="text-footnote text-status-danger-fg" data-testid="sandbox-unsupported">
            {info.why}
          </span>
        ) : null}
        <DialogField htmlFor={systemId} label="System">
          <Select value={image} onValueChange={setImage}>
            <SelectTrigger id={systemId} data-testid="sandbox-system" className="pd-sandbox-system">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {info.images.map((i) => (
                <SelectItem
                  key={i.id}
                  value={i.id}
                  disabled={i.unavailable !== undefined}
                  {...(i.unavailable !== undefined ? { description: i.unavailable } : {})}
                  data-testid={`sandbox-system-${i.id}`}
                >
                  {i.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </DialogField>
        <div className="flex flex-col gap-5" data-testid="sandbox-sliders">
          <SettingSlider
            label="Storage"
            hint={`${recNote(sizes.diskGiB, rec.diskGiB, (n) => `${n} GB`)}. A ceiling: it takes only what it uses.`}
            value={sizes.diskGiB}
            min={info.bounds.diskGiB.min}
            max={info.bounds.diskGiB.max}
            step={info.bounds.diskGiB.step}
            format={(v) => `${v} GB`}
            onChange={(v) => setSizes({ ...sizes, diskGiB: v })}
            testId="sandbox-disk"
          />
          <SettingSlider
            label="Memory"
            hint={`${recNote(sizes.memoryMiB, rec.memoryMiB, gb)}. Used only while it runs; the rest stays with your models.`}
            value={sizes.memoryMiB}
            min={info.bounds.memoryMiB.min}
            max={info.bounds.memoryMiB.max}
            step={info.bounds.memoryMiB.step}
            format={gb}
            onChange={(v) => setSizes({ ...sizes, memoryMiB: v })}
            testId="sandbox-memory"
          />
          <SettingSlider
            label="Processors"
            hint={recNote(sizes.cpus, rec.cpus, (n) => `${n}`)}
            value={sizes.cpus}
            min={info.bounds.cpus.min}
            max={info.bounds.cpus.max}
            step={1}
            onChange={(v) => setSizes({ ...sizes, cpus: v })}
            testId="sandbox-cpus"
          />
        </div>
        <DialogSummary
          icon={<IconDownload size={16} />}
          data-testid="sandbox-summary"
          note={
            problem ??
            (status?.phase === 'error' && status.error !== undefined
              ? `Last try: ${status.error}`
              : 'Then it sets itself up, once: a few minutes. It sleeps when nothing is running.')
          }
        >
          Downloads <strong>about {chosen?.approxMB ?? 220} MB</strong> of Linux from Debian, into{' '}
          <strong>~/Bobble/Sandbox</strong>.
        </DialogSummary>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={close} data-testid="sandbox-cancel">
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={!info.supported || chosen?.unavailable !== undefined}
          onClick={() => void download()}
          data-testid="sandbox-download"
        >
          Download
        </Button>
      </DialogFooter>
    </>
  );
}

function Progress(): JSX.Element {
  const status = useVmStore((s) => s.status);
  const cancel = useVmStore((s) => s.cancelInstall);
  const close = useVmStore((s) => s.closeSheet);
  const p = status?.install;
  const value =
    p?.step === 'download' && p.total !== undefined && p.total > 0
      ? (p.received ?? 0) / p.total
      : null;
  const steps: ReadonlyArray<{ id: string; label: string }> = [
    { id: 'download', label: 'Download' },
    { id: 'verify', label: 'Check' },
    { id: 'unpack', label: 'Unpack' },
    { id: 'first-start', label: 'First start' },
    { id: 'tools', label: 'Tools' },
  ];
  const at = steps.findIndex((s) => s.id === (p?.step === 'prepare' ? 'unpack' : p?.step));
  return (
    <>
      <DialogBody data-testid="sandbox-progress">
        <div className="flex flex-col gap-3">
          <span className="text-body text-text-primary" data-testid="sandbox-progress-line">
            {status?.line}
          </span>
          <ProgressBar value={value} />
          <ol className="pd-sandbox-steps" aria-label="Steps">
            {steps.map((s, i) => (
              <li key={s.id} data-state={i < at ? 'done' : i === at ? 'now' : 'next'}>
                {s.label}
              </li>
            ))}
          </ol>
        </div>
      </DialogBody>
      <DialogFooter>
        {p?.step === 'download' ? (
          <Button variant="ghost" onClick={() => void cancel()} data-testid="sandbox-stop-download">
            Stop download
          </Button>
        ) : null}
        <Button variant="secondary" onClick={close} data-testid="sandbox-hide">
          Keep going in the background
        </Button>
      </DialogFooter>
    </>
  );
}

function Ready(): JSX.Element {
  const status = useVmStore((s) => s.status);
  const close = useVmStore((s) => s.closeSheet);
  return (
    <>
      <DialogBody data-testid="sandbox-ready">
        <DialogSummary
          note={`${status?.line ?? ''} Full Access (in the + menu) runs a folder's commands on this Mac instead.`}
        >
          <strong>Ready.</strong> The model's commands now run in it.
        </DialogSummary>
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" onClick={close} data-testid="sandbox-done">
          Done
        </Button>
      </DialogFooter>
    </>
  );
}
