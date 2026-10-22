/**
 * ON THIS MAC — every model on the disk, the one in use, and switching.
 *
 * The tab listed only the chat models, in Discover's table. Its action column
 * was a disabled grey "On disk" button, and clicking a row turned the table
 * into a different layout under the pointer. So "see what is on the Mac" and
 * "switch between installed models", two of the six things this page is for,
 * could not be done here.
 *
 * Now every model is listed by what it makes (Chat, Images, Video, Audio, 3D),
 * with its real size on the disk. The one in use says so. Every other row has
 * Use: a chat model becomes the chat model (`activateLocalModel`, after the
 * turn in flight finishes), and a generation model opens the studio that runs
 * it. The pane beside the list is the same pinned panel as Discover's, and a
 * selection never rearranges the page. Remove… goes to the Trash through the
 * same dialog as Storage. Power mode adds the quants on disk, the engine, the
 * repo and the folder.
 */
import { sayIfRaw } from '@bobble/shared';
import { Glyph, IconDragHandle, IconFolderOpen, IconTrash } from '@bobble/ui';
import { type JSX, type ReactNode, useMemo, useState } from 'react';
import { applyQuickDrop } from '../chat/quick-menu';
import { OrgAvatar } from '../settings/brand-icons';
import { ramVerdict } from '../settings/model-manager-logic';
import { useLlmStore } from '../state/llm-store';
import { activateLocalModel } from '../state/local-model';
import { useModalityStore } from '../state/modality-store';
import { editQuickMenu, useSettingsStore } from '../state/settings-store';
import { useStoreModels } from '../state/store-models';
import { byKind, type MacModel, macMatches, macModels } from './mac-models';
import { addedWords, fitWords, KIND_WORDS } from './model-words';
import { PresetEditor } from './PresetEditor';
import {
  RemoveDialog,
  type RemoveTarget,
  removedSentence,
  sizeLabel,
  trashTargets,
} from './RemoveDialog';
import type { OutputModality } from './recommended-catalog';
import { categoryIcon, RowMenu } from './StorageView';
import { useQuickDrag } from './use-quick-drag';

/** What a model does, as the row's second line. */
function doesWords(m: MacModel): string {
  switch (m.kind) {
    case 'text':
      return m.vision === true ? 'Chat · reads images' : 'Chat';
    case 'image':
      return 'Makes images';
    case 'video':
      return 'Makes video';
    case 'audio':
      return 'Makes speech and sound';
    case '3d':
      return 'Makes 3D models';
  }
}

function Face({ m, size = 32 }: { m: MacModel; size?: number }) {
  if (m.org !== '') return <OrgAvatar org={m.org} size={size} />;
  return (
    <span className="pd-kind-icon" style={{ width: size, height: size }}>
      {categoryIcon(m.kind, Math.round(size * 0.5))}
    </span>
  );
}

export interface OnThisMacProps {
  readonly power: boolean;
  readonly query: string;
  /** The page's "what it makes" pills; none = everything. */
  readonly kinds: readonly OutputModality[];
  readonly totalRamGB: number;
  readonly onShowInStorage: (dir: string) => void;
  readonly onDiscover: () => void;
  /** A sentence for the page's notice line (null clears it). */
  readonly onNotice: (text: string | null) => void;
  /** The page's filter row, drawn at the top of the list column. */
  readonly header?: ReactNode;
}

export function OnThisMac({
  power,
  query,
  kinds,
  totalRamGB,
  onShowInStorage,
  onDiscover,
  onNotice,
  header,
}: OnThisMacProps): JSX.Element {
  const catalog = useLlmStore((s) => s.catalog);
  const currentModelId = useLlmStore((s) => s.status.model?.id);
  const refreshCatalog = useLlmStore((s) => s.refreshCatalog);
  const store = useStoreModels((s) => s.models);
  const refreshStore = useStoreModels((s) => s.refresh);
  const hideConfirm = useSettingsStore((s) => s.settings.hideDeleteModelConfirm);
  const [selected, setSelected] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [pending, setPending] = useState<RemoveTarget[] | null>(null);
  /* The quick menu's preset editor sits above the list, and the list's chat
     models are what gets dragged into it (PresetEditor.tsx). */
  const drag = useQuickDrag((source, target) => {
    void editQuickMenu((c) => applyQuickDrop(c, source, target));
  });

  const all = useMemo(
    () =>
      macModels({ catalog, store, ...(currentModelId === undefined ? {} : { currentModelId }) }),
    [catalog, store, currentModelId],
  );
  const shown = all.filter(
    (m) =>
      (kinds.length === 0 || kinds.includes(m.kind)) && macMatches(m, query, KIND_WORDS[m.kind]),
  );
  const groups = byKind(shown);
  const detail = all.find((m) => m.key === selected);

  const use = async (m: MacModel): Promise<void> => {
    onNotice(null);
    if (m.kind !== 'text') {
      // Straight to the room that makes this kind of thing.
      useModalityStore.getState().setView(m.kind === '3d' ? '3d' : m.kind);
      return;
    }
    if (m.catalogId === undefined) return;
    setStarting(m.key);
    const res = await activateLocalModel(m.catalogId, m.quants?.[0], 'fast-text', {
      waitForIdleTurn: true,
    }).catch((e: unknown) => ({
      success: false,
      error: e instanceof Error ? e.message : String(e),
    }));
    setStarting(null);
    if (!res.success) onNotice(sayIfRaw(res.error ?? `${m.name} did not start.`, 'run'));
  };

  const targetOf = (m: MacModel): RemoveTarget | null =>
    m.dir === undefined ? null : { name: m.name, path: m.dir, bytes: m.bytes, kind: 'model' };

  const askRemove = (m: MacModel) => {
    const t = targetOf(m);
    if (t === null) return;
    if (hideConfirm) void runRemove([t]);
    else setPending([t]);
  };

  const runRemove = async (targets: readonly RemoveTarget[]): Promise<void> => {
    setPending(null);
    const r = await trashTargets(targets);
    const said = removedSentence(targets, r);
    onNotice(
      [said, r.firstError === undefined ? '' : sayIfRaw(r.firstError, 'move')]
        .filter((x) => x !== '')
        .join(' ') || 'Nothing was removed.',
    );
    if (selected !== null && targets.some((t) => t.path === detail?.dir)) setSelected(null);
    await Promise.all([refreshCatalog(), refreshStore()]);
  };

  const action = (m: MacModel, size: 'sm' | 'md') =>
    m.inUse ? (
      <span className="pd-inuse" data-testid={`device-inuse-${m.key}`}>
        In use
      </span>
    ) : (
      <button
        type="button"
        className={size === 'md' ? 'pd-model-btn pd-model-btn--md' : 'pd-model-btn'}
        disabled={starting !== null}
        onClick={(e) => {
          e.stopPropagation();
          void use(m);
        }}
        data-testid={`device-use-${m.key}`}
      >
        {starting === m.key ? 'Starting…' : 'Use'}
      </button>
    );

  if (all.length === 0) {
    return (
      <div className="pd-mac-empty" data-testid="models-empty">
        <span>No models on this Mac yet. Pick one in Discover and it downloads once.</span>
        <button
          type="button"
          className="pd-model-btn pd-model-btn--md"
          onClick={onDiscover}
          data-testid="models-empty-discover"
        >
          <Glyph name="discover" size={14} />
          Find one in Discover
        </button>
      </div>
    );
  }

  const fit =
    detail?.kind === 'text' && detail.minRamGB !== undefined && totalRamGB > 0
      ? ramVerdict(detail.minRamGB, totalRamGB)
      : undefined;

  return (
    <div className="pd-models-grid" data-testid="device-view">
      <div className="pd-models-list">
        {header}
        {kinds.length === 0 || kinds.includes('text') ? <PresetEditor drag={drag} /> : null}
        {groups.map((g) => (
          <section key={g.kind} className="pd-mac-group" data-testid={`device-group-${g.kind}`}>
            <h2 className="pd-models-h2">
              {KIND_WORDS[g.kind]}
              <small>{g.models.length === 1 ? '1 model' : `${g.models.length} models`}</small>
            </h2>
            <div className="pd-mac-rows">
              {g.models.map((m) => {
                const here = selected === m.key;
                const added = addedWords(m.installedAt, Date.now());
                const line = [
                  doesWords(m),
                  power && m.quants !== undefined && m.quants.length > 0 ? m.quants.join(', ') : '',
                  power && m.engine !== undefined ? m.engine : '',
                  !power && added !== '' ? `added ${added}` : '',
                ]
                  .filter((x) => x !== '')
                  .join(' · ');
                /* A chat model can be dragged into the quick menu's presets. */
                const chatId = m.kind === 'text' ? m.catalogId : undefined;
                return (
                  <div
                    key={m.key}
                    className="pd-mac-row pd-row-rest"
                    data-selected={here}
                    data-testid={`model-row-${m.key}`}
                    data-draggable={chatId !== undefined}
                    data-dragging={
                      drag.active?.source.kind === 'model' && drag.active.source.modelId === chatId
                    }
                  >
                    {chatId !== undefined ? (
                      <span className="pd-mac-grip" aria-hidden="true">
                        <IconDragHandle size={14} />
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="pd-mac-open pd-focusable"
                      onClick={() => setSelected(here ? null : m.key)}
                      aria-pressed={here}
                      {...(chatId === undefined
                        ? {}
                        : {
                            onPointerDown: drag.begin({
                              source: { kind: 'model', modelId: chatId },
                              name: m.name,
                              org: m.org,
                            }),
                          })}
                    >
                      <Face m={m} />
                      <span className="min-w-0 flex-1">
                        <span className="pd-mac-name">{m.name}</span>
                        <span className="pd-mac-line">{line}</span>
                      </span>
                    </button>
                    <span className="pd-mac-size">{sizeLabel(m.bytes)}</span>
                    <span className="pd-mac-action">{action(m, 'sm')}</span>
                    <RowMenu
                      open={menuFor === m.key}
                      onOpen={() => setMenuFor(menuFor === m.key ? null : m.key)}
                      onClose={() => setMenuFor(null)}
                      items={[
                        ...(m.dir === undefined
                          ? []
                          : [
                              {
                                id: 'storage',
                                label: 'Show in Storage',
                                icon: <IconFolderOpen size={14} />,
                                onSelect: () => onShowInStorage(m.dir as string),
                              },
                              {
                                id: 'delete',
                                label: 'Remove…',
                                icon: <IconTrash size={14} />,
                                danger: true,
                                disabled: m.inUse,
                                ...(m.inUse ? { hint: 'In use' } : {}),
                                onSelect: () => askRemove(m),
                              },
                            ]),
                      ]}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        {shown.length === 0 ? (
          <p className="py-4 text-body text-text-secondary" data-testid="device-no-match">
            {query.trim() === ''
              ? 'Nothing of that kind on this Mac yet.'
              : `Nothing on this Mac matches “${query.trim()}”.`}
          </p>
        ) : null}
      </div>

      <aside className="pd-models-pane pd-detail-panel pd-detail-scroll" data-testid="model-detail">
        {detail === undefined ? (
          <p className="pd-pane-hint" data-testid="device-pane-hint">
            Pick a model to see how much room it takes and switch to it.
          </p>
        ) : (
          <div key={detail.key} className="pd-pane-swap flex flex-col gap-4">
            <div className="pd-pane-head">
              <Face m={detail} size={44} />
              <div className="min-w-0 flex-1">
                <h3 className="pd-pane-title" data-testid="detail-title">
                  {detail.name}
                </h3>
                <div className="pd-pane-sub">
                  {[doesWords(detail), detail.org].filter((x) => x !== '').join(' · ')}
                </div>
              </div>
            </div>
            <div>
              <div className="pd-display-s text-text-primary">{sizeLabel(detail.bytes)}</div>
              <div className="text-footnote text-text-muted">on this Mac’s disk</div>
            </div>
            {fit !== undefined && fitWords(fit.tone) !== '' ? (
              <div className="pd-fit" data-testid="detail-fit">
                <span className="pd-fit-dot" data-tone={fit.tone} />
                <span>{fitWords(fit.tone).replace(/^./, (c) => c.toUpperCase())}</span>
              </div>
            ) : null}
            <div className="pd-pane-actions">
              {action(detail, 'md')}
              {detail.dir !== undefined ? (
                <>
                  <button
                    type="button"
                    className="pd-model-btn pd-model-btn--md pd-model-btn--quiet"
                    onClick={() => onShowInStorage(detail.dir as string)}
                    data-testid="device-show-storage"
                  >
                    Show in Storage
                  </button>
                  <button
                    type="button"
                    className="pd-model-btn pd-model-btn--md pd-model-btn--danger"
                    onClick={() => askRemove(detail)}
                    disabled={detail.inUse}
                    data-testid="device-remove"
                  >
                    <IconTrash size={14} />
                    Remove…
                  </button>
                </>
              ) : null}
            </div>
            {detail.inUse ? (
              <p className="m-0 text-footnote text-text-secondary">
                This is the model your chats use now. Switch to another one first if you want to
                remove it.
              </p>
            ) : null}
            {power ? (
              <dl className="pd-pane-facts" data-testid="device-facts">
                {detail.quants !== undefined && detail.quants.length > 0 ? (
                  <>
                    <dt>Quant</dt>
                    <dd>
                      <code>{detail.quants.join(', ')}</code>
                    </dd>
                  </>
                ) : null}
                {detail.engine !== undefined ? (
                  <>
                    <dt>Engine</dt>
                    <dd>{detail.engine}</dd>
                  </>
                ) : null}
                {detail.repo !== undefined ? (
                  <>
                    <dt>Repo</dt>
                    <dd>
                      <code>{detail.repo}</code>
                    </dd>
                  </>
                ) : null}
                {detail.catalogId !== undefined ? (
                  <>
                    <dt>Id</dt>
                    <dd>
                      <code>{detail.catalogId}</code>
                    </dd>
                  </>
                ) : null}
                {detail.dir !== undefined ? (
                  <>
                    <dt>Folder</dt>
                    <dd>
                      <code>{detail.dir}</code>
                    </dd>
                  </>
                ) : null}
              </dl>
            ) : null}
          </div>
        )}
      </aside>

      <RemoveDialog
        targets={pending}
        power={power}
        onCancel={() => setPending(null)}
        onConfirm={(t) => void runRemove(t)}
      />
    </div>
  );
}
