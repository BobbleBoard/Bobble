/**
 * STORAGE — what is on this Mac, how much room it takes, and what is safe to
 * clear.
 *
 * The user (2026-09-12) asked for a page that lets you "visually navigate and see
 * how much is being taken up, and view and delete models, sorted the same way,
 * always with a 'Reveal' button easy to see and use if desired". On 2026-10-19
 * they added that it "needs to be much more in line with the rest of the app …
 * more user friendly unless they want it to be technical."
 *
 * So the page has macOS Storage's shape in Bobble's clothes:
 *
 *   1. THE DISK IN ONE BAR. "61 GB available of 994 GB", one stacked bar in the
 *      design language's hues (teal for chat, sun for pictures, pink for things
 *      that move), and a legend with sizes. The whole bar is the whole disk, so
 *      Bobble's share reads against everything else.
 *   2. FREE UP SPACE. What is safe to clear (interrupted downloads, empty
 *      folders), then the biggest model not in use. Each is a sentence and one
 *      button.
 *   3. EVERYTHING, BY WHAT IT MAKES. Chat, Images, Video, Audio, 3D, then the
 *      helpers and leftovers. Every model shows the name people know it by and
 *      a plain line ("Chat model · added 12 days ago"). Sizes are in the body
 *      face. They used to be traffic-light red, which read as an error.
 *   4. THE PANE. The thing you clicked: what it is, its size, Show in Finder,
 *      Remove…, in the same pinned panel as Discover's model card.
 *
 * Power mode keeps the technical page: the raw folder tree (shelves and slugs),
 * the path and Change location, Copy path, Export, Select for bulk, and the
 * engines and tools item by item.
 *
 * Removing is unchanged underneath. Items go to the Trash through
 * `storage:trash`, and main refuses anything in use, outside our folders, or the
 * whole library (RemoveDialog.tsx).
 */

import { sayIfRaw } from '@bobble/shared';
import {
  Checkbox,
  Glyph,
  IconCheck,
  IconChevronRight,
  IconCopy,
  IconFile,
  IconFolderOpen,
  IconGears,
  IconMore,
  IconRefresh,
  IconShare,
  IconTrash,
} from '@bobble/ui';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StorageNode, StorageOverview } from '../../electron/storage/storage-contract';
import { OrgAvatar } from '../settings/brand-icons';
import { formatBytes } from '../settings/model-manager-logic';
import { useSettingsStore } from '../state/settings-store';
import {
  RemoveDialog,
  type RemoveTarget,
  removedSentence,
  sizeLabel,
  trashTargets,
} from './RemoveDialog';
import { type ModelTask, TASK_LABEL } from './recommended-catalog';
import {
  diskSegments,
  friendlyName,
  type ItemKind,
  itemLine,
  itemMatches,
  recommendedFor,
  type StorageCategory,
  type StorageCategoryId,
  type StorageItem,
  storageCategories,
  storageSuggestions,
} from './storage-words';
import { useOutsideClose } from './use-outside-close';

export { recommendedFor } from './storage-words';

const cx = (...c: (string | false | undefined | null)[]) => c.filter(Boolean).join(' ');

export function bytesLabel(n: number): string {
  if (n <= 0) return '0 MB';
  if (n < 1e6) return `${Math.max(1, Math.round(n / 1e3))} KB`;
  return formatBytes(n);
}

/**
 * The technical tree's size colour — the user's 2026-09-13 spec ("<1gb green
 * <10gb yellow otherwise red"), kept for power mode's folder view. The plain
 * view states sizes in the body face: there, red read as an error.
 */
export function sizeTone(bytes: number): 'green' | 'yellow' | 'red' {
  if (bytes < 1e9) return 'green';
  if (bytes < 10e9) return 'yellow';
  return 'red';
}

type SortKey = 'size' | 'recent' | 'name';

/** Newest first / biggest first / A→Z, within one level of the tree. */
export function sortNodes(nodes: readonly StorageNode[], by: SortKey): StorageNode[] {
  const out = [...nodes];
  if (by === 'size') out.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  else if (by === 'recent') {
    out.sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0) || a.name.localeCompare(b.name));
  } else out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** A node, or any descendant, whose name matches the query. */
export function matchesQuery(node: StorageNode, q: string): boolean {
  if (q === '') return true;
  const needle = q.toLowerCase();
  if (node.name.toLowerCase().includes(needle)) return true;
  if ((node.meta?.label ?? '').toLowerCase().includes(needle)) return true;
  return (node.children ?? []).some((c) => matchesQuery(c, needle));
}

/**
 * A child at its parent's own path is the parent, so its children move up.
 * Main lists the chat models' folder as Models › LLM › "GGUF", where "GGUF" is
 * the LLM folder itself. Shown as is, the tree had two rows for one folder, and
 * the pane's Folder line said "Models › GGUF › …" over a path of Models/LLM/….
 */
export function foldSamePath(nodes: readonly StorageNode[]): StorageNode[] {
  return nodes.map((n) => {
    if (n.children === undefined) return n;
    const children: StorageNode[] = [];
    for (const c of foldSamePath(n.children)) {
      if (c.path === n.path) children.push(...(c.children ?? []));
      else children.push(c);
    }
    return { ...n, children };
  });
}

/** Every path under `node`, itself included — what selecting a folder selects. */
function pathsUnder(node: StorageNode): string[] {
  return [node.path, ...(node.children ?? []).flatMap(pathsUnder)];
}

/** The 3D engine's roles, said as jobs. */
const ROLE_LABEL: Record<string, string> = {
  geometry: 'image → 3D',
  image: 'text → image',
  texture: 'texturing',
  segment: 'part segmentation',
  retopo: 'retopology',
  rig: 'rigging',
  motion: 'text → motion',
  audio: 'audio',
};

/** "image → 3D" for a task the catalog names; the raw word otherwise. */
export function taskLabel(task: string): string {
  if (task in TASK_LABEL) return TASK_LABEL[task as ModelTask];
  return ROLE_LABEL[task] ?? task.replace(/-/g, ' ');
}

/** One chip per thing a model does, judged by the words on the chip. */
export function uniqueTasks(tasks: readonly string[]): string[] {
  return [...new Map(tasks.map((t) => [taskLabel(t), t])).values()];
}

/**
 * Where something is, as a person would say it: `Models › 3D › Generation ›
 * microsoft/TRELLIS.2-4B`, never the absolute path. Power mode's pane shows it.
 */
export function breadcrumb(
  p: string,
  roots: { library: string; support: string },
  names: Map<string, string>,
): string[] {
  const under = (root: string, label: string): string[] | null => {
    if (p !== root && !p.startsWith(`${root}/`)) return null;
    const rel = p === root ? '' : p.slice(root.length + 1);
    const out = [label];
    let at = root;
    for (const seg of rel === '' ? [] : rel.split('/')) {
      at = `${at}/${seg}`;
      out.push(names.get(at) ?? seg);
    }
    return out;
  };
  return under(roots.library, 'Models') ?? under(roots.support, 'Engines & tools') ?? [p];
}

/** `~/Bobble/Models`, not the whole home path. */
function tildify(p: string): string {
  const m = p.match(/^\/Users\/[^/]+(\/.*)?$/);
  return m === null ? p : `~${m[1] ?? ''}`;
}

/** The category's mark: the sidebar's modality glyphs, so a shelf reads as the room it feeds. */
export function categoryIcon(id: StorageCategoryId, size = 16): ReactNode {
  switch (id) {
    case 'text':
      return <Glyph name="chat" size={size} />;
    case 'image':
      return <Glyph name="image" size={size} />;
    case 'video':
      return <Glyph name="video" size={size} />;
    case 'audio':
      return <Glyph name="audio" size={size} />;
    case '3d':
      return <Glyph name="studio3d" size={size} />;
    case 'data':
      return <Glyph name="memory" size={size} />;
    case 'engines':
    case 'helpers':
      return <IconGears size={size} />;
    default:
      return <IconFile size={size} />;
  }
}

function ItemFace({ item, size = 32 }: { item: StorageItem; size?: number }) {
  const org = item.node.meta?.org ?? recommendedFor(item.node.meta?.repo)?.family.org;
  if (org !== undefined && org !== '' && item.kind === 'model')
    return <OrgAvatar org={org} size={size} />;
  return (
    <span className="pd-kind-icon" style={{ width: size, height: size }}>
      {categoryIcon(item.category, Math.round(size * 0.5))}
    </span>
  );
}

/** Only models and leftovers are removable in user mode; data and engines are power mode's. */
function removable(kind: ItemKind, power: boolean): boolean {
  return kind === 'model' || kind === 'unfinished' || kind === 'empty' || power;
}

function targetOf(item: StorageItem): RemoveTarget {
  return {
    name: item.name,
    path: item.node.path,
    bytes: item.node.bytes,
    kind: item.kind,
    ...(item.node.hubLinked === true ? { hubLinked: true } : {}),
  };
}

export interface StorageViewProps {
  /** Technical detail (raw tree, paths, Export, Select, Change location). */
  readonly power?: boolean;
  /** The page's search box, shared by every tab. */
  readonly query?: string;
  /** Select this path once the scan is in (On this Mac's "Show in Storage"). */
  readonly focusPath?: string | null;
  readonly onFocusHandled?: () => void;
}

export function StorageView({
  power = false,
  query = '',
  focusPath = null,
  onFocusHandled,
}: StorageViewProps) {
  const [overview, setOverview] = useState<StorageOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [sort, setSort] = useState<SortKey>('size');
  const [selecting, setSelecting] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [pending, setPending] = useState<RemoveTarget[] | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const hideConfirm = useSettingsStore((s) => s.settings.hideDeleteModelConfirm);
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (fresh = false) => {
    setBusy(true);
    setError(null);
    try {
      setOverview(await window.piDesktop.invoke('storage:overview', { fresh }));
    } catch (err) {
      setError(sayIfRaw(err instanceof Error ? err.message : String(err), 'read'));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () =>
      window.piDesktop.onEvent('storage:move', (p) => {
        if (p.phase === 'copying') {
          setProgress(`Moving your models… ${bytesLabel(p.copied)} of ${bytesLabel(p.total)}`);
        } else if (p.phase === 'removing') setProgress('Tidying up the old copy…');
        else {
          setProgress(null);
          if (p.phase === 'failed') setNote(sayIfRaw(p.error ?? 'the move failed', 'move'));
          if (p.phase === 'done') void load(true);
        }
      }),
    [load],
  );
  useEffect(
    () =>
      window.piDesktop.onEvent('storage:export', (p) => {
        if (p.phase === 'copying') {
          setProgress(`Exporting… ${bytesLabel(p.copied)} of ${bytesLabel(p.total)}`);
        } else {
          setProgress(null);
          if (p.phase === 'failed') setNote(sayIfRaw(p.error ?? 'the export failed', 'move'));
        }
      }),
    [],
  );

  const categories = useMemo(
    () => (overview === null ? [] : storageCategories(overview)),
    [overview],
  );
  const segments = useMemo(
    () => (overview === null ? [] : diskSegments(overview, categories)),
    [overview, categories],
  );
  const suggestions = useMemo(() => storageSuggestions(categories, sizeLabel), [categories]);
  const items = useMemo(() => categories.flatMap((c) => c.items), [categories]);

  // The power tree's nodes by path, for its selection and breadcrumbs.
  const roots = useMemo<StorageNode[]>(() => {
    if (overview === null) return [];
    const tools: StorageNode = {
      name: 'Engines & tools',
      path: overview.supportRoot,
      bytes: overview.support.reduce((s, n) => s + n.bytes, 0),
      kind: 'dir',
      children: overview.support,
      mtime: overview.support.reduce((m, n) => Math.max(m, n.mtime ?? 0), 0),
    };
    return foldSamePath([...(overview.library.children ?? []), ...overview.features, tools]);
  }, [overview]);
  const byPath = useMemo(() => {
    const map = new Map<string, StorageNode>();
    const walk = (n: StorageNode) => {
      map.set(n.path, n);
      for (const c of n.children ?? []) walk(c);
    };
    for (const r of roots) walk(r);
    return map;
  }, [roots]);

  // "Show in Storage" from On this Mac: open its category, select it, bring it into view.
  useEffect(() => {
    if (focusPath === null || overview === null) return;
    const item = items.find((i) => i.node.path === focusPath);
    if (item !== undefined) {
      setOpen((o) => ({ ...o, [item.category]: true }));
      setSelectedPath(focusPath);
      requestAnimationFrame(() =>
        listRef.current
          ?.querySelector(`[data-path="${CSS.escape(focusPath)}"]`)
          ?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
      );
    }
    onFocusHandled?.();
  }, [focusPath, overview, items, onFocusHandled]);

  const q = query.trim();

  // ── actions ───────────────────────────────────────────────────────────────
  const reveal = async (path: string): Promise<void> => {
    const r = await window.piDesktop
      .invoke('storage:reveal', { path })
      .catch((e: unknown) => ({ ok: false, error: String(e) }));
    if (!r.ok) setNote(sayIfRaw(r.error ?? 'could not show it in Finder', 'open'));
  };

  const requestRemove = (targets: RemoveTarget[]): void => {
    if (targets.length === 0) return;
    if (hideConfirm) {
      void runRemove(targets);
      return;
    }
    setPending(targets);
  };

  const runRemove = async (targets: readonly RemoveTarget[]): Promise<void> => {
    setPending(null);
    const r = await trashTargets(targets);
    const said = removedSentence(targets, r);
    setNote(
      [said, r.firstError === undefined ? '' : sayIfRaw(r.firstError, 'move')]
        .filter((x) => x !== '')
        .join(' ') || 'Nothing was removed.',
    );
    setTicked(new Set());
    if (selectedPath !== null && targets.some((t) => t.path === selectedPath))
      setSelectedPath(null);
    await load(true);
  };

  const exportPaths = async (paths: readonly string[]): Promise<void> => {
    if (paths.length === 0) return;
    setNote(null);
    const r = await window.piDesktop
      .invoke('storage:export', { paths })
      .catch((e: unknown) => ({ ok: false, error: String(e), cancelled: false, dest: undefined }));
    if (r.cancelled === true) return;
    if (!r.ok) setNote(sayIfRaw(r.error ?? 'the export failed', 'move'));
    else setNote(`Exported ${paths.length === 1 ? 'it' : `${paths.length} items`} to ${r.dest}.`);
  };

  const changeRoot = async (): Promise<void> => {
    const picked = await window.piDesktop.invoke('storage:pick-root', undefined);
    if (picked.path === null) return;
    setNote(null);
    const r = await window.piDesktop.invoke('storage:set-root', { path: picked.path });
    if (!r.ok) setNote(sayIfRaw(r.error ?? 'could not move the library', 'move'));
    else {
      setNote(`Your models now live in ${tildify(r.root ?? picked.path)}.`);
      await load(true);
    }
  };
  const resetRoot = async (): Promise<void> => {
    const r = await window.piDesktop.invoke('storage:set-root', { path: null });
    if (!r.ok) setNote(sayIfRaw(r.error ?? 'could not move the library', 'move'));
    else await load(true);
  };

  if (overview === null) {
    return (
      <div className="pd-st" data-testid="storage-view">
        <div className="pd-st-summary" data-testid="storage-summary">
          <p className="m-0 text-body text-text-secondary">
            {error ?? 'Measuring what is on this Mac…'}
          </p>
        </div>
      </div>
    );
  }

  const disk = overview.disk;
  const isDefault = overview.libraryRoot === overview.defaultLibraryRoot;
  const selectedItem = items.find((i) => i.node.path === selectedPath) ?? null;
  const selectedNode = selectedPath === null ? null : (byPath.get(selectedPath) ?? null);
  const tickedNodes = [...ticked]
    .map((p) => byPath.get(p))
    .filter((n): n is StorageNode => n !== undefined);

  // "Show" on a suggestion: open what holds it (its category; in power mode
  // every folder above it), pick it, and bring its row into view.
  const showItem = (item: StorageItem): void => {
    const p = item.node.path;
    setOpen((o) => {
      const next = { ...o, [item.category]: true };
      for (const at of byPath.keys()) if (p.startsWith(`${at}/`)) next[at] = true;
      return next;
    });
    setSelectedPath(p);
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector(`[data-path="${CSS.escape(p)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    );
  };

  const menu = (key: string, entries: MenuEntry[]) => (
    <RowMenu
      open={menuFor === key}
      onOpen={() => setMenuFor(menuFor === key ? null : key)}
      onClose={() => setMenuFor(null)}
      items={entries}
    />
  );

  // ── user mode: categories of friendly items ───────────────────────────────
  const itemRow = (item: StorageItem) => {
    const selected = selectedPath === item.node.path;
    const canRemove = removable(item.kind, power);
    return (
      <div
        key={item.node.path}
        className="pd-st-row"
        data-selected={selected}
        data-testid={`storage-row-${item.node.kind}`}
        data-path={item.node.path}
      >
        <button
          type="button"
          className="pd-mac-open pd-focusable"
          onClick={() => setSelectedPath(selected ? null : item.node.path)}
          aria-pressed={selected}
          data-testid="storage-name"
        >
          <ItemFace item={item} />
          <span className="min-w-0 flex-1">
            <span className="pd-mac-name">{item.name}</span>
            <span className="pd-mac-line">{itemLine(item, Date.now())}</span>
          </span>
        </button>
        {item.node.inUse === true ? <span className="pd-inuse">In use</span> : null}
        <span className="pd-mac-size" data-testid="storage-size">
          {bytesLabel(item.node.bytes)}
        </span>
        {menu(item.node.path, [
          {
            id: 'reveal',
            label: 'Show in Finder',
            icon: <IconFolderOpen size={14} />,
            onSelect: () => void reveal(item.node.path),
          },
          ...(canRemove
            ? [
                {
                  id: 'delete',
                  label: item.kind === 'model' ? 'Remove…' : 'Clear…',
                  icon: <IconTrash size={14} />,
                  danger: true,
                  disabled: item.node.inUse === true,
                  ...(item.node.inUse === true ? { hint: 'In use' } : {}),
                  onSelect: () => requestRemove([targetOf(item)]),
                },
              ]
            : []),
        ])}
      </div>
    );
  };

  const categoryBlock = (cat: StorageCategory) => {
    const shown = cat.items.filter((i) => itemMatches(i, q));
    if (q !== '' && shown.length === 0) return null;
    // Engines are Bobble's to manage: one quiet line in user mode, nothing to open.
    const sealed = cat.id === 'engines' && !power;
    const isOpen = !sealed && (q !== '' || open[cat.id] === true);
    return (
      <div key={cat.id} className="pd-st-cat" data-testid={`storage-cat-${cat.id}`}>
        <button
          type="button"
          className="pd-st-cat-head pd-focusable"
          aria-expanded={sealed ? undefined : isOpen}
          aria-label={sealed ? undefined : `${isOpen ? 'Collapse' : 'Expand'} ${cat.label}`}
          onClick={() => {
            if (!sealed) setOpen((o) => ({ ...o, [cat.id]: !isOpen }));
          }}
          data-testid="storage-row-modality"
          data-path={cat.id}
          style={sealed ? { cursor: 'default' } : undefined}
        >
          {sealed ? <span style={{ width: 14 }} /> : <IconChevronRight size={14} />}
          <span className="pd-kind-icon" style={{ width: 28, height: 28 }}>
            {categoryIcon(cat.id, 15)}
          </span>
          <span className="pd-st-cat-label">
            {cat.label}
            <span className="pd-st-cat-count">
              {sealed ? 'Bobble manages these' : `${cat.items.length}`}
            </span>
          </span>
          <span className="pd-st-cat-size">{bytesLabel(cat.bytes)}</span>
        </button>
        {sealed ? null : (
          <div className="pd-hub-reveal" data-open={isOpen} inert={!isOpen}>
            <div>
              <div className="pd-st-items">{shown.map(itemRow)}</div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ── power mode: the folders as they are on disk ───────────────────────────
  const ancestorTicked = (path: string): boolean =>
    [...ticked].some((s) => s !== path && path.startsWith(`${s}/`));
  const toggleTick = (node: StorageNode) => {
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(node.path)) next.delete(node.path);
      else {
        for (const p of pathsUnder(node)) next.delete(p);
        next.add(node.path);
      }
      return next;
    });
  };
  const treeRow = (node: StorageNode, depth: number): ReactNode => {
    if (!matchesQuery(node, q)) return null;
    const kids = node.children ?? [];
    const hasKids = kids.length > 0;
    const isOpen = q !== '' ? true : open[node.path] === true;
    const deletable = node.kind !== 'dir' && node.kind !== 'root';
    const selected = selectedPath === node.path;
    const inherited = ancestorTicked(node.path);
    return (
      <div key={node.path} data-depth={depth}>
        <div
          className="pd-st-row"
          data-depth={depth}
          data-selected={selected}
          data-testid={`storage-row-${node.kind}`}
          data-path={node.path}
        >
          {selecting ? (
            <Checkbox
              checked={ticked.has(node.path) || inherited}
              disabled={inherited}
              aria-label={`Select ${node.name}`}
              onCheckedChange={() => toggleTick(node)}
              data-testid="storage-select"
            />
          ) : null}
          {hasKids ? (
            <button
              type="button"
              className="pd-st-dots"
              style={{ width: 20, height: 20 }}
              aria-expanded={isOpen}
              aria-label={isOpen ? `Collapse ${node.name}` : `Expand ${node.name}`}
              onClick={() => setOpen((o) => ({ ...o, [node.path]: !isOpen }))}
            >
              <IconChevronRight
                size={13}
                style={{
                  transform: isOpen ? 'rotate(90deg)' : undefined,
                  transition: 'transform var(--pd-duration-base) var(--pd-easing-standard)',
                }}
              />
            </button>
          ) : (
            <span style={{ width: 20, flex: 'none' }} />
          )}
          <button
            type="button"
            className="pd-mac-open pd-focusable"
            onClick={() => setSelectedPath(selected ? null : node.path)}
            aria-pressed={selected}
            data-testid="storage-name"
          >
            <span className="pd-st-name min-w-0 flex-1 truncate">{node.name}</span>
            {node.hubLinked ? <span className="pd-st-chip">linked</span> : null}
            {node.bytes === 0 && (node.kind === 'model' || node.kind === 'dir') ? (
              <span className="pd-st-chip">empty</span>
            ) : null}
          </button>
          {node.inUse ? <span className="pd-inuse">Serving</span> : null}
          <span
            className="pd-mac-size pd-st-tree-size"
            data-testid="storage-size"
            data-tone={sizeTone(node.bytes)}
          >
            {bytesLabel(node.bytes)}
          </span>
          {menu(node.path, [
            {
              id: 'reveal',
              label: 'Show in Finder',
              icon: <IconFolderOpen size={14} />,
              onSelect: () => void reveal(node.path),
            },
            ...(deletable
              ? [
                  {
                    id: 'export',
                    label: 'Export…',
                    icon: <IconShare size={14} />,
                    onSelect: () => void exportPaths([node.path]),
                  },
                ]
              : []),
            {
              id: 'copy',
              label: 'Copy path',
              icon: <IconCopy size={14} />,
              onSelect: () => void navigator.clipboard.writeText(node.path).catch(() => {}),
            },
            ...(deletable
              ? [
                  {
                    id: 'delete',
                    label: 'Move to Trash…',
                    icon: <IconTrash size={14} />,
                    danger: true,
                    disabled: node.inUse === true,
                    ...(node.inUse === true ? { hint: 'Serving' } : {}),
                    onSelect: () =>
                      requestRemove([
                        {
                          name: friendlyName(node),
                          path: node.path,
                          bytes: node.bytes,
                          kind: 'model',
                          ...(node.hubLinked === true ? { hubLinked: true } : {}),
                        },
                      ]),
                  },
                ]
              : []),
          ])}
        </div>
        {hasKids ? (
          <div className="pd-hub-reveal" data-open={isOpen} inert={!isOpen}>
            <div>
              <div style={{ paddingLeft: 18 }}>
                {sortNodes(kids, sort).map((c) => treeRow(c, depth + 1))}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  const anyMatch = q === '' || items.some((i) => itemMatches(i, q));

  return (
    <div className="pd-st" data-testid="storage-view">
      {progress !== null ? (
        <div className="pd-models-notice" data-testid="storage-progress">
          <span>{progress}</span>
        </div>
      ) : null}
      {note !== null ? (
        <div className="pd-models-notice" data-testid="storage-note">
          <span>{note}</span>
          <button type="button" className="pd-disclose" onClick={() => setNote(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {/* ── the disk in one bar ── */}
      <section
        className="pd-st-summary"
        data-testid="storage-summary"
        title={power ? `Measured in ${(overview.scanMs / 1000).toFixed(1)} s` : undefined}
      >
        <div className="pd-st-headline">
          <span className="pd-display-m pd-st-headline-big" data-testid="storage-free">
            {bytesLabel(disk.free)} available
          </span>
          {disk.total > 0 ? (
            <span className="pd-st-headline-sub">of {bytesLabel(disk.total)} on this Mac</span>
          ) : null}
          <span className="pd-st-headline-end">
            <button
              type="button"
              className="pd-model-btn pd-model-btn--quiet"
              onClick={() => void load(true)}
              disabled={busy}
              aria-label="Measure again"
              title="Measure again"
              style={{ width: 28, padding: 0 }}
            >
              <IconRefresh size={14} className={cx(busy && 'pd-st-spin')} />
            </button>
          </span>
        </div>
        {disk.total > 0 ? (
          <div className="pd-st-bar" data-testid="storage-bar" aria-hidden>
            {segments.map((s) =>
              s.bytes <= 0 ? null : (
                <span
                  key={s.id}
                  className="pd-st-seg"
                  data-seg={s.id}
                  title={`${s.label} · ${bytesLabel(s.bytes)}`}
                  style={{ flexGrow: s.bytes, flexBasis: 0 }}
                />
              ),
            )}
          </div>
        ) : null}
        <ul className="pd-st-legend" data-testid="storage-legend">
          {segments
            // "Available" is the headline already; in the legend it was a lone
            // item wrapped onto a line of its own.
            .filter((s) => s.bytes > 0 && s.id !== 'free')
            .map((s) => (
              <li key={s.id} data-seg={s.id}>
                <span className="pd-st-dot" data-seg={s.id} />
                {s.label} <b>{bytesLabel(s.bytes)}</b>
              </li>
            ))}
        </ul>
        {power ? (
          <div className="pd-st-where">
            Models folder
            <code className="pd-st-path" data-testid="storage-root" title={overview.libraryRoot}>
              {tildify(overview.libraryRoot)}
            </code>
            <span className="pd-st-where-gap" />
            <button
              type="button"
              className="pd-model-btn pd-model-btn--quiet"
              onClick={() => void reveal(overview.libraryRoot)}
              data-testid="storage-reveal-root"
            >
              Show in Finder
            </button>
            <button
              type="button"
              className="pd-model-btn pd-model-btn--quiet"
              onClick={() => void changeRoot()}
              disabled={progress !== null}
              data-testid="storage-change-root"
            >
              Change location…
            </button>
            {!isDefault ? (
              <button
                type="button"
                className="pd-model-btn pd-model-btn--quiet"
                onClick={() => void resetRoot()}
                disabled={progress !== null}
              >
                Back to default
              </button>
            ) : null}
          </div>
        ) : null}
        {power && overview.migration !== null && overview.migration.moved > 0 ? (
          <p className="m-0 text-caption text-text-muted" data-testid="storage-migration">
            Moved {overview.migration.moved} items out of the old cache
            {overview.migration.unsorted.length > 0
              ? `; ${overview.migration.unsorted.length} in Unsorted`
              : ''}
            .
          </p>
        ) : null}
      </section>

      {/* ── free up space ── */}
      {suggestions.length > 0 && q === '' ? (
        <section className="pd-st-section" data-testid="storage-suggestions">
          <h2 className="pd-models-h2">Free up space</h2>
          <div className="pd-st-suggest">
            {suggestions.map((s) => (
              <div key={s.id} className="pd-st-suggest-row" data-testid={`storage-suggest-${s.id}`}>
                {s.safe || s.items[0] === undefined ? (
                  <span className="pd-kind-icon" style={{ width: 30, height: 30 }}>
                    <IconTrash size={15} />
                  </span>
                ) : (
                  <ItemFace item={s.items[0]} size={30} />
                )}
                <span className="pd-st-suggest-text">
                  <span className="pd-st-suggest-title">{s.title}</span>
                  <span className="pd-st-suggest-detail">{s.detail}</span>
                </span>
                {s.safe || s.items[0] === undefined ? null : (
                  <button
                    type="button"
                    className="pd-model-btn pd-model-btn--quiet"
                    onClick={() => {
                      const it = s.items[0];
                      if (it !== undefined) showItem(it);
                    }}
                    data-testid={`storage-suggest-${s.id}-show`}
                  >
                    Show
                  </button>
                )}
                <button
                  type="button"
                  className={cx('pd-model-btn', !s.safe && 'pd-model-btn--quiet')}
                  onClick={() => requestRemove(s.items.map(targetOf))}
                  data-testid={`storage-suggest-${s.id}-remove`}
                >
                  {s.safe ? 'Clear' : 'Remove…'}
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* ── everything, and the pane ── */}
      <div className="pd-models-grid">
        <div className="pd-models-list" data-testid="storage-library" ref={listRef}>
          <div className="pd-st-toolbar">
            <h2 className="pd-models-h2">{power ? 'Folders' : 'Everything stored'}</h2>
            {power ? (
              <>
                <fieldset className="pd-st-seg-ctl m-0" aria-label="Sort by">
                  {(
                    [
                      ['size', 'Size'],
                      ['recent', 'Recent'],
                      ['name', 'Name'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className="pd-st-seg-btn"
                      aria-pressed={sort === k}
                      onClick={() => setSort(k)}
                      data-testid={`storage-sort-${k}`}
                    >
                      {label}
                    </button>
                  ))}
                </fieldset>
                {selecting ? (
                  <>
                    <button
                      type="button"
                      className="pd-model-btn pd-model-btn--danger"
                      disabled={tickedNodes.length === 0}
                      onClick={() =>
                        requestRemove(
                          tickedNodes.map((n) => ({
                            name: friendlyName(n),
                            path: n.path,
                            bytes: n.bytes,
                            kind: 'model' as const,
                          })),
                        )
                      }
                      data-testid="storage-delete-selected"
                    >
                      <IconTrash size={13} />
                      Move to Trash ({tickedNodes.length})
                    </button>
                    <button
                      type="button"
                      className="pd-model-btn pd-model-btn--quiet"
                      disabled={tickedNodes.length === 0}
                      onClick={() => void exportPaths(tickedNodes.map((n) => n.path))}
                      data-testid="storage-export-selected"
                    >
                      Export ({tickedNodes.length})
                    </button>
                    <button
                      type="button"
                      className="pd-model-btn pd-model-btn--quiet"
                      onClick={() => {
                        setSelecting(false);
                        setTicked(new Set());
                      }}
                      data-testid="storage-select-done"
                    >
                      Done
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="pd-model-btn pd-model-btn--quiet"
                    onClick={() => setSelecting(true)}
                    data-testid="storage-select-mode"
                  >
                    Select
                  </button>
                )}
              </>
            ) : null}
          </div>
          {(power ? roots.length > 0 : categories.length > 0 && anyMatch) ? (
            <div className="pd-st-tree" data-testid="storage-tree">
              {power
                ? sortNodes(roots, sort).map((r) => treeRow(r, 0))
                : categories.map(categoryBlock)}
            </div>
          ) : null}
          {categories.length === 0 ? (
            <p className="py-4 text-body text-text-secondary" data-testid="storage-empty">
              Nothing downloaded yet. Models you get from Discover show up here.
            </p>
          ) : null}
          {!anyMatch ? (
            <p className="py-4 text-body text-text-secondary" data-testid="storage-no-match">
              Nothing stored matches “{q}”.
            </p>
          ) : null}
          {selecting && tickedNodes.length > 0 ? (
            <div className="pd-st-selbar" data-testid="storage-selection-bar">
              {tickedNodes.length} selected ·{' '}
              {bytesLabel(tickedNodes.reduce((s, n) => s + n.bytes, 0))}
            </div>
          ) : null}
        </div>

        <aside
          className="pd-models-pane pd-detail-panel pd-detail-scroll"
          data-testid="storage-pane"
        >
          {selectedNode !== null ? (
            <Inspector
              key={selectedNode.path}
              node={selectedNode}
              item={selectedItem}
              power={power}
              crumbs={breadcrumb(
                selectedNode.path,
                { library: overview.libraryRoot, support: overview.supportRoot },
                new Map([...byPath].map(([k, v]) => [k, v.name])),
              )}
              onRemove={(t) => requestRemove([t])}
              onReveal={() => void reveal(selectedNode.path)}
              onExport={() => void exportPaths([selectedNode.path])}
            />
          ) : (
            <p className="pd-pane-hint" data-testid="storage-pane-hint">
              Pick something to see what it is, how much room it takes, and remove it safely.
              Removed items go to the Trash.
            </p>
          )}
        </aside>
      </div>

      <RemoveDialog
        targets={pending}
        power={power}
        onCancel={() => setPending(null)}
        onConfirm={(t) => void runRemove(t)}
      />
    </div>
  );
}

/** The pane for the thing you clicked. */
function Inspector({
  node,
  item,
  power,
  crumbs,
  onRemove,
  onReveal,
  onExport,
}: {
  node: StorageNode;
  item: StorageItem | null;
  power: boolean;
  crumbs: readonly string[];
  onRemove: (t: RemoveTarget) => void;
  onReveal: () => void;
  onExport: () => void;
}) {
  const meta = node.meta;
  const rec = recommendedFor(meta?.repo);
  const name = item?.name ?? friendlyName(node);
  const blurb = meta?.blurb ?? rec?.variant.note ?? rec?.family.blurb;
  const tasks = uniqueTasks([...(meta?.tasks ?? []), ...(rec?.variant.tasks ?? [])]);
  const isFolder = node.kind === 'modality' || node.kind === 'shelf' || node.kind === 'dir';
  const kind: ItemKind = item?.kind ?? 'model';
  const canRemove = node.kind !== 'root' && removable(kind, power) && !(isFolder && !power);
  const inUse = node.inUse === true;
  const line =
    item !== null
      ? itemLine(item, Date.now())
      : isFolder
        ? `${node.children?.length ?? 0} items`
        : '';
  return (
    <div className="pd-pane-swap flex flex-col gap-4" data-testid="storage-inspector">
      <div className="pd-pane-head">
        {item !== null ? <ItemFace item={item} size={44} /> : null}
        <div className="min-w-0 flex-1">
          <h3 className="pd-pane-title" data-testid="inspector-name">
            {name}
          </h3>
          {line !== '' ? <div className="pd-pane-sub">{line}</div> : null}
        </div>
      </div>
      <div>
        <div className="pd-st-figure" data-testid="inspector-size">
          {bytesLabel(node.bytes)}
        </div>
        <div className="text-footnote text-text-muted">on this Mac’s disk</div>
      </div>
      {blurb !== undefined && blurb !== '' ? (
        <p className="m-0 text-footnote text-text-secondary" data-testid="inspector-blurb">
          {blurb}
        </p>
      ) : null}
      <div className="pd-pane-actions">
        <button
          type="button"
          className="pd-model-btn pd-model-btn--md pd-model-btn--quiet"
          onClick={onReveal}
          data-testid="inspector-reveal"
        >
          <IconFolderOpen size={14} />
          Show in Finder
        </button>
        {canRemove ? (
          <button
            type="button"
            className="pd-model-btn pd-model-btn--md pd-model-btn--danger"
            onClick={() =>
              onRemove({
                name,
                path: node.path,
                bytes: node.bytes,
                kind,
                ...(node.hubLinked === true ? { hubLinked: true } : {}),
              })
            }
            disabled={inUse}
            data-testid="inspector-delete"
          >
            <IconTrash size={14} />
            {kind === 'unfinished' || kind === 'empty' ? 'Clear…' : 'Remove…'}
          </button>
        ) : null}
        {power ? (
          <button
            type="button"
            className="pd-model-btn pd-model-btn--md pd-model-btn--quiet"
            onClick={onExport}
            data-testid="inspector-export"
          >
            <IconShare size={14} />
            Export…
          </button>
        ) : null}
      </div>
      {inUse ? (
        <p className="m-0 text-footnote text-text-secondary" data-testid="inspector-in-use">
          In use right now. Switch to another model first, then you can remove this one.
        </p>
      ) : null}
      {power ? (
        <dl className="pd-pane-facts" data-testid="inspector-facts">
          {meta?.repo !== undefined ? (
            <>
              <dt>Repo</dt>
              <dd>
                <code>{meta.repo}</code>
              </dd>
            </>
          ) : null}
          {meta?.quant !== undefined || meta?.params !== undefined ? (
            <>
              <dt>Build</dt>
              <dd>{[meta?.params, meta?.quant].filter(Boolean).join(' · ')}</dd>
            </>
          ) : null}
          {tasks.length > 0 ? (
            <>
              <dt>Does</dt>
              <dd data-testid="inspector-chips">{tasks.map(taskLabel).join(', ')}</dd>
            </>
          ) : null}
          {meta?.modality !== undefined ? (
            <>
              <dt>Shelf</dt>
              <dd>{meta.modality}</dd>
            </>
          ) : null}
          {node.fileCount !== undefined ? (
            <>
              <dt>Files</dt>
              <dd>{node.fileCount}</dd>
            </>
          ) : null}
          <dt>Folder</dt>
          <dd data-testid="inspector-location">{crumbs.join(' › ')}</dd>
          <dt>Path</dt>
          <dd className="pd-pane-path">
            <code title={node.path} data-testid="inspector-path">
              {tildify(node.path)}
            </code>
            <CopyPath path={node.path} />
          </dd>
          {node.hubLinked ? (
            <>
              <dt>Link</dt>
              <dd>The engine reaches it through a link; moving it to the Trash removes both.</dd>
            </>
          ) : null}
        </dl>
      ) : null}
    </div>
  );
}

/** The path's copy control: a small square glyph button that says "Copied" for a moment. */
function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      className="pd-st-dots pd-pane-copy pd-focusable"
      aria-label={copied ? 'Copied' : 'Copy path'}
      title={copied ? 'Copied' : 'Copy path'}
      data-copied={copied}
      data-testid="inspector-copy-path"
      onClick={() =>
        void navigator.clipboard
          .writeText(path)
          .then(() => setCopied(true))
          .catch(() => {})
      }
    >
      {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
    </button>
  );
}

export interface MenuEntry {
  id: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  onSelect: () => void;
}

/**
 * The row's "…": a bare glyph that opens the universal menu recipe. Show in
 * Finder and Remove live here (Copy path and Export too, in power mode).
 */
export function RowMenu({
  open,
  onOpen,
  onClose,
  items,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  items: readonly MenuEntry[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  useOutsideClose(open, ref, onClose);
  return (
    <div className="pd-st-more" ref={ref}>
      <button
        type="button"
        className="pd-st-dots pd-focusable"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        data-state={open ? 'open' : 'closed'}
        onClick={onOpen}
        data-testid="storage-more"
      >
        <IconMore size={15} />
      </button>
      {open ? (
        <div className="pd-menu pd-menu--instant pd-st-menu" role="menu">
          {items.map((it, i) => {
            const prev = items[i - 1];
            return (
              <div key={it.id} className="contents">
                {it.danger === true && prev !== undefined && prev.danger !== true ? (
                  <hr className="pd-menu-separator" />
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  className={cx('pd-menu-item', it.danger === true && 'pd-menu-item--danger')}
                  aria-disabled={it.disabled === true}
                  disabled={it.disabled === true}
                  data-testid={`storage-menu-${it.id}`}
                  onClick={() => {
                    onClose();
                    it.onSelect();
                  }}
                >
                  {it.icon !== undefined ? <span className="pd-menu-icon">{it.icon}</span> : null}
                  <span className="pd-menu-item-title">{it.label}</span>
                  {it.hint !== undefined ? <span className="pd-menu-hint">{it.hint}</span> : null}
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
