/**
 * The left panel — content switches with the rail tool, and is REPLACED by the
 * engine-download panel while that's open (a full-height left module, the user).
 * Every section runs on a REAL model (engine-generated or user-imported) — no
 * bundled placeholder. Where a stage's engine model isn't installed the panel
 * offers its download prominently rather than faking a run:
 *  - Model: image(s)/text input + geometry settings + AI model + Generate.
 *    Image input takes one-or-more UNLABELED images (TRELLIS-2 pools them —
 *    more improve accuracy).
 *  - Image: text → image (Mage-Flow), then Export / Make 3D on the result.
 *  - Segment (CubePart) / Retopo (QuadriFlow) / Texture (TRELLIS-2 re-bake):
 *    run on the loaded model; each prompts its own model download when missing.
 *  - Animate (SkinTokens rig / ARDY motion): AnimatePanel.
 */

import { sayIfRaw } from '@bobble/shared';
import type { JSX, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { Gen3dModelId, Gen3dRole } from '../../electron/gen3d/gen3d-contract';
import { ModuleCard } from '../media/ModuleCard';
import { AnimatePanel } from './AnimatePanel';
import {
  comfyOnlyModel,
  GEN_MODELS,
  IDOL_COMFY_ID,
  PIXAL3D_COMFY_ID,
  RETOPO_MODEL,
  SEGMENT_MODEL,
  TEXTURE_MODEL,
} from './data';
import { CapabilityLoop, DownloadPanel } from './gen-ui';
import { formatGb, useGen3dStore } from './gen3d-client';
import {
  IcCaretSmall,
  IcChevronRight,
  IcClose,
  IcCube,
  IcDownload,
  IcImage,
  IcModel,
  IcPencil,
  IcPlus,
  IcRetopo,
  IcSegment,
  IcTexture,
  IcUpload,
} from './icons';
import { Hint, MenuAnchor, MenuItem, Segmented, SliderRow } from './primitives';
import { estimateSeconds, formatEstimate, stageKey } from './stage-estimates';
import { currentVersion, type TripoInputMode, useTripoStore } from './store';
import { addInputImages, importModelFile, MAX_INPUT_IMAGES } from './viewer-io';

// ── shared bits ───────────────────────────────────────────────────────────

function PanelHeader({
  icon,
  title,
}: {
  readonly icon: ReactNode;
  readonly title: string;
}): JSX.Element {
  return (
    <div className="tp-panel-header">
      <span className="tp-panel-header-icon">{icon}</span>
      {title}
    </div>
  );
}

function GenerateButton({
  label,
  disabled,
  testid,
  onClick,
}: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly testid?: string;
  readonly onClick?: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="tp-btn-primary"
      disabled={disabled}
      data-testid={testid}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

/** A download call-to-action button styled as the primary action for a stage
 * whose engine model isn't installed — opens the download panel focused on it.
 * (A stage never shows a runnable-looking button before it can actually run.) */
function DownloadCta({
  modelId,
  label,
  sizeBytes,
  testid,
}: {
  readonly modelId: Gen3dModelId;
  readonly label: string;
  readonly sizeBytes: number;
  readonly testid?: string;
}): JSX.Element {
  const open = useGen3dStore((s) => s.setDownloadPromptOpen);
  return (
    <button
      type="button"
      className="tp-btn-primary tp-btn-primary-dl"
      data-testid={testid}
      onClick={() => open(true, modelId)}
    >
      <IcDownload size={15} />
      Download {label}
      {sizeBytes > 0 ? ` · ${formatGb(sizeBytes)}` : ''}
    </button>
  );
}

/** "Engine · <name>" row — names the real model that backs this stage. */
function EngineRow({ name }: { readonly name: string }): JSX.Element {
  return (
    <div className="tp-engine-row" data-testid="tp-engine-row">
      <span className="tp-field-label">Model</span>
      <span className="tp-engine-name">{name}</span>
    </div>
  );
}

/** The "this stage needs its model" card: the capability loop + a download
 * button. Prominent, not a footnote. */
function StageNeedsModel({
  capability,
  modelId,
}: {
  readonly capability: Gen3dRole;
  readonly modelId: Gen3dModelId;
}): JSX.Element | null {
  const model = useGen3dStore((s) => s.models.find((m) => m.id === modelId));
  const open = useGen3dStore((s) => s.setDownloadPromptOpen);
  if (model === undefined) return null;
  return (
    <button
      type="button"
      className="tp-needs-model"
      data-testid={`tp-needs-${modelId}`}
      onClick={() => open(true, modelId)}
    >
      <div className="tp-needs-loop">
        <CapabilityLoop role={capability} />
      </div>
      <div className="tp-needs-body">
        <span className="tp-needs-title">Runs on {model.label}</span>
        <span className="tp-needs-sub">
          Download{model.sizeBytes > 0 ? ` (${formatGb(model.sizeBytes)})` : ''} to enable this
          stage.
        </span>
      </div>
      <IcDownload size={16} />
    </button>
  );
}

/** Hidden-file-input Upload button: imports a 3D model exactly like drag-drop. */
function UploadModelButton(): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="tp-btn-quiet"
        data-testid="tp-upload-model-btn"
        onClick={() => inputRef.current?.click()}
      >
        <IcUpload size={15} />
        Upload 3D Model
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".glb,.gltf,.obj,.stl"
        style={{ display: 'none' }}
        data-testid="tp-upload-model-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file !== undefined) void importModelFile(file);
          e.target.value = '';
        }}
      />
    </>
  );
}

// ── Generate Model panel ──────────────────────────────────────────────────

/** Image→3D input: one-or-more UNLABELED images with live thumbnails. One
 * image = single image→3D; more = multi-image conditioning (TRELLIS pools
 * them, more improve accuracy). Files come via the picker or a drop. */
function ImagesZone(): JSX.Element {
  const genImages = useTripoStore((s) => s.genImages);
  const set = useTripoStore((s) => s.set);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = () => inputRef.current?.click();
  const remove = (path: string) => {
    const img = genImages.find((i) => i.path === path);
    if (img !== undefined) URL.revokeObjectURL(img.url);
    set(
      'genImages',
      genImages.filter((i) => i.path !== path),
    );
  };

  const hiddenInput = (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
      multiple
      style={{ display: 'none' }}
      data-testid="tp-image-input"
      onChange={(e) => {
        if (e.target.files !== null) addInputImages(Array.from(e.target.files));
        e.target.value = '';
      }}
    />
  );

  if (genImages.length === 0) {
    return (
      <>
        <button
          type="button"
          className="tp-dropzone"
          data-testid="tp-dropzone"
          data-picked={false}
          onClick={openPicker}
        >
          {/* The tip bulb is gone — the user: "no lightbulb next to the image svg in
              the 'drag and drop' area". It sat beside the drop zone's own icon
              as a second, smaller glyph competing with it, to deliver advice
              ("clean background, single subject") that only appeared if you
              hovered the thing you were about to click. */}
          <IcImage size={26} />
          <div className="tp-dropzone-title">Choose or drop image(s)</div>
          <div className="tp-dropzone-sub">One image works. More views improve accuracy.</div>
        </button>
        {hiddenInput}
      </>
    );
  }

  return (
    <div className="tp-images" data-testid="tp-images">
      <div className="tp-images-grid">
        {genImages.map((img) => (
          <div className="tp-image-tile" key={img.path} title={img.name}>
            <img src={img.url} alt={img.name} />
            <button
              type="button"
              className="tp-image-remove"
              aria-label={`Remove ${img.name}`}
              onClick={() => remove(img.path)}
            >
              <IcClose size={11} />
            </button>
          </div>
        ))}
        {genImages.length < MAX_INPUT_IMAGES ? (
          <button
            type="button"
            className="tp-image-add"
            data-testid="tp-image-add"
            onClick={openPicker}
          >
            <IcPlus size={18} />
            <span>Add</span>
          </button>
        ) : null}
      </div>
      <p className="tp-images-hint">
        {genImages.length === 1
          ? 'Single image → 3D. Add more views to improve accuracy.'
          : `${genImages.length} views → multi-image 3D (up to ${MAX_INPUT_IMAGES}; more improve accuracy).`}
      </p>
      {hiddenInput}
    </div>
  );
}

const INPUT_TABS: readonly { id: TripoInputMode; icon: ReactNode; hint: string }[] = [
  { id: 'image', icon: <IcCube size={16} />, hint: 'Image(s) to 3D' },
  { id: 'text', icon: <IcPencil size={16} />, hint: 'Text to 3D' },
];

function UploadZone(): JSX.Element {
  const inputMode = useTripoStore((s) => s.inputMode);
  const set = useTripoStore((s) => s.set);
  const prompt = useTripoStore((s) => s.prompt);

  return (
    <div className="tp-input-card" data-testid="tp-input-card">
      <div className="tp-input-tabs">
        {INPUT_TABS.map((t) => (
          <Hint key={t.id} text={t.hint}>
            <button
              type="button"
              className="tp-input-tab"
              data-active={inputMode === t.id}
              data-testid={`tp-input-tab-${t.id}`}
              onClick={() => set('inputMode', t.id)}
            >
              {t.icon}
            </button>
          </Hint>
        ))}
      </div>

      {inputMode === 'image' ? <ImagesZone /> : null}

      {inputMode === 'text' ? (
        <div className="tp-textmode">
          <textarea
            className="tp-prompt"
            data-testid="tp-prompt"
            placeholder="Describe your model… e.g. a weathered bronze astrolabe with engraved constellations"
            value={prompt}
            onChange={(e) => set('prompt', e.target.value)}
            rows={4}
          />
          <div className="tp-prompt-foot">
            <span>{prompt.length}/1024</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function GeoAccordion(): JSX.Element {
  const open = useTripoStore((s) => s.geoTexOpen);
  const set = useTripoStore((s) => s.set);
  const faceLimit = useTripoStore((s) => s.faceLimit);
  const topology = useTripoStore((s) => s.topology);
  const symmetry = useTripoStore((s) => s.symmetry);

  return (
    <div className="tp-accordion" data-open={open}>
      <button
        type="button"
        className="tp-accordion-head"
        data-testid="tp-geotex-head"
        onClick={() => set('geoTexOpen', !open)}
      >
        <div className="tp-accordion-titles">
          <span className="tp-accordion-title">Geometry</span>
          <span className="tp-accordion-sub">Face limit · topology · symmetry</span>
        </div>
        <span className="tp-accordion-caret">
          <IcChevronRight size={15} />
        </span>
      </button>
      {open ? (
        <div className="tp-accordion-body" data-testid="tp-geotex-body">
          <SliderRow
            label="Face limit"
            value={faceLimit}
            display={faceLimit >= 100 ? 'Adaptive' : `${faceLimit}K`}
            min={2}
            max={100}
            onChange={(v) => set('faceLimit', v)}
          />
          <div className="tp-field-row">
            <span className="tp-field-label">Topology</span>
            <Segmented
              size="sm"
              options={[
                { id: 'triangle', label: 'Triangle' },
                { id: 'quad', label: 'Quad' },
              ]}
              value={topology}
              onChange={(v) => set('topology', v)}
            />
          </div>
          <div className="tp-field-row">
            <span className="tp-field-label">Symmetry</span>
            <Segmented
              size="sm"
              options={[
                { id: 'auto', label: 'Auto' },
                { id: 'on', label: 'On' },
                { id: 'off', label: 'Off' },
              ]}
              value={symmetry}
              onChange={(v) => set('symmetry', v)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AiModelSelect(): JSX.Element {
  const genModel = useTripoStore((s) => s.genModel);
  const toggleMenu = useTripoStore((s) => s.toggleMenu);
  const closeMenus = useTripoStore((s) => s.closeMenus);
  const set = useTripoStore((s) => s.set);
  const openMenu = useTripoStore((s) => s.openMenu);
  const current = GEN_MODELS.find((m) => m.id === genModel) ?? GEN_MODELS[0];
  if (current === undefined) return <div />;

  return (
    <div className="tp-section">
      <div className="tp-section-title">AI Model</div>
      <MenuAnchor
        id="genmodel"
        placement="top-start"
        className="tp-anchor-block"
        trigger={
          <button
            type="button"
            className="tp-model-select"
            data-testid="tp-genmodel-btn"
            onClick={() => toggleMenu('genmodel')}
          >
            <span className="tp-model-titles">
              <span className="tp-model-name">{current.label}</span>
              <span className="tp-model-hint">{current.hint}</span>
            </span>
            <span className="tp-model-caret" data-open={openMenu === 'genmodel'}>
              <IcCaretSmall size={13} />
            </span>
          </button>
        }
        menu={GEN_MODELS.map((m) => (
          <MenuItem
            key={m.id}
            label={m.label}
            hint={m.hint}
            checked={m.id === genModel}
            testid={`tp-genmodel-${m.id}`}
            onClick={() => {
              set('genModel', m.id);
              closeMenus();
            }}
          />
        ))}
      />
    </div>
  );
}

function ModelPanel(): JSX.Element {
  const inputMode = useTripoStore((s) => s.inputMode);
  const prompt = useTripoStore((s) => s.prompt);
  const genImages = useTripoStore((s) => s.genImages);
  const genResolution = useTripoStore((s) => s.genResolution);
  const genFinish = useTripoStore((s) => s.genFinish);
  const genRefine = useTripoStore((s) => s.genRefine);
  const genTextureSize = useTripoStore((s) => s.genTextureSize);
  const genModel = useTripoStore((s) => s.genModel);
  const faceLimit = useTripoStore((s) => s.faceLimit);
  const set = useTripoStore((s) => s.set);

  const engineReady = useGen3dStore((s) => s.engineReady);
  const models = useGen3dStore((s) => s.models);
  const resolutions = useGen3dStore((s) => s.resolutions);
  const job = useGen3dStore((s) => s.job);
  const generate = useGen3dStore((s) => s.generate);
  const openDownload = useGen3dStore((s) => s.setDownloadPromptOpen);

  const installed = (id: Gen3dModelId): boolean =>
    models.find((m) => m.id === id)?.installed === true;
  // Geometry is TRELLIS-2 (image→3D); a text prompt goes through Mage-Flow first.
  // ComfyUI's native TRELLIS.2 is geometry too — from a picture, with no engine.
  const comfy = useGen3dStore((s) => s.comfy);
  // Pixal3D and Idol are ComfyUI's models only — the engine has no port of
  // them — so picking one routes a picture there whatever else is installed.
  // Their weights are their own; a run without them lands on the Download card.
  const pixal = comfyOnlyModel(genModel);
  const engineGeometry = engineReady && installed('trellis2') && !pixal;
  // Pixal3D needs the runtime; its weights arrive through the card below — a
  // run asks for them, and Download continues that same run.
  const comfyGeometry = pixal ? comfy?.runtimeReady === true : comfy?.ready === true;
  const geometryReady = engineGeometry || comfyGeometry;
  const canRunReal =
    (inputMode === 'text' ? engineGeometry && installed('mageflow') : geometryReady) === true;
  const busy = job !== null && !job.done;
  const startError = useGen3dStore((s) => s.startError);
  /** The first model this run needs and does not have. */
  const missingModel: Gen3dModelId = !geometryReady ? 'trellis2' : 'mageflow';
  /** Hi3D runs only on the engine's own TRELLIS path, and only when it is here. */
  const refineAvailable = engineGeometry && installed('hi3d');
  const refineOn = refineAvailable && genRefine;
  const hi3dBytes = models.find((m) => m.id === 'hi3d')?.sizeBytes ?? 0;
  const missingInput =
    (inputMode === 'text' && prompt.trim().length === 0) ||
    (inputMode === 'image' && genImages.length === 0);

  const onGenerate = () => {
    // Without the models, Generate is the DOWNLOAD path — never a fake run. Aim
    // the download panel at the first missing model for this input.
    if (!geometryReady) {
      openDownload(true, 'trellis2');
      return;
    }
    if (inputMode === 'text' && (!engineGeometry || !installed('mageflow'))) {
      openDownload(true, engineGeometry ? 'mageflow' : 'trellis2');
      return;
    }
    if (missingInput) return;
    void generate({
      kind: inputMode === 'text' ? 'text' : 'image',
      // A picture with no engine goes to ComfyUI; the engine keeps its own jobs.
      ...(inputMode === 'image' && !engineGeometry ? { engine: 'comfy' as const } : {}),
      ...(inputMode === 'text' ? { prompt: prompt.trim() } : {}),
      ...(inputMode === 'image' ? { imagePaths: genImages.map((i) => i.path) } : {}),
      resolution: genResolution,
      model: comfyOnlyModel(genModel) ? genModel : 'trellis2',
      texture: genFinish !== 'grey',
      finish: genFinish,
      ...(genFinish !== 'grey' ? { textureSize: genTextureSize } : {}),
      // Face limit, in thousands; the top of the slider means Adaptive (0 →
      // worker default). Read by the panel and now actually sent.
      faceBudget: faceLimit >= 100 ? 0 : faceLimit * 1000,
      // Hi3D between geometry and texture: the engine's default chain.
      refine: refineOn,
    });
  };

  /* Text -> image -> geometry -> texture is minutes, and the resolution
     control multiplies it. Saying so on the button is the difference between a
     considered choice and a surprise. */
  const genMemoryBytes = useTotalMemoryBytes();
  const generateEstimate = formatEstimate(
    estimateSeconds({ key: `generate:${genResolution}`, totalMemoryBytes: genMemoryBytes }),
  );
  const generateLabel =
    generateEstimate === null ? 'Generate Model' : `Generate Model · ${generateEstimate}`;

  return (
    <>
      <PanelHeader icon={<IcModel size={17} />} title="Generate Model" />
      <div className="tp-panel-scroll pd-scroll">
        <UploadZone />
        <div className="tp-section-title">Settings</div>
        <div className="tp-field-row">
          <span className="tp-field-label">Resolution</span>
          <Segmented
            size="sm"
            testid="tp-resolution"
            options={[
              { id: 'low', label: String(resolutions.low) },
              { id: 'medium', label: String(resolutions.medium) },
              {
                id: 'high',
                label: String(resolutions.high),
                // 1536^3 is 27x the voxels of 512 and 3.4x of 1024. Upstream
                // quotes ~60s for it on an H100; the honest answer for a Mac is
                // that it does not finish in a usable time, and offering it
                // anyway spends the user's afternoon to find that out.
                disabled: true,
                hint: 'Too heavy for this machine. Use 1024.',
              },
            ]}
            value={genResolution}
            onChange={(v) => set('genResolution', v)}
          />
        </div>
        {/* Grey / Color / PBR — how far the model is finished. The user
            (2026-09-15): "add a setting for Grey/Color/PBR". Grey is the
            shape alone (what Auto-texture off used to mean), Color the
            painted base colour, PBR the full material. */}
        <div className="tp-field-row">
          <span className="tp-field-label">Finish</span>
          <Segmented
            size="sm"
            testid="tp-finish"
            options={[
              { id: 'grey', label: 'Grey', hint: 'Shape only — the quickest model.' },
              { id: 'color', label: 'Color', hint: 'Painted colour, no metal or roughness.' },
              { id: 'pbr', label: 'PBR', hint: 'Full material: colour, metal, roughness.' },
            ]}
            value={genFinish}
            onChange={(v) => set('genFinish', v)}
          />
        </div>
        {/* Hi3D between geometry and texture — the default chain (the user,
            2026-11-27). It sharpens the SURFACE from the same picture; it does
            not repair a wrong shape, so it can be switched off per model. */}
        {engineGeometry ? (
          <div className="tp-field-row">
            <span className="tp-field-label">Surface</span>
            {refineAvailable ? (
              <Segmented
                size="sm"
                testid="tp-refine"
                options={[
                  {
                    id: 'refine',
                    label: 'Refine',
                    hint: 'Hi3D rebuilds the surface in finer detail before painting.',
                  },
                  { id: 'raw', label: 'As made', hint: 'TRELLIS’s surface, quicker.' },
                ]}
                value={genRefine ? 'refine' : 'raw'}
                onChange={(v) => set('genRefine', v === 'refine')}
              />
            ) : (
              <button
                type="button"
                className="tp-btn-tonal tp-btn-inline"
                data-testid="tp-refine-download"
                onClick={() => openDownload(true, 'hi3d')}
              >
                <IcDownload size={14} />
                Hi3D refine
                {hi3dBytes > 0 ? ` · ${formatGb(hi3dBytes)}` : ''}
              </button>
            )}
          </div>
        ) : null}
        {genFinish !== 'grey' ? (
          <div className="tp-field-row">
            <span className="tp-field-label">Texture size</span>
            <Segmented
              size="sm"
              testid="tp-texture-size"
              options={[
                { id: '1024', label: '1K' },
                { id: '2048', label: '2K' },
                { id: '4096', label: '4K' },
              ]}
              value={String(genTextureSize)}
              onChange={(v) => set('genTextureSize', Number(v) as 1024 | 2048 | 4096)}
            />
          </div>
        ) : null}
        <GeoAccordion />
        <AiModelSelect />
        {/* Pixal3D's own weights, once a run has asked for them: the same
            download-then-continue card the video studio shows for a model. */}
        {pixal ? (
          <ModuleCard
            id={`weights:${genModel === 'idol' ? IDOL_COMFY_ID : PIXAL3D_COMFY_ID}`}
            place="studio"
          />
        ) : null}
      </div>
      <div className="tp-panel-foot">
        {/* A refused request has no job, so nothing else would ever mention it. */}
        {startError !== null ? (
          <p className="tp-stage-warn" data-testid="tp-start-error">
            {sayIfRaw(startError, 'generate')}
          </p>
        ) : null}
        {canRunReal ? (
          <GenerateButton
            label={busy ? 'Generating…' : generateLabel}
            disabled={busy || missingInput}
            testid="tp-generate-btn"
            onClick={onGenerate}
          />
        ) : (
          <DownloadCta
            modelId={missingModel}
            label={missingModel === 'mageflow' ? 'Mage-Flow' : 'TRELLIS-2'}
            sizeBytes={models.find((m) => m.id === missingModel)?.sizeBytes ?? 0}
            testid="tp-generate-btn"
          />
        )}
      </div>
    </>
  );
}

// ── Image panel (text → image, then Export / Make 3D) ─────────────────────

function ImagePanel(): JSX.Element {
  const [ratio, setRatio] = useState<'1:1' | '16:9' | '9:16'>('1:1');
  const [prompt, setPrompt] = useState('');
  const [editPrompt, setEditPrompt] = useState('');
  const genResolution = useTripoStore((s) => s.genResolution);
  const genFinish = useTripoStore((s) => s.genFinish);
  const genModel = useTripoStore((s) => s.genModel);
  const set = useTripoStore((s) => s.set);
  // Every image this session made, so an EDIT can be compared against what it
  // came from and Make 3D acts on whichever one the user settled on. Reading
  // the live job's artifact instead (what this panel used to do) meant the
  // image vanished the moment another job started, and an edit would have
  // silently replaced the only copy.
  const imageVersions = useTripoStore((s) => s.imageVersions);
  const imageIndex = useTripoStore((s) => s.imageIndex);
  const engineReady = useGen3dStore((s) => s.engineReady);
  const models = useGen3dStore((s) => s.models);
  const job = useGen3dStore((s) => s.job);
  const generate = useGen3dStore((s) => s.generate);
  const openDownload = useGen3dStore((s) => s.setDownloadPromptOpen);

  const mageReady = engineReady && models.find((m) => m.id === 'mageflow')?.installed === true;
  const editReady = engineReady && models.find((m) => m.id === 'mageflow-edit')?.installed === true;
  const trellisInstalled = models.find((m) => m.id === 'trellis2')?.installed === true;
  const busy = job !== null && !job.done;
  const startError = useGen3dStore((s) => s.startError);
  const current = imageVersions[Math.min(imageIndex, imageVersions.length - 1)] ?? null;
  const resultImage = current?.path ?? null;
  const pdUrl = (p: string): string =>
    `pd-file://f${p.split('/').map(encodeURIComponent).join('/')}`;

  const exportImage = () => {
    if (resultImage === null) return;
    const a = document.createElement('a');
    a.href = pdUrl(resultImage);
    a.download = resultImage.split('/').pop() ?? 'image.png';
    a.click();
  };

  const runEdit = () => {
    if (resultImage === null || editPrompt.trim().length === 0) return;
    if (!editReady) {
      openDownload(true, 'mageflow-edit');
      return;
    }
    void generate({
      kind: 'text',
      prompt: editPrompt.trim(),
      resolution: genResolution,
      texture: genFinish !== 'grey',
      imageOnly: true,
      editFrom: resultImage,
    });
  };

  const mageSize = models.find((m) => m.id === 'mageflow')?.sizeBytes ?? 0;

  return (
    <>
      <PanelHeader icon={<IcImage size={17} />} title="Image for 3D" />
      <div className="tp-panel-scroll pd-scroll">
        <div className="tp-card tp-card-pad">
          <textarea
            className="tp-prompt"
            data-testid="tp-image-prompt"
            placeholder="Describe the image to generate… it becomes the input for 3D"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <div className="tp-prompt-foot">
            <span>{prompt.length}/800</span>
          </div>
        </div>
        <div className="tp-field-row">
          <span className="tp-field-label">Aspect ratio</span>
          <Segmented
            size="sm"
            options={[
              { id: '1:1', label: '1:1' },
              { id: '16:9', label: '16:9' },
              { id: '9:16', label: '9:16' },
            ]}
            value={ratio}
            onChange={setRatio}
          />
        </div>
        {resultImage !== null ? (
          <div className="tp-image-result" data-testid="tp-image-result">
            <div className="tp-section-title">
              {current?.label ?? 'Generated image'}
              {imageVersions.length > 1 ? (
                <span className="tp-image-count">
                  {' '}
                  {imageIndex + 1}/{imageVersions.length}
                </span>
              ) : null}
            </div>
            {/* Full-width, not a thumbnail: this is the image the user has to
                judge before spending minutes turning it into geometry. */}
            <img
              className="tp-image-result-full"
              data-testid="tp-image-preview"
              src={pdUrl(resultImage)}
              alt={current?.label ?? 'Generated'}
            />
            {imageVersions.length > 1 ? (
              <div className="tp-image-steps" data-testid="tp-image-steps">
                <button
                  type="button"
                  className="tp-btn-quiet"
                  data-testid="tp-image-prev"
                  disabled={imageIndex === 0}
                  onClick={() => set('imageIndex', Math.max(0, imageIndex - 1))}
                >
                  ‹ Previous
                </button>
                <button
                  type="button"
                  className="tp-btn-quiet"
                  data-testid="tp-image-next"
                  disabled={imageIndex >= imageVersions.length - 1}
                  onClick={() =>
                    set('imageIndex', Math.min(imageVersions.length - 1, imageIndex + 1))
                  }
                >
                  Next ›
                </button>
              </div>
            ) : null}

            {/* EDIT before committing to 3D. */}
            <div className="tp-field-col">
              <span className="tp-field-label">Edit this image</span>
              <input
                className="tp-text-input"
                data-testid="tp-image-edit-prompt"
                placeholder="e.g. make the dinosaur bright blue"
                value={editPrompt}
                onChange={(e) => setEditPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !busy) runEdit();
                }}
              />
              <button
                type="button"
                className="tp-btn-quiet"
                data-testid="tp-image-edit-btn"
                disabled={busy || editPrompt.trim().length === 0}
                onClick={runEdit}
              >
                <IcPencil size={14} />
                {busy ? 'Working…' : editReady ? 'Apply edit' : 'Get the edit model'}
              </button>
            </div>

            <div className="tp-image-result-actions">
              <button
                type="button"
                className="tp-btn-quiet"
                data-testid="tp-image-export"
                onClick={exportImage}
              >
                <IcDownload size={14} />
                Export image
              </button>
              {/* TONAL, not a second accent fill. "Generate Image" in the panel
                  foot is what this panel is FOR and keeps the one accent-filled
                  primary; "Make 3D" is the hand-off to the next stage, and two
                  accent CTAs side by side (measured: 2 on this panel) is the
                  panel refusing to say which one it wants. */}
              <button
                type="button"
                className="tp-btn-tonal tp-btn-inline"
                data-testid="tp-image-make3d"
                disabled={!trellisInstalled}
                onClick={() => {
                  if (!trellisInstalled) {
                    openDownload(true, 'trellis2');
                    return;
                  }
                  void generate({
                    kind: 'image',
                    imagePaths: [resultImage],
                    resolution: genResolution,
                    model: comfyOnlyModel(genModel) ? genModel : 'trellis2',
                    texture: genFinish !== 'grey',
                    finish: genFinish,
                  });
                }}
              >
                <IcCube size={14} />
                Make 3D
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <div className="tp-panel-foot">
        {startError !== null ? (
          <p className="tp-stage-warn" data-testid="tp-start-error">
            {sayIfRaw(startError, 'generate')}
          </p>
        ) : null}
        {mageReady ? (
          <GenerateButton
            label={busy ? 'Generating…' : 'Generate Image'}
            disabled={busy || prompt.trim().length === 0}
            testid="tp-image-generate-btn"
            onClick={() =>
              void generate({
                kind: 'text',
                prompt: prompt.trim(),
                resolution: genResolution,
                texture: genFinish !== 'grey',
                imageOnly: true,
              })
            }
          />
        ) : (
          <DownloadCta
            modelId="mageflow"
            label="Mage-Flow"
            sizeBytes={mageSize}
            testid="tp-image-generate-btn"
          />
        )}
      </div>
    </>
  );
}

// ── Segment / Retopo / Texture panels (run on the loaded model) ───────────

/**
 * Shared stage panel. It's aware of what's in the viewport AND whether its
 * engine model is installed:
 *  - engine missing → a prominent "runs on <Model>" download card + a Download
 *    button as the footer action (never a runnable-looking button that can't).
 *  - installed, nothing loaded → invite generate/upload/drop.
 *  - installed + model loaded → the real Target row + the run button.
 */
/**
 * The machine's RAM, for the time estimates. Fetched once and shared — every
 * panel wants it and it never changes while the app is open.
 */
let cachedMemoryBytes: number | null = null;

function useTotalMemoryBytes(): number {
  const [bytes, setBytes] = useState(cachedMemoryBytes ?? 0);
  useEffect(() => {
    if (cachedMemoryBytes !== null) return;
    void window.piDesktop
      .invoke('app:get-info', undefined)
      .then((i) => {
        cachedMemoryBytes = i.totalMemoryBytes;
        setBytes(i.totalMemoryBytes);
      })
      .catch(() => undefined);
  }, []);
  return bytes;
}

function StagePanel({
  icon,
  title,
  engine,
  engineId,
  capability,
  runLabel,
  runTestid,
  emptyCopy,
  children,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly engine: string;
  readonly engineId: Gen3dModelId;
  readonly capability: Gen3dRole;
  readonly runLabel: string;
  readonly runTestid: string;
  readonly emptyCopy: string;
  readonly children?: ReactNode;
}): JSX.Element {
  const loadedAssetId = useTripoStore((s) => s.loadedAssetId);
  const assets = useTripoStore((s) => s.assets);
  const engineReady = useGen3dStore((s) => s.engineReady);
  const models = useGen3dStore((s) => s.models);
  const runStageEngine = useGen3dStore((s) => s.runStage);
  const job = useGen3dStore((s) => s.job);
  const loaded = assets.find((a) => a.id === loadedAssetId);
  const version = loaded === undefined ? undefined : currentVersion(loaded);
  const engineModel = models.find((m) => m.id === engineId);
  const engineInstalled = engineReady && engineModel?.installed === true;
  const targetQuads = useTripoStore((s) => s.faceLimit);
  const retopoMode = useTripoStore((s) => s.retopoMode);
  const imageVersions = useTripoStore((s) => s.imageVersions);
  const imageIndex = useTripoStore((s) => s.imageIndex);
  const genResolution = useTripoStore((s) => s.genResolution);
  const genTextureSize = useTripoStore((s) => s.genTextureSize);
  const genFinish = useTripoStore((s) => s.genFinish);

  const op = capability as 'segment' | 'retopo' | 'texture' | 'rig';
  const busy = job !== null && !job.done;
  // A version can only feed a stage op if its bytes exist on disk — a version
  // restored from a previous session without a path cannot be re-processed.
  const onDisk = version?.diskPath !== undefined;

  /*
   * TEXTURING A MODEL THAT HAS NO COLOURS OF ITS OWN.
   *
   * The stage re-bakes the voxel colour field a GENERATION saved beside its
   * mesh, so an imported model has nothing to re-bake. TRELLIS.2 can paint any
   * mesh from a reference image instead, and the picture the user already has
   * open in the Image tool is the obvious reference — so it is offered rather
   * than asked for. The engine prefers real colours when they exist and only
   * falls back to the image, so passing it is always safe.
   */
  const totalMemoryBytes = useTotalMemoryBytes();
  const reference = imageVersions[Math.min(imageIndex, imageVersions.length - 1)];
  const needsReference = op === 'texture' && loaded?.source === 'imported';
  const missingReference = needsReference && reference === undefined;
  const runnable = onDisk && !missingReference;

  /* WHAT THIS WILL COST THE USER, before they commit to it. A segment run is
     ten minutes; the button said only "Segment Parts". */
  const estimate = formatEstimate(
    estimateSeconds({
      key: stageKey(op, { painting: needsReference, quick: retopoMode === 'quick' }),
      totalMemoryBytes,
      faces: version?.faces,
    }),
  );
  const runLabelWithCost = estimate === null ? runLabel : `${runLabel} · ${estimate}`;

  let footer: ReactNode;
  if (!engineInstalled) {
    footer = (
      <DownloadCta
        modelId={engineId}
        label={engine}
        sizeBytes={engineModel?.sizeBytes ?? 0}
        testid={runTestid}
      />
    );
  } else if (loaded === undefined || !runnable || busy) {
    footer = (
      <GenerateButton label={busy ? 'Running…' : runLabelWithCost} disabled testid={runTestid} />
    );
  } else {
    footer = (
      <GenerateButton
        label={runLabelWithCost}
        testid={runTestid}
        onClick={() => {
          if (version?.diskPath === undefined) return;
          void runStageEngine(
            op,
            version.diskPath,
            { assetId: loaded.id, versionId: version.id, op },
            op === 'retopo'
              ? { targetQuads: targetQuads * 1000, method: retopoMode }
              : // Texturing re-bakes from the colours the GENERATION saved, so
                // point the engine at this asset's root version — a mesh that
                // has since been retopologised sits in a different job dir.
                // `imagePath` is the fallback for a mesh that has no colours at
                // all; the engine uses it only when it finds no voxel field.
                op === 'texture'
                ? {
                    sourcePath: loaded.versions[0]?.diskPath,
                    ...(reference !== undefined ? { imagePath: reference.path } : {}),
                    resolution: genResolution,
                    textureSize: genTextureSize,
                    // A texture is never grey; the panel's Finish decides colour or PBR.
                    finish: genFinish === 'color' ? 'color' : 'pbr',
                  }
                : undefined,
          );
        }}
      />
    );
  }

  return (
    <>
      <PanelHeader icon={icon} title={title} />
      <div className="tp-panel-scroll pd-scroll">
        <EngineRow name={engine} />
        {!engineInstalled ? <StageNeedsModel capability={capability} modelId={engineId} /> : null}
        {loaded !== undefined ? (
          <>
            <div className="tp-engine-row" data-testid="tp-stage-target">
              <span className="tp-field-label">Target</span>
              <span className="tp-engine-name">
                {loaded.name}
                {version !== undefined && version.op !== 'source' ? (
                  <span className="tp-stage-target-version"> · {version.label}</span>
                ) : null}
              </span>
            </div>
            {!onDisk ? (
              <p className="tp-stage-warn" data-testid="tp-stage-unrunnable">
                This version has no file on disk (restored from a previous session), so it can't be
                re-processed. Load a newer version or re-import the model.
              </p>
            ) : null}
            {needsReference ? (
              <div className="tp-engine-row" data-testid="tp-texture-reference">
                <span className="tp-field-label">Reference image</span>
                <span className="tp-engine-name">{reference?.label ?? 'None yet'}</span>
              </div>
            ) : null}
            {missingReference ? (
              <p className="tp-stage-warn" data-testid="tp-stage-needs-reference">
                An imported model carries no colours to re-bake, so texturing paints it from a
                reference image. Make or drop one in the Image tool first.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="tp-select-copy" data-testid="tp-stage-empty-copy">
              {emptyCopy}
            </p>
            <UploadModelButton />
          </>
        )}
        {children}
      </div>
      <div className="tp-panel-foot">{footer}</div>
    </>
  );
}

const STAGE_EMPTY = 'Generate a model, pick one from Assets, or drop a file.';

function SegmentPanel(): JSX.Element {
  const parts = useTripoStore((s) => s.segmentParts);
  return (
    <StagePanel
      icon={<IcSegment size={17} />}
      title="Segmentation"
      engine={SEGMENT_MODEL}
      engineId="cubepart"
      capability="segment"
      runLabel="Segment Parts"
      runTestid="tp-segment-btn"
      emptyCopy={STAGE_EMPTY}
    >
      {parts.length > 0 ? (
        <div className="tp-parts-list" data-testid="tp-parts-list">
          <div className="tp-section-title">Parts</div>
          {parts.map((p, i) => (
            <div key={p} className="tp-part-row" data-part={i}>
              <span className="tp-part-swatch" data-part={i} />
              {p}
            </div>
          ))}
        </div>
      ) : null}
    </StagePanel>
  );
}

function RetopoPanel(): JSX.Element {
  const retopoMode = useTripoStore((s) => s.retopoMode);
  const set = useTripoStore((s) => s.set);
  /*
   * A QUICK MODE. The user (2026-09-15), watching a remesh pass eight minutes:
   * "remeshing should be a quick process … attempt to find a faster
   * alternative for a 'quick mode'". The quad remesh is QuadriFlow on a closed
   * surface — 46 s on a 186k-face jet at full priority, 200 s at low power,
   * far longer with a generation beside it. The quick mode thins the mesh's
   * own triangles instead (0.1 s) and keeps the texture bake: 7.6 s end to
   * end. Triangles, not quads, which is what the label says.
   */
  return (
    <StagePanel
      icon={<IcRetopo size={17} />}
      title="Retopology"
      engine={RETOPO_MODEL}
      engineId="autoremesher"
      capability="retopo"
      runLabel={retopoMode === 'quick' ? 'Make Low-Poly' : 'Start Retopology'}
      runTestid="tp-retopo-btn"
      emptyCopy={STAGE_EMPTY}
    >
      <div className="tp-field-row" data-testid="tp-retopo-mode">
        <span className="tp-field-label">Mode</span>
        <Segmented
          size="sm"
          testid="tp-retopo-mode-seg"
          options={[
            { id: 'quick', label: 'Quick', hint: 'Triangles, seconds — thins the mesh you have.' },
            { id: 'quads', label: 'Quads', hint: 'A clean quad surface — a minute or more.' },
          ]}
          value={retopoMode}
          onChange={(v) => set('retopoMode', v)}
        />
      </div>
      <p className="tp-select-copy" data-testid="tp-retopo-mode-copy">
        {retopoMode === 'quick'
          ? 'Keeps the model\u2019s own triangles and thins them to the face limit — seconds, texture kept.'
          : 'Rebuilds the surface as clean quads (QuadriFlow) — a minute or more, longest in Low power.'}
      </p>
    </StagePanel>
  );
}

function TexturePanel(): JSX.Element {
  const genFinish = useTripoStore((s) => s.genFinish);
  const genTextureSize = useTripoStore((s) => s.genTextureSize);
  const set = useTripoStore((s) => s.set);
  // The stage shares the generation's Finish (a texture is never grey, so the
  // choice here is Color or PBR) and its atlas size, so what a re-texture
  // writes is the same thing a generation would have.
  const finish = genFinish === 'color' ? 'color' : 'pbr';
  return (
    <StagePanel
      icon={<IcTexture size={17} />}
      title="Texture"
      engine={TEXTURE_MODEL}
      engineId="trellis2"
      capability="texture"
      runLabel="Generate Texture"
      runTestid="tp-texture-btn"
      emptyCopy={STAGE_EMPTY}
    >
      <div className="tp-field-row" data-testid="tp-texture-finish">
        <span className="tp-field-label">Finish</span>
        <Segmented
          size="sm"
          testid="tp-texture-finish-seg"
          options={[
            { id: 'color', label: 'Color', hint: 'Painted colour, no metal or roughness.' },
            { id: 'pbr', label: 'PBR', hint: 'Full material: colour, metal, roughness.' },
          ]}
          value={finish}
          onChange={(v) => set('genFinish', v)}
        />
      </div>
      <div className="tp-field-row">
        <span className="tp-field-label">Texture size</span>
        <Segmented
          size="sm"
          testid="tp-texture-stage-size"
          options={[
            { id: '1024', label: '1K' },
            { id: '2048', label: '2K' },
            { id: '4096', label: '4K' },
          ]}
          value={String(genTextureSize)}
          onChange={(v) => set('genTextureSize', Number(v) as 1024 | 2048 | 4096)}
        />
      </div>
    </StagePanel>
  );
}

export function GenPanel(): JSX.Element {
  const tool = useTripoStore((s) => s.tool);
  const downloadOpen = useGen3dStore((s) => s.downloadPromptOpen);

  if (downloadOpen) {
    return (
      <section className="tp-genpanel" data-testid="tp-panel-download">
        <DownloadPanel />
      </section>
    );
  }

  return (
    <section className="tp-genpanel" data-testid={`tp-panel-${tool}`}>
      {tool === 'model' ? <ModelPanel /> : null}
      {tool === 'image' ? <ImagePanel /> : null}
      {tool === 'segment' ? <SegmentPanel /> : null}
      {tool === 'retopo' ? <RetopoPanel /> : null}
      {tool === 'texture' ? <TexturePanel /> : null}
      {tool === 'animate' ? <AnimatePanel /> : null}
    </section>
  );
}
