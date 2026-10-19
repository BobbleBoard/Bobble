/**
 * CLIPS — the second half of the History + Clips panel: the parts of the
 * sound on the card, after a split or a join. One can be moved up or down or
 * removed; each change is a new version, in History above.
 */
import { IconButton, IconChevronDown, IconPlus, IconTrash } from '@bobble/ui';
import type { JSX } from 'react';
import { PanelSection } from '../EditorParts';
import { type Clip, seconds } from './audio-model';
import { Wave } from './Wave';

export function ClipsSection({
  clips,
  peaks,
  duration,
  selected,
  onSelect,
  onMove,
  onRemove,
  onAdd,
  busy,
}: {
  clips: readonly Clip[];
  /** The whole take's shape; each clip's thumbnail is its share of it. */
  peaks: readonly number[] | null;
  duration: number;
  selected: number | null;
  onSelect: (i: number) => void;
  onMove: (i: number, by: -1 | 1) => void;
  onRemove: (i: number) => void;
  onAdd: () => void;
  busy: boolean;
}): JSX.Element {
  const d = duration > 0 ? duration : 1;
  return (
    <PanelSection
      title="Clips"
      count={clips.length}
      action={
        <IconButton aria-label="Add a clip at the end" size="sm" onClick={onAdd} disabled={busy}>
          <IconPlus size={14} />
        </IconButton>
      }
    >
      <div data-testid="audio-clips">
        {clips.length === 0 ? (
          <p className="ed-panel-empty">Make a sound, then split it or add a clip at the end.</p>
        ) : (
          <ul className="ed-layers ae-clips">
            {clips.map((c, i) => (
              <li
                key={`${c.start.toFixed(3)}:${c.name}`}
                className="ed-layer ae-clip"
                data-selected={selected === i ? 'true' : undefined}
                data-testid="audio-clip"
              >
                <button
                  type="button"
                  className="ae-clip-main pd-focusable"
                  onClick={() => onSelect(i)}
                >
                  <span className="ed-layer-thumb ae-clip-thumb">
                    <Wave
                      peaks={
                        peaks === null
                          ? null
                          : peaks.slice(
                              Math.floor((c.start / d) * peaks.length),
                              Math.max(
                                Math.floor((c.start / d) * peaks.length) + 1,
                                Math.ceil((c.end / d) * peaks.length),
                              ),
                            )
                      }
                      width={22}
                      height={18}
                      pitch={2.2}
                      bar={1.2}
                    />
                  </span>
                  <span className="ed-layer-name">
                    {c.name}
                    <br />
                    <span className="ed-layer-kind">{c.note}</span>
                  </span>
                  <span className="ae-clip-len">{seconds(c.end - c.start)}</span>
                </button>
                {clips.length > 1 ? (
                  <span className="ae-clip-actions">
                    <IconButton
                      aria-label={`Move ${c.name} earlier`}
                      size="sm"
                      disabled={busy || i === 0}
                      onClick={() => onMove(i, -1)}
                    >
                      <IconChevronDown size={14} className="ae-up" />
                    </IconButton>
                    <IconButton
                      aria-label={`Move ${c.name} later`}
                      size="sm"
                      disabled={busy || i === clips.length - 1}
                      onClick={() => onMove(i, 1)}
                    >
                      <IconChevronDown size={14} />
                    </IconButton>
                    <IconButton
                      aria-label={`Remove ${c.name}`}
                      size="sm"
                      disabled={busy}
                      onClick={() => onRemove(i)}
                    >
                      <IconTrash size={14} />
                    </IconButton>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </PanelSection>
  );
}
