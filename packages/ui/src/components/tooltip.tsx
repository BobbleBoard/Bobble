import { clsx } from 'clsx';
import { Tooltip as RadixTooltip } from 'radix-ui';
import {
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Kbd } from './chip.tsx';

/**
 * WHERE THE POINTER REALLY IS, for a host whose window has drag regions.
 *
 * In Electron on macOS a `-webkit-app-region: drag` area belongs to the OS, so
 * the page gets no pointerleave when the pointer moves from a button onto it,
 * and a tooltip stays up after the pointer has gone (the user, 2026-10-17:
 * "moving horizontally on the top bar doesn't remove the hover of the last top
 * bar button hovered"). A host can hand the tooltips a way to ask where the
 * pointer is, in the page's coordinates; while a tooltip is open it asks a few
 * times a second, and closes once the pointer is off its trigger.
 */
type PointerProbe = () => Promise<{ x: number; y: number } | null>;
let pointerProbe: PointerProbe | null = null;
export function setTooltipPointerProbe(probe: PointerProbe | null): void {
  pointerProbe = probe;
}

/** Mount once near the app root. */
export const TooltipProvider = RadixTooltip.Provider;

export interface TooltipProps {
  label: ReactNode;
  /** Optional trailing keybind glyphs (codex tooltip pattern). */
  kbd?: string;
  side?: ComponentPropsWithoutRef<typeof RadixTooltip.Content>['side'];
  align?: ComponentPropsWithoutRef<typeof RadixTooltip.Content>['align'];
  /** Claude behavior rules: 0 on icon buttons. */
  delayDuration?: number;
  disableHoverableContent?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  className?: string;
  children: ReactElement;
}

/**
 * Tooltip — spec-tooltip.md. The whole flavor difference is the surface token
 * pair (--pd-tooltip-bg/fg): claude black glass in both modes, codex theme
 * pill. Never shows on disabled triggers (disabled elements emit no hover).
 */
export function Tooltip({
  label,
  kbd,
  side = 'bottom',
  align,
  delayDuration,
  disableHoverableContent,
  open,
  defaultOpen,
  className,
  children,
}: TooltipProps) {
  const controlled = open !== undefined;
  const [innerOpen, setInnerOpen] = useState(defaultOpen ?? false);
  const shown = controlled ? open : innerOpen;
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (controlled || !shown || pointerProbe === null) return;
    let alive = true;
    const id = window.setInterval(() => {
      const probe = pointerProbe;
      const el = triggerRef.current;
      if (probe === null || el === null) return;
      void probe()
        .catch(() => null)
        .then((p) => {
          if (!alive || p === null) return;
          const r = el.getBoundingClientRect();
          const off =
            p.x < r.left - 2 || p.x > r.right + 2 || p.y < r.top - 2 || p.y > r.bottom + 2;
          if (off) setInnerOpen(false);
        });
    }, 150);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [controlled, shown]);
  return (
    <RadixTooltip.Root
      open={shown}
      onOpenChange={controlled ? undefined : setInnerOpen}
      delayDuration={delayDuration}
      disableHoverableContent={disableHoverableContent}
    >
      <RadixTooltip.Trigger asChild ref={triggerRef}>
        {children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          className={clsx('pd-tooltip', className)}
          side={side}
          align={align}
          sideOffset={4}
        >
          {label}
          {kbd !== undefined ? <Kbd keys={kbd} appearance="bare" /> : null}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
