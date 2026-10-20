/**
 * REMOVING SOMETHING FROM THIS MAC, SAID PLAINLY — one dialog for Storage and
 * On this Mac.
 *
 * What it does has not changed (2026-09-13): the item goes to the Trash, never
 * `rm`, through `storage:trash`. Main refuses anything outside Bobble's folders,
 * the whole library, and anything serving right now, and removes the engine's
 * link with it. What changed is the words. The old dialog was titled with the
 * folder slug ("Delete gemma-4-e4b?") and ended "A model an engine reaches
 * through a link loses the link too." Now it says what you lose and how to get
 * it back: "Gemma 4 E4B moves to the Trash. You can download it again from
 * Discover any time." The link note stays for power mode, where it means
 * something.
 *
 * "Don't show again" is the same setting as before (`hideDeleteModelConfirm`).
 */
import {
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@bobble/ui';
import { type JSX, useState } from 'react';
import { formatBytes } from '../settings/model-manager-logic';
import { useSettingsStore } from '../state/settings-store';

export interface RemoveTarget {
  /** The name a person knows it by. */
  readonly name: string;
  readonly path: string;
  readonly bytes: number;
  /** A model can be downloaded again; leftovers are simply gone. */
  readonly kind: 'model' | 'unfinished' | 'empty' | 'tool' | 'data';
  readonly hubLinked?: boolean;
}

export function sizeLabel(n: number): string {
  if (n <= 0) return '0 MB';
  if (n < 1e6) return `${Math.max(1, Math.round(n / 1e3))} KB`;
  return formatBytes(n);
}

/** What happens, in one or two sentences. */
export function removeSentence(targets: readonly RemoveTarget[], power: boolean): string {
  const bytes = targets.reduce((s, t) => s + t.bytes, 0);
  const one = targets.length === 1 ? targets[0] : undefined;
  const what =
    one === undefined
      ? `These ${targets.length} items (${sizeLabel(bytes)})`
      : `${sizeLabel(bytes)}`;
  const base = `${what} ${one === undefined ? 'move' : 'moves'} to the Trash, so you can put ${one === undefined ? 'them' : 'it'} back until you empty it.`;
  const models = targets.some((t) => t.kind === 'model');
  const leftovers = targets.every((t) => t.kind === 'unfinished' || t.kind === 'empty');
  const after = leftovers
    ? ' Nothing uses it, so nothing stops working.'
    : models
      ? one !== undefined
        ? ' You can download it again from Discover any time.'
        : ' You can download any of them again from Discover.'
      : '';
  const link =
    power && targets.some((t) => t.hubLinked === true)
      ? ' The engine reaches it through a link, which goes too.'
      : '';
  return `${base}${after}${link}`;
}

export function RemoveDialog({
  targets,
  power,
  onCancel,
  onConfirm,
}: {
  /** null = closed. */
  readonly targets: readonly RemoveTarget[] | null;
  readonly power: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: (targets: readonly RemoveTarget[]) => void;
}): JSX.Element {
  const [dontAsk, setDontAsk] = useState(false);
  const one = targets !== null && targets.length === 1 ? targets[0] : undefined;
  return (
    <Dialog
      open={targets !== null}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
    >
      <DialogContent data-testid="delete-model-dialog" className="max-w-[440px]">
        <DialogHeader>
          <DialogTitle>
            {one !== undefined
              ? one.kind === 'unfinished' || one.kind === 'empty'
                ? 'Clear this leftover?'
                : `Remove ${one.name}?`
              : `Remove ${targets?.length ?? 0} items?`}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p className="text-body text-text-secondary" data-testid="delete-model-sentence">
            {targets === null ? '' : removeSentence(targets, power)}
          </p>
          {targets !== null && targets.length > 1 ? (
            <ul className="pd-st-dialog-list">
              {targets.slice(0, 8).map((t) => (
                <li key={t.path}>
                  {t.name} <span>{sizeLabel(t.bytes)}</span>
                </li>
              ))}
              {targets.length > 8 ? <li>…and {targets.length - 8} more</li> : null}
            </ul>
          ) : null}
          {power && one !== undefined ? (
            <p className="mt-2 break-all font-mono text-caption text-text-muted">{one.path}</p>
          ) : null}
          <label
            htmlFor="delete-model-dontask"
            className="mt-3 flex cursor-pointer items-center gap-2 text-footnote text-text-muted"
          >
            <Checkbox
              id="delete-model-dontask"
              checked={dontAsk}
              onCheckedChange={(v) => setDontAsk(v === true)}
              data-testid="delete-model-dontask"
            />
            Don’t ask again
          </label>
        </DialogBody>
        <DialogFooter>
          <button type="button" className="pd-btn-ghost pd-focusable" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="pd-btn-danger pd-focusable"
            data-testid="delete-model-confirm"
            onClick={() => {
              if (targets === null) return;
              if (dontAsk)
                void useSettingsStore.getState().update({ hideDeleteModelConfirm: true });
              setDontAsk(false);
              onConfirm(targets);
            }}
          >
            Move to Trash
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Move to the Trash and say what happened, in words. The raw reasons of any
 * failure go through `sayIfRaw` at the caller.
 */
export async function trashTargets(
  targets: readonly RemoveTarget[],
): Promise<{ done: number; freed: number; firstError?: string }> {
  const r = await window.piDesktop
    .invoke('storage:trash', { paths: targets.map((t) => t.path) })
    .catch((e: unknown) => ({
      ok: false,
      freed: 0,
      failed: targets.map((t) => ({ path: t.path, error: String(e) })),
    }));
  return {
    done: targets.length - r.failed.length,
    freed: r.freed,
    ...(r.failed[0] === undefined ? {} : { firstError: r.failed[0].error }),
  };
}

/** The sentence after a removal. */
export function removedSentence(
  targets: readonly RemoveTarget[],
  result: { done: number; freed: number },
): string {
  if (result.done === 0) return '';
  const what =
    result.done === 1 && targets.length === 1 ? (targets[0]?.name ?? 'It') : `${result.done} items`;
  const bytes = result.freed > 0 ? result.freed : targets.reduce((s, t) => s + t.bytes, 0);
  return `${what} moved to the Trash. Empty the Trash to free ${sizeLabel(bytes)}.`;
}
