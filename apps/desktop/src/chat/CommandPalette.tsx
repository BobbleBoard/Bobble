/**
 * SEARCH — ⌘K, and the sidebar's Search: one place to find a chat, a project,
 * a routine, a command or an action.
 *
 * The user, 2026-10-25, beside Anthropic's search: "we should have a unified
 * search interface … rather than the current inline chat search". There were
 * two: this palette (chats, commands and actions in one list) and a filter
 * field at the top of the sidebar that also searched what was SAID in each chat.
 * They are one now, shaped like the reference: a field, the types as tabs, the
 * recent things and the actions when nothing is typed, and a footer naming the
 * keys that work.
 *
 * ONE LIST PER TYPE, RANKED TOGETHER IN "ALL". A person typing "sett" does not
 * first decide which type "Settings" is; the tabs narrow, they do not gate.
 *
 * The chat's BODY is searched too, by main over the session files (the same
 * pass the sidebar's field used), debounced: a chat you remember by something
 * said in it is found, with the line that matched.
 *
 * NOT `Autocomplete`. That component is welded to the composer — `absolute
 * bottom-full`, a closed four-member kind union, a "tab to accept" footer — and
 * bending it into a centred modal would leave both worse.
 */

import {
  IconChat,
  IconClock,
  IconClose,
  IconFolder,
  IconSearch,
  IconTerminal,
  Kbd,
} from '@bobble/ui';
import { type JSX, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { SessionSummary } from '../../electron/ipc-contract';
import { useTasksStore } from '../scheduled/tasks-store';
import { displayTitle, groupChats, useChatOrg } from '../state/chat-org';
import { getCommands, listSessions, newSession, switchSession } from '../state/pi-connect';
import { ensureSessionList, useSessionListStore } from '../state/visible-projects';

export interface PaletteAction {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  /** Its own glyph, as the sidebar draws the same destination. */
  readonly icon?: ReactNode;
  readonly run: () => void | Promise<void>;
}

type Section = 'Recents' | 'Actions' | 'Chats' | 'Projects' | 'Scheduled' | 'Commands';

interface Row {
  readonly id: string;
  readonly label: string;
  readonly subtitle?: string;
  /** The line of the chat that matched, when its body matched. */
  readonly excerpt?: string;
  readonly section: Section;
  readonly hint?: string;
  readonly icon?: ReactNode;
  readonly run: () => void | Promise<void>;
}

/** The types, as the tabs show them. */
export type SearchKind = 'all' | 'chats' | 'projects' | 'scheduled' | 'commands';
const KINDS: ReadonlyArray<{ readonly id: SearchKind; readonly label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'chats', label: 'Chats' },
  { id: 'projects', label: 'Projects' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'commands', label: 'Commands' },
];
const SECTIONS_OF: Record<SearchKind, readonly Section[]> = {
  all: ['Chats', 'Projects', 'Scheduled', 'Commands', 'Actions'],
  chats: ['Chats'],
  projects: ['Projects'],
  scheduled: ['Scheduled'],
  commands: ['Commands', 'Actions'],
};

/** How long typing must settle before main searches the chats' bodies. */
const BODY_SEARCH_DEBOUNCE_MS = 220;

/**
 * Subsequence match with a bias toward word starts.
 *
 * Deliberately not fuzzy-with-a-library: the corpus is a few hundred short
 * labels, and a person typing `nc` wants "New chat" — the initials — far more
 * than they want anything a scoring model would surface.
 */
export function paletteScore(label: string, query: string): number {
  if (query === '') return 1;
  const l = label.toLowerCase();
  const q = query.toLowerCase();
  if (l === q) return 1000;
  if (l.startsWith(q)) return 500;

  // Initials: "nc" → "New chat".
  const initials = l
    .split(/[^a-z0-9]+/)
    .filter((w) => w !== '')
    .map((w) => w[0] ?? '')
    .join('');
  if (initials.startsWith(q)) return 400;
  if (l.includes(q)) return 300 - l.indexOf(q);

  // Subsequence, scored by how tightly the letters sit together.
  let i = 0;
  let last = -1;
  let gaps = 0;
  for (const ch of q) {
    const at = l.indexOf(ch, i);
    if (at === -1) return 0;
    if (last !== -1) gaps += at - last - 1;
    last = at;
    i = at + 1;
  }
  return Math.max(1, 100 - gaps);
}

/**
 * Rank across every section, then present the winners in coherent blocks.
 *
 * The ranking has to be global — a person typing "set up" wants that CHAT, and
 * making them pick a category first is the thing a palette exists to remove.
 * But rendering the globally-ranked order directly interleaves the headers
 * (CHATS, ACTIONS, CHATS, ACTIONS…), which reads as a bug and is unscannable.
 *
 * So: rank, take the top N, then group — with each section ordered by its own
 * best row, so the section holding the strongest match still comes first.
 *
 * A chat whose BODY matched (it carries an excerpt) ranks as a containing
 * match even when its title shares no letter with the query.
 */
export function rankRows(rows: readonly Row[], query: string, limit = 12): Row[] {
  const ranked = rows
    .map((r) => ({
      r,
      score: Math.max(
        paletteScore(`${r.label} ${r.subtitle ?? ''}`, query),
        r.excerpt !== undefined ? 250 : 0,
      ),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.r.label.length - b.r.label.length)
    .slice(0, limit);

  const order: string[] = [];
  const bySection = new Map<string, Row[]>();
  for (const { r } of ranked) {
    const bucket = bySection.get(r.section);
    if (bucket === undefined) {
      order.push(r.section);
      bySection.set(r.section, [r]);
    } else {
      bucket.push(r);
    }
  }
  return order.flatMap((section) => bySection.get(section) ?? []);
}

/** The tab one step left or right, wrapping. */
export function nextKind(kind: SearchKind, step: 1 | -1): SearchKind {
  const i = KINDS.findIndex((k) => k.id === kind);
  const n = KINDS.length;
  return KINDS[(i + step + n) % n]?.id ?? 'all';
}

function iconFor(section: Section): ReactNode {
  switch (section) {
    case 'Recents':
    case 'Chats':
      return <IconChat size={15} />;
    case 'Projects':
      return <IconFolder size={15} />;
    case 'Scheduled':
      return <IconClock size={15} />;
    case 'Commands':
      return <IconTerminal size={15} />;
    default:
      return <IconSearch size={15} />;
  }
}

export function CommandPalette({
  open,
  onOpenChange,
  actions,
  onEnterChat,
  onOpenScheduled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Host-supplied actions — the things only the shell can do. */
  actions: readonly PaletteAction[];
  onEnterChat?: () => void;
  /** The Scheduled page, for a routine picked here (it opens that routine). */
  onOpenScheduled?: () => void;
}): JSX.Element | null {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SearchKind>('all');
  const [selected, setSelected] = useState(0);
  const [commands, setCommands] = useState<Array<{ name: string; description?: string }>>([]);
  /** Chats whose BODY matched the settled query, from main. */
  const [bodyHits, setBodyHits] = useState<readonly SessionSummary[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sessions = useSessionListStore((s) => s.sessions);
  const tasks = useTasksStore((s) => s.tasks);
  // Renames live here, not in the session file — the palette must show what the
  // sidebar shows or the same chat has two names.
  const org = useChatOrg();

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setKind('all');
    setSelected(0);
    setBodyHits([]);
    void ensureSessionList();
    // The routines for the Scheduled type; with no bridge (a test) there are none.
    void useTasksStore
      .getState()
      .load()
      .catch(() => undefined);
    void getCommands()
      .then((res) => setCommands(res.success ? res.commands : []))
      .catch(() => setCommands([]));
    // Focus after paint so the caret lands in the field, not on the backdrop.
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  // The bodies, once typing settles (a pass over every session file in main).
  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setBodyHits([]);
      return;
    }
    let live = true;
    const id = setTimeout(() => {
      void listSessions(undefined, q)
        .then((list) => {
          if (live) setBodyHits(list.filter((s) => s.match !== undefined));
        })
        .catch(() => undefined);
    }, BODY_SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [open, query]);

  /*
   * ESCAPE BELONGS TO THE PALETTE, NOT TO ITS INPUT.
   *
   * It used to live on the input's `onKeyDown`, which works only while the
   * caret is in the field — and the caret is not always there. Opening the
   * palette over Settings hands focus to the field one tick after paint, and a
   * dialog underneath can take it straight back; clicking a row, or anywhere in
   * the palette that is not the field, does the same. Escape then reaches
   * nothing at all and the palette simply will not close.
   *
   * On `document` in the CAPTURE phase, so it runs before anything underneath,
   * and only while this palette is the LAST `[data-escape-layer]` in the
   * document — whatever opens above it owns Escape instead.
   */
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const layers = document.querySelectorAll('[data-escape-layer]');
      if (layers[layers.length - 1] !== rootRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, onOpenChange]);

  const rows = useMemo((): Row[] => {
    const openChat = (file: string) => async () => {
      onEnterChat?.();
      await switchSession(file);
    };
    const out: Row[] = actions.map((a) => ({
      id: `action:${a.id}`,
      label: a.label,
      section: 'Actions' as const,
      ...(a.hint !== undefined ? { hint: a.hint } : {}),
      ...(a.icon !== undefined ? { icon: a.icon } : {}),
      run: a.run,
    }));
    const hitByFile = new Map(bodyHits.map((s) => [s.file, s]));
    const chatRow = (s: SessionSummary, hit: SessionSummary | undefined): Row => ({
      id: `chat:${s.file}`,
      label: displayTitle(s, org),
      subtitle: s.cwdLabel,
      ...(hit?.match !== undefined ? { excerpt: hit.match.excerpt } : {}),
      section: 'Chats',
      run: openChat(s.file),
    });
    for (const s of sessions.slice(0, 300)) {
      out.push(chatRow(s, hitByFile.get(s.file)));
      hitByFile.delete(s.file);
    }
    // A body hit the listed window does not hold (an older chat).
    for (const s of hitByFile.values()) out.push(chatRow(s, s));
    for (const group of groupChats([...sessions], org).projects) {
      const latest = group.chats[0];
      out.push({
        id: `project:${group.project.id}`,
        label: group.project.name,
        subtitle: `${group.chats.length} chat${group.chats.length === 1 ? '' : 's'}`,
        section: 'Projects',
        // Into the project: its most recent chat.
        run: latest === undefined ? () => undefined : openChat(latest.file),
      });
    }
    for (const t of tasks) {
      out.push({
        id: `task:${t.id}`,
        label: t.name,
        subtitle: t.enabled ? t.frequency : 'off',
        section: 'Scheduled',
        run: () => {
          useTasksStore.getState().requestOpen(t.id);
          onOpenScheduled?.();
        },
      });
    }
    for (const c of commands) {
      out.push({
        id: `cmd:${c.name}`,
        label: `/${c.name}`,
        ...(c.description !== undefined ? { subtitle: c.description } : {}),
        section: 'Commands',
        run: () => {
          if (c.name === 'new') void newSession();
        },
      });
    }
    return out;
  }, [actions, sessions, commands, onEnterChat, org, bodyHits, tasks, onOpenScheduled]);

  const visible = useMemo((): Row[] => {
    const allowed = new Set(SECTIONS_OF[kind]);
    const inKind = rows.filter((r) => allowed.has(r.section));
    if (query.trim() !== '') return rankRows(inKind, query.trim(), 30);
    /* Nothing typed: what you were last in, then what you can do. In "All" the
       recent chats are the Recents; a single type lists its own. */
    if (kind === 'all') {
      const recents = inKind
        .filter((r) => r.section === 'Chats')
        .slice(0, 8)
        .map((r) => ({ ...r, section: 'Recents' as const }));
      return [...recents, ...inKind.filter((r) => r.section === 'Actions')];
    }
    if (kind === 'chats') {
      return inKind.slice(0, 30).map((r) => ({ ...r, section: 'Recents' as const }));
    }
    return inKind.slice(0, 40);
  }, [rows, kind, query]);

  // The selected row stays in view as the arrows move it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selection is the trigger.
  useEffect(() => {
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, kind]);

  if (!open) return null;

  const pick = (row: Row | undefined): void => {
    if (row === undefined) return;
    onOpenChange(false);
    void row.run();
  };
  const changeKind = (k: SearchKind): void => {
    setKind(k);
    setSelected(0);
    inputRef.current?.focus();
  };

  let lastSection: string | undefined;
  return (
    // `data-escape-layer` is what tells the layers underneath — Settings, the
    // studios — that something is above them and owns Escape.
    // biome-ignore lint/a11y/noStaticElementInteractions: click-outside dismissal; Escape is the keyboard equivalent.
    <div
      ref={rootRef}
      className="pd-palette-backdrop"
      data-escape-layer
      data-testid="command-palette"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      <div className="pd-palette pd-search" role="dialog" aria-modal="true" aria-label="Search">
        <div className="pd-search-head">
          <input
            ref={inputRef}
            className="pd-palette-input pd-search-input"
            data-testid="command-palette-input"
            placeholder="Search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            onKeyDown={(e) => {
              const el = e.currentTarget;
              const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
              const atEnd = el.selectionStart === el.value.length;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelected((i) => Math.min(i + 1, Math.max(0, visible.length - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelected((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                pick(visible[selected]);
              } else if (e.key === 'ArrowRight' && atEnd) {
                // With the caret at the end of what is typed, the arrows change type.
                e.preventDefault();
                changeKind(nextKind(kind, 1));
              } else if (e.key === 'ArrowLeft' && atStart) {
                e.preventDefault();
                changeKind(nextKind(kind, -1));
              }
            }}
          />
          <button
            type="button"
            className="pd-search-close pd-focusable"
            aria-label="Close"
            data-testid="search-close"
            onClick={() => onOpenChange(false)}
          >
            <IconClose size={16} />
          </button>
        </div>
        <div className="pd-search-tabs" role="tablist" aria-label="Type">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              role="tab"
              aria-selected={kind === k.id}
              data-testid={`search-tab-${k.id}`}
              className="pd-search-tab pd-focusable"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => changeKind(k.id)}
            >
              {k.label}
            </button>
          ))}
        </div>
        <div className="pd-palette-list pd-search-list" role="listbox" ref={listRef}>
          {visible.length === 0 ? (
            <div className="pd-palette-empty">
              {query.trim() === '' ? 'Nothing here yet.' : 'Nothing matches that.'}
            </div>
          ) : (
            visible.map((row, i) => {
              const header = row.section !== lastSection;
              lastSection = row.section;
              return (
                <div key={row.id}>
                  {header ? <div className="pd-palette-section">{row.section}</div> : null}
                  {/* Focus deliberately STAYS in the input — that is what makes
                      typing and the arrow keys work at the same time — so the
                      rows are a listbox the input drives, not tab stops. */}
                  {/* biome-ignore lint/a11y/useFocusableInteractive: the input owns focus and drives selection. */}
                  <div
                    role="option"
                    aria-selected={i === selected}
                    data-selected={i === selected ? 'true' : undefined}
                    data-testid="search-row"
                    data-section={row.section}
                    className="pd-palette-row"
                    onMouseEnter={() => setSelected(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(row);
                    }}
                  >
                    <span className="pd-palette-row-icon">{row.icon ?? iconFor(row.section)}</span>
                    <span className="pd-search-row-text">
                      <span className="pd-search-row-line">
                        <span className="pd-palette-row-label">{row.label}</span>
                        {row.subtitle !== undefined ? (
                          <span className="pd-palette-row-sub">{row.subtitle}</span>
                        ) : null}
                      </span>
                      {row.excerpt !== undefined ? (
                        <span className="pd-search-excerpt">{row.excerpt}</span>
                      ) : null}
                    </span>
                    {row.hint !== undefined ? (
                      <span className="pd-palette-row-hint">{row.hint}</span>
                    ) : i === selected ? (
                      <span className="pd-palette-row-hint" aria-hidden>
                        ↵
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
        <div className="pd-search-foot" aria-hidden>
          <span className="pd-search-key">
            Close <Kbd keys="Esc" appearance="chip" />
          </span>
          <span className="pd-search-key">
            Change type <Kbd keys="←" appearance="chip" /> <Kbd keys="→" appearance="chip" />
          </span>
          <span className="pd-search-key">
            Move <Kbd keys="↑" appearance="chip" /> <Kbd keys="↓" appearance="chip" />
          </span>
          <span className="pd-search-key pd-search-key--end">
            Open <Kbd keys="↵" appearance="chip" />
          </span>
        </div>
      </div>
    </div>
  );
}
