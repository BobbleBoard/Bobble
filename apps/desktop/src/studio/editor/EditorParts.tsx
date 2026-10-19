/**
 * The editors' floating parts: the tool rail, the panel (its shell, sections
 * and History list, and the Image editor's History and Layers), the Picture
 * settings body, the presets gallery and a tool's strip. Every workspace editor
 * builds from these — the Image editor and the Video editor today.
 *
 * Only floating things carry the edge ring and shadow (the rail, the strips,
 * the panel, the popovers); everything inside is separated by air.
 */
import { Popover, PopoverAnchor, PopoverContent } from '@bobble/ui';
import { clsx } from 'clsx';
import type { JSX, ReactNode, RefObject } from 'react';
import { EDIT_STRENGTHS } from '../../media/image-edit';
import { SHAPES, type Shape, SIZES, STYLES } from '../image-options';
import { Segmented } from '../Segmented';
import { StudioPicker } from '../StudioShell';
import { PresetGlyph } from './editor-icons';
import { clockOf, type Preset, type Version } from './editor-model';
import { srcOf } from './picture-ops';

// ── the rail ──────────────────────────────────────────────────────────────

/** One tool on the rail, as a workspace describes it. */
export interface RailItem<T extends string = string> {
  readonly id: T;
  readonly label: string;
  /** The key that picks it, shown with the name on hover. */
  readonly key: string;
  /** An icon from the app's set, at 18 px. */
  readonly icon: ReactNode;
  /**
   * Why it cannot run now ("Make a clip first", "Not available yet"). Only a
   * tool that truly cannot run is dimmed, and its hover label gives this reason
   * in place of its key. Every other tool is drawn in the chrome's normal ink.
   */
  readonly off?: string;
  /** An `off` tool that still opens on a press, to say its whole reason in its strip. */
  readonly explains?: boolean;
}

/**
 * THE TOOL RAIL, for any workspace editor: tools in groups split by air
 * (`'gap'`), the active one in the accent, each named on hover with its key.
 *
 * An unavailable tool is NOT a disabled button. A disabled button takes no
 * hover and no focus, so its reason could never be read; this one stays
 * reachable, is dimmed, and says why (`aria-disabled` unless it `explains`).
 */
export function EditorRail<T extends string>({
  tools,
  active,
  onTool,
  refFor,
}: {
  tools: readonly (RailItem<T> | 'gap')[];
  active: T;
  onTool: (id: T) => void;
  /** A ref for a tool's button (a popover's anchor, a first-use hint). */
  refFor?: (id: T) => RefObject<HTMLButtonElement | null> | undefined;
}): JSX.Element {
  return (
    <div className="ed-tools" data-testid="editor-rail">
      <div className="tp-float-group" role="toolbar" aria-label="Tools" aria-orientation="vertical">
        {tools.map((t, i) => {
          if (t === 'gap') {
            // biome-ignore lint/suspicious/noArrayIndexKey: the gaps are fixed positions in a fixed list
            return <span key={`gap-${i}`} className="ed-rail-gap" aria-hidden="true" />;
          }
          const off = t.off !== undefined;
          const inert = off && t.explains !== true;
          return (
            <button
              key={t.id}
              ref={refFor?.(t.id)}
              type="button"
              className="tp-float-btn pd-focusable"
              data-testid={`editor-tool-${t.id}`}
              data-active={active === t.id ? 'true' : undefined}
              data-off={off ? 'true' : undefined}
              aria-label={off ? `${t.label}: ${t.off}` : t.label}
              aria-pressed={active === t.id}
              aria-disabled={inert ? true : undefined}
              onClick={() => {
                if (!inert) onTool(t.id);
              }}
            >
              {t.icon}
              <span className="ed-tip" aria-hidden="true">
                {t.label}
                {off ? <span className="ed-tip-why">{t.off}</span> : <kbd>{t.key}</kbd>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── the panel: History, then what the document is made of ────────────────

/** The one panel beside the canvas, closed by default; sections split by air. */
export function EditorPanelShell({
  label,
  testid = 'editor-panel',
  children,
}: {
  label: string;
  testid?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <nav className="ed-panel" aria-label={label} data-testid={testid}>
      {children}
    </nav>
  );
}

export function PanelSection({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  /** A small control at the head's right (Shots' "add"). */
  action?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <section className="ed-panel-sec">
      <div className="ed-panel-head">
        <span>
          {title}
          {count !== undefined ? <span className="ed-count">{count}</span> : null}
        </span>
        {action}
      </div>
      {children}
    </section>
  );
}

export interface HistoryRow {
  readonly key: string;
  readonly label: string;
  readonly at: number;
  readonly current?: boolean;
  /** Made and not used: drawn off the main line. */
  readonly branch?: boolean;
  /** The whole label, when the row has to cut it short. */
  readonly title?: string;
}

export function HistoryList({
  rows,
  onPick,
  empty,
  testid = 'editor-history',
}: {
  rows: readonly HistoryRow[];
  onPick: (key: string) => void;
  /** Said when there is nothing yet. */
  empty: string;
  testid?: string;
}): JSX.Element {
  if (rows.length === 0) return <p className="ed-panel-empty">{empty}</p>;
  return (
    <ol className="tp-history-list ed-history" data-testid={testid}>
      {rows.map((v) => (
        <li key={v.key} className={clsx('tp-history-item', v.branch === true && 'ed-branch')}>
          <button
            type="button"
            className="tp-history-node pd-focusable"
            data-current={v.current === true ? 'true' : undefined}
            title={v.title ?? v.label}
            onClick={() => onPick(v.key)}
          >
            <span className="tp-history-dot" aria-hidden="true" />
            <span className="tp-history-label">{v.label}</span>
            <span className="ed-when">{clockOf(v.at)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

// ── History and Layers (the Image editor's panel) ─────────────────────────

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
    <EditorPanelShell label="History and layers">
      <PanelSection title="History" count={versions.length}>
        <HistoryList
          rows={versions.map((v) => ({
            key: v.key,
            label: v.label,
            at: v.at,
            current: v.key === currentKey,
          }))}
          empty="What you make and change here is listed in order."
          onPick={(key) => {
            const first = versions.find((v) => v.key === key)?.takes[0];
            if (first !== undefined) onChoose(first);
          }}
        />
      </PanelSection>
      <PanelSection
        title="Layers"
        count={(currentPath !== null ? 1 : 0) + (textLayer !== null ? 1 : 0)}
      >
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
      </PanelSection>
    </EditorPanelShell>
  );
}

// ── Picture settings ──────────────────────────────────────────────────────

export function SettingsRow({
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
        <SettingsRow label="Shape">
          <Segmented
            testid="editor-shape"
            value={shape}
            onChange={onShape}
            options={SHAPES.map((s) => ({ value: s.value, label: s.label }))}
          />
        </SettingsRow>
        <SettingsRow
          label="Size"
          hint={`${pixels.replace('x', ' × ')} px. ${sizeHint?.hint ?? ''}${sizeHint !== undefined ? '.' : ''}`}
        >
          <Segmented
            testid="editor-size"
            value={long}
            onChange={onLong}
            options={SIZES.map((s) => ({ value: s.value, label: s.label }))}
          />
        </SettingsRow>
        <SettingsRow label="Style">
          <StudioPicker
            block
            side="bottom"
            testid="editor-style"
            label="Style"
            value={style}
            onChange={onStyle}
            options={STYLES.map((s) => ({ value: s.value, label: s.label }))}
          />
        </SettingsRow>
        <SettingsRow label="Takes">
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
        </SettingsRow>
        <SettingsRow
          label="Enhance"
          hint="Rewrites your words in the model's own style, before it runs."
        >
          <Segmented
            testid="editor-enhance"
            value={enhance ? 'on' : 'off'}
            onChange={(v) => onEnhance(v === 'on')}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
        </SettingsRow>
        {hasPicture ? (
          <SettingsRow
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
          </SettingsRow>
        ) : null}
        <SettingsRow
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
        </SettingsRow>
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
  sub,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchorRef: RefObject<HTMLButtonElement | null>;
  presets: readonly Preset[];
  /** The line beside the title: what the presets act on ("Each one uses this picture"). */
  sub: string;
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
          <span className="ed-gallery-sub">{sub}</span>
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
