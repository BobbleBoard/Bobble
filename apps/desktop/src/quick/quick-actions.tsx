/**
 * THE PANEL'S OWN ACTIONS, ONCE — named the same in ⌘K, the + menu and the bottom
 * bar's quick items.
 *
 * Short names (the user, 2026-11-29: "labels and search bar in the cmd k menu need
 * reworking, eg. 'what is on teh clipboard' -> 'Clipboard <smaller text preview w/
 * ... if cutoff or tiny thumbnail if image>'"): what the thing IS, the way a Mac
 * menu names it, with what it holds beside it in a quieter line when that helps.
 * Running one from anywhere counts a use, which is how the bottom bar learns what
 * is used most (quick-items.ts).
 */
import {
  Glyph,
  IconAppWindow,
  IconAreaSelect,
  IconClipboard,
  IconClock,
  IconExpand,
  IconExternal,
  IconFolderOpen,
  IconGlobe,
  IconListBullet,
  IconMonitor,
  IconPickWindow,
  IconPin,
  IconShrink,
} from '@bobble/ui';
import { type JSX, type ReactNode, useEffect, useState } from 'react';
import { isReadableBrowser } from '../../electron/quick/browsers';
import { clipboardPreview, noteQuickUse } from './quick-items';
import {
  attachFrontApp,
  captureInto,
  newThread,
  openThreadInBobble,
  readInto,
  setPanelLarge,
} from './quick-panel';
import { useQuickStore } from './quick-store';

export interface QuickAction {
  readonly id: string;
  /** Where ⌘K lists it. */
  readonly section: 'Add' | 'Panel';
  /** Its name in ⌘K and the + menu. */
  readonly label: string;
  /** Its name on the bottom bar, one word where one will do. */
  readonly short: string;
  readonly icon: ReactNode;
  /** The panel's key for it. */
  readonly keys?: string;
  /** What it holds, quieter, after the name (the clipboard's words or picture). */
  readonly sub?: ReactNode;
  /** May sit on the bottom bar. */
  readonly quick: boolean;
  readonly run: () => void;
}

/** What is on the clipboard, read when a list that names it opens. */
export interface ClipboardPeek {
  readonly text?: string;
  readonly image?: string;
}

/** Peek at the clipboard while `open` (the + menu or ⌘K is showing). Reads only. */
export function useClipboardPeek(open: boolean): ClipboardPeek | null {
  const [peek, setPeek] = useState<ClipboardPeek | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void window.piDesktop
      .invoke('quick:read', { kind: 'clipboard' })
      .then((r) => {
        if (!live) return;
        if (!r.ok || r.context.kind !== 'clipboard') {
          setPeek(null);
          return;
        }
        setPeek({
          ...(r.context.text !== undefined ? { text: r.context.text } : {}),
          ...(r.context.image !== undefined ? { image: r.context.image } : {}),
        });
      })
      .catch(() => {
        if (live) setPeek(null);
      });
    return () => {
      live = false;
    };
  }, [open]);
  return peek;
}

/** The clipboard's preview: a tiny thumbnail for a picture, else its words cut short. */
export function ClipboardSub({ peek }: { peek: ClipboardPeek | null }): JSX.Element | null {
  if (peek === null) return null;
  if (peek.image !== undefined) {
    return (
      <img className="qp-clip-thumb" src={peek.image} alt="" data-testid="quick-clipboard-thumb" />
    );
  }
  const words = clipboardPreview(peek.text);
  return words === null ? null : (
    <span className="qp-clip-text" data-testid="quick-clipboard-text">
      {words}
    </span>
  );
}

/**
 * Every action the panel has, for what is in front right now. `peek` gives the
 * clipboard row its preview; `onDone` runs after an attaching action (closes ⌘K).
 */
export function useQuickActions(
  peek: ClipboardPeek | null = null,
  onDone: () => void = () => undefined,
): QuickAction[] {
  const front = useQuickStore((s) => s.front);
  const size = useQuickStore((s) => s.size);
  const pinned = useQuickStore((s) => s.pinned);
  const set = useQuickStore((s) => s.set);
  const acting = useQuickStore((s) => s.contexts.some((c) => c.kind === 'app'));
  const other = front !== null && front.isBobble !== true ? front : null;
  const appIcon = (size: number): ReactNode =>
    other?.icon !== undefined ? (
      <img className="qp-row-app" src={other.icon} alt="" style={{ width: size, height: size }} />
    ) : (
      <IconAppWindow size={size} />
    );
  const out: Array<Omit<QuickAction, 'run'> & { act: () => void; attaches: boolean }> = [];
  if (other !== null) {
    out.push({
      id: 'window',
      section: 'Add',
      label: `${other.name} window`,
      short: 'Window',
      icon: appIcon(15),
      keys: '⌘1',
      quick: true,
      attaches: true,
      act: () => void captureInto('front-window'),
    });
    if (!acting) {
      out.push({
        id: 'use-app',
        section: 'Add',
        label: `Work in ${other.name}`,
        short: `Work in ${other.name}`,
        icon: <Glyph name="computerUse" size={15} />,
        quick: false,
        attaches: true,
        act: () => attachFrontApp(),
      });
    }
    if (isReadableBrowser(other.name)) {
      out.push({
        id: 'page',
        section: 'Add',
        label: `Page in ${other.name}`,
        short: 'Page',
        icon: <IconGlobe size={15} />,
        quick: true,
        attaches: true,
        act: () => void readInto('browser'),
      });
    }
  }
  out.push(
    {
      id: 'clipboard',
      section: 'Add',
      label: 'Clipboard',
      short: 'Clipboard',
      icon: <IconClipboard size={15} />,
      ...(peek !== null ? { sub: <ClipboardSub peek={peek} /> } : {}),
      quick: true,
      attaches: true,
      act: () => void readInto('clipboard'),
    },
    {
      id: 'area',
      section: 'Add',
      label: 'Area',
      short: 'Area',
      icon: <IconAreaSelect size={15} />,
      keys: '⌘3',
      quick: true,
      attaches: true,
      act: () => void captureInto('region'),
    },
    {
      id: 'pick',
      section: 'Add',
      label: 'Pick a window',
      short: 'Pick',
      icon: <IconPickWindow size={15} />,
      keys: '⌘2',
      quick: true,
      attaches: true,
      act: () => void captureInto('pick'),
    },
    {
      id: 'window-list',
      section: 'Add',
      label: 'Window list',
      short: 'Windows',
      icon: <IconListBullet size={15} />,
      quick: false,
      attaches: false,
      act: () => set({ view: 'windows' }),
    },
    {
      id: 'screen',
      section: 'Add',
      label: 'Screen',
      short: 'Screen',
      icon: <IconMonitor size={15} />,
      keys: '⌘4',
      quick: true,
      attaches: true,
      act: () => void captureInto('screen'),
    },
  );
  if (other?.name === 'Finder') {
    out.push({
      id: 'finder',
      section: 'Add',
      label: 'Finder selection',
      short: 'Finder',
      icon: <IconFolderOpen size={15} />,
      quick: true,
      attaches: true,
      act: () => void readInto('finder'),
    });
  }
  out.push(
    {
      id: 'new',
      section: 'Panel',
      label: 'New thread',
      short: 'New',
      icon: <Glyph name="newChat" size={15} />,
      keys: '⌘N',
      quick: true,
      attaches: true,
      act: () => void newThread(),
    },
    {
      id: 'recent',
      section: 'Panel',
      label: 'Recent threads',
      short: 'Recent',
      icon: <IconClock size={15} />,
      keys: '⌘Y',
      quick: true,
      attaches: false,
      act: () => set({ view: 'history' }),
    },
    {
      id: 'open',
      section: 'Panel',
      label: 'Open in Bobble',
      short: 'Open',
      icon: <IconExternal size={15} />,
      keys: '⌘↩',
      quick: false,
      attaches: false,
      act: () => void openThreadInBobble(useQuickStore.getState().text),
    },
    {
      id: 'size',
      section: 'Panel',
      label: size === 'large' ? 'Smaller panel' : 'Bigger panel',
      short: size === 'large' ? 'Smaller' : 'Bigger',
      icon: size === 'large' ? <IconShrink size={15} /> : <IconExpand size={15} />,
      keys: '⌘E',
      quick: false,
      attaches: true,
      act: () => setPanelLarge(size !== 'large'),
    },
    {
      id: 'pin',
      section: 'Panel',
      label: pinned ? 'Unpin panel' : 'Pin panel',
      short: pinned ? 'Unpin' : 'Pin',
      icon: <IconPin size={15} />,
      keys: '⌘⇧P',
      quick: false,
      attaches: true,
      act: () => {
        const next = !useQuickStore.getState().pinned;
        set({ pinned: next });
        void window.piDesktop.invoke('quick:set-pinned', { pinned: next });
      },
    },
  );
  return out.map(({ act, attaches, ...a }) => ({
    ...a,
    run: () => {
      noteQuickUse(a.id);
      act();
      if (attaches) onDone();
    },
  }));
}
