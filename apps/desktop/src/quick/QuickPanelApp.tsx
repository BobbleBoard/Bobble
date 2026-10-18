/**
 * THE QUICK PANEL'S WINDOW — what a global hotkey brings up over any app.
 *
 * ONE FIELD THAT WORKS AT ONCE, AND EVERYTHING ELSE ON DEMAND (the user,
 * 2026-10-09: "ideally this input bar is just immediately working from a single
 * prompt, nothing crazy going on, and then if the user wants more control they
 * can unravel the options"). The panel is two floating pieces in the app's own
 * materials:
 *
 *   the FIELD — + (every way to add context, the panel's own actions), the
 *     question, the mic and send. What goes with the question sits in it as
 *     quiet tokens; acting in an app is a scope token before the text; text
 *     selected in the app in front adds a line of suggestions under it.
 *   the CARD under it — the answer, as the chat draws it, unfolding as it
 *     streams; or ⌘K, Recent, the window picker, a problem in words.
 *
 * The window is transparent and never resized to its content (placement.ts):
 * the card's growth, the panel's fade in and out and its widening (⌘E) are all
 * CSS, so nothing can flash white, and the empty part lets clicks through.
 * Lessons from lcoutodemos/clui-cc, drawn in Bobble's own surface.
 *
 * Keys: ↩ ask · ⇧↩ new line · esc back or close · ⌘K commands · ⌘N new thread
 * · ⌘Y recent · ⌘↩ open in Bobble · ⌘1 this window · ⌘2 pick a window · ⌘3 an
 * area · ⌘4 the screen · ⌘E bigger/smaller · ⌘⇧P pin. The + menu lists them.
 */
import { CanvasProvider, createCanvasController } from '@pi-desktop/canvas';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Glyph,
  IconAppWindow,
  IconAreaSelect,
  IconArrowUp,
  IconBulb,
  IconButton,
  IconChevronLeft,
  IconClipboard,
  IconClock,
  IconClose,
  IconCommand,
  IconExpand,
  IconExternal,
  IconFolderOpen,
  IconGlobe,
  IconListBullet,
  IconMic,
  IconMonitor,
  IconPickWindow,
  IconPin,
  IconPlus,
  IconQuill,
  IconShrink,
  IconSpellCheck,
  IconStopSolid,
  IconTranslate,
  ToastProvider,
  Tooltip,
  TooltipProvider,
} from '@pi-desktop/ui';
import {
  type CSSProperties,
  type DragEvent,
  type JSX,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { isReadableBrowser } from '../../electron/quick/browsers';
import { QUICK_TEXT_ACTION_LABELS, type QuickTextAction } from '../../electron/quick/context';
import { PANEL_CONTENT, PANEL_INSET } from '../../electron/quick/placement';
import { AskCard } from '../chat/AskCard';
import { attachPlan } from '../chat/composer/incoming-files';
import { DictationBar } from '../chat/DictationBar';
import { HeldSendCard } from '../chat/HeldSendCard';
import { useDictation } from '../chat/useDictation';
import { ModuleCard } from '../media/ModuleCard';
import { abortPi } from '../state/pi-connect';
import { usePiStore } from '../state/pi-slice';
import { ContextChips } from './ContextChips';
import { markInputActivity } from './input-activity';
import { QuickHistory } from './QuickHistory';
import { QuickPalette } from './QuickPalette';
import { QuickProblemCard } from './QuickProblemCard';
import { QuickThread } from './QuickThread';
import {
  attachFrontApp,
  captureInto,
  connectQuickPanel,
  dismiss,
  dragPanel,
  newThread,
  openThreadInBobble,
  readInto,
  sendFromPanel,
  setPanelLarge,
  setPointerThrough,
} from './quick-panel';
import { type QuickAttachment, SELECTION_ACTIONS, useQuickStore } from './quick-store';
import { WindowPicker } from './WindowPicker';
import './quick-panel.css';

const ACTION_ICONS: Record<QuickTextAction, (p: { size?: number }) => JSX.Element> = {
  explain: IconBulb,
  rewrite: IconQuill,
  translate: IconTranslate,
  summarize: IconListBullet,
  fix: IconSpellCheck,
};

/** An icon-only tool with its name on hover. */
function Tool({
  label,
  keys,
  onClick,
  children,
  testid,
  on,
  className,
}: {
  label: string;
  keys?: string;
  onClick: () => void;
  children: ReactNode;
  testid: string;
  /** A toggle's state: on draws it in the accent, and says so to assistive tech. */
  on?: boolean;
  className?: string;
}): JSX.Element {
  const classes = [className, on === true ? 'qp-tool-on' : undefined].filter(Boolean).join(' ');
  return (
    <Tooltip label={label} {...(keys !== undefined ? { kbd: keys } : {})}>
      <IconButton
        aria-label={label}
        size="sm"
        onClick={onClick}
        data-testid={testid}
        {...(on !== undefined ? { 'aria-pressed': on, 'data-on': on ? 'true' : 'false' } : {})}
        className={classes === '' ? undefined : classes}
      >
        {children}
      </IconButton>
    </Tooltip>
  );
}

/**
 * Text selected in the app in front: what can be done with it, one press each,
 * as a quiet line of suggestions under the field (not a row of bordered pills).
 */
function SelectionActions({
  onAction,
}: {
  onAction: (a: QuickTextAction) => void;
}): JSX.Element | null {
  const selection = useQuickStore((s) => s.contexts.find((c) => c.kind === 'selection'));
  const language = useQuickStore((s) => s.language);
  if (selection === undefined) return null;
  return (
    <div className="qp-suggest" data-testid="quick-selection-actions">
      {SELECTION_ACTIONS.map((a) => {
        const Icon = ACTION_ICONS[a];
        const label = a === 'translate' ? `Translate to ${language}` : QUICK_TEXT_ACTION_LABELS[a];
        return (
          <button
            key={a}
            type="button"
            className="qp-suggest-item pd-focusable"
            data-testid={`quick-text-${a}`}
            onClick={() => onAction(a)}
          >
            <Icon size={14} />
            {label}
          </button>
        );
      })}
    </div>
  );
}

interface ContextAction {
  readonly id: string;
  readonly icon: ReactNode;
  readonly label: string;
  readonly keys?: string;
  readonly run: () => void;
}

/**
 * Every way to put something with the question, for the + menu: the window in
 * front first (with the page or the Finder files when that is the app), then
 * any window, an area, the screen and the clipboard. Acting in the app in front
 * is its own entry, below them.
 */
function useContextActions(): { attach: ContextAction[]; act: ContextAction | null } {
  const front = useQuickStore((s) => s.front);
  const acting = useQuickStore((s) => s.contexts.some((c) => c.kind === 'app'));
  const hasPage = useQuickStore((s) => s.contexts.some((c) => c.kind === 'browser'));
  const hasFiles = useQuickStore((s) => s.contexts.some((c) => c.kind === 'files'));
  const other = front !== null && front.isBobble !== true ? front : null;
  const attach: ContextAction[] = [];
  if (other !== null) {
    attach.push({
      id: 'window',
      icon: <IconAppWindow size={15} />,
      label: `The ${other.name} window`,
      keys: '⌘1',
      run: () => void captureInto('front-window'),
    });
    if (isReadableBrowser(other.name) && !hasPage) {
      attach.push({
        id: 'page',
        icon: <IconGlobe size={15} />,
        label: `The page open in ${other.name}`,
        run: () => void readInto('browser'),
      });
    }
    if (other.name === 'Finder' && !hasFiles) {
      attach.push({
        id: 'finder',
        icon: <IconFolderOpen size={15} />,
        label: 'The files selected in Finder',
        run: () => void readInto('finder'),
      });
    }
  }
  attach.push(
    {
      id: 'pick',
      icon: <IconPickWindow size={15} />,
      label: 'A window on screen',
      keys: '⌘2',
      // Every window on screen outlined and named: click one to ask about it,
      // or Use it to have Bobble work there (region-overlay.ts).
      run: () => void captureInto('pick'),
    },
    {
      id: 'area',
      icon: <IconAreaSelect size={15} />,
      label: 'An area of the screen',
      keys: '⌘3',
      run: () => void captureInto('region'),
    },
    {
      id: 'screen',
      icon: <IconMonitor size={15} />,
      label: 'The whole screen',
      keys: '⌘4',
      run: () => void captureInto('screen'),
    },
    {
      id: 'clipboard',
      icon: <IconClipboard size={15} />,
      label: 'What is on the clipboard',
      run: () => void readInto('clipboard'),
    },
  );
  const act: ContextAction | null =
    other !== null && !acting
      ? {
          id: 'use-app',
          icon:
            other.icon !== undefined ? (
              <img className="qp-menu-app" src={other.icon} alt="" />
            ) : (
              <Glyph name="computerUse" size={15} />
            ),
          label: `Do something in ${other.name}`,
          run: () => attachFrontApp(),
        }
      : null;
  return { attach, act };
}

/**
 * When the + menu last closed. Its own Esc handler runs first and takes the
 * menu away, so the panel's Esc must know that this press was the menu's.
 */
let menuClosedAt = 0;

/**
 * THE + : everything the field does not show. What can go with the question,
 * acting in the app in front, and the panel's own actions — each with its key,
 * the way a Mac menu lists them.
 */
function AddMenu({ hasThread }: { hasThread: boolean }): JSX.Element {
  const { attach, act } = useContextActions();
  const size = useQuickStore((s) => s.size);
  const pinned = useQuickStore((s) => s.pinned);
  const set = useQuickStore((s) => s.set);
  const text = useQuickStore((s) => s.text);
  return (
    // Not modal: a modal menu makes the page ignore the pointer, which would
    // read as "over the empty part" and let a click fall through to the app behind.
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => {
        if (!open) menuClosedAt = performance.now();
      }}
    >
      <Tooltip label="Add context, and more">
        <DropdownMenuTrigger asChild>
          <IconButton
            aria-label="Add context, and more"
            size="sm"
            circle
            className="qp-plus"
            data-testid="quick-add-context"
          >
            <IconPlus size={16} />
          </IconButton>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        side="top"
        sideOffset={10}
        className="qp-menu"
        data-testid="quick-add-menu"
      >
        <DropdownMenuLabel>Ask about</DropdownMenuLabel>
        {attach.map((a) => (
          <DropdownMenuItem
            key={a.id}
            icon={a.icon}
            {...(a.keys !== undefined ? { hint: a.keys } : {})}
            onSelect={a.run}
            data-testid={`quick-act-${a.id}`}
          >
            {a.label}
          </DropdownMenuItem>
        ))}
        {act !== null ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              icon={act.icon}
              onSelect={act.run}
              data-testid={`quick-act-${act.id}`}
            >
              {act.label}
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          icon={<IconCommand size={15} />}
          hint="⌘K"
          onSelect={() => set({ view: 'palette' })}
          data-testid="quick-open-palette"
        >
          Commands
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={<IconClock size={15} />}
          hint="⌘Y"
          onSelect={() => set({ view: 'history' })}
          data-testid="quick-open-history"
        >
          Recent threads
        </DropdownMenuItem>
        {hasThread ? (
          <>
            <DropdownMenuItem
              icon={<Glyph name="newChat" size={15} />}
              hint="⌘N"
              onSelect={() => void newThread()}
              data-testid="quick-new-thread"
            >
              New thread
            </DropdownMenuItem>
            <DropdownMenuItem
              icon={<IconExternal size={15} />}
              hint="⌘↩"
              onSelect={() => void openThreadInBobble(text)}
              data-testid="quick-head-open"
            >
              Open in Bobble
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuItem
          icon={<IconPin size={15} />}
          hint="⌘⇧P"
          onSelect={() => {
            set({ pinned: !pinned });
            void window.piDesktop.invoke('quick:set-pinned', { pinned: !pinned });
          }}
          data-testid="quick-pin"
        >
          {pinned ? 'Unpin the panel' : 'Pin the panel (stays open)'}
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={size === 'large' ? <IconShrink size={15} /> : <IconExpand size={15} />}
          hint="⌘E"
          onSelect={() => setPanelLarge(size !== 'large')}
          data-testid="quick-size"
        >
          {size === 'large' ? 'Smaller' : 'Bigger'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * THE CARD UNDER THE FIELD, unfolding to its content's height (CSS, not the
 * window: placement.ts). Empty, it is not there at all; as an answer streams it
 * grows with it, up to the panel's height, then scrolls.
 */
function Card({
  children,
  testid,
  showing,
  follow,
}: {
  children: ReactNode;
  testid: string;
  /** What the card is showing: a new view starts at its top. */
  showing: string;
  /**
   * A thread: its newest line stays beside the field, at the card's foot, as
   * the card grows up — the chat's own order, oldest at the top.
   */
  follow: boolean;
}): JSX.Element {
  const wrap = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [scrolls, setScrolls] = useState(false);
  const followRef = useRef(follow);
  followRef.current = follow;
  useLayoutEffect(() => {
    const el = inner.current;
    const box = wrap.current;
    const panel = box?.parentElement;
    const bar = panel?.querySelector<HTMLElement>('.qp-composer');
    if (el === null || box == null || panel == null || bar == null) return;
    /*
     * ONE MOTION, NOT TWO (the user, 2026-10-17, on expanding a tool call: "the
     * upward movement and then the 2 step contract then resize down isn't very
     * clean"). MEASURED before: a chain rolled shut in 210 ms while the card held
     * its height (a gap opened under the reply), then the card's own 420 ms spring
     * slid it down and bounced 8 px back. While something INSIDE the card is
     * rolling (a size transition starts below it), the card takes its content's
     * height every frame, straight from the observer, with no transition of its
     * own; the spring is kept for the card opening and for new content arriving.
     */
    let rolling = 0;
    let settle = 0;
    const SIZE =
      /^(grid-template-rows|height|max-height|margin-top|margin-bottom|padding-top|padding-bottom)$/;
    const onRun = (e: TransitionEvent) => {
      if (e.target === box || !SIZE.test(e.propertyName)) return;
      rolling += 1;
      box.dataset.track = 'true';
      window.clearTimeout(settle);
      // A transition removed mid-way never ends; don't track forever.
      settle = window.setTimeout(() => {
        rolling = 0;
        delete box.dataset.track;
      }, 900);
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target === box || !SIZE.test(e.propertyName)) return;
      rolling = Math.max(0, rolling - 1);
      if (rolling === 0) {
        window.clearTimeout(settle);
        // One frame later, so the last measurement lands without a transition.
        requestAnimationFrame(() => {
          if (rolling === 0) delete box.dataset.track;
        });
      }
    };
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      // The room under the field: the panel's height less the field and the gap.
      const room = panel.clientHeight - bar.offsetHeight - 8;
      if (box.dataset.track === 'true') {
        // In step with the roll: set now, this frame, not after React renders.
        box.style.height = `${h}px`;
        const sc = scroller.current;
        if (sc !== null && followRef.current) sc.scrollTop = sc.scrollHeight;
      }
      setHeight(h);
      setScrolls(h > room + 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(panel);
    ro.observe(bar);
    el.addEventListener('transitionrun', onRun);
    el.addEventListener('transitionend', onEnd);
    el.addEventListener('transitioncancel', onEnd);
    return () => {
      ro.disconnect();
      window.clearTimeout(settle);
      el.removeEventListener('transitionrun', onRun);
      el.removeEventListener('transitionend', onEnd);
      el.removeEventListener('transitioncancel', onEnd);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on what is shown
  useLayoutEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
  }, [showing]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run as the content grows
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    // A thread keeps its newest line beside the field (the card grows up from
    // it, so the words already there stay put); anything else starts at its top.
    el.scrollTop = follow ? el.scrollHeight : scrolls ? el.scrollTop : 0;
  }, [scrolls, follow, height]);
  return (
    <div
      ref={wrap}
      className="qp-card-wrap"
      data-open={height > 0 ? 'true' : 'false'}
      data-scroll={scrolls ? 'true' : 'false'}
      style={{ height }}
      data-testid={testid}
    >
      <div ref={scroller} className="qp-card-scroll">
        <div ref={inner} className="qp-card-inner">
          {children}
        </div>
      </div>
    </div>
  );
}

/** Read dropped files the way the chat's composer does. */
async function dropFiles(files: FileList): Promise<void> {
  markInputActivity('drop');
  const add = useQuickStore.getState().addAttachment;
  const list = [...files];
  const paths = list.map((f) => window.piDesktop.pathForFile(f));
  const inspected = await window.piDesktop
    .invoke('attachments:inspect', { paths: paths.filter((p) => p !== '') })
    .catch(() => ({ items: [] }));
  const disk = new Map(inspected.items.map((i) => [i.path, i]));
  for (const [i, file] of list.entries()) {
    const path = paths[i] ?? '';
    const onDisk = disk.get(path) ?? null;
    const plan = attachPlan(file, path, onDisk);
    const id = `drop-${Date.now()}-${i}`;
    const base = { id, name: file.name, ...(path !== '' ? { path } : {}), bytes: file.size };
    if (plan.as === 'image') {
      const image = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (image !== '') add({ ...base, kind: 'image', image } as QuickAttachment);
    } else if (plan.as === 'text') {
      add({ ...base, kind: 'text', text: await file.text() } as QuickAttachment);
    } else if (plan.as === 'file' || plan.as === 'folder') {
      add({ ...base, kind: plan.as } as QuickAttachment);
    }
  }
}

/** The pointer is over nothing of the panel's: the stage and the gaps are marked `data-qp-pass`. */
function overEmpty(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  if (target === document.documentElement || target === document.body) return true;
  if (target.id === 'root') return true;
  return target instanceof HTMLElement && target.dataset.qpPass !== undefined;
}

export function QuickPanelApp(): JSX.Element {
  const [controller] = useState(() => createCanvasController());
  return (
    <TooltipProvider delayDuration={300}>
      <ToastProvider swipeDirection="right">
        <CanvasProvider controller={controller}>
          <QuickPanel />
        </CanvasProvider>
      </ToastProvider>
    </TooltipProvider>
  );
}

function QuickPanel(): JSX.Element {
  const view = useQuickStore((s) => s.view);
  const size = useQuickStore((s) => s.size);
  const pinned = useQuickStore((s) => s.pinned);
  const shown = useQuickStore((s) => s.shown);
  const front = useQuickStore((s) => s.front);
  const text = useQuickStore((s) => s.text);
  const actingIn = useQuickStore((s) => {
    const app = s.contexts.find((c) => c.kind === 'app');
    return app?.kind === 'app' ? app : null;
  });
  const summons = useQuickStore((s) => s.summons);
  const attachedCount = useQuickStore((s) => s.contexts.length + s.attachments.length);
  const talkRequests = useQuickStore((s) => s.talkRequests);
  const set = useQuickStore((s) => s.set);
  const removeContext = useQuickStore((s) => s.removeContext);
  const hasThread = usePiStore((s) => s.messages.length > 0);
  const busy = usePiStore((s) => s.agent.isStreaming || s.promptInFlight);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => connectQuickPanel(), []);

  const face: 'compact' | 'thread' = hasThread || view !== 'home' ? 'thread' : 'compact';

  /*
   * THE EMPTY PART LETS CLICKS THROUGH. The window is bigger than what is drawn
   * in it; over the stage and the gaps the app behind gets the click, over the
   * panel (and its menus and tooltips) the panel does. Main keeps the pointer's
   * moves coming while clicks pass, so this can tell when it is back.
   */
  useEffect(() => {
    const move = (e: MouseEvent) => setPointerThrough(overEmpty(e.target));
    // Leaving the window: catch the next thing that arrives (a file dragged
    // straight onto the field gets no pointer move first).
    const leave = () => setPointerThrough(false);
    document.addEventListener('mousemove', move);
    document.documentElement.addEventListener('mouseleave', leave);
    return () => {
      document.removeEventListener('mousemove', move);
      document.documentElement.removeEventListener('mouseleave', leave);
    };
  }, []);

  // Every summon puts the caret in the field.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the summon count
  useEffect(() => {
    if (view === 'home') setTimeout(() => inputRef.current?.focus(), 0);
  }, [summons, view]);

  const dictation = useDictation((spoken) => {
    const now = useQuickStore.getState().text;
    set({ text: now.trim() === '' ? spoken : `${now.replace(/\s+$/, '')} ${spoken}` });
    inputRef.current?.focus();
  });
  const listening =
    dictation.phase === 'starting' ||
    dictation.phase === 'recording' ||
    dictation.phase === 'transcribing';

  const talk = useCallback(() => {
    if (listening) {
      dictation.stop();
      return;
    }
    markInputActivity('talk');
    dictation.start();
  }, [listening, dictation]);

  /*
   * PUT AWAY MEANS THE MICROPHONE IS OFF. A recording left running behind a
   * hidden panel would keep the Mac's microphone light on with nothing on
   * screen to stop it; a Download card or a problem from last time does not
   * belong to the next opening either.
   */
  const dictationRef = useRef(dictation);
  dictationRef.current = dictation;
  useEffect(() => {
    if (!shown && dictationRef.current.phase !== 'idle') dictationRef.current.cancel();
  }, [shown]);

  // The global "talk" key: start listening, or stop if already listening.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the request count
  useEffect(() => {
    if (talkRequests > 0) talk();
  }, [talkRequests]);

  // Push-to-talk: hold the mic, speak, let go.
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holding = useRef(false);

  const send = useCallback(
    async (action?: QuickTextAction) => {
      const sent = await sendFromPanel(useQuickStore.getState().text, action);
      if (sent) set({ text: '' });
    },
    [set],
  );

  // The panel's keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const q = useQuickStore.getState();
      if (e.key === 'Escape') {
        // An open menu closes itself first: this press was its.
        if (performance.now() - menuClosedAt < 120) return;
        e.preventDefault();
        if (q.view !== 'home') {
          q.set({ view: 'home' });
          return;
        }
        if (listening) {
          dictation.cancel();
          return;
        }
        dismiss();
        return;
      }
      if (!e.metaKey) return;
      const k = e.key.toLowerCase();
      const run = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      if (k === 'k') run(() => q.set({ view: q.view === 'palette' ? 'home' : 'palette' }));
      else if (k === 'n') run(() => void newThread());
      else if (k === 'y') run(() => q.set({ view: q.view === 'history' ? 'home' : 'history' }));
      else if (k === 'enter' || k === 'o') run(() => void openThreadInBobble(q.text));
      else if (k === '1') run(() => void captureInto('front-window'));
      else if (k === '2') run(() => void captureInto('pick'));
      else if (k === '3') run(() => void captureInto('region'));
      else if (k === '4') run(() => void captureInto('screen'));
      else if (k === 'e') run(() => setPanelLarge(q.size !== 'large'));
      else if (k === 'p' && e.shiftKey) {
        run(() => {
          const next = !q.pinned;
          q.set({ pinned: next });
          void window.piDesktop.invoke('quick:set-pinned', { pinned: next });
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listening, dictation]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length > 0) void dropFiles(e.dataTransfer.files);
  };

  /*
   * Moving the panel by its field's edge. Not a CSS drag region: the page gets
   * no pointer moves over one, so the empty-part check above would go stale.
   */
  const drag = useRef<{ x: number; y: number } | null>(null);
  const onBarPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const t = e.target as Element;
    if (t.closest('button, textarea, input, a, [role="button"], [role="menuitem"]') !== null)
      return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.screenX, y: e.screenY };
    dragPanel('start');
  };
  const onBarPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current === null) return;
    dragPanel('move', e.screenX - drag.current.x, e.screenY - drag.current.y);
  };
  const onBarPointerUp = () => {
    if (drag.current === null) return;
    drag.current = null;
    dragPanel('end');
  };

  const placeholder =
    actingIn !== null
      ? `What should Bobble do in ${actingIn.app}?`
      : hasThread
        ? 'Ask a follow-up'
        : 'Ask Bobble anything';

  // A window picked on screen brings its own app's icon; "Do something in" the app in front uses its.
  const scopeIcon =
    actingIn?.icon ?? (actingIn !== null && front?.pid === actingIn.pid ? front.icon : undefined);

  /*
   * THE FIELD IS BOBBLE'S OWN COMPOSER, SUMMONED (the user, 2026-10-10: the
   * one-line bar "feels generic … the default if you put a demo of an access
   * from anywhere input bar"). The same anatomy as the chat's: the question on
   * top; under it + and the mic's grey disc on the left, a mode's token after
   * them, the black send disc on the right; and the composer's ledge tucked
   * under the card, saying which app is in front.
   */
  const input = (
    <textarea
      ref={inputRef}
      className="qp-input"
      rows={1}
      value={text}
      placeholder={placeholder}
      aria-label="Ask Bobble"
      data-testid="quick-input"
      onChange={(e) => {
        markInputActivity('key');
        set({ text: e.target.value });
        const el = e.target;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
      }}
      onPaste={() => markInputActivity('paste')}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          if (!busy) void send();
        }
      }}
    />
  );

  const tools = (
    <div className="qp-tools">
      <AddMenu hasThread={hasThread} />
      <Tooltip label={listening ? 'Stop listening' : 'Talk, or hold to talk'}>
        <IconButton
          aria-label={listening ? 'Stop listening' : 'Talk'}
          variant="secondary"
          circle
          data-testid="quick-mic"
          data-listening={listening ? 'true' : 'false'}
          onPointerDown={() => {
            holding.current = false;
            holdTimer.current = setTimeout(() => {
              holding.current = true;
              if (!listening) {
                markInputActivity('talk');
                dictation.start();
              }
            }, 350);
          }}
          onPointerUp={() => {
            if (holdTimer.current !== null) clearTimeout(holdTimer.current);
            if (holding.current) {
              holding.current = false;
              dictation.stop();
              return;
            }
            talk();
          }}
        >
          <IconMic size={14} />
        </IconButton>
      </Tooltip>
      {actingIn !== null ? (
        <span className="qp-scope" data-testid="quick-chip-app" title={`Using ${actingIn.app}`}>
          {scopeIcon !== undefined ? (
            <img src={scopeIcon} alt="" />
          ) : (
            <Glyph name="computerUse" size={14} />
          )}
          {actingIn.app}
          <button
            type="button"
            className="qp-scope-remove pd-focusable"
            aria-label={`Stop using ${actingIn.app}`}
            onClick={() => removeContext(actingIn.id)}
          >
            <IconClose size={10} />
          </button>
        </span>
      ) : null}
      <span className="qp-tools-spacer" />
      {pinned ? (
        <Tool
          on
          label="Pinned: stays open. Click to unpin"
          keys="⌘⇧P"
          onClick={() => {
            set({ pinned: false });
            void window.piDesktop.invoke('quick:set-pinned', { pinned: false });
          }}
          testid="quick-pinned"
        >
          <IconPin size={15} />
        </Tool>
      ) : null}
      {busy ? (
        // The send disc, a solid square where the arrow was — as in the chat.
        <IconButton
          aria-label="Stop"
          variant="primary"
          circle
          data-testid="quick-stop"
          onClick={() => void abortPi()}
        >
          <IconStopSolid size={15} />
        </IconButton>
      ) : text.trim() !== '' || attachedCount > 0 ? (
        // As in the chat: send appears once there is something to send.
        <IconButton
          aria-label="Ask"
          variant="primary"
          circle
          data-testid="quick-send"
          onClick={() => void send()}
        >
          <IconArrowUp size={17} />
        </IconButton>
      ) : null}
    </div>
  );

  // The ledge: which app is in front (what "this window" means), and ⌘K.
  const otherApp = front !== null && front.isBobble !== true ? front : null;
  const ledge = (
    <div className="qp-ledge" data-testid="quick-ledge">
      <span className="qp-ledge-app" data-testid="quick-ledge-app">
        {otherApp !== null ? (
          <>
            {otherApp.icon !== undefined ? <img src={otherApp.icon} alt="" /> : null}
            {otherApp.name}
          </>
        ) : (
          'Bobble'
        )}
      </span>
      <button
        type="button"
        className="qp-ledge-btn pd-focusable"
        onClick={() => set({ view: 'palette' })}
        data-testid="quick-ledge-commands"
      >
        Commands <kbd>⌘K</kbd>
      </button>
    </div>
  );

  const dictationLine = listening ? (
    <div className="qp-dictation">
      <DictationBar
        phase={dictation.phase}
        levels={dictation.levels}
        onStop={dictation.stop}
        onCancel={dictation.cancel}
      />
    </div>
  ) : null;

  const dictationCard =
    dictation.phase === 'needs-module' ? (
      <div className="qp-module" data-testid="quick-dictation-module">
        <ModuleCard
          id="dictation"
          place="chat"
          why="Talk to Bobble instead of typing; nothing leaves this Mac."
        />
      </div>
    ) : dictation.phase === 'error' && dictation.problem !== null ? (
      <div className="qp-note" role="status" data-testid="quick-dictation-problem">
        <p className="qp-note-body">{dictation.problem.text}</p>
      </div>
    ) : null;

  const sub =
    view === 'windows' ? (
      <WindowPicker />
    ) : view === 'palette' ? (
      <QuickPalette />
    ) : view === 'history' ? (
      <QuickHistory />
    ) : null;

  const stageStyle = {
    padding: `${PANEL_INSET.top}px ${PANEL_INSET.side}px ${PANEL_INSET.bottom}px`,
  } as CSSProperties;
  const panelStyle = {
    '--qp-width': `${(size === 'large' ? PANEL_CONTENT.large : PANEL_CONTENT.normal).width}px`,
  } as CSSProperties;

  return (
    <div className="qp-stage" data-qp-pass="" style={stageStyle}>
      <div
        role="dialog"
        aria-label="Bobble quick panel"
        className="qp"
        data-qp-pass=""
        data-face={face}
        data-size={size === 'large' ? 'large' : 'normal'}
        data-shown={shown ? 'true' : 'false'}
        data-testid="quick-panel"
        style={panelStyle}
        // A file dropped on the field or the card goes with the question.
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
      >
        {/* The answer above the field, growing up from it, as in the chat. */}
        <Card testid="quick-card" showing={view} follow={sub === null && face === 'thread'}>
          {sub !== null ? (
            <div className="qp-sub">
              <Tool
                label="Back"
                keys="esc"
                onClick={() => set({ view: 'home' })}
                testid="quick-back"
                className="qp-sub-back"
              >
                <IconChevronLeft size={15} />
              </Tool>
              {sub}
            </div>
          ) : (
            <>
              {face === 'thread' ? <QuickThread /> : null}
              <div className="qp-dock" data-testid="quick-dock">
                <QuickProblemCard />
                <AskCard />
                <HeldSendCard />
                {dictationCard}
              </div>
            </>
          )}
        </Card>
        <div
          className="qp-composer"
          onPointerDown={onBarPointerDown}
          onPointerMove={onBarPointerMove}
          onPointerUp={onBarPointerUp}
          onPointerCancel={onBarPointerUp}
        >
          <div className="qp-bar" data-testid="quick-bar">
            <ContextChips />
            {input}
            <SelectionActions onAction={(a) => void send(a)} />
            {dictationLine}
            {tools}
            {dragging ? (
              <div className="qp-drop" data-testid="quick-drop">
                Drop to ask about it
              </div>
            ) : null}
          </div>
          {ledge}
        </div>
      </div>
    </div>
  );
}
