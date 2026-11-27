/**
 * WHICH HUB REPOS THE IMAGE AND VOICE WORKERS FETCH, AND WHICH SHELF EACH IS FOR.
 *
 * An mflux or mlx-audio job loads its model by repo id through the workers'
 * hub cache (worker-hf.ts). The library migration moves what lands there onto
 * a shelf, but its name-based guess (library-migration's `hubShelfFor`) is for
 * the 3D engine's repos: `prince-canuma/Kokoro-82M` or `mlx-community/Dia-1.6B`
 * name no task, and would land in Unsorted. The catalog knows what each one
 * makes, so it says. No Electron, no side effects.
 */
import { MODALITY_CATALOG, type ModalityModel } from '@bobble/gen-service';
import { type Shelf, shelfFor } from '@bobble/model-store';

const isRepoId = (s: string | undefined): s is string =>
  s !== undefined && /^[^/\s]+\/[^/\s]+$/.test(s);

/**
 * The repos a uv-worker job on `model` may download: the one the backend is
 * told to load (an mflux repo id, the resolved mlx-audio repo) and the
 * catalog's own `repo` — mflux resolves a bare name such as `schnell` to it. A
 * model made on this Mac (`mflux.prepared`) loads from its shelf folder and
 * fetches nothing. Other backends do not run in the uv worker.
 */
export function hubReposOf(model: ModalityModel): string[] {
  const out: string[] = [];
  if (model.backend === 'mflux' && model.mflux !== undefined) {
    if (model.mflux.prepared !== undefined) return [];
    if (isRepoId(model.mflux.model)) out.push(model.mflux.model);
  } else if (model.backend === 'mlx-audio' || model.backend === 'torch-tts') {
    if (isRepoId(model.mlxAudioModel)) out.push(model.mlxAudioModel);
  } else {
    return [];
  }
  if (isRepoId(model.repo) && !out.includes(model.repo)) out.push(model.repo);
  return out;
}

/** The shelf a uv-worker model's repos belong on: what the model makes. */
export function shelfForWorkerModel(model: ModalityModel, repo: string): Shelf {
  // Every audio model the uv worker runs is speech (mlx-audio TTS, Chatterbox).
  if (model.modality === 'audio') return shelfFor('audio', { tasks: ['text-to-speech'], repo });
  return shelfFor(model.modality, { repo });
}

/** Every uv-worker repo in the catalog with its shelf, keyed by lowercase repo id. */
export function genWorkerHubShelves(
  catalog: readonly ModalityModel[] = MODALITY_CATALOG,
): Map<string, { readonly repo: string; readonly shelf: Shelf }> {
  const out = new Map<string, { repo: string; shelf: Shelf }>();
  for (const model of catalog) {
    for (const repo of hubReposOf(model)) {
      const key = repo.toLowerCase();
      if (!out.has(key)) out.set(key, { repo, shelf: shelfForWorkerModel(model, repo) });
    }
  }
  return out;
}
