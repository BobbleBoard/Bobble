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

/**
 * WHETHER TAB BROUGHT THE FOCUS. A tooltip opens on focus only when the keyboard
 * moved it there: Tab, just before (TAB_FOCUS_MS). Any other focus is handed over by
 * a script or the window — a menu closing gives it back to its trigger, the window
 * returning gives it back to what had it — and `:focus-visible` cannot tell those
 * apart: a text field always matches it, and focus a script moves from a field
 * inherits it, so a menu opened while typing in the composer handed back a
 * "visible" focus and its trigger's name popped up. A pointer press forgets the Tab.
 */
const TAB_FOCUS_MS = 600;
let tabbedAt = Number.NEGATIVE_INFINITY;
let watching = false;
function watchTab(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Tab') tabbedAt = performance.now();
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    () => {
      tabbedAt = Number.NEGATIVE_INFINITY;
    },
    true,
  );
}
/** True when a Tab press came within TAB_FOCUS_MS of `now`. */
export function focusCameFromTab(now: number = performance.now()): boolean {
  return now - tabbedAt < TAB_FOCUS_MS;
}
/** For tests: as if Tab were pressed at `at` (or forgotten, with -Infinity). */
export function noteTabForTest(at: number): void {
  tabbedAt = at;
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
  watchTab();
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
      <RadixTooltip.Trigger
        asChild
        ref={triggerRef}
        /*
         * A NAME ON FOCUS ONLY WHEN THE KEYBOARD BROUGHT IT THERE. A menu that closes
         * hands focus back to its trigger, and the window coming back to the front
         * gives focus back too; Radix opened the tooltip on any focus, so a name
         * popped up with the pointer nowhere near (the user's recording, 2026-11-29:
         * the permission chip's "Asks before risky commands" after its menu closed,
         * and again when the window returned). Tab still shows it (focusCameFromTab);
         * a hover still does. Preventing the event's default skips Radix's own open.
         */
        onFocus={(e) => {
          if (!focusCameFromTab()) e.preventDefault();
        }}
      >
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
