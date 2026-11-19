/**
 * The catalog in the shape the quick menu reads, shared by the chat's model
 * menu and the Models page's preset editor so the two can never disagree about
 * a model's size, its download state or the app's own pick for a tier.
 *
 * Both are memoised on the store values they come from. Building them inside a
 * zustand selector instead would hand back a fresh array on every store change
 * and re-render the menu in a loop (React #185).
 */
import { useMemo } from 'react';
import type { LlmCatalogEntry } from '../../electron/ipc-contract';
import { useLlmStore } from '../state/llm-store';
import { buildTierRows } from './footer-models';
import { type MenuModel, orgOf, type TierPick } from './quick-menu';

/**
 * One catalog entry as a menu model. A downloaded model is sized by what it
 * holds on the disk; one that is not, by what Download would fetch (the first
 * quant — the one `llm:download-model` takes when none is named).
 */
export function menuModelOf(entry: LlmCatalogEntry): MenuModel {
  return {
    id: entry.id,
    displayName: entry.displayName,
    bytes: entry.downloaded ? (entry.downloadedBytes ?? 0) : (entry.quants[0]?.bytes ?? 0),
    org: orgOf(entry.id, entry.hfRepo),
    downloaded: entry.downloaded,
    ...(entry.remote === true ? { remote: true } : {}),
  };
}

export function useMenuModels(): MenuModel[] {
  const catalog = useLlmStore((s) => s.catalog);
  return useMemo(() => catalog.map(menuModelOf), [catalog]);
}

/**
 * The app's own pick per tier, read from the RECOMMENDATION. `buildTierRows` in
 * power mode puts the model name in `primary` and the tier label in
 * `secondary`, so taking `secondary` as the model name labelled every slot with
 * its own tier — "Fast · Fast". The recommendation is where the model lives;
 * the catalog, where it is known, is the truth about whether it is on disk.
 */
export function useTierPicks(models: readonly MenuModel[]): Partial<Record<string, TierPick>> {
  const recommendation = useLlmStore((s) => s.recommendation);
  return useMemo(() => {
    const byId = new Map(models.map((m) => [m.id, m]));
    return Object.fromEntries(
      buildTierRows(recommendation?.tierModels, 'power').map((r) => {
        const pick = recommendation?.tierModels?.[r.tier];
        const known = pick === undefined ? undefined : byId.get(pick.modelId);
        return [
          r.tier,
          {
            displayName: known?.displayName ?? pick?.displayName ?? r.primary,
            downloaded: known?.downloaded ?? r.downloaded,
            bytes: known?.bytes ?? r.bytes,
            ...(pick === undefined ? {} : { modelId: pick.modelId }),
          },
        ];
      }),
    );
  }, [recommendation, models]);
}
