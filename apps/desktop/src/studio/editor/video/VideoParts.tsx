/**
 * The Video editor's own parts, built from the editors' shared ones
 * (../EditorParts): the Video settings body, the takes strip, and the panel's
 * Shots section beside History.
 */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconEye,
  IconPlus,
} from '@bobble/ui';
import { type JSX, useEffect, useState } from 'react';
import { Segmented } from '../../Segmented';
import { StudioPicker } from '../../StudioShell';
import { SHAPES, type Shape, SIZES } from '../../video-options';
import { SettingsRow } from '../EditorParts';
import { type ClipFrames, clipFrames, frameNear } from './video-frames';
import {
  frameRateOf,
  lengthLine,
  makesSound,
  type Shot,
  seconds,
  shotLength,
  sizeLine,
  type Take,
} from './video-model';
import { takeSrc } from './video-store';

// ── Video settings ────────────────────────────────────────────────────────

export function VideoSettingsBody({
  shape,
  onShape,
  long,
  onLong,
  size,
  length,
  onLength,
  sound,
  onSound,
  model,
  onModel,
  models,
  resolvedModel,
  enhance,
  onEnhance,
}: {
  shape: Shape;
  onShape: (v: Shape) => void;
  long: number;
  onLong: (v: number) => void;
  /** "768x432" — what Shape and Size make. */
  size: string;
  length: number;
  onLength: (v: number) => void;
  sound: boolean;
  onSound: (v: boolean) => void;
  model: string;
  onModel: (v: string) => void;
  models: readonly { value: string; label: string; hint?: string; disabled?: boolean }[];
  /** The catalog id that will run ("Recommended" resolved). */
  resolvedModel: string | null;
  enhance: boolean;
  onEnhance: (v: boolean) => void;
}): JSX.Element {
  const fps = frameRateOf(resolvedModel);
  const FIXED = 'Set by the model';
  return (
    <>
      <h3 className="pd-display-s ed-pop-title">Video settings</h3>
      <div className="ed-set-rows">
        <SettingsRow label="Shape">
          <Segmented
            testid="video-ed-shape"
            value={shape}
            onChange={onShape}
            options={SHAPES.map((s) => ({ value: s.value, label: s.label }))}
          />
        </SettingsRow>
        <SettingsRow label="Size" hint={sizeLine(size, long)}>
          <Segmented
            testid="video-ed-size"
            value={long}
            onChange={onLong}
            options={SIZES.map((s) => ({ value: s.value, label: s.label }))}
          />
        </SettingsRow>
        <SettingsRow label="Length" hint={lengthLine(length, size, resolvedModel)}>
          <Segmented
            testid="video-ed-length"
            value={length}
            onChange={onLength}
            options={[2, 4, 8].map((n) => ({ value: n, label: `${n} s` }))}
          />
        </SettingsRow>
        <SettingsRow
          label="Frame rate"
          hint="Set by the model: 16 for Wan, 24 for the others. Choosing one isn't available yet."
        >
          <Segmented
            testid="video-ed-fps"
            value={fps}
            onChange={() => undefined}
            options={[16, 24, 30].map((n) => ({
              value: n,
              label: String(n),
              ...(n === fps ? {} : { disabled: true, hint: FIXED }),
            }))}
          />
        </SettingsRow>
        <SettingsRow
          label="Sound"
          hint={
            makesSound(resolvedModel)
              ? sound
                ? 'Only LTX-2.5 makes sound. The others are silent.'
                : 'Off plays and exports the clip without its sound track.'
              : 'Only LTX-2.5 makes sound; this model makes silent clips.'
          }
        >
          <Segmented
            testid="video-ed-sound"
            value={sound ? 'on' : 'off'}
            onChange={(v) => onSound(v === 'on')}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </SettingsRow>
        <SettingsRow label="Model">
          <StudioPicker
            block
            side="bottom"
            testid="video-ed-model"
            label="Model"
            value={model}
            onChange={onModel}
            options={models}
          />
        </SettingsRow>
        <SettingsRow label="Enhance" hint="Describes the motion first, which is what a clip needs.">
          <Segmented
            testid="video-ed-enhance"
            value={enhance ? 'on' : 'off'}
            onChange={(v) => onEnhance(v === 'on')}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </SettingsRow>
      </div>
    </>
  );
}

// ── a clip's still, for a tile or a row ───────────────────────────────────

/** Read a clip's frames once and hand back one near `at` (a fraction of its length). */
function useStill(src: string | null, at = 0.2): string | undefined {
  const [set, setSet] = useState<ClipFrames | undefined>(undefined);
  useEffect(() => {
    if (src === null) return;
    let live = true;
    clipFrames(src)
      .then((s) => {
        if (live) setSet(s);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [src]);
  return set === undefined ? undefined : frameNear(set, set.duration * at);
}

function Still({ take, className }: { take: Take; className?: string }): JSX.Element {
  /* An animation draws itself; a video shows one of its frames. */
  const frame = useStill(take.kind === 'video' ? takeSrc(take) : null);
  const src = take.kind === 'image' ? takeSrc(take) : frame;
  return src !== undefined ? (
    // biome-ignore lint/a11y/useAltText: the take's name is on its control
    <img className={className} src={src} draggable={false} />
  ) : (
    <i className={className} />
  );
}

// ── the takes strip ───────────────────────────────────────────────────────

export function TakesStrip({
  takes,
  onScreen,
  durations,
  onChoose,
  onJoin,
}: {
  takes: readonly Take[];
  /** The take in the selected shot. */
  onScreen: string | null;
  durations: Readonly<Record<string, number>>;
  onChoose: (take: Take) => void;
  /** Join this take on, as the next shot. */
  onJoin: (take: Take) => void;
}): JSX.Element {
  return (
    <div className="ed-strip ved-takes" data-testid="editor-takes-strip">
      <span className="ed-strip-name">{takes.length} takes</span>
      {takes.map((t, i) => {
        const d = durations[t.path];
        return (
          <span
            key={t.path}
            className="ved-take"
            data-on={t.path === onScreen ? 'true' : undefined}
          >
            <button
              type="button"
              className="ved-take-pick pd-focusable"
              data-testid={`video-take-${i + 1}`}
              aria-label={`${t.label}: ${t.prompt}`}
              title={t.prompt}
              onClick={() => onChoose(t)}
            >
              <Still take={t} />
              <span className="ved-take-n">{i + 1}</span>
              {d !== undefined && d > 0 ? <span className="ved-take-len">{seconds(d)}</span> : null}
            </button>
            <button
              type="button"
              className="ved-take-add pd-focusable"
              data-testid={`video-take-join-${i + 1}`}
              aria-label={`Join ${t.label} on as the next shot`}
              title="Join on as the next shot"
              onClick={() => onJoin(t)}
            >
              <IconPlus size={12} />
            </button>
          </span>
        );
      })}
    </div>
  );
}

// ── the panel's Shots ─────────────────────────────────────────────────────

export function ShotsList({
  shots,
  takes,
  selected,
  onSelect,
  onToggle,
}: {
  shots: readonly Shot[];
  takes: readonly Take[];
  selected: number;
  onSelect: (index: number) => void;
  onToggle: (index: number) => void;
}): JSX.Element {
  if (shots.length === 0) {
    return (
      <ul className="ed-layers">
        <li className="ed-layer">
          <span className="ed-layer-name ed-layer-kind">No shots yet</span>
        </li>
      </ul>
    );
  }
  return (
    <ul className="ed-layers ved-shots" data-testid="video-shots">
      {shots.map((s, i) => {
        const take = takes.find((t) => t.path === s.path);
        const name = take?.prompt ?? s.path.split('/').pop() ?? 'Shot';
        const kind = [
          take?.label ?? 'Clip',
          seconds(shotLength(s)),
          ...(makesSound(take?.model) ? ['sound'] : []),
        ].join(' · ');
        return (
          <li
            key={s.id}
            className="ed-layer ved-shot"
            data-selected={i === selected ? 'true' : undefined}
            data-off={s.off === true ? 'true' : undefined}
          >
            <button
              type="button"
              className="ved-shot-pick pd-focusable"
              data-testid={`video-shot-${i + 1}`}
              onClick={() => onSelect(i)}
              title={name}
            >
              <span className="ed-layer-thumb ved-wide">
                {take !== undefined ? <Still take={take} /> : null}
              </span>
              <span className="ed-layer-name">
                {i + 1} · {name}
                <br />
                <span className="ed-layer-kind">{s.off === true ? 'Left out' : kind}</span>
              </span>
            </button>
            <button
              type="button"
              className="ved-mini-btn pd-focusable"
              data-testid={`video-shot-toggle-${i + 1}`}
              aria-label={s.off === true ? `Put shot ${i + 1} back` : `Leave shot ${i + 1} out`}
              aria-pressed={s.off === true}
              title={s.off === true ? 'Put back' : 'Leave out'}
              onClick={() => onToggle(i)}
            >
              <IconEye size={14} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Shots' "add": join one of the takes on after the selected shot. */
export function AddShotMenu({
  takes,
  onJoin,
}: {
  takes: readonly Take[];
  onJoin: (take: Take) => void;
}): JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="ved-mini-btn pd-focusable"
          data-testid="video-add-shot"
          aria-label="Join a take on as a shot"
          title="Join a take on"
          disabled={takes.length === 0}
        >
          <IconPlus size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="end" className="min-w-[240px]">
        {takes.map((t) => (
          <DropdownMenuItem
            key={t.path}
            description={t.prompt}
            data-testid={`video-add-shot-${t.label.replace(/\D/g, '')}`}
            onSelect={() => onJoin(t)}
          >
            {t.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
