/**
 * A SEGMENTED CHOICE, WITH A THUMB THAT SLIDES — shared by every workspace.
 *
 * It lived inside StudioShell.tsx while only the workspaces' own rails and
 * composers used it. The top bar's Simple | Editor switch (WorkspaceLayoutToggle)
 * is the same control in the app's own chrome, and the image editor's tool
 * strips and Picture settings are the same control again, so it has a file of
 * its own now and StudioShell re-exports it unchanged.
 *
 * A person choosing how long a clip runs is not thinking "37 seconds"; they are
 * thinking short, or long. Discrete named choices also let each option carry
 * what it COSTS, which a spinner cannot.
 *
 * WHY THE INDICATOR IS ONE ELEMENT AND NOT A BACKGROUND PER ITEM.
 *
 * The user: "have the animation actually slide the selected, slide the hover
 * animation actaully and then just keep the same click one." Painting the
 * background on whichever button is `data-on` can only ever cross-fade — the
 * old one dims where it stands and the new one brightens where it stands, and
 * nothing travels. One element that MOVES is the only way the eye gets told
 * these are positions on a track rather than three unrelated lights.
 *
 * Two thumbs, because they answer different questions: the selected one says
 * where the value IS, the hover one says where it WOULD GO. Both are measured
 * from the real item boxes rather than computed from an index, so a row of
 * uneven labels ("Draft"/"Standard"/"Large") lands exactly, and the inset is
 * whatever the container's padding actually is — which is what makes the gap
 * even on all four sides.
 *
 * Reduced motion: global.css drops the thumb's transition under
 * `prefers-reduced-motion: reduce`, so the pill jumps instead of gliding.
 */
import { clsx } from 'clsx';
import {
  type CSSProperties,
  type JSX,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

export interface SegmentedOption<T extends string | number> {
  readonly value: T;
  readonly label: string;
  readonly hint?: string;
  /** Shown, but not choosable — with `hint` saying why. */
  readonly disabled?: boolean;
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  testid,
  inline = true,
  ariaLabel,
  className,
}: {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (v: T) => void;
  testid?: string;
  /** The composer/rail size. `false` gives the roomier default. */
  inline?: boolean;
  ariaLabel?: string;
  /** Extra classes on the track (the top bar's compact size, an editor strip's). */
  className?: string;
}): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [hovered, setHovered] = useState<number | null>(null);
  const [selBox, setSelBox] = useState<Box | null>(null);
  const [hovBox, setHovBox] = useState<Box | null>(null);
  /* The first measurement must not animate: a thumb that slides in from the
     left edge on mount reads as the control setting itself up. */
  const [ready, setReady] = useState(false);
  const active = options.findIndex((o) => o.value === value);

  const measure = useCallback((): void => {
    setSelBox(boxOf(wrapRef.current, itemRefs.current[active] ?? null));
    setHovBox(hovered === null ? null : boxOf(wrapRef.current, itemRefs.current[hovered] ?? null));
  }, [active, hovered]);

  useLayoutEffect(() => {
    measure();
    // One frame later the thumb is where it belongs, so movement can animate.
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, [measure]);

  /* Labels reflow — the rail narrows, a font loads, the window resizes — and a
     thumb measured once would sit off its item ever after. */
  useEffect(() => {
    const el = wrapRef.current;
    if (el === null) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    for (const item of itemRefs.current) if (item !== null) ro.observe(item);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div
      ref={wrapRef}
      className={clsx('pd-seg', inline && 'pd-seg--inline', className)}
      role="radiogroup"
      aria-label={ariaLabel}
      data-testid={testid}
      data-ready={ready ? 'true' : undefined}
      onPointerLeave={() => setHovered(null)}
    >
      {hovBox !== null && hovered !== active ? (
        <span className="pd-seg-thumb pd-seg-thumb--hover" style={styleOf(hovBox)} aria-hidden />
      ) : null}
      {selBox !== null ? (
        <span className="pd-seg-thumb" style={styleOf(selBox)} aria-hidden />
      ) : null}
      {options.map((o, i) => (
        /* A segmented control is buttons with `role="radio"` inside a
           `role="radiogroup"` — the standard ARIA pattern. `<input
           type="radio">`, which the rule wants, cannot carry this styling and
           would change every studio's appearance to satisfy a lint the roles
           already answer. */
        // biome-ignore lint/a11y/useSemanticElements: radiogroup pattern, styled.
        <button
          key={String(o.value)}
          ref={(el) => {
            itemRefs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-disabled={o.disabled === true ? true : undefined}
          className="pd-seg-item pd-focusable"
          data-on={o.value === value ? 'true' : undefined}
          data-disabled={o.disabled === true ? 'true' : undefined}
          data-testid={testid !== undefined ? `${testid}-${o.value}` : undefined}
          title={o.hint}
          onPointerEnter={() => setHovered(i)}
          onFocus={() => setHovered(i)}
          onClick={() => {
            if (o.disabled !== true) onChange(o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * An item's box in its container's coordinates, or null if either is missing.
 *
 * THE BORDER HAS TO COME OFF. `getBoundingClientRect` measures from the wrap's
 * BORDER box; an absolutely-positioned `left`/`top` resolves against its PADDING
 * box. Ignore the difference and the thumb sits one border-width down and right
 * of where it belongs — MEASURED as a 4px rim on the top and left against 2px on
 * the bottom, which is exactly the unevenness the user could see: "ensure the border
 * on the left as shown in the third image of the pill is even all around".
 */
function boxOf(wrap: HTMLElement | null, item: HTMLElement | null): Box | null {
  if (wrap === null || item === null) return null;
  const w = wrap.getBoundingClientRect();
  const r = item.getBoundingClientRect();
  const cs = getComputedStyle(wrap);
  const bl = Number.parseFloat(cs.borderLeftWidth) || 0;
  const bt = Number.parseFloat(cs.borderTopWidth) || 0;
  return {
    left: r.left - w.left - bl,
    top: r.top - w.top - bt,
    width: r.width,
    height: r.height,
  };
}

function styleOf(b: Box): CSSProperties {
  return { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` };
}
