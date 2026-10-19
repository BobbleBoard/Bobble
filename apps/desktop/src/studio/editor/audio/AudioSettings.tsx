/**
 * Voice settings, Music settings, Sound settings — one chip, one popover,
 * named by the kind of sound (audio-model `settingsLabel`).
 *
 * The rows are the image editor's settings rows (EditorParts `SettingsRow`)
 * and its segmented control, so the two editors' popovers are one family.
 *
 * Speech has no Enhance switch, only the word Off and why: the words ARE the
 * sound, and rewriting them would put words in the person's mouth (the
 * enhancer refuses speech on both sides of the IPC anyway).
 */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  IconChevronDown,
  IconPauseSolid,
  IconPlaySolid,
  IconPlus,
} from '@bobble/ui';
import { clsx } from 'clsx';
import type { JSX } from 'react';
import { Segmented } from '../../Segmented';
import { SettingsRow as Row } from '../EditorParts';
import { GENRES, MUSIC_LENGTHS, PACES, SFX_LENGTHS, type Voice } from './audio-model';

export interface ModelOption {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
}

function ModelPicker({
  value,
  label,
  options,
  onChange,
  testid,
}: {
  value: string;
  label: string;
  options: readonly ModelOption[];
  onChange: (v: string) => void;
  testid: string;
}): JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="ae-model-pick pd-focusable" data-testid={testid}>
          <span>{label}</span>
          <IconChevronDown size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="start" className="min-w-[260px]">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((m) => (
            <DropdownMenuRadioItem
              key={m.value === '' ? 'follow' : m.value}
              value={m.value}
              disabled={m.disabled === true}
              {...(m.hint !== undefined ? { description: m.hint } : {})}
            >
              {m.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function VoiceRow({
  voice,
  on,
  onPick,
  sample,
  onSample,
}: {
  voice: Voice;
  on: boolean;
  onPick: () => void;
  sample: 'idle' | 'reading' | 'playing';
  onSample: () => void;
}): JSX.Element {
  return (
    <div className="ae-voice" data-on={on ? 'true' : undefined}>
      {/* biome-ignore lint/a11y/useSemanticElements: a radio row with a second button in it; an <input type="radio"> cannot hold that */}
      <button
        type="button"
        role="radio"
        aria-checked={on}
        className="ae-voice-pick pd-focusable"
        data-testid={`audio-voice-${voice.id.replace(/[^a-z0-9_]/gi, '-')}`}
        onClick={onPick}
      >
        <span className="ae-radio" aria-hidden="true" />
        <span className="ae-voice-name">{voice.name}</span>
        <span className="ae-voice-note">{voice.note}</span>
      </button>
      <button
        type="button"
        className={clsx(
          'ae-voice-hear pd-focusable',
          sample === 'reading' && 'ae-voice-hear--busy',
        )}
        aria-label={
          sample === 'reading' ? `Reading a sample of ${voice.name}` : `Hear ${voice.name}`
        }
        title={sample === 'reading' ? 'Reading a sample…' : `Hear ${voice.name}`}
        onClick={onSample}
      >
        {sample === 'playing' ? <IconPauseSolid size={11} /> : <IconPlaySolid size={11} />}
      </button>
    </div>
  );
}

export function VoiceSettingsBody({
  voices,
  yours,
  voice,
  onVoice,
  onClone,
  sampleOf,
  onSample,
  pace,
  onPace,
  takes,
  onTakes,
  takesNote,
  model,
  modelLabel,
  models,
  onModel,
  modelHint,
}: {
  voices: readonly Voice[];
  yours: readonly Voice[];
  voice: string;
  onVoice: (id: string) => void;
  onClone: () => void;
  sampleOf: (id: string) => 'idle' | 'reading' | 'playing';
  onSample: (v: Voice) => void;
  pace: number;
  onPace: (v: number) => void;
  takes: number;
  onTakes: (n: number) => void;
  /** Set when takes cannot differ (a built-in voice). */
  takesNote: string | undefined;
  model: string;
  modelLabel: string;
  models: readonly ModelOption[];
  onModel: (v: string) => void;
  modelHint: string;
}): JSX.Element {
  return (
    <>
      <h3 className="pd-display-s ed-pop-title">Voice settings</h3>
      <div className="ed-set-rows">
        <Row label="Voice">
          <div
            className="ae-voices"
            role="radiogroup"
            aria-label="Voice"
            data-testid="audio-voices"
          >
            {voices.map((v) => (
              <VoiceRow
                key={v.id}
                voice={v}
                on={voice === v.id}
                onPick={() => onVoice(v.id)}
                sample={sampleOf(v.id)}
                onSample={() => onSample(v)}
              />
            ))}
            <span className="ae-voices-head">Your voices</span>
            {yours.map((v) => (
              <VoiceRow
                key={v.id}
                voice={v}
                on={voice === v.id}
                onPick={() => onVoice(v.id)}
                sample={sampleOf(v.id)}
                onSample={() => onSample(v)}
              />
            ))}
            <button
              type="button"
              className="ae-clone pd-focusable"
              data-testid="audio-clone"
              onClick={onClone}
            >
              <IconPlus size={14} />
              Clone a voice from a clip…
            </button>
          </div>
        </Row>
        <Row label="Pace">
          <Segmented
            testid="audio-pace"
            value={pace}
            onChange={onPace}
            options={PACES.map((p) => ({ value: p.value, label: p.label }))}
          />
        </Row>
        <Row label="Takes" {...(takesNote !== undefined ? { hint: takesNote } : {})}>
          <Segmented
            testid="audio-takes"
            value={takesNote !== undefined ? 1 : takes}
            onChange={onTakes}
            options={[1, 2, 3].map((n) => ({
              value: n,
              label: String(n),
              ...(takesNote !== undefined && n > 1 ? { disabled: true, hint: takesNote } : {}),
            }))}
          />
        </Row>
        <Row label="Model" hint={modelHint}>
          <ModelPicker
            value={model}
            label={modelLabel}
            options={models}
            onChange={onModel}
            testid="audio-model"
          />
        </Row>
        <Row label="Enhance">
          <span className="ae-static" data-testid="audio-enhance-off">
            Off
            <span className="ed-set-hint">Speech is always read exactly as typed.</span>
          </span>
        </Row>
      </div>
    </>
  );
}

export function MusicSettingsBody({
  genre,
  onGenre,
  bpm,
  onBpm,
  seconds,
  onSeconds,
  takes,
  onTakes,
  model,
  modelLabel,
  models,
  onModel,
  enhance,
  onEnhance,
}: {
  genre: string;
  onGenre: (g: string) => void;
  bpm: number;
  onBpm: (n: number) => void;
  seconds: number;
  onSeconds: (n: number) => void;
  takes: number;
  onTakes: (n: number) => void;
  model: string;
  modelLabel: string;
  models: readonly ModelOption[];
  onModel: (v: string) => void;
  enhance: boolean;
  onEnhance: (on: boolean) => void;
}): JSX.Element {
  return (
    <>
      <h3 className="pd-display-s ed-pop-title">Music settings</h3>
      <div className="ed-set-rows">
        <Row label="Genre">
          <div className="ae-genres" data-testid="audio-genres">
            {GENRES.map((g) => (
              <button
                key={g}
                type="button"
                className="ae-genre pd-focusable"
                aria-pressed={genre === g}
                data-on={genre === g ? 'true' : undefined}
                onClick={() => onGenre(genre === g ? '' : g)}
              >
                {g}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Tempo" hint="Goes into the tags; followed closely, not exactly.">
          <span className="ae-tempo">
            <input
              type="range"
              min={60}
              max={160}
              step={1}
              value={bpm}
              aria-label="Tempo"
              data-testid="audio-bpm"
              className="ae-range"
              style={{ ['--ae-fill' as string]: `${((bpm - 60) / 100) * 100}%` }}
              onChange={(e) => onBpm(Number(e.target.value))}
            />
            <span className="ae-tempo-n">{bpm} BPM</span>
          </span>
        </Row>
        <Row label="Length">
          <Segmented
            testid="audio-length"
            value={seconds}
            onChange={onSeconds}
            options={MUSIC_LENGTHS.map((n) => ({ value: n, label: `${n} s` }))}
          />
        </Row>
        <Row label="Takes">
          <Segmented
            testid="audio-takes"
            value={takes}
            onChange={onTakes}
            options={[1, 2, 4].map((n) => ({ value: n, label: String(n) }))}
          />
        </Row>
        <Row label="Model">
          <ModelPicker
            value={model}
            label={modelLabel}
            options={models}
            onChange={onModel}
            testid="audio-model"
          />
        </Row>
        <Row label="Enhance" hint="Turns your words into the genre, instrument and tempo tags.">
          <Segmented
            testid="audio-enhance"
            value={enhance ? 'on' : 'off'}
            onChange={(v) => onEnhance(v === 'on')}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </Row>
      </div>
    </>
  );
}

export function SoundSettingsBody({
  seconds,
  onSeconds,
  takes,
  onTakes,
  model,
  modelLabel,
  models,
  onModel,
  enhance,
  onEnhance,
}: {
  seconds: number;
  onSeconds: (n: number) => void;
  takes: number;
  onTakes: (n: number) => void;
  model: string;
  modelLabel: string;
  models: readonly ModelOption[];
  onModel: (v: string) => void;
  enhance: boolean;
  onEnhance: (on: boolean) => void;
}): JSX.Element {
  return (
    <>
      <h3 className="pd-display-s ed-pop-title">Sound settings</h3>
      <div className="ed-set-rows">
        <Row label="Length">
          <Segmented
            testid="audio-length"
            value={seconds}
            onChange={onSeconds}
            options={SFX_LENGTHS.map((n) => ({ value: n, label: `${n} s` }))}
          />
        </Row>
        <Row label="Takes">
          <Segmented
            testid="audio-takes"
            value={takes}
            onChange={onTakes}
            options={[1, 2, 4].map((n) => ({ value: n, label: String(n) }))}
          />
        </Row>
        <Row label="Model">
          <ModelPicker
            value={model}
            label={modelLabel}
            options={models}
            onChange={onModel}
            testid="audio-model"
          />
        </Row>
        <Row label="Enhance" hint="Turns your words into one literal sound, said plainly.">
          <Segmented
            testid="audio-enhance"
            value={enhance ? 'on' : 'off'}
            onChange={(v) => onEnhance(v === 'on')}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </Row>
      </div>
    </>
  );
}
