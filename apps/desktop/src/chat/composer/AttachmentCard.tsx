/**
 * FILE INPUTS LIKE PASTES (the user, 2026-11-23): "every attachment a small card with a
 * tiny preview (screenshot shows the picture, audio a waveform), click to open full
 * screen like other visuals. Expanded view: filename / filesize / tokens bottom
 * right."
 *
 * The chip this replaces was a 48 px box that slid open on hover: a picture was a
 * thumbnail the size of a fingernail, a sound and a PDF the same page glyph, a note
 * the letters "MD". Beside a pasted block (a card with its text on it) the files
 * looked like a different feature. Now every attachment is a card of the paste
 * card's family: what it is on its face (the picture, the sound's waveform, the
 * note's first lines, the file's page), its name along the foot, and one click
 * opens it full screen with its facts at the bottom right.
 *
 * Selection is kept (⌘C / ⌘X between messages): a click on the name selects, as
 * does a shift- or ⌘-click anywhere; a plain click on the face opens.
 */
import { FileGlyph, FolderGlyph, IconClose, Spinner } from '@bobble/ui';
import { type ReactNode, useEffect, useState } from 'react';
import { ExpandedScrim } from '../../media/ExpandedScrim';
import { revealFile } from '../../media/media-actions';
import { peaksOf } from '../audio-peaks';
import { pdFileUrl } from '../canvas/file-preview';
import { IconWarning } from '../icons-pill';
import { attachmentMeta } from './attachment-view';

/** Sounds get a waveform on their face. */
export const AUDIO_EXT = /\.(wav|mp3|m4a|aac|flac|ogg|aiff?)$/i;
const WAVE_BARS = 28;

export type AttachmentCardKind = 'image' | 'text' | 'file' | 'folder';

/** "name · size · tokens", the parts that are known. */
export function attachmentFacts(a: {
  name: string;
  kind: AttachmentCardKind;
  bytes?: number;
  text?: string;
  entries?: number;
}): string {
  const meta = attachmentMeta(a);
  return [a.name, meta.size, meta.tokens ?? ''].filter((p) => p !== '').join(' · ');
}

/** The sound's shape, read once from its file (main hands the one file to pd-file://). */
function useWave(path: string | undefined, on: boolean): number[] | null {
  const [peaks, setPeaks] = useState<number[] | null>(null);
  useEffect(() => {
    if (!on || path === undefined || path === '') return;
    const ac = new AbortController();
    void window.piDesktop
      .invoke('attachments:hand', { path })
      .then((r) => (r.ok ? peaksOf(pdFileUrl(path), WAVE_BARS, ac.signal) : null))
      .then((p) => {
        if (p !== null && !ac.signal.aborted) setPeaks(p);
      })
      .catch(() => undefined);
    return () => ac.abort();
  }, [path, on]);
  return peaks;
}

/** Main hands one file to pd-file:// (pictures and sounds outside the app's folders). */
function useHanded(path: string | undefined): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (path === undefined || path === '') return;
    let live = true;
    void window.piDesktop
      .invoke('attachments:hand', { path })
      .then((r) => {
        if (live) setOk(r.ok);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [path]);
  return ok;
}

function Wave({ peaks, bars = WAVE_BARS }: { peaks: number[] | null; bars?: number }) {
  const values = peaks ?? Array.from({ length: bars }, (_, i) => 0.25 + 0.15 * Math.sin(i * 0.9));
  const w = 4;
  const gap = 2;
  const width = values.length * (w + gap) - gap;
  return (
    <svg
      className="pd-acard-wave"
      data-ready={peaks !== null || undefined}
      viewBox={`0 0 ${width} 40`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {values.map((v, i) => {
        const h = Math.max(3, Math.round(v * 36));
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of bars
          <rect key={i} x={i * (w + gap)} y={(40 - h) / 2} width={w} height={h} rx={2} />
        );
      })}
    </svg>
  );
}

export function AttachmentCard({
  name,
  kind,
  dataUri,
  text,
  path,
  bytes,
  entries,
  detail,
  onRemove,
  onOpenPicture,
  onSelect,
  selected = false,
  prefilling = false,
  blind = false,
}: {
  name: string;
  kind: AttachmentCardKind;
  dataUri?: string;
  text?: string;
  path?: string;
  bytes?: number;
  entries?: number;
  /** What it is when its size is not known here ("PDF, 2.3 MB"): a sent message's file. */
  detail?: string;
  /** Shown in the composer only — a sent message cannot be un-attached. */
  onRemove?: () => void;
  /** A picture opens in the image viewer (resolves false when it has no file). */
  onOpenPicture?: (facts: string) => Promise<boolean>;
  onSelect?: (mods: { shift?: boolean; meta?: boolean }) => void;
  selected?: boolean;
  /** Still being read into the model: a spinner beside the name. */
  prefilling?: boolean;
  /** The selected model cannot see pictures: badge this one. */
  blind?: boolean;
}): ReactNode {
  const [open, setOpen] = useState(false);
  /* A picture a sent message names by its path has no pixels here: main hands the
     one file to pd-file:// and the card shows it from there. */
  const byPath = kind === 'image' && dataUri === undefined && path !== undefined;
  const handed = useHanded(byPath ? path : undefined);
  const pictureSrc = dataUri ?? (handed && path !== undefined ? pdFileUrl(path) : undefined);
  const isImage = kind === 'image' && pictureSrc !== undefined;
  const isAudio = kind === 'file' && AUDIO_EXT.test(name);
  const peaks = useWave(path, isAudio);
  const known = attachmentFacts({
    name,
    kind,
    ...(bytes !== undefined ? { bytes } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(entries !== undefined ? { entries } : {}),
  });
  const facts =
    bytes === undefined && detail !== undefined && detail !== ''
      ? `${name} · ${detail.replace(/, /g, ' · ')}`
      : known;
  const ext = (() => {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1) : '';
  })();
  const face = isImage ? 'image' : isAudio ? 'audio' : kind === 'text' ? 'text' : kind;

  const openIt = () => {
    if (isImage && onOpenPicture !== undefined) {
      void onOpenPicture(facts).then((ok) => {
        if (!ok) setOpen(true);
      });
      return;
    }
    if (kind === 'folder' && path !== undefined) {
      revealFile(path);
      return;
    }
    setOpen(true);
  };

  return (
    <>
      <div
        className="pd-acard"
        data-kind={kind}
        data-face={face}
        data-path={path}
        data-selected={selected || undefined}
        data-testid="attach-chip"
        onClickCapture={(e) => {
          if (e.shiftKey || e.metaKey || e.ctrlKey) {
            if ((e.target as HTMLElement).closest('.pd-acard-remove') !== null) return;
            e.preventDefault();
            e.stopPropagation();
            onSelect?.({ shift: e.shiftKey, meta: e.metaKey || e.ctrlKey });
          }
        }}
      >
        <button
          type="button"
          className="pd-acard-face pd-focusable"
          aria-label={kind === 'folder' ? `Show ${name} in Finder` : `Open ${name}`}
          title={kind === 'folder' ? `Show in Finder · ${path ?? name}` : `Open · ${facts}`}
          data-testid="attach-open"
          onClick={openIt}
        >
          {isImage ? (
            // biome-ignore lint/a11y/useAltText: the button carries the name
            <img className="pd-acard-picture" src={pictureSrc} draggable={false} />
          ) : isAudio ? (
            <Wave peaks={peaks} />
          ) : kind === 'text' ? (
            <span className="pd-acard-text">{(text ?? '').slice(0, 320)}</span>
          ) : kind === 'folder' ? (
            <FolderGlyph open={false} size={30} />
          ) : (
            <FileGlyph ext={ext} size={30} />
          )}
          {blind && isImage ? (
            <span
              className="pd-blind-badge"
              data-testid="attach-blind-badge"
              title="The selected model cannot read images"
            >
              <IconWarning size={14} />
            </span>
          ) : null}
        </button>
        <button
          type="button"
          className="pd-acard-foot"
          title={path ?? name}
          aria-pressed={selected}
          aria-label={`Select ${name}`}
          onClick={(e) => onSelect?.({ shift: e.shiftKey, meta: e.metaKey || e.ctrlKey })}
        >
          <span className="pd-acard-name">{name}</span>
          {prefilling ? (
            <span className="pd-acard-prefill" data-testid="attach-prefilling">
              <Spinner size={10} />
            </span>
          ) : null}
        </button>
        {onRemove !== undefined ? (
          <button
            type="button"
            className="pd-acard-remove pd-focusable"
            aria-label={`Remove ${name}`}
            onClick={onRemove}
          >
            <IconClose size={11} />
          </button>
        ) : null}
      </div>
      {open ? (
        <ExpandedScrim
          label={name}
          testid="attachment-expanded"
          stageKind={isImage ? undefined : face === 'text' ? 'text' : 'file'}
          onClose={() => setOpen(false)}
        >
          <div className="pd-acard-stage" data-face={face}>
            {isImage ? (
              // biome-ignore lint/a11y/useAltText: the dialog carries the label
              <img src={pictureSrc} className="pd-media-image" />
            ) : isAudio ? (
              <div className="pd-acard-stage-audio">
                <Wave peaks={peaks} />
                {path !== undefined ? (
                  // biome-ignore lint/a11y/useMediaCaption: a sound the person attached
                  <audio controls src={pdFileUrl(path)} />
                ) : null}
              </div>
            ) : kind === 'text' ? (
              <pre className="pd-pasted-stage-body">{text ?? ''}</pre>
            ) : (
              <div className="pd-acard-stage-file">
                <FileGlyph ext={ext} size={64} />
                {path !== undefined ? (
                  <button
                    type="button"
                    className="pd-acard-stage-reveal pd-focusable"
                    onClick={() => revealFile(path)}
                  >
                    Show in Finder
                  </button>
                ) : null}
              </div>
            )}
            <div className="pd-acard-facts" data-testid="expanded-file-facts">
              {facts}
            </div>
          </div>
        </ExpandedScrim>
      ) : null}
    </>
  );
}
