/**
 * WHERE A GRAPH'S FILES SIT, and whether they are all there.
 *
 * A catalog entry lists the files its ComfyUI graph loads (`weights`); the
 * model store lands each one at `<shelf>/<org__repo>/<path>` (download-repo.ts)
 * and ComfyUI is pointed at every such folder (engines-main
 * writeComfyModelPaths). This is the one place that spelling is agreed on, so
 * the gate that asks "present?" and the download that makes it so cannot
 * disagree about a directory. No Electron, no side effects: the 3D studio's
 * main and the modules' ports both read it.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { ModalityModel, WeightFile } from '@bobble/gen-service';
import { entryDir, type ModelKind, shelfDir, shelfFor } from '@bobble/model-store';
import type { GenModuleMeta } from './gen-modules';

/** The store's kind for a catalog modality (the shelf a repo lands on). */
export function storeKind(model: ModalityModel): ModelKind {
  return model.modality;
}

/**
 * Where one listed file sits on its shelf: `<shelf>/<org__repo>/<path>`, or
 * `<shelf>/<org__repo>/<folder>/<name>` for a file the repo keeps at its root
 * (WeightFile.folder) — the type folder ComfyUI reads it from.
 */
export function weightPath(model: ModalityModel, file: WeightFile): string {
  const dir = entryDir(storeKind(model), file.repo);
  if (file.folder !== undefined && !file.path.includes('/')) {
    return path.join(dir, file.folder, file.path);
  }
  return path.join(dir, file.path);
}

/** Where the store puts a file as downloaded: `<shelf>/<org__repo>/<path>`. */
export function downloadedPath(model: ModalityModel, file: WeightFile): string {
  return path.join(entryDir(storeKind(model), file.repo), file.path);
}

/**
 * A file that arrived some other way — placed by hand in the shelf's own
 * type folder (`Video/Generation/unet/<name>`) — counts: ComfyUI finds it
 * there just the same, and a second copy is 7 GB nobody asked for.
 */
export function weightPresent(model: ModalityModel, file: WeightFile): boolean {
  if (existsSync(weightPath(model, file))) return true;
  const segs = file.path.split('/');
  const folder = file.folder ?? (segs[0] === 'split_files' ? segs[1] : segs[0]);
  const name = path.basename(file.path);
  if (folder === undefined || folder === name) return false;
  const shelf = path.dirname(entryDir(storeKind(model), file.repo));
  return existsSync(path.join(shelf, folder, name));
}

/**
 * Where a model MADE on this Mac lives (`mflux.prepared`): its own folder on
 * the modality's shelf — `Image/Generation/qwen-image-2.1-mflux-4bit-te8` — the
 * folder `mflux-save` wrote and `--model` points at. A local conversion has no
 * repo of its own, so it is not an `<org__repo>` entry; the folder name is the
 * catalog's, which is how a conversion made by hand before this existed is
 * found (the user's Mac, 2026-09-20).
 */
export function preparedDir(model: ModalityModel): string {
  const prepared = model.mflux?.prepared;
  if (prepared === undefined) throw new Error(`${model.id} prepares no weights`);
  const shelf = shelfFor(storeKind(model), { repo: prepared.from });
  return path.join(shelfDir(shelf), prepared.folder);
}

/**
 * The saved model is there when every component mflux wrote is: its shards
 * and their index per component, and the tokenizer. A folder with only some
 * of them is an interrupted save, which the next install redoes.
 */
export const PREPARED_COMPONENTS = ['transformer', 'text_encoder', 'vae'] as const;

/**
 * The vision processor's config, in either layout a release ships: the 2.1
 * release's `preprocessor_config.json`, or the newer combined
 * `processor_config.json` the 2.1 Turbo release has instead (the conversion
 * copies the release's processor folder as it is).
 */
const PROCESSOR_CONFIGS = ['processor/preprocessor_config.json', 'processor/processor_config.json'];

/**
 * What a complete conversion has, relative to its folder: each entry is met
 * when ANY of its paths exists.
 */
function preparedRequirements(model: ModalityModel): string[][] {
  const reqs = PREPARED_COMPONENTS.flatMap((c) => [
    [`${c}/model.safetensors.index.json`],
    [`${c}/0.safetensors`],
  ]);
  reqs.push(['processor/tokenizer.json']);
  // A model's own conversion (qwen21_export.py) also writes what its loader
  // checks first: each component's config and the vision processor's.
  if (model.mflux?.prepared?.script !== undefined) {
    reqs.push(...PREPARED_COMPONENTS.map((c) => [`${c}/config.json`]));
    reqs.push(PROCESSOR_CONFIGS);
  }
  return reqs;
}

function met(dir: string, req: readonly string[]): boolean {
  return req.some((f) => existsSync(path.join(dir, f)));
}

export function preparedPresent(model: ModalityModel): boolean {
  if (model.mflux?.prepared === undefined) return false;
  const dir = preparedDir(model);
  return preparedRequirements(model).every((r) => met(dir, r));
}

/**
 * PART OF IT IS THERE: the folder exists with some of a conversion in it but
 * not all — a component deleted by hand, an interrupted save, or a save from
 * before the model's own conversion (Qwen-Image 2.1's text-only folder of
 * 2026-09-20, which has no vision tower). The card offers Repair for this,
 * not a first install.
 */
export function preparedPartial(model: ModalityModel): boolean {
  if (model.mflux?.prepared === undefined) return false;
  const dir = preparedDir(model);
  if (!existsSync(dir)) return false;
  const reqs = preparedRequirements(model);
  const have = reqs.filter((r) => met(dir, r)).length;
  return have > 0 && have < reqs.length;
}

/** Every listed file present — or, for a model made here, the conversion. */
export function weightsPresent(model: ModalityModel): boolean {
  if (model.mflux?.prepared !== undefined) return preparedPresent(model);
  return (model.weights ?? []).every((f) => weightPresent(model, f));
}

/** The label, size and blurb of a weights module, from its catalog entry. */
export function weightsMeta(model: ModalityModel): GenModuleMeta {
  const prepared = model.mflux?.prepared;
  if (prepared !== undefined) {
    // What the button costs is the fetch; what stays is smaller, and the
    // card says both so nobody is surprised by either number.
    const repair = preparedPartial(model);
    return {
      label: `${model.label} weights`,
      blurb: `${repair ? `Part of ${model.label} is missing. ` : ''}Fetches the ${prepared.downloadGB} GB release from Hugging Face and converts it to a ${prepared.sizeGB} GB ${prepared.bits}-bit MLX model on this Mac, once; the original is removed after. No account needed.`,
      approxGB: prepared.downloadGB,
      noun: model.label,
      ...askFor(model, repair),
    };
  }
  const files = model.weights ?? [];
  const bytes = files.reduce((n, f) => n + (f.bytes ?? 0), 0);
  const repos = new Set(files.map((f) => f.repo));
  return {
    label: `${model.label} weights`,
    blurb: `The ${files.length} files this model loads, from ${repos.size} Hugging Face repo${
      repos.size === 1 ? '' : 's'
    } — no account needed.`,
    approxGB: Math.round((bytes / 1e9) * 10) / 10,
    noun: model.label,
    ...askFor(
      model,
      files.some((f) => weightPresent(model, f)),
    ),
  };
}

/**
 * The card asks one question, about what the person gets rather than a model's
 * files: "Install image generation?", or "Repair image generation?" when part of it
 * is there (the user, 2026-11-25). Music and sound effects say so the same way.
 */
function askFor(model: ModalityModel, repair: boolean): Pick<GenModuleMeta, 'ask' | 'action'> {
  const what =
    model.modality === 'image'
      ? 'image generation'
      : model.modality === 'audio'
        ? /sfx|open-small/.test(model.id)
          ? 'sound effect generation'
          : 'music generation'
        : null;
  if (what === null) return {};
  return repair
    ? { ask: `Repair ${what}?`, action: 'Repair' }
    : { ask: `Install ${what}?`, action: 'Install' };
}
