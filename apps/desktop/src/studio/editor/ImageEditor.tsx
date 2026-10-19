/**
 * THE IMAGE WORKSPACE'S EDITOR LAYOUT — direction A, the agreed design
 * (deliverables/ui-design/image-editor/proto-native/RATIONALE.md).
 *
 * One picture in the middle of the room, the six-tool rail on the left, the
 * chat composer under it, History and Layers behind one toggle in the top bar.
 * What each control really does is decided in editor-model.ts; this file is
 * the room that puts them together.
 *
 * It shares everything that is not layout with the Simple layout: the same
 * drafts (what you typed, shape, size, style, takes, model, enhancer, change
 * amount), the same job slot (one generation per room, with its Stop and its
 * reveal) and the same runs — so switching layouts mid-thought loses nothing,
 * and a picture made here is in Simple's list and the other way round.
 */
import { sayIfRaw } from '@bobble/shared';
import {
  Button,
  DropdownMenuItem,
  DropdownMenuSeparator,
  Glyph,
  IconClose,
  IconImage,
  IconPencil,
  IconUpload,
} from '@bobble/ui';
import {
  type CSSProperties,
  type DragEvent,
  type JSX,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useFeatureTip } from '../../intro/FeatureTip';
import { editSize } from '../../media/image-edit';
import { ModuleCard } from '../../media/ModuleCard';
import { PendingMediaCard } from '../../media/PendingMediaCard';
import { useGenStore } from '../../state/gen-store';
import { exitModality } from '../../state/modality-store';
import { useStudioHandoff } from '../../state/studio-handoff';
import { SHAPES, type Shape, STYLES } from '../image-options';
import { Segmented } from '../Segmented';
import { aspectOf } from '../StudioRun';
import { useStudioDraft } from '../studio-draft';
import { useEnhancer } from '../use-enhancer';
import { studioAccepts } from '../use-handoff';
import { studioBlockedReason, useStudio } from '../use-studio';
import {
  BACKDROP_SWATCHES,
  BackdropPreview,
  type Background,
  CropFrame,
  type Fill,
  PinChip,
  PinMarks,
  rectStyle,
  SWATCHES,
  Swatches,
  TEXT_SIZES,
  type TextDraft,
  TextOnCanvas,
  WaitingLine,
} from './EditorCanvas';
import { EditorComposer, type ModelChoice } from './EditorComposer';
import {
  EditorPanel,
  EditorRail,
  PictureSettingsBody,
  PresetsGallery,
  type RailItem,
  Strip,
} from './EditorParts';
import { EditorStart, EditorStartAction } from './EditorStart';
import { imageToolIcon, PresetGlyph } from './editor-icons';
import {
  type ComposerContext,
  CROP_SHAPES,
  type CropMode,
  centredCrop,
  discRadius,
  fitPicture,
  imageToolOff,
  LOADER_MAX_BOARD,
  MAX_SCALE_EDGE,
  NOT_YET,
  type NotYet,
  type PixelBox,
  type Preset,
  placeholderFor,
  presetsFor,
  RAIL,
  ratioOf,
  regionBox,
  SCALE_STEPS,
  START_PRESETS,
  scaledSize,
  sendKind,
  type ToolId,
  toolForKey,
} from './editor-model';
import { type PinOnPicture, useEditorPicture, useImageEditor } from './editor-store';
import {
  backdropPicture,
  compositeRegion,
  cropPicture,
  type RegionMask,
  regionOverlay,
  type Source,
  scalePicture,
  srcOf,
  textOnPicture,
} from './picture-ops';
import '../../tripo/tripo.css';
import './editor.css';

const RAIL_CLEAR = 84;
const PANEL_W = 256;
const BAR_BOTTOM = 18;
const BAR_MAX = 700;

export function ImageEditor(): JSX.Element {
  // ── the knobs: the Simple layout's own drafts ───────────────────────────
  const [prompt, setPrompt] = useStudioDraft('image', 'prompt', '');
  const [model, setModel] = useStudioDraft('image', 'model', '');
  const [shape, setShape] = useStudioDraft<Shape>('image', 'shape', 'square');
  const [long, setLong] = useStudioDraft<number>('image', 'long', 1024);
  const [sizeChosen, setSizeChosen] = useStudioDraft('image', 'sizeChosen', false);
  const [style, setStyle] = useStudioDraft<string>('image', 'style', '');
  const [count, setCount] = useStudioDraft('image', 'count', 1);
  const [strength, setStrength] = useStudioDraft('image', 'strength', 0.6);
  const [steps] = useStudioDraft<number | ''>('image', 'steps', '');
  const [guidance] = useStudioDraft<number | ''>('image', 'guidance', '');
  const [seed] = useStudioDraft<number | ''>('image', 'seed', '');
  const [outside, setOutside] = useStudioDraft<'untouched' | 'change'>(
    'image',
    'outside',
    'untouched',
  );
  const sizeTouched = useRef(sizeChosen);
  const pickLong = useCallback(
    (v: number) => {
      sizeTouched.current = true;
      setSizeChosen(true);
      setLong(v);
    },
    [setLong, setSizeChosen],
  );
  /* The machine picks the size until the person does — the Simple layout's
     rule (see ImageStudio), so both layouts start from the same size. */
  useEffect(() => {
    void window.piDesktop
      .invoke('app:get-info', undefined)
      .then((info) => {
        if (sizeTouched.current) return;
        const gb = info.totalMemoryBytes / 1024 ** 3;
        setLong(gb < 16 ? 512 : gb < 24 ? 768 : 1024);
      })
      .catch(() => undefined);
  }, [setLong]);
  const size = (SHAPES.find((x) => x.value === shape) ?? SHAPES[0]).of(long);
  const enhancer = useEnhancer(useCallback((next: string) => setPrompt(next), [setPrompt]));

  const catalog = useGenStore((s) => s.catalog);
  const models = useMemo(() => catalog.filter((m) => m.modality === 'image'), [catalog]);
  const blocked = studioBlockedReason(models, 'image');
  const wantedModel = model !== '' ? model : (models[0]?.id ?? '');
  const modelLabel =
    models.find((m) => m.id === wantedModel)?.label ??
    (models.length > 0 ? 'Recommended' : 'No model');
  const modelChoices: ModelChoice[] = [
    {
      value: '',
      label: 'Recommended',
      ...(models[0] !== undefined ? { hint: models[0].label } : {}),
    },
    ...models.map((m) => ({
      value: m.id,
      label: m.label,
      ...(m.reserved === true ? { disabled: true, hint: 'Not available yet' } : {}),
    })),
  ];

  const { busy, error, runs, job, run, cancel, finishReveal, clearError } = useStudio('image');
  const { versions, current } = useEditorPicture();
  const addVersion = useImageEditor((s) => s.addVersion);
  const choose = useImageEditor((s) => s.choose);
  const startFresh = useImageEditor((s) => s.startFresh);
  const panelOpen = useImageEditor((s) => s.panelOpen);
  const setPanelOpen = useImageEditor((s) => s.setPanelOpen);
  const running = useImageEditor((s) => s.running);
  const setRunning = useImageEditor((s) => s.setRunning);
  const setEngine = useImageEditor((s) => s.setEngine);
  useEffect(() => setEngine(modelLabel), [modelLabel, setEngine]);
  /* History and Layers are closed by default, and closed again on leaving. */
  useEffect(() => () => setPanelOpen(false), [setPanelOpen]);

  // ── the room's own state ─────────────────────────────────────────────────
  const [tool, setTool] = useState<ToolId>('select');
  const [notYet, setNotYet] = useState<NotYet | null>(null);
  const [cropMode, setCropMode] = useState<CropMode>('crop');
  const [cropShape, setCropShape] = useState<string>('16:9');
  const [scaleStep, setScaleStep] = useState<string>('50%');
  const [pin, setPin] = useState<PinOnPicture | null>(null);
  const [bg, setBg] = useState<Background | null>(null);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [toolBusy, setToolBusy] = useState(false);
  const [toolError, setToolError] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ path: string; w: number; h: number } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const presetsRef = useRef<HTMLButtonElement | null>(null);
  const pinRef = useRef<HTMLButtonElement | null>(null);
  /* The one first-use hint the design keeps: beside the Pin tool, once. */
  useFeatureTip('pin', pinRef);
  const roomRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const docRef = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [barH, setBarH] = useState(120);

  useEffect(() => {
    const r = roomRef.current;
    const b = barRef.current;
    if (r === null || b === null) return;
    const ro = new ResizeObserver(() => {
      setRoom({ w: r.clientWidth, h: r.clientHeight });
      setBarH(b.offsetHeight);
    });
    ro.observe(r);
    ro.observe(b);
    return () => ro.disconnect();
  }, []);

  const hasPicture = current !== null;
  const currentSource: Source | null =
    current === null
      ? null
      : {
          path: current.path,
          ...(current.version.src !== undefined ? { src: current.version.src } : {}),
        };
  const nat =
    natural !== null && current !== null && natural.path === current.path ? natural : null;

  // A pin, a cutout or text belongs to the picture it was made on.
  useEffect(() => {
    const on = current?.path ?? null;
    setPin((p) => (p !== null && p.on !== on && running?.kind !== 'region' ? null : p));
    setBg((b) => (b !== null && b.for !== on ? null : b));
    setTextDraft((t) => (t !== null && t.for !== on ? null : t));
  }, [current?.path, running?.kind]);

  /* A new run on the list is the one to look at. */
  const newestRun = runs[0]?.at ?? 0;
  const seenRun = useRef(newestRun);
  useEffect(() => {
    if (newestRun !== seenRun.current) {
      seenRun.current = newestRun;
      choose(null);
    }
  }, [newestRun, choose]);

  /* The waiting card plays only for a new picture or a whole edit; a pin's or
     a scene's result has nothing to uncover it, so it is filed at once. */
  useEffect(() => {
    if (job?.items !== undefined && running !== null && running.kind !== 'card') {
      finishReveal();
      setRunning(null);
    }
  }, [job?.items, running, finishReveal, setRunning]);
  useEffect(() => {
    if (job === null && running !== null) setRunning(null);
  }, [job, running, setRunning]);

  /* A clock for the waiting line, only while something runs. */
  const [, tick] = useState(0);
  useEffect(() => {
    if (job === null) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [job]);

  // ── media handed to the room, dropped on it, or added ────────────────────
  useEffect(() => {
    const consume = (): void => {
      const media = useStudioHandoff.getState().take('image');
      if (media === null || media.kind !== 'image') return;
      addVersion({
        path: media.path,
        label: media.name,
        at: Date.now(),
        kind: 'added',
        ...(media.previewUrl !== undefined ? { src: media.previewUrl } : {}),
      });
    };
    consume();
    return useStudioHandoff.subscribe(consume);
  }, [addVersion]);

  const addFiles = useCallback(
    (files: readonly File[]): boolean => {
      const file = files.find((f) => studioAccepts('image', f.name));
      if (file === undefined) return false;
      const path = window.piDesktop.pathForFile(file);
      if (path.length === 0) return false;
      addVersion({
        path,
        label: file.name,
        at: Date.now(),
        kind: 'added',
        src: URL.createObjectURL(file),
      });
      return true;
    },
    [addVersion],
  );
  const [dragOk, setDragOk] = useState<boolean | null>(null);
  const dragDepth = useRef(0);
  const hasFiles = (e: DragEvent<HTMLElement>): boolean =>
    Array.from(e.dataTransfer.types).includes('Files');

  // ── what the send runs ───────────────────────────────────────────────────
  const ctx: ComposerContext = {
    hasPicture,
    tool,
    pin: pin?.n ?? null,
    cropMode,
    cropChoice: cropMode === 'scale' ? scaleStep : cropShape,
    removingBackground: bg !== null && bg.status !== 'failed',
    addingText: textDraft !== null,
  };
  const kind = sendKind(ctx, prompt);
  const needsModel =
    kind === 'generate' || kind === 'edit' || kind === 'region' || kind === 'scene';
  const working = busy || enhancer.enhancing || toolBusy;
  const canSend =
    kind !== null &&
    !working &&
    !(needsModel && blocked !== undefined) &&
    !(kind === 'scene' && bg?.status !== 'ready');

  const withStyle = (base: string): string => {
    const suffix = STYLES.find((x) => x.value === style)?.suffix ?? '';
    return suffix === '' ? base : `${base} ${suffix}`;
  };
  const shared = {
    ...(model !== '' ? { model } : {}),
    ...(steps !== '' ? { steps } : {}),
    ...(guidance !== '' ? { guidance } : {}),
    ...(seed !== '' ? { seed } : {}),
  };

  const fail = (e: unknown): void => {
    setToolError(sayIfRaw(e instanceof Error ? e.message : String(e), 'generate'));
  };

  const runGenerate = async (asked: string): Promise<void> => {
    const base = await enhancer.enhance('image', asked, model);
    setRunning({ kind: 'card' });
    await run({ kind: 'image', prompt: withStyle(base), size, n: count, ...shared });
  };

  const runEdit = async (asked: string): Promise<void> => {
    if (current === null) return;
    const base = await enhancer.enhance('image', asked, model);
    setPrompt('');
    setRunning({ kind: 'card' });
    await run({
      kind: 'image',
      prompt: withStyle(base),
      size: nat !== null ? editSize(nat.w, nat.h) : size,
      n: count,
      ...shared,
      inputImage: current.path,
      strength,
    });
  };

  const runRegion = async (asked: string): Promise<void> => {
    const p = pin;
    if (p === null || currentSource === null) return;
    if (outside === 'change') {
      setPin(null);
      await runEdit(asked);
      return;
    }
    const words = asked.trim();
    setPrompt('');
    setToolBusy(true);
    let crop: string;
    try {
      crop = await cropPicture(currentSource, p.region, 'pin-region');
    } catch (e) {
      fail(e);
      setToolBusy(false);
      return;
    }
    setToolBusy(false);
    const mask: RegionMask =
      p.maskDataUrl !== undefined
        ? { kind: 'mask', dataUrl: p.maskDataUrl }
        : {
            kind: 'disc',
            cx: p.x,
            cy: p.y,
            r: p.r ?? discRadius({ width: nat?.w ?? 1, height: nat?.h ?? 1 }),
          };
    const original = currentSource;
    setRunning({ kind: 'region', pin: p });
    await run(
      {
        kind: 'image',
        prompt: words,
        size: editSize(p.region.width, p.region.height),
        n: 1,
        ...shared,
        inputImage: crop,
        strength,
      },
      {
        label: words,
        finish: async (outputs) =>
          Promise.all(
            outputs.map(async (o) => ({
              ...o,
              path: await compositeRegion(original, o.path, p.region, mask, 'pin-edit'),
            })),
          ),
      },
    );
    setPin(null);
  };

  const runScene = async (asked: string): Promise<void> => {
    const cut = bg?.cutout;
    if (cut === undefined || nat === null) return;
    const words = asked.trim();
    setPrompt('');
    setRunning({ kind: 'scene' });
    await run(
      { kind: 'image', prompt: words, size: editSize(nat.w, nat.h), n: 1, ...shared },
      {
        label: `New background: ${words}`,
        finish: async (outputs) =>
          Promise.all(
            outputs.map(async (o) => ({
              ...o,
              path: await backdropPicture(cut, { kind: 'picture', path: o.path }, 'new-background'),
            })),
          ),
      },
    );
    setBg(null);
  };

  const applyPixels = async (label: string, make: () => Promise<string>): Promise<void> => {
    setToolBusy(true);
    setToolError(null);
    try {
      const path = await make();
      addVersion({ path, label, at: Date.now(), kind: 'tool' });
      setTool('select');
    } catch (e) {
      fail(e);
    } finally {
      setToolBusy(false);
    }
  };

  const applyCrop = (): Promise<void> => {
    const r = ratioOf(cropShape);
    if (currentSource === null || nat === null || r === null) return Promise.resolve();
    const box = centredCrop(nat.w, nat.h, r);
    return applyPixels(`Crop to ${cropShape}`, () => cropPicture(currentSource, box, 'crop'));
  };

  const scaleTarget = nat !== null ? scaledSize(nat.w, nat.h, Number.parseFloat(scaleStep)) : null;
  const scaleTooBig =
    scaleTarget !== null && Math.max(scaleTarget.width, scaleTarget.height) > MAX_SCALE_EDGE;
  const applyScale = (): Promise<void> => {
    if (currentSource === null || scaleTarget === null) return Promise.resolve();
    if (scaleTooBig) {
      setToolError(
        `That would be larger than ${MAX_SCALE_EDGE} px on a side. Pick a smaller step.`,
      );
      return Promise.resolve();
    }
    return applyPixels(`Scale to ${scaleStep}`, () =>
      scalePicture(currentSource, scaleTarget, 'scale'),
    );
  };

  const onSend = (): void => {
    if (!canSend || kind === null) return;
    setToolError(null);
    clearError();
    const words = prompt;
    switch (kind) {
      case 'generate':
        void runGenerate(words);
        return;
      case 'edit':
        void runEdit(words);
        return;
      case 'region':
        void runRegion(words);
        return;
      case 'scene':
        void runScene(words);
        return;
      case 'crop':
        void applyCrop();
        return;
      case 'scale':
        void applyScale();
        return;
    }
  };

  // ── tools ────────────────────────────────────────────────────────────────
  const closeAll = (): void => {
    setNotYet(null);
    setBg(null);
    setTextDraft(null);
    setPresetsOpen(false);
  };

  const pickTool = (id: ToolId): void => {
    if (id === 'presets') {
      const open = !presetsOpen;
      setPresetsOpen(open);
      setTool(open ? 'presets' : 'select');
      return;
    }
    setPresetsOpen(false);
    setBg(null);
    setTextDraft(null);
    if (id !== 'pin') setPin(null);
    setNotYet(id === 'erase' ? 'erase' : id === 'markup' ? 'markup' : null);
    setTool(id);
    if (id === 'pin' || id === 'select') inputRef.current?.focus();
  };

  const pickPreset = (p: Preset): void => {
    setPresetsOpen(false);
    setTool('select');
    if (p.notYet !== undefined) {
      setNotYet('extend');
      return;
    }
    setNotYet(null);
    setPrompt(p.prompt);
    if (p.strength !== undefined) setStrength(p.strength);
    inputRef.current?.focus();
  };

  const openRemoveBackground = async (): Promise<void> => {
    if (current === null) return;
    const on = current.path;
    closeAll();
    setTool('select');
    setPin(null);
    setBg({ for: on, status: 'working', fill: 'transparent', colour: BACKDROP_SWATCHES[0] });
    try {
      const res = await window.piDesktop.invoke('editor:remove-background', { image: on });
      setBg((b) =>
        b === null || b.for !== on
          ? b
          : res.ok
            ? { ...b, status: 'ready', cutout: res.path }
            : { ...b, status: 'failed', reason: res.reason },
      );
    } catch {
      setBg((b) =>
        b === null || b.for !== on
          ? b
          : { ...b, status: 'failed', reason: "Removing the background didn't work this time." },
      );
    }
  };

  const doneBackground = (): void => {
    const b = bg;
    if (b === null || b.cutout === undefined || b.status !== 'ready' || currentSource === null) {
      setBg(null);
      return;
    }
    const cut = b.cutout;
    if (b.fill === 'transparent') {
      addVersion({ path: cut, label: 'Remove background', at: Date.now(), kind: 'tool' });
      setBg(null);
      return;
    }
    if (b.fill === 'scene') {
      inputRef.current?.focus();
      return;
    }
    const original = currentSource;
    void applyPixels(
      b.fill === 'white'
        ? 'White background'
        : b.fill === 'blur'
          ? 'Blurred background'
          : 'Colour background',
      () =>
        backdropPicture(
          cut,
          b.fill === 'white'
            ? { kind: 'white' }
            : b.fill === 'blur'
              ? { kind: 'blur', original }
              : { kind: 'colour', colour: b.colour },
          'new-background',
        ),
    ).then(() => setBg(null));
  };

  const openText = (): void => {
    if (current === null) return;
    closeAll();
    setTool('select');
    setPin(null);
    setTextDraft({ for: current.path, text: '', fx: 0.5, fy: 0.5, size: 'M', colour: SWATCHES[0] });
  };

  const doneText = (): void => {
    const t = textDraft;
    if (t === null || currentSource === null) return;
    if (t.text.trim() === '') {
      setTextDraft(null);
      return;
    }
    void applyPixels(`Text: ${t.text.trim().split('\n')[0]}`, () =>
      textOnPicture(
        currentSource,
        { text: t.text, fx: t.fx, fy: t.fy, size: TEXT_SIZES[t.size], colour: t.colour },
        'text',
      ),
    ).then(() => setTextDraft(null));
  };

  // ── keys: the rail's letters, and Escape backs out one step ──────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const typing =
        el !== null &&
        (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (e.key === 'Escape') {
        if (document.querySelector('[role="dialog"], [role="menu"]') !== null) return;
        if (pin !== null) setPin(null);
        else if (bg !== null || textDraft !== null || notYet !== null) closeAll();
        else if (tool !== 'select') setTool('select');
        else if (!typing) exitModality();
        return;
      }
      if (typing) return;
      const t = toolForKey(e.key);
      if (t !== null && (hasPicture || t === 'presets')) {
        e.preventDefault();
        pickTool(t);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── geometry ─────────────────────────────────────────────────────────────
  const pendingCard = job !== null && (running === null || running.kind === 'card');
  const aspect = pendingCard
    ? (aspectOf(job?.size) ?? 1)
    : nat !== null
      ? nat.w / nat.h
      : (aspectOf(size) ?? 1);
  const right = panelOpen ? 16 + PANEL_W + 20 : RAIL_CLEAR;
  const showMeta = pendingCard || running?.kind === 'region' || running?.kind === 'scene';
  const underDoc = showMeta ? 52 : tool === 'crop' && hasPicture ? 40 : 0;
  const box = fitPicture(room, aspect, {
    left: RAIL_CLEAR,
    right,
    top: 22,
    bottom: BAR_BOTTOM + barH + 22 + underDoc,
  });
  const barW = Math.max(320, Math.min(BAR_MAX, room.w - 48));
  const barCx = panelOpen ? Math.max(barW / 2 + 16, box.x + box.w / 2) : room.w / 2;

  // ── the pin ──────────────────────────────────────────────────────────────
  const onDocPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (tool !== 'pin' || current === null || nat === null || running !== null || busy) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * nat.w;
    const y = ((e.clientY - rect.top) / rect.height) * nat.h;
    const picture = { width: nat.w, height: nat.h };
    const on = current.path;
    const placed: PinOnPicture = {
      n: 1,
      x,
      y,
      region: regionBox(picture, { x, y }),
      r: discRadius(picture),
      label: 'This area',
      on,
    };
    setPin(placed);
    window.setTimeout(() => inputRef.current?.focus(), 0);
    void window.piDesktop
      .invoke('editor:segment-at', { image: on, x: Math.round(x), y: Math.round(y) })
      .then((seg) => {
        if (!seg.ok || !seg.hit || seg.maskDataUrl === undefined || seg.bbox === undefined) return;
        const mask = seg.maskDataUrl;
        const bbox = seg.bbox as PixelBox;
        setPin((p) =>
          p === placed
            ? {
                n: p.n,
                x: p.x,
                y: p.y,
                on: p.on,
                region: regionBox(picture, { x, y }, bbox),
                maskDataUrl: mask,
                label: 'This object',
              }
            : p,
        );
      })
      .catch(() => undefined);
  };

  const shownPin = running?.kind === 'region' ? running.pin : pin;
  const [overlay, setOverlay] = useState<{ key: string; fill: string; edge: string } | null>(null);
  const maskForOverlay = shownPin?.maskDataUrl;
  useEffect(() => {
    if (maskForOverlay === undefined || box.w < 2) return;
    const key = `${maskForOverlay.length}:${box.w}x${box.h}`;
    let live = true;
    void regionOverlay(maskForOverlay, box.w, box.h)
      .then((o) => {
        if (live) setOverlay({ key, ...o });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [maskForOverlay, box.w, box.h]);

  // ── what goes above the composer ─────────────────────────────────────────
  const strip = ((): JSX.Element | null => {
    if (textDraft !== null) {
      return (
        <Strip name="Add text" testid="editor-strip-text">
          <Segmented
            value={textDraft.size}
            onChange={(v) => setTextDraft((t) => (t === null ? t : { ...t, size: v }))}
            options={[
              { value: 'S', label: 'Small' },
              { value: 'M', label: 'Medium' },
              { value: 'L', label: 'Large' },
            ]}
          />
          <Swatches
            colours={SWATCHES}
            value={textDraft.colour}
            onChange={(c) => setTextDraft((t) => (t === null ? t : { ...t, colour: c }))}
          />
          <Button
            variant="accent"
            size="sm"
            data-testid="editor-text-done"
            onClick={doneText}
            disabled={toolBusy}
          >
            Done
          </Button>
        </Strip>
      );
    }
    if (bg !== null) {
      if (bg.status === 'failed') {
        return (
          <Strip name="Remove background" testid="editor-strip-removebg">
            <span className="ed-strip-note ed-strip-why">{bg.reason}</span>
            <Button variant="accent" size="sm" onClick={() => setBg(null)}>
              Done
            </Button>
          </Strip>
        );
      }
      return (
        <Strip name="Remove background" testid="editor-strip-removebg">
          {bg.status === 'working' ? (
            <span className="ed-strip-note">Cutting out the subject…</span>
          ) : (
            <>
              <Segmented<Fill>
                testid="editor-backdrop"
                value={bg.fill}
                onChange={(v) => setBg((b) => (b === null ? b : { ...b, fill: v }))}
                options={[
                  { value: 'transparent', label: 'Transparent' },
                  { value: 'white', label: 'White' },
                  { value: 'colour', label: 'Colour' },
                  { value: 'blur', label: 'Blur' },
                  { value: 'scene', label: 'Scene' },
                ]}
              />
              {bg.fill === 'colour' ? (
                <Swatches
                  colours={BACKDROP_SWATCHES}
                  value={bg.colour}
                  onChange={(c) => setBg((b) => (b === null ? b : { ...b, colour: c }))}
                />
              ) : null}
            </>
          )}
          {bg.fill === 'scene' && bg.status === 'ready' ? (
            <span className="ed-strip-note">Describe it below</span>
          ) : (
            <Button
              variant="accent"
              size="sm"
              data-testid="editor-removebg-done"
              disabled={bg.status !== 'ready' || toolBusy}
              onClick={doneBackground}
            >
              Done
            </Button>
          )}
        </Strip>
      );
    }
    if (notYet !== null) {
      const name =
        notYet === 'erase'
          ? 'Erase'
          : notYet === 'markup'
            ? 'Markup'
            : notYet === 'upscale'
              ? 'Upscale'
              : 'Expand to size';
      return (
        <Strip name={name} testid={`editor-strip-${notYet}`}>
          <span className="ed-strip-note ed-strip-why" data-testid="editor-not-yet">
            {NOT_YET[notYet]}
          </span>
          <Button
            variant="accent"
            size="sm"
            onClick={() => {
              setNotYet(null);
              setTool('select');
            }}
          >
            Done
          </Button>
        </Strip>
      );
    }
    if (tool === 'crop' && hasPicture) {
      return (
        <Strip name="Crop and resize" testid="editor-strip-crop">
          <Segmented<CropMode>
            testid="editor-crop-mode"
            value={cropMode}
            onChange={setCropMode}
            options={[
              { value: 'crop', label: 'Crop' },
              { value: 'scale', label: 'Scale' },
              { value: 'extend', label: 'Extend', hint: 'Not available yet' },
            ]}
          />
          {cropMode === 'crop' ? (
            <Segmented
              testid="editor-crop-shape"
              value={cropShape}
              onChange={setCropShape}
              options={CROP_SHAPES.map((s) => ({ value: s, label: s }))}
            />
          ) : cropMode === 'scale' ? (
            <Segmented
              testid="editor-scale-step"
              value={scaleStep}
              onChange={setScaleStep}
              options={SCALE_STEPS.map((s) => ({ value: s, label: s }))}
            />
          ) : (
            <span className="ed-strip-note ed-strip-why" data-testid="editor-not-yet">
              {NOT_YET.extend}
            </span>
          )}
        </Strip>
      );
    }
    if (current !== null && current.version.takes.length > 1 && tool === 'select' && !pendingCard) {
      return (
        <div className="ed-strip ed-cands" data-testid="editor-takes-strip">
          <span className="ed-strip-name">{current.version.takes.length} takes</span>
          {current.version.takes.map((p, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: a take is its place in the run; two takes may share a file
              key={i}
              type="button"
              className="ed-cand pd-focusable"
              data-on={p === current.path ? 'true' : undefined}
              aria-label={`Take ${i + 1}`}
              onClick={() => choose(p)}
            >
              {/* biome-ignore lint/a11y/useAltText: labelled by the button */}
              <img src={srcOf(p)} />
              <span className="ed-cand-n">{i + 1}</span>
            </button>
          ))}
        </div>
      );
    }
    return null;
  })();

  const problem =
    toolError ?? (error !== null && error !== '' ? sayIfRaw(error, 'generate') : null);

  // ── the room ─────────────────────────────────────────────────────────────
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop target for files; the room's controls are its own buttons
    <div
      className="ed-host"
      data-testid="image-editor"
      data-tool={tool}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current += 1;
        setDragOk(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragOk(null);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        const ok = addFiles(Array.from(e.dataTransfer.files));
        setDragOk(ok ? null : false);
        if (!ok) window.setTimeout(() => setDragOk(null), 2200);
      }}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp,image/tiff"
        hidden
        data-testid="editor-file-input"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {dragOk !== null ? (
        <div className="pd-studio-veil" data-ok={dragOk ? 'yes' : 'no'}>
          <span>{dragOk ? 'Drop to edit this picture' : "This workspace can't use that file"}</span>
        </div>
      ) : null}

      <div className="ed-room" ref={roomRef}>
        {pendingCard && job !== null ? (
          <>
            <div
              className="ed-doc ed-doc--pending"
              style={rectStyle(box)}
              data-testid="editor-pending"
            >
              <PendingMediaCard
                kind="image"
                label={job.prompt}
                progressKey={`studio:image:${job.startedAt}`}
                edit={job.edit === true}
                aspect={aspect}
                width={box.w}
                {...(job.total !== undefined && job.total > 0 && job.step !== undefined
                  ? { progress: Math.min(1, job.step / job.total), steps: job.total }
                  : {})}
                {...(job.items !== undefined && job.items.length > 0 ? { item: job.items[0] } : {})}
                maxBoard={LOADER_MAX_BOARD}
                onRevealed={() => {
                  finishReveal();
                  setRunning(null);
                }}
              />
            </div>
            <WaitingLine
              box={box}
              job={job}
              takes={count}
              onStop={job.cancellable ? cancel : undefined}
            />
          </>
        ) : current !== null ? (
          <>
            <div
              ref={docRef}
              className="ed-doc"
              data-testid="editor-doc"
              data-transparent={
                bg?.status === 'ready' && bg.fill === 'transparent' ? 'true' : undefined
              }
              style={rectStyle(box)}
              onPointerDown={onDocPointerDown}
            >
              {bg !== null && bg.status === 'ready' && bg.cutout !== undefined ? (
                <BackdropPreview bg={bg} original={srcOf(current.path, current.version.src)} />
              ) : (
                // biome-ignore lint/a11y/useAltText: the picture is the room's subject; its words are in History
                <img
                  className="ed-doc-img"
                  src={srcOf(current.path, current.version.src)}
                  draggable={false}
                  onLoad={(e) =>
                    setNatural({
                      path: current.path,
                      w: e.currentTarget.naturalWidth,
                      h: e.currentTarget.naturalHeight,
                    })
                  }
                />
              )}
              {bg?.status === 'working' ? <span className="ed-sweep ed-sweep--all" /> : null}
              {running?.kind === 'scene' ? <span className="ed-sweep ed-sweep--all" /> : null}
              {shownPin !== null && nat !== null ? (
                <PinMarks
                  pin={shownPin}
                  nat={nat}
                  box={box}
                  overlay={overlay}
                  running={running?.kind === 'region'}
                />
              ) : null}
              {tool === 'crop' && cropMode === 'crop' && nat !== null ? (
                <CropFrame nat={nat} box={box} shape={cropShape} />
              ) : null}
              {textDraft !== null ? (
                <TextOnCanvas draft={textDraft} box={box} onChange={(t) => setTextDraft(t)} />
              ) : null}
            </div>
            {tool === 'crop' && nat !== null && cropMode !== 'extend' ? (
              <span
                className="ed-dim-tag"
                data-testid="editor-dim-tag"
                style={{ left: box.x + box.w / 2, top: box.y + box.h + 12 }}
              >
                {cropMode === 'crop'
                  ? (() => {
                      const r = ratioOf(cropShape);
                      const c = r === null ? null : centredCrop(nat.w, nat.h, r);
                      return c === null
                        ? ''
                        : `${c.width} × ${c.height} · from ${nat.w} × ${nat.h}`;
                    })()
                  : scaleTarget !== null
                    ? `${scaleTarget.width} × ${scaleTarget.height} · from ${nat.w} × ${nat.h}`
                    : ''}
              </span>
            ) : null}
            {(running?.kind === 'region' || running?.kind === 'scene') && job !== null ? (
              <WaitingLine
                box={box}
                job={job}
                takes={1}
                onStop={job.cancellable ? cancel : undefined}
              />
            ) : null}
          </>
        ) : (
          <EditorStart
            title="Start a picture"
            line="Describe it below, drop one in to edit, or begin from a preset."
            cards={START_PRESETS.slice(0, 4).map((p) => ({
              id: p.id,
              icon: <PresetGlyph id={p.id} size={24} />,
              title: p.title,
              line: p.hint,
              onPick: () => {
                setPrompt(p.prompt);
                inputRef.current?.focus();
              },
            }))}
            actions={
              <>
                <EditorStartAction
                  strong
                  icon={<Glyph name="presets" size={14} />}
                  testid="editor-all-presets"
                  onClick={() => {
                    setPresetsOpen(true);
                    setTool('presets');
                  }}
                >
                  All presets
                </EditorStartAction>
                <EditorStartAction
                  icon={<IconUpload size={14} />}
                  testid="editor-add-picture"
                  onClick={() => fileRef.current?.click()}
                >
                  or drop a picture anywhere
                </EditorStartAction>
              </>
            }
            bottom={BAR_BOTTOM + barH}
          />
        )}

        <EditorRail<ToolId>
          tools={RAIL.map((t): RailItem<ToolId> | 'gap' => {
            if (t === 'gap') return t;
            const off = imageToolOff(t.id, hasPicture);
            return {
              ...t,
              icon: imageToolIcon(t.id),
              ...(off !== null
                ? { off, explains: hasPicture && (t.id === 'erase' || t.id === 'markup') }
                : {}),
            };
          })}
          active={tool}
          onTool={pickTool}
          refFor={(id) => (id === 'pin' ? pinRef : id === 'presets' ? presetsRef : undefined)}
        />
        <PresetsGallery
          open={presetsOpen}
          onOpenChange={(o) => {
            setPresetsOpen(o);
            if (!o && tool === 'presets') setTool('select');
          }}
          anchorRef={presetsRef}
          presets={presetsFor(hasPicture)}
          sub={hasPicture ? 'Each one uses this picture' : 'Each one starts a picture'}
          onPick={pickPreset}
        />

        {panelOpen ? (
          <EditorPanel
            versions={versions}
            currentKey={current?.version.key ?? null}
            currentPath={current?.path ?? null}
            size={nat !== null ? { width: nat.w, height: nat.h } : null}
            onChoose={(p) => choose(p)}
            textLayer={textDraft !== null ? textDraft.text : null}
          />
        ) : null}

        <div
          ref={barRef}
          className="ed-bar"
          style={{ '--bar-cx': `${barCx}px`, '--bar-w': `${barW}px` } as CSSProperties}
        >
          {strip}
          {problem !== null ? (
            <p className="ed-problem" role="status" data-testid="editor-problem">
              <span>{problem}</span>
              <button
                type="button"
                className="ed-problem-x pd-focusable"
                aria-label="Dismiss"
                onClick={() => {
                  setToolError(null);
                  clearError();
                }}
              >
                <IconClose size={12} />
              </button>
            </p>
          ) : blocked !== undefined && needsModel ? (
            <p className="ed-problem" role="status" data-testid="editor-blocked">
              <span>{blocked}</span>
            </p>
          ) : null}
          <EditorComposer
            text={prompt}
            onText={setPrompt}
            placeholder={placeholderFor(ctx)}
            canSend={canSend}
            onSend={onSend}
            chips={pin !== null ? <PinChip pin={pin} onRemove={() => setPin(null)} /> : null}
            modules={
              <>
                <ModuleCard id="image" place="studio" />
                {wantedModel !== '' ? (
                  <ModuleCard id={`weights:${wantedModel}`} place="studio" />
                ) : null}
              </>
            }
            model={{
              label: modelLabel,
              value: model,
              choices: modelChoices,
              onChange: setModel,
              title: 'The picture model',
            }}
            menu={
              <>
                {hasPicture ? (
                  <DropdownMenuItem
                    icon={<IconPencil size={16} />}
                    description="Start again from a description"
                    data-testid="editor-plus-new"
                    onSelect={() => {
                      closeAll();
                      setPin(null);
                      setTool('select');
                      startFresh();
                    }}
                  >
                    New picture
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  icon={<IconImage size={16} />}
                  description="Edit it, or start from it"
                  data-testid="editor-plus-add"
                  onSelect={() => fileRef.current?.click()}
                >
                  Add a picture…
                </DropdownMenuItem>
                {hasPicture ? (
                  <>
                    <DropdownMenuItem
                      icon={<span className="ed-aa">Aa</span>}
                      description="Set type on the picture"
                      data-testid="editor-plus-text"
                      onSelect={openText}
                    >
                      Add text
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      icon={<Glyph name="removeBackground" size={16} />}
                      description="Cut out the subject"
                      data-testid="editor-plus-removebg"
                      onSelect={() => void openRemoveBackground()}
                    >
                      Remove background
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      icon={<Glyph name="upscale" size={16} />}
                      description="Not available yet"
                      data-testid="editor-plus-upscale"
                      onSelect={() => {
                        closeAll();
                        setTool('select');
                        setNotYet('upscale');
                      }}
                    >
                      Upscale
                    </DropdownMenuItem>
                  </>
                ) : null}
              </>
            }
            settingsLabel="Picture settings"
            settingsOpen={settingsOpen}
            onSettingsOpen={setSettingsOpen}
            settings={
              <PictureSettingsBody
                shape={shape}
                onShape={setShape}
                long={long}
                onLong={pickLong}
                pixels={size}
                style={style}
                onStyle={setStyle}
                count={count}
                onCount={setCount}
                enhance={enhancer.enabled}
                onEnhance={enhancer.setEnabled}
                strength={strength}
                onStrength={setStrength}
                outside={outside}
                onOutside={setOutside}
                hasPicture={hasPicture}
              />
            }
            inputRef={inputRef}
          />
        </div>
      </div>
    </div>
  );
}
