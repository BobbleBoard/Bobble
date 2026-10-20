/**
 * WHICH FILE OF A MODEL TO GET — and the one button that gets it.
 *
 * THE FIT VERDICT AND THE RECOMMENDATION ARE NOT RE-DECIDED HERE.
 * `recommendedQuant` / `quantFit` in settings/model-manager-logic.ts own the RAM
 * maths (the projector, the launch context, the Unsloth-style three-key order).
 * This component asks them and draws the answer.
 *
 * WHAT CHANGED (2026-10-19). The user: the model manager "needs to be more user
 * friendly unless they want it to be technical." The pane used to show a
 * headline Download button AND, under it, a quant row with a second Download
 * button. It read "Q8_0 8.9 GB" with a coloured dot whose meaning lived in a
 * tooltip. Now:
 *
 *   - ONE ACTION. The block owns the headline button: Download, then the bar
 *     with its X while it runs, then "On this Mac" with Use once it is here.
 *   - THE FIT IN WORDS, beside its dot: "Balanced · 5.2 GB download · fits this
 *     Mac". The dot's tooltip still shows the working.
 *   - THE QUANT NAMES ARE POWER MODE'S. In user mode the file is a quality
 *     ("Balanced", "High quality") and the version list sits behind "Show
 *     details". In power mode the raw names show and the list is always there.
 *
 * WHAT DID NOT CHANGE, per the user's earlier notes on this list. It is ordered
 * largest to smallest, with the recommendation pinned above a rule. A
 * selection is (quant, WHERE it was clicked), so the pinned row and its twin
 * highlight independently. Rows take the hover height of the button beside
 * them (`.pd-quant-menu`).
 */
import { IconCheck, IconChevronDown, IconChevronRight, Tooltip } from '@bobble/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cx } from '../onboarding/cx';
import { type QuantOption, quantFit, recommendedQuant } from '../settings/model-manager-logic';
import { DownloadBar } from './DownloadBar';
import { fitWords, quantWords } from './model-words';
import { compactBytes } from './models-layout';
import { Pill } from './Pill';
import { useOutsideClose } from './use-outside-close';

/** Tone → the dot's colour in the menu rows. `default` means "we could not tell". */
const TONE_CLASS: Record<string, string> = {
  success: 'bg-status-success-fg',
  warning: 'bg-status-warning-fg',
  danger: 'bg-status-danger-fg',
  default: 'bg-border-strong',
};

/** Where a chosen row lives. The same quant in both places is two selections. */
interface Pick {
  readonly quant: string;
  readonly from: 'pinned' | 'list';
}

export interface QuantPickerProps {
  readonly options: readonly QuantOption[];
  readonly totalRamGB: number;
  readonly modelMaxContext?: number;
  readonly mmprojBytes?: number;
  readonly isDownloaded?: (quant: string) => boolean;
  readonly loading?: boolean;
  readonly format?: string;
  /** Called with the quant to fetch. */
  readonly onDownload: (quant: string | undefined) => void;
  readonly downloading?: boolean;
  /** Raw quant names, the format, and the version list always open. */
  readonly power?: boolean;
  /** The transfer in flight for this model, for the bar that replaces the button. */
  readonly progress?: {
    readonly fraction: number | null;
    readonly received?: number;
    readonly total?: number | null;
    readonly eta?: string;
  };
  readonly onCancel?: () => void;
  /** Put an on-disk quant to work (the chat model). */
  readonly onUse?: (quant: string) => void;
}

export function QuantPicker({
  options,
  totalRamGB,
  modelMaxContext,
  mmprojBytes,
  isDownloaded = () => false,
  loading = false,
  format,
  onDownload,
  downloading = false,
  power = false,
  progress,
  onCancel,
  onUse,
}: QuantPickerProps) {
  const fitInput = useMemo(
    () => ({ totalRamGB, modelMaxContext, mmprojBytes }),
    [totalRamGB, modelMaxContext, mmprojBytes],
  );
  /* Largest → smallest, as asked. Ties break on name so the list cannot reorder. */
  const ordered = useMemo(
    () => [...options].sort((a, b) => b.bytes - a.bytes || a.quant.localeCompare(b.quant)),
    [options],
  );
  const best = useMemo(
    () => recommendedQuant(options, fitInput, isDownloaded),
    [options, fitInput, isDownloaded],
  );

  const [picked, setPicked] = useState<Pick | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useOutsideClose(open, rootRef, close);

  /* A different model's ladder clears an explicit choice. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on ladder change
  useEffect(() => {
    setPicked(undefined);
  }, [options]);

  const name = (quant: string) => (power ? quant : quantWords(quant).label);

  if (loading) {
    /* The same shape as the loaded block, so nothing below moves when it lands. */
    return (
      <div className="mt-4 flex flex-col gap-3" data-testid="quant-picker-loading">
        <div className="pd-fit">
          <span className="pd-fit-dot" />
          <span className="text-text-muted">Checking which version fits this Mac…</span>
        </div>
        <div className="pd-pane-actions">
          <button type="button" className="pd-model-btn pd-model-btn--md" disabled>
            Download
          </button>
        </div>
      </div>
    );
  }

  /* Nothing picked means the recommendation — Download without opening the list gets the right file. */
  const active = ordered.find((o) => o.quant === (picked?.quant ?? best?.quant)) ?? best;
  if (active === undefined) {
    // No ladder (an MLX or safetensors repo): nothing to choose between, so nothing to draw.
    return null;
  }
  const activeFit = quantFit({ ...fitInput, modelBytes: active.bytes });
  const activeOnDisk = isDownloaded(active.quant);
  const fitText = fitWords(activeFit.tone);
  const busy = downloading || progress !== undefined;

  /** One row of the version list. `pinned` carries the badge; its twin below does not. */
  const row = (o: QuantOption, from: 'pinned' | 'list') => {
    const fit = quantFit({ ...fitInput, modelBytes: o.bytes });
    const here =
      picked === undefined
        ? from === 'pinned' && o.quant === best?.quant
        : picked.from === from && picked.quant === o.quant;
    return (
      <button
        key={`${from}:${o.quant}`}
        type="button"
        data-testid={`quant-opt-${from}-${o.quant}`}
        data-selected={here}
        onClick={() => {
          setPicked({ quant: o.quant, from });
          setOpen(false);
        }}
        className={cx('pd-menu-item', here && 'bg-bg-hover font-medium')}
      >
        <Tooltip label={fit.detail ?? fit.label} side="left">
          <span className={cx('h-2 w-2 shrink-0 rounded-full', TONE_CLASS[fit.tone])} />
        </Tooltip>
        <span className="min-w-0 flex-1 truncate">
          {name(o.quant)}
          {power ? null : <span className="ml-2 text-caption text-text-muted">{o.quant}</span>}
        </span>
        {from === 'pinned' ? (
          <span className="shrink-0 rounded-full border border-border-default px-1.5 text-caption text-text-secondary">
            Recommended
          </span>
        ) : null}
        {isDownloaded(o.quant) ? (
          <span className="shrink-0 text-caption text-text-muted">on this Mac</span>
        ) : null}
        <span
          data-testid="quant-size"
          data-bytes={o.bytes}
          className="shrink-0 text-footnote text-text-muted tabular-nums"
        >
          {compactBytes(o.bytes)}
        </span>
        {here ? <IconCheck size={13} className="shrink-0 text-text-muted" /> : null}
      </button>
    );
  };

  const chooser = (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        data-testid="quant-current"
        onClick={() => setOpen((v) => !v)}
        disabled={ordered.length < 2}
        /* The hover fills a real target around the words (the user: "much more
           fitting, significantly larger all around"). The trigger is the whole
           version row now, so the fill is the row: rounded-lg, a generous
           px-3 py-2.5, and nothing inside it moves on hover. */
        className={cx(
          'pd-focusable flex w-full min-w-0 items-center gap-2 rounded-lg border border-border-subtle bg-bg-inset px-3 py-2.5 text-left transition-colors',
          ordered.length < 2 ? 'cursor-default' : 'hover:bg-bg-hover',
        )}
      >
        <span className="shrink-0 text-footnote text-text-muted">Version</span>
        <span className="min-w-0 flex-1 truncate text-footnote font-medium text-text-primary">
          {name(active.quant)}
          {power ? null : (
            <span className="ml-1.5 font-normal text-text-muted">{active.quant}</span>
          )}
        </span>
        {power && format !== undefined ? (
          <span className="shrink-0 rounded-md bg-bg-raised px-1.5 py-0.5 text-caption text-text-secondary">
            {format}
          </span>
        ) : null}
        <span className="shrink-0 text-footnote text-text-muted tabular-nums">
          {compactBytes(active.bytes)}
        </span>
        {ordered.length > 1 ? (
          <IconChevronDown size={14} className="shrink-0 text-text-muted" />
        ) : null}
      </button>
      {open ? (
        <div
          data-testid="quant-menu"
          className="pd-menu pd-quant-menu absolute top-full right-0 left-0 z-20 mt-1 max-h-[360px]"
        >
          {best !== undefined ? (
            <>
              {row(best, 'pinned')}
              <div className="pd-menu-separator" />
            </>
          ) : null}
          {ordered.map((o) => row(o, 'list'))}
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="mt-4 flex flex-col gap-3" data-testid="quant-picker">
      {/* The fit, in words. */}
      <div className="pd-fit" data-testid="quant-fit">
        <Tooltip label={activeFit.detail ?? activeFit.label} side="top">
          <span className="pd-fit-dot" data-testid="quant-fit-dot" data-tone={activeFit.tone} />
        </Tooltip>
        <span>
          {name(active.quant)} · {compactBytes(active.bytes)}
          {activeOnDisk ? ' on this Mac' : ' download'}
          {fitText === '' ? '' : ` · ${fitText}`}
        </span>
      </div>

      {/* The one action: Download → the bar → On this Mac + Use. */}
      <div className="pd-pane-actions">
        {activeOnDisk ? (
          <>
            <Pill tone="success" icon={<IconCheck size={11} />} testid="quant-on-disk">
              On this Mac
            </Pill>
            {onUse !== undefined ? (
              <button
                type="button"
                className="pd-model-btn pd-model-btn--md"
                onClick={() => onUse(active.quant)}
                data-testid="quant-use"
              >
                Use
              </button>
            ) : null}
          </>
        ) : busy ? (
          <span className="flex min-w-0 flex-1 items-center" data-testid="detail-download-progress">
            <DownloadBar
              grow
              fraction={
                progress !== undefined && progress.fraction !== null && progress.fraction > 0
                  ? progress.fraction
                  : null
              }
              received={progress?.received}
              total={progress?.total}
              eta={progress?.eta}
              testid="detail-download-bar"
              onCancel={() => onCancel?.()}
            />
          </span>
        ) : (
          /* Two names for the one button: it is both the pane's headline
             Download (`detail-download`) and the picker's (`quant-download`),
             which used to be two buttons. */
          <span className="inline-flex" data-testid="quant-download">
            <button
              type="button"
              data-testid="detail-download"
              onClick={() => onDownload(active.quant)}
              className="pd-model-btn pd-model-btn--md"
            >
              Download
            </button>
          </span>
        )}
      </div>

      {/* The versions: power mode's always; user mode's behind Show details. */}
      {ordered.length > 1 ? (
        power ? (
          chooser
        ) : (
          <div>
            <button
              type="button"
              className="pd-disclose"
              aria-expanded={details}
              onClick={() => setDetails((v) => !v)}
              data-testid="quant-details"
            >
              <IconChevronRight size={13} />
              {details ? 'Hide details' : 'Show details'}
            </button>
            <div className="pd-hub-reveal" data-open={details} inert={!details}>
              <div>
                <div className="pt-2">
                  {chooser}
                  <p className="mt-2 mb-0 text-caption text-text-muted">
                    Smaller versions download faster and leave more room; bigger ones are a little
                    sharper. The recommended one is the best fit for this Mac.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}
