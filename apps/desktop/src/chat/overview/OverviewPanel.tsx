/**
 * THE OVERVIEW — a narrow column of cards on the far right of the chat.
 *
 * The user (2026-10-14): "there's this new sidebar sort of 'overview' thing
 * showing attachments and stats and such and quick controls on the right
 * panel now, it's separate from the canvas … let's see what we can do with
 * it". Six cards, each its own component and each built only from what the
 * chat really did or what is really set: Environment, Context, Outputs,
 * Sources, Changes, Background.
 *
 * STRAIGHT AFTER THE CHAT, the canvas to its right (the user, 2026-10-24: "the
 * canvas should always be to the right of the rail overview"), so the canvas
 * keeps the window's edge whatever this panel does. Its width slides from 0
 * like the canvas rail and the studio rail. It never squeezes the chat below
 * a readable width: when docking would (a narrow window, the canvas open), it
 * floats over the chat's right edge instead (overview-logic
 * `overviewPlacement`). Hidden behind a full-surface route — a studio, the
 * Model hub — exactly as the canvas is.
 */
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { TOP_BAR_HEIGHT } from '../../../electron/window-chrome';
import { useOverviewStore } from '../../state/overview-store';
import { usePiStore } from '../../state/pi-slice';
import { useProjectStore } from '../../state/project-store';
import { useHarnessStatus } from '../harness-status';
import { BackgroundCard } from './BackgroundCard';
import { ChangesCard } from './ChangesCard';
import { ContextCard } from './ContextCard';
import { EnvironmentCard } from './EnvironmentCard';
import { OutputsCard } from './OutputsCard';
import { OVERVIEW_WIDTH, overviewPlacement } from './overview-logic';
import { SourcesCard } from './SourcesCard';
import { StepsCard } from './StepsCard';

/** Longer than the width transition, so the cards stay through the slide out. */
const EXIT_MS = 400;

/**
 * Dock or float, decided from the chat column's width — re-read whenever it
 * changes (a window resize, the canvas or the sidebar sliding).
 */
function usePlacement(
  chatRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
  open: boolean,
): { placement: 'dock' | 'overlay'; rightInset: number } {
  const [placement, setPlacement] = useState<'dock' | 'overlay'>('dock');
  /*
   * FLOATING, IT FLOATS OVER THE CHAT (the user, 2026-10-19: "it should just
   * float above text if there's not enough room"). With the canvas open the
   * floating sheet sat at the window's right edge, over the canvas, and in the
   * app the browser is a native view drawn above every element, so the sheet
   * was cut by it and stood apart from its own toggle. It now keeps to the
   * chat column: inset from the window's right by whatever is beside the chat.
   */
  const [rightInset, setRightInset] = useState(0);
  /* `open` is a trigger: decided again, before the first frame of the slide, on
     the layout as it is then (a canvas opened in the same click included). */
  // biome-ignore lint/correctness/useExhaustiveDependencies: open is the trigger.
  useLayoutEffect(() => {
    const chat = chatRef.current;
    const panel = panelRef.current;
    if (chat === null || panel === null) return;
    const decide = (): void => {
      const docked = panel.dataset.placement !== 'overlay';
      const rect = chat.getBoundingClientRect();
      const panelWidth = docked ? panel.getBoundingClientRect().width : 0;
      const next = overviewPlacement({
        mainWidth: rect.width + railStillToSlide(),
        panelLayoutWidth: panelWidth,
      });
      setPlacement(next);
      /* FLOATING, FROM THE CHAT'S EDGE AS IT WILL BE. Measured while still docked, the
         chat's right edge is the panel's own left edge, so the first floating frame
         sat a panel's width too far left and jumped back on the next (the user,
         2026-11-25, D11: the sidebar opening; overview-sidebar-flicker-probe). Once
         it floats, the chat takes the panel's width back. */
      const chatRight = docked && next === 'overlay' ? rect.right + panelWidth : rect.right;
      setRightInset(Math.max(0, Math.round(window.innerWidth - chatRight)));
    };
    decide();
    const ro = new ResizeObserver(decide);
    ro.observe(chat);
    window.addEventListener('resize', decide);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', decide);
    };
  }, [chatRef, panelRef, open]);
  return { placement, rightInset };
}

/**
 * How much narrower the chat is still to get as the canvas rail slides open
 * (negative while it slides shut): its width now less the width it is going to.
 * The overview opened with the canvas docked first, on the chat as it was, and
 * flipped to floating halfway through the canvas's slide — the chat jumped from
 * 419 back to 638 px and the overview leapt from the window's edge to over the
 * chat (canvas-overview-flicker-probe at 1280). The rail says where its slide is
 * going (data-target-width), so the choice is made on the layout as it will be.
 */
function railStillToSlide(): number {
  const rail = document.querySelector<HTMLElement>('.pd-canvas-rail');
  if (rail === null) return 0;
  const target = Number.parseFloat(rail.dataset.targetWidth ?? '');
  return Number.isFinite(target) ? rail.getBoundingClientRect().width - target : 0;
}

export function OverviewPanel({
  suppressed,
  chatRef,
}: {
  /** A full-surface route is up (a studio, the hub): no overview beside it. */
  suppressed: boolean;
  /** The chat column, whose width decides between docking and floating. */
  chatRef: RefObject<HTMLElement | null>;
}) {
  const open = useOverviewStore((s) => s.open);
  const setOpen = useOverviewStore((s) => s.setOpen);
  const panelRef = useRef<HTMLElement | null>(null);
  const { placement, rightInset } = usePlacement(chatRef, panelRef, open);
  const publishPlacement = useOverviewStore((s) => s.setPlacement);
  /* Before paint: the top bar's corner buttons follow the placement (ChatApp's
     holdRight), and a frame late they stood over a panel that had already gone. */
  useLayoutEffect(() => publishPlacement(placement), [placement, publishPlacement]);

  // The cards stay mounted through the slide out, then go — a closed panel
  // keeps no subscriptions to a streaming chat.
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const t = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  // Floating over the chat, Escape puts it away, like any other overlay.
  useEffect(() => {
    if (!open || placement !== 'overlay') return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, placement, setOpen]);

  const workspaceRoot = useHarnessStatus()?.workspaceRoot ?? null;
  const piCwd = usePiStore((s) => s.session?.cwd ?? undefined);
  const activePath = useProjectStore((s) => s.activePath);
  /* Relative paths resolve where the tools resolved them (the canvas's rule). */
  const cwd = workspaceRoot ?? piCwd;
  const folder = workspaceRoot ?? activePath;

  if (suppressed) return null;
  return (
    <aside
      ref={panelRef}
      className="pd-overview"
      data-testid="overview-panel"
      data-open={open ? 'true' : 'false'}
      data-placement={placement}
      aria-label="Overview"
      inert={!open}
      style={
        {
          '--pd-overview-w': `${OVERVIEW_WIDTH}px`,
          '--pd-overview-top': `${TOP_BAR_HEIGHT}px`,
          '--pd-overview-right': `${placement === 'overlay' ? rightInset : 0}px`,
        } as CSSProperties
      }
    >
      <div className="pd-overview-inner">
        {/* The top bar's band, kept clear and draggable like the bar beside it. */}
        <div className="pd-overview-drag" aria-hidden>
          {/* The top bar's corner buttons ride over this band while the panel
              is docked (ChatApp's holdRight). A window-drag rect later in the
              page wins over the buttons' no-drag, so macOS swallowed their
              hovers and clicks; this end of the band is not a handle. */}
          <div className="pd-overview-drag-hole" />
        </div>
        <div className="pd-overview-scroll">
          {mounted ? (
            <>
              <StepsCard />
              <EnvironmentCard />
              <ContextCard />
              <OutputsCard cwd={cwd} />
              <SourcesCard />
              <ChangesCard cwd={cwd} folder={folder} />
              <BackgroundCard />
            </>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
