/**
 * ⌘K in the quick panel — everything it can reach, searchable by what you
 * would call it: what to add, the panel's own actions, Bobble's chats,
 * studios and settings, skills and commands, and the extensions to ask with.
 *
 * One ranked list (the chat palette's own scoring), grouped for reading, drawn as
 * the app's search draws it (CommandPalette: a bare field, a hairline, rows of
 * icon · name · what it holds · key). The names are short (quick-actions.tsx): the
 * user, 2026-11-29, "labels and search bar in the cmd k menu need reworking".
 */
import {
  IconChat,
  IconCommand,
  IconImage,
  IconPuzzle,
  IconSettings,
  IconSparkles,
} from '@bobble/ui';
import { type JSX, type ReactNode, useEffect, useRef, useState } from 'react';
import { paletteScore } from '../chat/CommandPalette';
import { switchableConnectors } from '../chat/composer-connectors';
import { SETTINGS_NAV } from '../settings/sections';
import { displayTitle, useChatOrg } from '../state/chat-org';
import { useConnectorsStore } from '../state/connectors-store';
import { getCommands } from '../state/pi-connect';
import { ensureSessionList, useSessionListStore } from '../state/visible-projects';
import { useClipboardPeek, useQuickActions } from './quick-actions';
import { openInMain } from './quick-panel';
import { useQuickStore } from './quick-store';

interface Row {
  readonly id: string;
  readonly section: string;
  readonly label: string;
  readonly hint?: string;
  readonly icon: ReactNode;
  /** What it holds, quieter, after the name. */
  readonly sub?: ReactNode;
  readonly run: () => void;
}

const SECTION_ORDER = [
  'Add',
  'Panel',
  'Chats',
  'Workspaces',
  'Skills',
  'Extensions',
  'Bobble',
  'Settings',
];

/** Rank every row against the query, keep the best, then group by section. */
export function rankPaletteRows<R extends { section: string; label: string }>(
  rows: readonly R[],
  query: string,
  limit = 40,
): R[] {
  const ranked = rows
    .map((r) => ({ r, score: paletteScore(r.label, query.trim()) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.r);
  if (query.trim() !== '') return ranked;
  return [...ranked].sort(
    (a, b) => SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section),
  );
}

export function QuickPalette(): JSX.Element {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [commands, setCommands] = useState<
    Array<{ name: string; description?: string; source?: string }>
  >([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const q = useQuickStore();
  const sessions = useSessionListStore((s) => s.sessions);
  const org = useChatOrg();
  const connectors = useConnectorsStore();

  useEffect(() => {
    // Without scrolling: the card is still unfolding, and a focus that scrolls
    // would open the palette past its own title.
    inputRef.current?.focus({ preventScroll: true });
    void ensureSessionList();
    if (!useConnectorsStore.getState().loaded)
      void useConnectorsStore
        .getState()
        .load()
        .catch(() => undefined);
    void getCommands()
      .then((r) => setCommands(r.success ? r.commands : []))
      .catch(() => setCommands([]));
  }, []);

  const draft = q.text.trim();
  const close = () => q.set({ view: 'home' });
  const insert = (text: string) => q.set({ view: 'home', text });
  const peek = useClipboardPeek(true);
  const actions = useQuickActions(peek, close);

  // Built every render: a few dozen rows, and every input is store state.
  const rows: Row[] = (() => {
    const out: Row[] = [
      ...actions.map((a) => ({
        id: a.id,
        section: a.section,
        label: a.label,
        icon: a.icon,
        ...(a.keys !== undefined ? { hint: a.keys } : {}),
        ...(a.sub !== undefined ? { sub: a.sub } : {}),
        run: a.run,
      })),
      {
        id: 'new-chat',
        section: 'Bobble',
        label: draft !== '' ? `New chat: “${draft}”` : 'New chat in Bobble',
        icon: <IconChat size={15} />,
        run: () => openInMain({ kind: 'new-chat', ...(draft !== '' ? { prompt: draft } : {}) }),
      },
      {
        id: 'image',
        section: 'Workspaces',
        label: draft !== '' ? `Make a picture: “${draft}”` : 'Make a picture',
        icon: <IconImage size={15} />,
        run: () =>
          draft !== ''
            ? openInMain({ kind: 'image-studio', prompt: draft })
            : openInMain({ kind: 'navigate', target: 'studio:image' }),
      },
      ...(['video', 'audio', '3d'] as const).map((studio) => ({
        id: `studio-${studio}`,
        section: 'Workspaces',
        label: `${studio === '3d' ? '3D' : studio[0]?.toUpperCase() + studio.slice(1)} workspace`,
        icon: <IconSparkles size={15} />,
        run: () => openInMain({ kind: 'navigate', target: `studio:${studio}` }),
      })),
      {
        id: 'quick-settings',
        section: 'Settings',
        label: 'Quick panel settings',
        icon: <IconSettings size={15} />,
        run: () => openInMain({ kind: 'navigate', target: 'settings:quick-panel' }),
      },
      ...SETTINGS_NAV.filter((s) => s.id !== 'quick-panel').map((s) => ({
        id: `settings-${s.id}`,
        section: 'Settings',
        label: `${s.label} settings`,
        icon: <IconSettings size={15} />,
        run: () => openInMain({ kind: 'navigate', target: `settings:${s.id}` }),
      })),
      {
        id: 'extensions',
        section: 'Bobble',
        label: 'Manage extensions',
        icon: <IconPuzzle size={15} />,
        run: () => openInMain({ kind: 'navigate', target: 'view:connectors' }),
      },
      ...commands.map((c) => ({
        id: `cmd-${c.name}`,
        section: 'Skills',
        label: `/${c.name}`,
        ...(c.description !== undefined ? { sub: c.description } : {}),
        icon: <IconCommand size={15} />,
        run: () => insert(`/${c.name} `),
      })),
      ...switchableConnectors(connectors)
        .filter((c) => c.on)
        .map((c) => ({
          id: `ext-${c.id}`,
          section: 'Extensions',
          label: `Ask with ${c.name}`,
          icon: <IconPuzzle size={15} />,
          run: () => insert(`Use ${c.name} to `),
        })),
      ...sessions.slice(0, 60).map((s) => ({
        id: `chat-${s.file}`,
        section: 'Chats',
        label: displayTitle(s, org),
        hint: 'Open in Bobble',
        icon: <IconChat size={15} />,
        run: () => openInMain({ kind: 'open-session', file: s.file }),
      })),
    ];
    return out;
  })();

  // Chats only when searching: twelve of them by default would bury the actions.
  const pool = query.trim() === '' ? rows.filter((r) => r.section !== 'Chats') : rows;
  const visible = rankPaletteRows(pool, query, query.trim() === '' ? 24 : 30);

  const runAt = (i: number) => {
    const row = visible[i];
    if (row === undefined) return;
    row.run();
  };

  let lastSection = '';
  return (
    <div data-testid="quick-palette">
      <div className="qp-pal-head">
        <input
          ref={inputRef}
          className="pd-palette-input qp-pal-input"
          value={query}
          placeholder="Search"
          aria-label="Search commands"
          data-testid="quick-palette-input"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(visible.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              runAt(active);
            }
          }}
        />
      </div>
      <div className="qp-list" role="listbox" aria-label="Commands">
        {visible.length === 0 ? <p className="qp-empty">Nothing matches that.</p> : null}
        {visible.map((r, i) => {
          const head = r.section !== lastSection ? r.section : null;
          lastSection = r.section;
          return (
            <div key={r.id} className="contents">
              {head !== null ? <div className="qp-list-section">{head}</div> : null}
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                className="qp-list-row"
                data-active={i === active ? 'true' : 'false'}
                data-testid={`quick-palette-row-${r.id}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => runAt(i)}
              >
                <span className="qp-list-icon">{r.icon}</span>
                <span className="qp-list-label">{r.label}</span>
                {r.sub !== undefined ? <span className="qp-list-sub">{r.sub}</span> : null}
                {r.hint !== undefined ? <span className="qp-list-hint">{r.hint}</span> : null}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
