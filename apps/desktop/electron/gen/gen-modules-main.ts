/**
 * The generation modules' PORTS — the side effects gen-modules.ts coordinates,
 * bound to this Mac: where a module's marker lives, how each one is put there,
 * and how its progress reaches the window.
 *
 *   image  uv (the app's own pinned copy when none is on PATH) + the mflux
 *          environment, warmed by running one line of python through the SAME
 *          `uv run --with …` the worker uses — uv downloads every package first.
 *          Offline first, like every `uv run --with` here (inference uv-run.ts):
 *          an env already in uv's cache warms `--offline`, with no network.
 *   audio  the same, for mlx-audio.
 *   comfy  the ComfyUI engine (inference/engines-main), the thing Settings ›
 *          Engines installs; video, music and sound effects run on it.
 *   3d     the 3D sidecar (gen3d-main), whose first start is its install.
 *
 * A module counts as READY when its marker is there — written by a finished
 * install, or by the first job that succeeded without one (a Mac that already
 * had the environment from before this existed). ComfyUI and the sidecar answer
 * from their own state instead.
 */
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  buildEnvWarmArgs,
  buildMfluxSaveArgs,
  buildPreparedScriptArgs,
  bundledWheelPath,
  defaultImageModel,
  type EnvWarmOptions,
  getModel,
  type MfluxSaveOptions,
  MODALITY_CATALOG,
  type ModalityModel,
  mfluxRequirement,
  mfluxSaveUvEnv,
  resolveWorkerScript,
  type WeightFile,
  warmUvEnv,
} from '@bobble/gen-service';
import { cacheRoot, uvEnvCached } from '@bobble/inference';
import {
  downloadRepo,
  readManifest,
  removeStored,
  type StoredModel,
  writeManifest,
} from '@bobble/model-store';
import { createLogger } from '@bobble/shared';
import { ensureUv } from '@bobble/web-tools';
import {
  dictationModelDir,
  dictationPaths,
  dictationReady,
  gen3dModuleReady,
  warmGen3dModule,
} from '../gen3d/gen3d-main';
import { installEngine } from '../inference/engines-main';
import { keepUvEnv, uvStarter } from '../inference/uv-env-keeper';
import { comfyEngineInstalled } from '../studio/studio-main';
import {
  GEN_MODULE_META,
  type GenModuleId,
  type GenModuleMeta,
  type GenModulePorts,
  type GenModuleState,
  GenModulesManager,
  uvLineToDetail,
  weightsModelId,
} from './gen-modules';
import {
  downloadedPath,
  preparedDir,
  preparedPresent,
  storeKind,
  weightPath,
  weightPresent,
  weightsMeta,
  weightsPresent,
} from './weights-on-shelf';
import { genWorkerHfEnv } from './worker-hf';

const log = createLogger('desktop:gen-modules');

/** What the ports need to know about this Mac beyond the catalog. */
export interface GenModulePortsDeps {
  /** worker.py's path (main.ts resolves it); the bundled wheels sit beside it. */
  readonly workerScript?: string | undefined;
}

function markerDir(): string {
  return path.join(cacheRoot(), 'gen', 'modules');
}
function markerPath(id: GenModuleId): string {
  return path.join(markerDir(), `${id}.json`);
}
function hasMarker(id: GenModuleId): boolean {
  return existsSync(markerPath(id));
}
function writeMarker(id: GenModuleId, how: 'installed' | 'succeeded'): void {
  mkdirSync(markerDir(), { recursive: true });
  writeFileSync(markerPath(id), `${JSON.stringify({ id, how, at: new Date().toISOString() })}\n`);
}

/** The catalog entry behind a weights module, when it lists or prepares files. */
function weightsModel(id: GenModuleId): ModalityModel | undefined {
  const modelId = weightsModelId(id);
  if (modelId === null) return undefined;
  const model = getModel(modelId);
  if (model === undefined) return undefined;
  const lists = model.weights !== undefined && model.weights.length > 0;
  return lists || model.mflux?.prepared !== undefined ? model : undefined;
}

/**
 * A MODEL MADE ON THIS MAC — `mflux.prepared` (Qwen-Image 2.1). Three steps
 * under one bar: fetch the bf16 release through the model store (sha-verified,
 * resumable, the same download Model management runs), `mflux-save` it to a
 * quantized folder on the shelf under the model's own mflux build, and remove
 * the release — 31 GB that nothing will read again. MEASURED 2026-09-20 (M5
 * Pro 24 GB): the conversion itself is 12 s; the fetch is the wait.
 *
 * The saved folder gets a manifest so Model management lists it as what it
 * is: a conversion of Qwen/Qwen-Image-2.1, made here, not a download.
 */
async function installPrepared(
  model: ModalityModel,
  deps: GenModulePortsDeps,
  report: (detail: string, percent?: number) => void,
): Promise<void> {
  const mflux = model.mflux;
  const prepared = mflux?.prepared;
  if (mflux === undefined || prepared === undefined)
    throw new Error(`${model.id} prepares nothing`);
  const total = prepared.downloadGB * 1e9;
  report(`Downloading ${prepared.from}…`, 0);
  const release = await downloadRepo({
    repo: prepared.from,
    kind: storeKind(model),
    name: `${model.label} (bf16 release)`,
    allow: prepared.patterns,
    backend: 'mflux',
    notes: 'The release Bobble converts to MLX; removed once the conversion has landed.',
    onProgress: (p) => {
      report(
        `Downloading ${p.file} — ${(p.received / 1e9).toFixed(1)} of ${(p.total / 1e9).toFixed(1)} GB`,
        // The whole button: the fetch is ~95% of it, the conversion the rest.
        Math.min(0.95, (0.95 * p.received) / Math.max(p.total, total)),
      );
    },
  });

  const uv = await ensureUv({});
  const workerScript = resolveWorkerScript(deps.workerScript);
  const dest = preparedDir(model);
  // A half-written folder from an interrupted save is redone, not trusted. A
  // model's own script writes beside the folder and swaps it in at the end, so
  // the old one stays usable until the new one is whole.
  if (prepared.script === undefined && existsSync(dest) && !preparedPresent(model))
    rmSync(dest, { recursive: true, force: true });
  mkdirSync(path.dirname(dest), { recursive: true });
  report(`Converting to ${prepared.bits}-bit for MLX — a minute or two, once…`, 0.95);
  // The mflux the conversion runs under is the one the model runs on: its
  // bundled wheel, or the PyPI release it names (Qwen-Image 2.1: 0.24.0).
  const mfluxWith =
    mflux.wheel !== undefined
      ? bundledWheelPath(workerScript, mflux.wheel)
      : mfluxRequirement(mflux);
  const save: MfluxSaveOptions = {
    ...(mfluxWith !== undefined ? { mfluxWith } : {}),
    model: release.dir,
    ...(mflux.baseModel !== undefined ? { baseModel: mflux.baseModel } : {}),
    bits: prepared.bits,
    dest,
  };
  const offline = await uvCached(uv.uvPath, mfluxSaveUvEnv(save));
  const args =
    prepared.script !== undefined
      ? buildPreparedScriptArgs({
          ...save,
          offline,
          script: path.join(path.dirname(workerScript), prepared.script),
        })
      : buildMfluxSaveArgs({ ...save, offline });
  await runUv(uv.uvPath, args, (line) => report(line, 0.97));
  keepUvEnv('mflux-save', uvStarter(uv.uvPath, uvSpawnEnv()), mfluxSaveUvEnv(save));
  if (!preparedPresent(model)) {
    throw new Error(`the conversion finished but ${dest} is not a complete model`);
  }

  // What Model management shows for the folder: a conversion, with its bytes.
  await writeManifest(await preparedManifest(model, dest));

  report('Removing the bf16 release…', 0.99);
  await removeStored(release.id).catch((err) => {
    // Not fatal: the picture works; the 31 GB shows in Model management to remove by hand.
    log.warn('prepared: release not removed', { dir: release.dir, err: String(err) });
  });
  report('Ready', 1);
}

/** The manifest of a conversion: what it is, where from, what it weighs. */
async function preparedManifest(model: ModalityModel, dir: string): Promise<StoredModel> {
  const prepared = model.mflux?.prepared;
  if (prepared === undefined) throw new Error(`${model.id} prepares nothing`);
  const files = await savedFiles(dir);
  return {
    id: prepared.folder,
    repo: prepared.from,
    // The wheel keeps the text encoder at 8 bits under a 4-bit save.
    name: `${model.label} (MLX ${prepared.bits}-bit, 8-bit encoder)`,
    org: prepared.from.split('/')[0] ?? '',
    kind: storeKind(model),
    tasks: prepared.script !== undefined ? ['text-to-image', 'image-to-image'] : ['text-to-image'],
    backend: 'mflux',
    dir,
    files,
    bytes: files.reduce((n, f) => n + f.bytes, 0),
    installedAt: new Date().toISOString(),
    source: 'store',
    quant: `${prepared.bits}-bit MLX, 8-bit encoder`,
    notes: `Converted on this Mac from ${prepared.from} by ${prepared.script ?? 'mflux-save'}; the bf16 release is not kept.`,
  };
}

/** Every file under a saved model's folder, relative, with its size. */
async function savedFiles(dir: string): Promise<{ path: string; bytes: number }[]> {
  const out: { path: string; bytes: number }[] = [];
  const walk = async (rel: string): Promise<void> => {
    for (const entry of await readdir(path.join(dir, rel), { withFileTypes: true })) {
      const next = rel.length > 0 ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(next);
      else if (entry.isFile() && entry.name !== 'model.json')
        out.push({ path: next, bytes: statSync(path.join(dir, next)).size });
    }
  };
  await walk('');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * A conversion that is there but has no manifest — made by hand before the
 * button existed — is adopted: the manifest is written so Model management
 * lists it, and it counts as ready. Idempotent; nothing is downloaded.
 */
async function adoptPrepared(model: ModalityModel): Promise<boolean> {
  if (!preparedPresent(model)) return false;
  const dir = preparedDir(model);
  if ((await readManifest(dir)) === undefined) {
    await writeManifest(await preparedManifest(model, dir)).catch((err) =>
      log.warn('prepared: manifest not written', { dir, err: String(err) }),
    );
    log.info('prepared: adopted a conversion found on the shelf', { dir });
  }
  return true;
}

/**
 * Fetch the listed files that are missing, one repo at a time, through the
 * model store (sha-verified, resumable, a manifest beside the files — the same
 * download Model management runs). Progress is whole-set: a person pressing
 * one button sees one bar.
 */
async function installWeights(
  model: ModalityModel,
  report: (detail: string, percent?: number) => void,
): Promise<void> {
  const files = (model.weights ?? []).filter((f) => !weightPresent(model, f));
  const total = files.reduce((n, f) => n + (f.bytes ?? 0), 0);
  let before = 0;
  const byRepo = new Map<string, WeightFile[]>();
  for (const f of files) byRepo.set(f.repo, [...(byRepo.get(f.repo) ?? []), f]);
  for (const [repo, list] of byRepo) {
    const repoBytes = list.reduce((n, f) => n + (f.bytes ?? 0), 0);
    report(`Downloading ${repo}…`, total > 0 ? before / total : undefined);
    await downloadRepo({
      repo,
      kind: storeKind(model),
      name: model.label,
      allow: list.map((f) => f.path),
      backend: model.backend,
      onProgress: (p) => {
        const done = before + p.received;
        report(
          `Downloading ${p.file} — ${(done / 1e9).toFixed(1)} of ${(total / 1e9).toFixed(1)} GB`,
          total > 0 ? Math.min(1, done / total) : undefined,
        );
      },
    });
    before += repoBytes;
    // A root-level file into the type folder ComfyUI reads it from.
    for (const f of list) {
      const landed = downloadedPath(model, f);
      const home = weightPath(model, f);
      if (landed !== home && existsSync(landed)) {
        mkdirSync(path.dirname(home), { recursive: true });
        renameSync(landed, home);
      }
    }
  }
  for (const f of model.weights ?? []) {
    if (!weightPresent(model, f)) {
      throw new Error(`${f.repo}/${f.path} did not land where the graph reads it`);
    }
  }
}

/**
 * The envs a uv-worker module warms — for `image`, one per mflux build the
 * catalog's image models run on: the pinned release, and the bundled wheel of
 * any model that ships its own (Qwen-Image 2.1's port). Same packages for the
 * most part; uv hardlinks them, so the second is quick.
 */
function warmSpecs(id: 'image' | 'audio', deps: GenModulePortsDeps): EnvWarmOptions[] {
  if (id === 'audio') return [{ backend: 'mlx-audio' }];
  const workerScript = resolveWorkerScript(deps.workerScript);
  const wheels = new Set<string>();
  // A newer PyPI mflux a model needs (Turbo's 0.23), with what goes beside it:
  // warmed with the module so its first picture is offline-ready too.
  const releases = new Map<string, readonly string[]>();
  for (const m of MODALITY_CATALOG) {
    if (m.modality !== 'image' || m.reserved === true || m.mflux === undefined) continue;
    if (m.mflux.wheel !== undefined) wheels.add(bundledWheelPath(workerScript, m.mflux.wheel));
    const release = mfluxRequirement(m.mflux);
    if (release !== undefined) releases.set(release, m.auxDeps ?? []);
  }
  return [
    { backend: 'mflux' },
    ...[...wheels].map((mfluxWith): EnvWarmOptions => ({ backend: 'mflux', mfluxWith })),
    ...[...releases].map(
      ([mfluxWith, extraWith]): EnvWarmOptions => ({
        backend: 'mflux',
        mfluxWith,
        ...(extraWith.length > 0 ? { extraWith } : {}),
      }),
    ),
  ];
}

/**
 * The env every `uv` here runs with — the probe's and the launch's alike —
 * with the workers' Hugging Face cache, as the jobs get it (worker-hf.ts).
 */
function uvSpawnEnv(): NodeJS.ProcessEnv {
  return { ...process.env, UV_PYTHON_DOWNLOADS: 'automatic', ...genWorkerHfEnv() };
}

/**
 * Is this env already all in uv's cache? A silent `uv run --offline` probe
 * (inference uv-run.ts): yes → the launch runs `--offline` and needs no
 * network; no → online, as before, and uv downloads.
 */
function uvCached(uvPath: string, env: readonly string[]): Promise<boolean> {
  return uvEnvCached((args) => spawn(uvPath, args, { env: uvSpawnEnv(), stdio: 'ignore' }), env);
}

/**
 * Run `uv …` streaming its stderr (uv's resolver/downloader talks there) into
 * the card's detail line. Resolves on exit 0, rejects with uv's last words.
 */
function runUv(
  uvPath: string,
  args: string[],
  report: (detail: string, percent?: number) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(uvPath, args, {
      env: uvSpawnEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let tail = '';
    const onChunk = (chunk: Buffer): void => {
      const text = chunk.toString('utf8');
      tail = (tail + text).slice(-2000);
      const line = uvLineToDetail(text);
      if (line !== undefined) report(line);
    };
    child.stderr?.on('data', onChunk);
    child.stdout?.on('data', onChunk);
    child.on('error', (err) => reject(err));
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else {
        const last = uvLineToDetail(tail) ?? `uv exited with code ${code}`;
        reject(new Error(last));
      }
    });
  });
}

/** What the recogniser needs to import (audio_worker.py's live path). */
const DICTATION_IMPORTS = ['parakeet_mlx', 'numpy', 'huggingface_hub'];
/** The speech model's size, for the bar while it downloads. */
const DICTATION_MODEL_BYTES = 2_300_000_000;

/** Does `python` import every one of `mods`? */
function importsOk(python: string, mods: readonly string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(python, ['-c', `import ${mods.join(', ')}`], { stdio: 'ignore' });
    child.on('error', () => resolve(false));
    child.on('exit', (code) => resolve(code === 0));
  });
}

/** Bytes under a folder, best-effort (the bar's numerator). */
async function folderBytes(dir: string): Promise<number> {
  let total = 0;
  const walk = async (d: string): Promise<void> => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) {
        try {
          total += statSync(p).size;
        } catch {
          /* gone mid-walk */
        }
      }
    }
  };
  await walk(dir);
  return total;
}

/**
 * DICTATION, PUT THERE ON PURPOSE: the recogniser's environment (uv, a
 * Python 3.12 venv, parakeet-mlx) and its speech model in the cache the worker
 * reads (huggingface_hub, the worker's HF_HOME — so a token saved there is
 * used, and nothing is fetched twice). Each step is skipped when already done,
 * so a Mac that had the environment from the 3D studio only downloads the model.
 */
async function installDictation(report: (detail: string, percent?: number) => void): Promise<void> {
  const p = dictationPaths();
  report('Fetching the package manager…');
  const uv = await ensureUv({
    onProgress: (prog) => {
      if (prog.total !== undefined && prog.total > 0)
        report('Fetching the package manager…', prog.received / prog.total);
    },
  });
  if (!existsSync(p.python)) {
    report('Creating the dictation environment…');
    mkdirSync(path.dirname(p.venv), { recursive: true });
    await runUv(uv.uvPath, ['venv', p.venv, '--python', '3.12'], report);
  }
  if (!(await importsOk(p.python, DICTATION_IMPORTS))) {
    report('Installing the recogniser…');
    await runUv(
      uv.uvPath,
      ['pip', 'install', '--python', p.python, 'parakeet-mlx', 'numpy'],
      report,
    );
  }
  if (dictationModelDir() === null) {
    const repoDir = path.join(p.hfHome, 'hub', `models--${p.repo.replace('/', '--')}`);
    report('Downloading the speech model…', 0);
    const ticker = setInterval(() => {
      void folderBytes(repoDir).then((b) =>
        report('Downloading the speech model…', Math.min(0.99, b / DICTATION_MODEL_BYTES)),
      );
    }, 1000);
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(
          p.python,
          [
            '-c',
            'import sys\nfrom huggingface_hub import snapshot_download\nsnapshot_download(sys.argv[1])',
            p.repo,
          ],
          {
            env: { ...process.env, HF_HOME: p.hfHome, HF_HUB_DISABLE_PROGRESS_BARS: '1' },
            stdio: ['ignore', 'ignore', 'pipe'],
          },
        );
        let tail = '';
        child.stderr?.on('data', (c: Buffer) => {
          tail = (tail + c.toString('utf8')).slice(-1500);
        });
        child.on('error', reject);
        child.on('exit', (code) => {
          if (code === 0) resolve();
          else reject(new Error(tail.trim().split('\n').at(-1) ?? `exited with code ${code}`));
        });
      });
    } finally {
      clearInterval(ticker);
    }
  }
  if (!dictationReady()) throw new Error('the speech model did not land where dictation reads it');
}

/** The default image model, when its weights are not on this Mac yet. */
function defaultImageWeights(): ModalityModel | undefined {
  const model = defaultImageModel();
  const listed = model.weights !== undefined && model.weights.length > 0;
  if (!listed && model.mflux?.prepared === undefined) return undefined;
  return weightsPresent(model) ? undefined : model;
}

/**
 * THE IMAGE MODULE, AS THE PERSON SEES IT: the engine and the default model
 * together, asked as one question. The user (2026-11-25): the only prompt is
 * "install image generation module?", or "Repair" when part of it was
 * deleted.
 */
function imageMeta(): GenModuleMeta {
  const base = GEN_MODULE_META.image;
  const missing = defaultImageWeights();
  if (missing === undefined)
    return { ...base, ask: 'Install image generation?', action: 'Install' };
  const weights = weightsMeta(missing);
  return {
    ...base,
    blurb: `${base.blurb} ${weights.blurb}`,
    approxGB: Math.round((base.approxGB + weights.approxGB) * 10) / 10,
    ask: weights.ask ?? 'Install image generation?',
    action: weights.action ?? 'Install',
  };
}

export function createGenModulePorts(
  emit: (states: readonly GenModuleState[]) => void,
  deps: GenModulePortsDeps = {},
): GenModulePorts {
  return {
    ready: async (id) => {
      const weighted = weightsModel(id);
      if (weighted !== undefined) {
        return weighted.mflux?.prepared !== undefined
          ? adoptPrepared(weighted)
          : weightsPresent(weighted);
      }
      switch (id) {
        case 'comfy':
          return comfyEngineInstalled();
        case '3d':
          return gen3dModuleReady();
        case 'dictation':
          return dictationReady();
        default:
          return hasMarker(id);
      }
    },
    meta: (id) => {
      if (id === 'image') return imageMeta();
      const weighted = weightsModel(id);
      return weighted === undefined ? undefined : weightsMeta(weighted);
    },
    install: async (id, report) => {
      const weighted = weightsModel(id);
      if (weighted !== undefined) {
        if (weighted.mflux?.prepared !== undefined) await installPrepared(weighted, deps, report);
        else await installWeights(weighted, report);
        return;
      }
      switch (id) {
        case 'image':
        case 'audio': {
          report('Fetching the package manager…');
          const uv = await ensureUv({
            onProgress: (p) => {
              if (p.total !== undefined && p.total > 0)
                report('Fetching the package manager…', p.received / p.total);
            },
          });
          log.info('module install: uv ready', { id, source: uv.source, uvPath: uv.uvPath });
          report('Resolving packages…');
          for (const warm of warmSpecs(id, deps)) {
            const offline = await uvCached(uv.uvPath, warmUvEnv(warm));
            await runUv(uv.uvPath, buildEnvWarmArgs({ ...warm, offline }), report);
            // The job's env exactly: a pin bump's warm retires the old one.
            keepUvEnv(`${id} module`, uvStarter(uv.uvPath, uvSpawnEnv()), warmUvEnv(warm));
          }
          writeMarker(id, 'installed');
          /* ONE PROMPT. Image generation is the engine AND its default model;
             a fresh Mac pressing Install should not meet a second card for
             the weights the moment the first is done. */
          const model = id === 'image' ? defaultImageWeights() : undefined;
          if (model !== undefined) {
            if (model.mflux?.prepared !== undefined) await installPrepared(model, deps, report);
            else await installWeights(model, report);
          }
          return;
        }
        case 'comfy': {
          report('Installing ComfyUI — a clone and a Torch environment; this takes a while…');
          const res = await installEngine('comfyui');
          if (!res.success) throw new Error(res.error ?? 'ComfyUI install failed');
          return;
        }
        case '3d': {
          await warmGen3dModule(report);
          return;
        }
        case 'dictation': {
          await installDictation(report);
          return;
        }
      }
    },
    remember: (id) => {
      if (id === 'image' || id === 'audio') writeMarker(id, 'succeeded');
    },
    onInstallError: (id, raw) => log.warn('module install failed', { id, raw: raw.slice(0, 2000) }),
    emit,
  };
}

/** Read back a marker (diagnostics). */
export function readModuleMarker(id: GenModuleId): { how: string; at: string } | null {
  try {
    return JSON.parse(readFileSync(markerPath(id), 'utf8')) as { how: string; at: string };
  } catch {
    return null;
  }
}

export function createGenModules(
  emit: (states: readonly GenModuleState[]) => void,
  deps: GenModulePortsDeps = {},
) {
  return new GenModulesManager(createGenModulePorts(emit, deps));
}
