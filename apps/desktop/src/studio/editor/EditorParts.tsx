/**
 * The editor's floating parts: the tool rail, the History and Layers panel,
 * the Picture settings body, the presets gallery and a tool's strip.
 *
 * Only floating things carry the edge ring and shadow (the rail, the strips,
 * the panel, the popovers); everything inside is separated by air.
 */
import { Glyph, IconCursor, IconPin, Popover, PopoverAnchor, PopoverContent } from '@pi-desktop/ui';
import { clsx } from 'clsx';
import { type JSX, type ReactNode, type RefObject, useRef } from 'react';
import { useFeatureTip } from '../../intro/FeatureTip';
import { EDIT_STRENGTHS } from '../../media/image-edit';
import { SHAPES, type Shape, SIZES, STYLES } from '../image-options';
import { Segmented } from '../Segmented';
import { StudioPicker } from '../StudioShell';
import { PresetGlyph } from './editor-icons';
import { clockOf, type Preset, RAIL, type ToolId, type Version } from './editor-model';
import { srcOf } from './picture-ops';

// ── the rail ──────────────────────────────────────────────────────────────

function railGlyph(id: ToolId): JSX.Element {
  switch (id) {
    case 'select':
      return <IconCursor size={18} />;
    case 'pin':
      return <IconPin size={18} />;
    case 'erase':
      return <Glyph name="erase" size={18} />;
    case 'markup':
      return <Glyph name="markup" size={18} />;
    case 'crop':
      return <Glyph name="expand" size={18} />;
    case 'presets':
      return <Glyph name="presets" size={18} />;
  }
}

export function EditorRail({
  tool,
  onTool,
  disabled,
  presetsRef,
}: {
  tool: ToolId;
  onTool: (id: ToolId) => void;
  /** Nothing to work on yet: every tool but Presets is off. */
  disabled: boolean;
  presetsRef: RefObject<HTMLButtonElement | null>;
}): JSX.Element {
  const pinRef = useRef<HTMLButtonElement | null>(null);
  /* The one first-use hint the design keeps: beside the Pin tool, once. */
  useFeatureTip('pin', pinRef);
  return (
    <div className="ed-tools" data-testid="editor-rail">
      <div className="tp-float-group" role="toolbar" aria-label="Tools" aria-orientation="vertical">
        {RAIL.map((t, i) => {
          if (t === 'gap') {
            // biome-ignore lint/suspicious/noArrayIndexKey: the gaps are fixed positions in a fixed list
            return <span key={`gap-${i}`} className="ed-rail-gap" aria-hidden="true" />;
          }
          const off = disabled && t.id !== 'presets';
          return (
            <button
              key={t.id}
              ref={t.id === 'pin' ? pinRef : t.id === 'presets' ? presetsRef : undefined}
              type="button"
              className="tp-float-btn pd-focusable"
              data-testid={`editor-tool-${t.id}`}
              data-active={tool === t.id ? 'true' : undefined}
              aria-label={t.label}
              aria-pressed={tool === t.id}
              disabled={off}
              onClick={() => onTool(t.id)}
            >
              {railGlyph(t.id)}
              <span className="ed-tip" aria-hidden="true">
                {t.label}
                <kbd>{t.key}</kbd>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── History and Layers ────────────────────────────────────────────────────

export function EditorPanel({
  versions,
  currentKey,
  currentPath,
  size,
  onChoose,
  textLayer,
}: {
  versions: readonly Version[];
  currentKey: string | null;
  currentPath: string | null;
  size: { readonly width: number; readonly height: number } | null;
  onChoose: (path: string) => void;
  /** A text layer being placed, shown above the picture until Done. */
  textLayer: string | null;
}): JSX.Element {
  const current = versions.find((v) => v.key === currentKey);
  return (
    <nav className="ed-panel" aria-label="History and layers" data-testid="editor-panel">
      <section className="ed-panel-sec">
        <div className="ed-panel-head">
          <span>
            History<span className="ed-count">{versions.length}</span>
          </span>
        </div>
        {versions.length === 0 ? (
          <p className="ed-panel-empty">What you make and change here is listed in order.</p>
        ) : (
          <ol className="tp-history-list ed-history" data-testid="editor-history">
            {versions.map((v) => (
              <li key={v.key} className="tp-history-item">
                <button
                  type="button"
                  className="tp-history-node pd-focusable"
                  data-current={v.key === currentKey ? 'true' : undefined}
                  title={v.label}
                  onClick={() => {
                    const first = v.takes[0];
                    if (first !== undefined) onChoose(first);
                  }}
                >
                  <span className="tp-history-dot" aria-hidden="true" />
                  <span className="tp-history-label">{v.label}</span>
                  <span className="ed-when">{clockOf(v.at)}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="ed-panel-sec">
        <div className="ed-panel-head">
          <span>
            Layers
            <span className="ed-count">
              {(currentPath !== null ? 1 : 0) + (textLayer !== null ? 1 : 0)}
            </span>
          </span>
        </div>
        <ul className="ed-layers">
          {textLayer !== null ? (
            <li className="ed-layer" data-selected="true">
              <span className="ed-layer-thumb">Aa</span>
              <span className="ed-layer-name">
                {textLayer === '' ? 'Text' : textLayer}
                <br />
                <span className="ed-layer-kind">Text · set on the picture at Done</span>
              </span>
            </li>
          ) : null}
          {currentPath !== null ? (
            <li className="ed-layer" data-selected={textLayer === null ? 'true' : undefined}>
              <span className="ed-layer-thumb">
                {/* biome-ignore lint/a11y/useAltText: the name is beside it */}
                <img src={srcOf(currentPath, current?.src)} />
              </span>
              <span className="ed-layer-name">
                Picture
                <br />
                <span className="ed-layer-kind">
                  {size !== null ? `${size.width} × ${size.height}` : 'Picture'}
                </span>
              </span>
            </li>
          ) : (
            <li className="ed-layer">
              <span className="ed-layer-name ed-layer-kind">Nothing on the canvas yet</span>
            </li>
          )}
        </ul>
      </section>
    </nav>
  );
}

// ── Picture settings ──────────────────────────────────────────────────────

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="ed-set-row">
      <span className="ed-set-label">{label}</span>
      <span className="ed-set-control">
        {children}
        {hint !== undefined ? <span className="ed-set-hint">{hint}</span> : null}
      </span>
    </div>
  );
}

export function PictureSettingsBody({
  shape,
  onShape,
  long,
  onLong,
  pixels,
  style,
  onStyle,
  count,
  onCount,
  enhance,
  onEnhance,
  strength,
  onStrength,
  outside,
  onOutside,
  hasPicture,
}: {
  shape: Shape;
  onShape: (v: Shape) => void;
  long: number;
  onLong: (v: number) => void;
  pixels: string;
  style: string;
  onStyle: (v: string) => void;
  count: number;
  onCount: (v: number) => void;
  enhance: boolean;
  onEnhance: (v: boolean) => void;
  strength: number;
  onStrength: (v: number) => void;
  outside: 'untouched' | 'change';
  onOutside: (v: 'untouched' | 'change') => void;
  hasPicture: boolean;
}): JSX.Element {
  const sizeHint = SIZES.find((s) => s.value === long);
  return (
    <>
      <h3 className="pd-display-s ed-pop-title">Picture settings</h3>
      <div className="ed-set-rows">
        <Row label="Shape">
          <Segmented
            testid="editor-shape"
            value={shape}
            onChange={onShape}
            options={SHAPES.map((s) => ({ value: s.value, label: s.label }))}
          />
        </Row>
        <Row
          label="Size"
          hint={`${pixels.replace('x', ' × ')} px. ${sizeHint?.hint ?? ''}${sizeHint !== undefined ? '.' : ''}`}
        >
          <Segmented
            testid="editor-size"
            value={long}
            onChange={onLong}
            options={SIZES.map((s) => ({ value: s.value, label: s.label }))}
          />
        </Row>
        <Row label="Style">
          <StudioPicker
            block
            side="bottom"
            testid="editor-style"
            label="Style"
            value={style}
            onChange={onStyle}
            options={STYLES.map((s) => ({ value: s.value, label: s.label }))}
          />
        </Row>
        <Row label="Takes">
          <Segmented
            testid="editor-takes"
            value={count}
            onChange={onCount}
            options={[
              { value: 1, label: '1' },
              { value: 2, label: '2' },
              { value: 4, label: '4' },
            ]}
          />
        </Row>
        <Row label="Enhance" hint="Rewrites your words in the model's own style, before it runs.">
          <Segmented
            testid="editor-enhance"
            value={enhance ? 'on' : 'off'}
            onChange={(v) => onEnhance(v === 'on')}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </Row>
        {hasPicture ? (
          <Row
            label="Change"
            hint={
              EDIT_STRENGTHS.find((s) => s.value === strength)?.hint ??
              'How far an edit may travel.'
            }
          >
            <Segmented
              testid="editor-strength"
              value={strength}
              onChange={onStrength}
              options={EDIT_STRENGTHS.map((s) => ({ value: s.value, label: s.label }))}
            />
          </Row>
        ) : null}
        <Row
          label="Outside the pin"
          hint={
            outside === 'untouched'
              ? 'For pins. Untouched keeps every other pixel.'
              : 'For pins. The whole picture may change with your words.'
          }
        >
          <Segmented
            testid="editor-outside"
            value={outside}
            onChange={onOutside}
            options={[
              { value: 'untouched', label: 'Untouched' },
              { value: 'change', label: 'Can change' },
            ]}
          />
        </Row>
      </div>
    </>
  );
}

// ── presets ───────────────────────────────────────────────────────────────

export function PresetsGallery({
  open,
  onOpenChange,
  anchorRef,
  presets,
  hasPicture,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchorRef: RefObject<HTMLButtonElement | null>;
  presets: readonly Preset[];
  hasPicture: boolean;
  onPick: (p: Preset) => void;
}): JSX.Element {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor virtualRef={anchorRef as RefObject<HTMLButtonElement>} />
      <PopoverContent
        side="right"
        align="center"
        sideOffset={22}
        className="ed-gallery"
        data-testid="editor-presets"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="ed-gallery-head">
          <h3 className="pd-display-s ed-pop-title">Presets</h3>
          <span className="ed-gallery-sub">
            {hasPicture ? 'Each one uses this picture' : 'Each one starts a picture'}
          </span>
        </div>
        <div className="ed-gallery-grid">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              className={clsx('ed-preset pd-focusable')}
              data-testid={`editor-preset-${p.id}`}
              data-unavailable={p.notYet !== undefined ? 'true' : undefined}
              title={p.notYet}
              onClick={() => onPick(p)}
            >
              <span className="ed-preset-art">
                <PresetGlyph id={p.id} size={18} />
              </span>
              <span className="ed-preset-title">{p.title}</span>
              <span className="ed-preset-hint">
                {p.notYet !== undefined ? 'Not available yet' : p.hint}
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ── a tool's strip ────────────────────────────────────────────────────────

/** A tool's options: one glass strip above the composer. Options only. */
export function Strip({
  name,
  children,
  testid,
}: {
  name: string;
  children?: ReactNode;
  testid?: string;
}): JSX.Element {
  return (
    <div className="ed-strip" data-testid={testid}>
      <span className="ed-strip-name">{name}</span>
      {children}
    </div>
  );
}
