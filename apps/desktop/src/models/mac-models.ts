/**
 * WHAT IS ON THIS MAC — every model, whatever it makes, in one list (pure;
 * mac-models.test.ts).
 *
 * "On this Mac" listed only the chat models. It filtered the local catalog,
 * which holds only GGUF entries, so the image, video, sound and 3D models on
 * the disk were missing from the one tab that exists to show them. Its size
 * column showed the largest quant the catalog KNEW about (7.6 GB) rather than
 * what is on the disk (5.9 GB). And nothing on it could switch the model in use.
 *
 * The list is now two sources merged:
 *   - chat models: the catalog's downloaded entries, sized by `downloadedBytes`
 *     (read from the directory), marked "in use" when the server is serving them;
 *   - everything else: the store index (`store:list`), whose GGUF rows
 *     (`source: 'llm'`) are skipped because the catalog already speaks for them.
 *     A recipe's extra parts (an encoder fetched "Needed by" another model) ride
 *     with their model rather than appearing as models of their own.
 */
import type { StoredModel } from '@bobble/model-store';
import type { LlmCatalogEntry } from '../../electron/ipc-contract';
import type { OutputModality } from './recommended-catalog';
import { recommendedFor } from './storage-words';

export interface MacModel {
  /** Stable row key: the catalog id, or the store id. */
  readonly key: string;
  readonly name: string;
  readonly org: string;
  readonly kind: OutputModality;
  /** Bytes on this disk right now. */
  readonly bytes: number;
  readonly repo?: string;
  /** Chat models: the catalog id `activateLocalModel` starts. */
  readonly catalogId?: string;
  /** The quant(s) on disk, for power mode and for Use. */
  readonly quants?: readonly string[];
  /** Where it lives, for Show in Storage and Remove. */
  readonly dir?: string;
  readonly inUse: boolean;
  readonly vision?: boolean;
  /** ms since the epoch, when known. */
  readonly installedAt?: number;
  /** Power mode: which runtime loads it. */
  readonly engine?: string;
  /** The catalog's stated minimum memory, for the fit line. */
  readonly minRamGB?: number;
}

const KIND_ORDER: readonly OutputModality[] = ['text', 'image', 'video', 'audio', '3d'];

/** A store row's name as people know it — the Recommended family when the repo is one of ours. */
function storeName(m: StoredModel): string {
  // A name a person wrote ("Mage-Flow Turbo") rather than a folder slug ("hexgrad--kokoro").
  const written =
    m.name.trim() !== '' &&
    m.name !== m.id &&
    m.name !== m.repo &&
    !/--|__/.test(m.name) &&
    /[A-Z\s]/.test(m.name);
  if (written) return m.name;
  const rec = recommendedFor(m.repo);
  if (rec !== null) {
    const many = rec.family.variants.filter((v) => v.draftFor === undefined).length > 1;
    return many ? `${rec.family.name} ${rec.variant.label}` : rec.family.name;
  }
  return m.repo.includes('/') ? (m.repo.split('/')[1] ?? m.repo) : m.name;
}

export function macModels(input: {
  readonly catalog: readonly LlmCatalogEntry[];
  readonly store: readonly StoredModel[];
  readonly currentModelId?: string;
}): MacModel[] {
  const out: MacModel[] = [];
  const llmDirs = new Map<string, string>();
  for (const m of input.store) if (m.source === 'llm') llmDirs.set(m.id, m.dir);
  for (const e of input.catalog) {
    if (e.downloaded !== true) continue;
    const held = new Set(e.downloadedQuants ?? []);
    const fallback = e.quants.filter((q) => held.has(q.quant)).reduce((s, q) => s + q.bytes, 0);
    const dir = llmDirs.get(e.id);
    out.push({
      key: e.id,
      name: e.displayName,
      org: e.hfRepo?.includes('/') === true ? (e.hfRepo.split('/')[0] ?? '') : '',
      kind: 'text',
      bytes:
        e.downloadedBytes !== undefined && e.downloadedBytes > 0 ? e.downloadedBytes : fallback,
      ...(e.hfRepo === undefined ? {} : { repo: e.hfRepo }),
      catalogId: e.id,
      quants: [...held],
      ...(dir === undefined ? {} : { dir }),
      inUse: input.currentModelId === e.id,
      vision: e.vision,
      ...(e.engine === undefined ? {} : { engine: e.engine === 'mlx' ? 'MLX' : 'llama.cpp' }),
      minRamGB: e.minRamGB,
    });
  }
  const seen = new Set<string>();
  for (const m of input.store) {
    if (m.source === 'llm' || m.incomplete === true) continue;
    if ((m.notes ?? '').startsWith('Needed by ')) continue;
    // One row per repo and kind: a recipe's files can be indexed more than once.
    const dedupe = `${m.kind}:${m.repo.toLowerCase()}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const installed = Date.parse(m.installedAt);
    out.push({
      key: m.id,
      name: storeName(m),
      org: m.org !== '' ? m.org : (recommendedFor(m.repo)?.family.org ?? ''),
      kind: m.kind,
      bytes: m.bytes,
      repo: m.repo,
      ...(m.quant === undefined ? {} : { quants: [m.quant] }),
      dir: m.dir,
      inUse: false,
      ...(Number.isFinite(installed) && installed > 0 ? { installedAt: installed } : {}),
      ...(m.backend === undefined ? {} : { engine: m.backend }),
    });
  }
  return out.sort(
    (a, b) =>
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      Number(b.inUse) - Number(a.inUse) ||
      a.name.localeCompare(b.name),
  );
}

/** Group a sorted list by kind, keeping the order. */
export function byKind(
  models: readonly MacModel[],
): { kind: OutputModality; models: MacModel[] }[] {
  const groups: { kind: OutputModality; models: MacModel[] }[] = [];
  for (const m of models) {
    const last = groups.at(-1);
    if (last !== undefined && last.kind === m.kind) last.models.push(m);
    else groups.push({ kind: m.kind, models: [m] });
  }
  return groups;
}

/** Search On this Mac by name, publisher, repo or what it makes. */
export function macMatches(m: MacModel, query: string, kindWord: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [m.name, m.org, m.repo ?? '', kindWord, m.kind].join(' ').toLowerCase().includes(q);
}
