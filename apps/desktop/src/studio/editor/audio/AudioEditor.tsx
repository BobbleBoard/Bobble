/**
 * THE AUDIO WORKSPACE'S EDITOR LAYOUT — direction A, the agreed design
 * (deliverables/ui-design/audio-editor/proto-a/RATIONALE.md).
 *
 * One sound at a time, as a large waveform on a raised card; its takes in a
 * strip above the composer; the rail on the left (Select, Pin a change, Trim,
 * Split, Presets); History and Clips behind one toggle in the top bar. It is
 * the image editor's room, made for sound, and built from its parts: the same
 * composer, rail, strips, panel, settings rows and top bar
 * (../EditorComposer, ../EditorParts, ../EditorTopBar).
 *
 * It shares everything that is not layout with the Simple layout: the same
 * drafts (the words, the kind, the voice, the pace, the length, the takes,
 * the model), the same job slot (one generation per room, its Stop and its
 * reveal) and the same runs — so switching layouts loses nothing.
 *
 * What each control really does is decided in audio-model.ts; the sound
 * itself is cut and joined in pcm.ts; this file is the room that puts them
 * together and says, in words, why when something cannot run.
 */
import { sayIfRaw } from '@bobble/shared';
import {
  Button,
  DropdownMenuItem,
  DropdownMenuSeparator,
  Glyph,
  IconBolt,
  IconClock,
  IconClose,
  IconFolderOpen,
  IconMic,
  IconMusic,
  IconPencil,
  IconUpload,
  IconWaveform,
} from '@bobble/ui';
import {
  type CSSProperties,
  type DragEvent,
  type JSX,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ModuleCard } from '../../../media/ModuleCard';
import { useGenStore } from '../../../state/gen-store';
import { exitModality } from '../../../state/modality-store';
import { useStudioHandoff } from '../../../state/studio-handoff';
import { Segmented } from '../../Segmented';
import { useStudioDraft } from '../../studio-draft';
import { useEnhancer } from '../../use-enhancer';
import { studioAccepts } from '../../use-handoff';
import { studioBlockedReason, useStudio } from '../../use-studio';
import { PinChip } from '../EditorCanvas';
import { EditorComposer, type ModelChoice } from '../EditorComposer';
import {
  EditorPanelShell,
  EditorRail,
  HistoryList,
  PanelSection,
  PresetsGallery,
  type RailItem,
  Strip,
} from '../EditorParts';
import { EditorStart, EditorStartAction, type StartCard } from '../EditorStart';
import { audioToolIcon } from '../editor-icons';
import {
  type ModelOption,
  MusicSettingsBody,
  SoundSettingsBody,
  VoiceSettingsBody,
} from './AudioSettings';
import {
  AUDIO_NOT_YET,
  AUDIO_PRESETS,
  AUDIO_RAIL,
  AUDIO_STARTERS,
  type AudioPreset,
  type AudioToolId,
  arrangeClips,
  audioPlaceholder,
  audioSendKind,
  audioToolForKey,
  audioWaitingLine,
  BUILT_IN_VOICES,
  barTimes,
  bpmOf,
  type Clip,
  changedTags,
  clampTrim,
  clipsOf,
  clock,
  composeMusic,
  type FadeChoice,
  fadeSeconds,
  growClipsAt,
  KINDS,
  kindLabel,
  metaFor,
  noteOf,
  partNames,
  progressOf,
  readsTheSameEveryTime,
  type SoundKind,
  type SoundMeta,
  seconds as secondsLabel,
  settingsLabel,
  shortModelLabel,
  soundModelFor,
  speechModelFor,
  splitClips,
  tagsOf,
  takeFooter,
  takeName,
  trimClips,
  type Voice,
  whyToolOff,
} from './audio-model';
import { decodeFile, decodeSound, keepSound, peaksFor, soundUrl } from './audio-ops';
import { useAudioEditor, useEditorSound } from './audio-store';
import { ClipsSection } from './ClipsSection';
import {
  audibleSpan,
  concat,
  durationOf,
  envelope,
  fade,
  insertAt,
  type Sound,
  silence,
  slice,
  splice,
} from './pcm';
import {
  growLinesAt,
  type Line,
  placeSentences,
  remapLines,
  respliceLines,
  splitSentences,
} from './sentences';
import { CARD_CHROME, GeneratingCard, TakeCard } from './TakeCard';
import { asVoice, useVoices } from './voices-store';
import { Wave } from './Wave';
import '../../../tripo/tripo.css';
import '../editor.css';
import './audio-editor.css';

const RAIL_CLEAR = 84;
const PANEL_W = 256;
const BAR_BOTTOM = 18;
const BAR_MAX = 700;
const CARD_MAX_W = 1180;
const WAVE_MAX = 360;
const WAVE_MIN = 120;
/** The words added at the end are read on after this much of a pause. */
const APPEND_GAP = 0.45;
/** "Add a pause at the playhead". */
const PAUSE = 0.5;
/** What a voice reads when ▶ is pressed beside it. */
const SAMPLE_LINE = 'Here is how this voice sounds, reading a sentence out loud.';

/** The starters' icons, by card. */
const STARTER_ICONS: Readonly<Record<string, JSX.Element>> = {
  aloud: <IconWaveform size={24} />,
  clone: <IconMic size={24} />,
  compose: <IconMusic size={24} />,
  sound: <IconBolt size={24} />,
};

interface Decoded {
  readonly path: string;
  readonly sound: Sound;
  readonly peaks: number[];
}

interface Trim {
  readonly start: number;
  readonly end: number;
  readonly fadeIn: FadeChoice;
  readonly fadeOut: FadeChoice;
}

/** "lofi-sting.wav" → "Lofi sting": a file's name as a clip is called. */
function fileBase(name: string): string {
  const words = name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return words === '' ? 'Clip' : words.charAt(0).toUpperCase() + words.slice(1);
}

export function AudioEditor(): JSX.Element {
  // ── the knobs: the Simple layout's own drafts ───────────────────────────
  const [mode, setMode] = useStudioDraft<SoundKind>('audio', 'mode', 'speech');
  const [prompt, setPrompt] = useStudioDraft('audio', 'prompt', '');
  const [model, setModel] = useStudioDraft<string>('audio', 'model', '');
  const [voice, setVoice] = useStudioDraft('audio', 'voice', '');
  const [speed, setSpeed] = useStudioDraft('audio', 'speed', 1);
  const [seconds, setSeconds] = useStudioDraft<number | undefined>('audio', 'seconds', undefined);
  const [count, setCount] = useStudioDraft('audio', 'count', 1);
  const [refAudio, setRefAudio] = useStudioDraft('audio', 'refAudio', '');
  const [genre, setGenre] = useStudioDraft('audio', 'editorGenre', 'Lo-fi');
  const [bpm, setBpm] = useStudioDraft('audio', 'editorBpm', 84);
  /* The enhancer's rewrite is the run's, not the composer's: in this room the
     composer says what changes next, so its words are not replaced. */
  const enhancer = useEnhancer(useCallback(() => undefined, []));

  const catalog = useGenStore((s) => s.catalog);
  const audioModels = useMemo(() => catalog.filter((m) => m.modality === 'audio'), [catalog]);
  const speechModels = useMemo(
    () => audioModels.filter((m) => m.backend === 'mlx-audio'),
    [audioModels],
  );
  const soundModels = useMemo(
    () => audioModels.filter((m) => m.backend === 'comfyui'),
    [audioModels],
  );
  const labelOf = useCallback(
    (id: string): string => catalog.find((m) => m.id === id)?.label ?? id,
    [catalog],
  );

  // ── voices ───────────────────────────────────────────────────────────────
  const cloned = useVoices((s) => s.voices);
  const samples = useVoices((s) => s.samples);
  const addVoice = useVoices((s) => s.add);
  const setSample = useVoices((s) => s.setSample);
  const yours: Voice[] = useMemo(() => {
    const list = cloned.map(asVoice);
    if (refAudio !== '' && !cloned.some((v) => v.clip === refAudio)) {
      list.push({
        id: 'clone:simple',
        name: fileBase(refAudio.split('/').pop() ?? 'Your voice'),
        note: 'From a clip',
        clip: refAudio,
      });
    }
    return list;
  }, [cloned, refAudio]);
  const voiceId =
    refAudio !== ''
      ? (yours.find((v) => v.clip === refAudio)?.id ?? 'clone:simple')
      : voice !== ''
        ? voice
        : (BUILT_IN_VOICES[0]?.id ?? 'af_heart');
  const isCloned = refAudio !== '';
  const voiceName =
    [...BUILT_IN_VOICES, ...yours].find((v) => v.id === voiceId)?.name ?? 'Default voice';
  const pickVoice = (id: string): void => {
    const own = yours.find((v) => v.id === id);
    if (own?.clip !== undefined) {
      setRefAudio(own.clip);
      setVoice('');
    } else {
      setRefAudio('');
      setVoice(id);
    }
    if (mode === 'speech') setModel('');
  };

  // ── which model runs ─────────────────────────────────────────────────────
  const speechModel = speechModelFor(isCloned, mode === 'speech' ? model : '', catalog);
  const soundModel = mode === 'speech' ? '' : soundModelFor(mode, model, catalog);
  const runModel = mode === 'speech' ? speechModel : soundModel;
  const oneTake = mode === 'speech' && readsTheSameEveryTime(speechModel);
  const takes = oneTake ? 1 : Math.max(1, count);
  const blocked =
    mode === 'speech'
      ? isCloned && speechModel === '' && speechModels.length > 0
        ? AUDIO_NOT_YET.noClone
        : studioBlockedReason(speechModels, 'speech')
      : studioBlockedReason(soundModels, mode === 'music' ? 'music' : 'sound effect');
  const engineLabel = runModel !== '' ? shortModelLabel(labelOf(runModel)) : '';

  const { busy, error, runs, job, run, cancel, finishReveal, clearError } = useStudio('audio');
  const { versions, current } = useEditorSound();
  const metaStore = useAudioEditor((s) => s.meta);
  const addVersion = useAudioEditor((s) => s.addVersion);
  const setMeta = useAudioEditor((s) => s.setMeta);
  const setLines = useAudioEditor((s) => s.setLines);
  const choose = useAudioEditor((s) => s.choose);
  const startFresh = useAudioEditor((s) => s.startFresh);
  const panelOpen = useAudioEditor((s) => s.panelOpen);
  const setPanelOpen = useAudioEditor((s) => s.setPanelOpen);
  const running = useAudioEditor((s) => s.running);
  const setRunning = useAudioEditor((s) => s.setRunning);
  const setEngine = useAudioEditor((s) => s.setEngine);
  useEffect(() => setEngine(engineLabel), [engineLabel, setEngine]);
  /* History and Clips are closed by default, and closed again on leaving. */
  useEffect(() => () => setPanelOpen(false), [setPanelOpen]);

  const meta: SoundMeta | null =
    current === null ? null : metaFor(current.path, current.version, metaStore, mode);
  const hasSound = current !== null;

  /* The card follows the take's kind: a take from History that is music puts
     the room in Music, so the chip and the settings say what is on the card. */
  const metaKind = meta?.kind;
  useEffect(() => {
    if (metaKind !== undefined && metaKind !== mode) setMode(metaKind);
  }, [metaKind, mode, setMode]);
  const kind: SoundKind = meta?.kind ?? mode;

  // ── the take, decoded ────────────────────────────────────────────────────
  const [decoded, setDecoded] = useState<Decoded | null>(null);
  const [decodeError, setDecodeError] = useState<{ path: string; reason: string } | null>(null);
  const currentPath = current?.path ?? null;
  useEffect(() => {
    if (currentPath === null) return;
    let live = true;
    decodeSound(currentPath)
      .then((sound) => {
        if (live) setDecoded({ path: currentPath, sound, peaks: peaksFor(currentPath, sound) });
      })
      .catch((e: unknown) => {
        if (live)
          setDecodeError({
            path: currentPath,
            reason: e instanceof Error ? e.message : "Couldn't read this sound.",
          });
      });
    return () => {
      live = false;
    };
  }, [currentPath]);
  const snd = decoded !== null && decoded.path === currentPath ? decoded : null;
  const duration = snd !== null ? durationOf(snd.sound) : 0;
  const drawProblem =
    decodeError !== null && decodeError.path === currentPath ? decodeError.reason : null;

  /* Sentences, placed on the reading the first time it is seen, then kept. */
  const lines: readonly Line[] = useMemo(() => {
    if (meta === null || meta.kind !== 'speech') return [];
    if (meta.lines !== undefined) return meta.lines;
    if (snd === null) return [];
    return placeSentences(envelope(snd.sound, 0.01), 0.01, splitSentences(meta.text));
  }, [meta, snd]);
  useEffect(() => {
    if (
      meta !== null &&
      meta.kind === 'speech' &&
      meta.lines === undefined &&
      snd !== null &&
      currentPath !== null
    ) {
      setLines(currentPath, lines, meta);
    }
  }, [meta, snd, lines, currentPath, setLines]);

  const tags = meta !== null && meta.kind === 'music' ? tagsOf(meta.text) : [];
  const grid = meta !== null && meta.kind === 'music' ? barTimes(duration, bpmOf(tags)) : [];
  const nameOfTake = meta !== null && current !== null ? takeName(meta, current.version.label) : '';
  const clips: Clip[] = meta !== null && snd !== null ? clipsOf(meta, duration, nameOfTake) : [];

  // ── playback ─────────────────────────────────────────────────────────────
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new take starts from its beginning
  useEffect(() => {
    setAt(0);
    setPlaying(false);
  }, [currentPath]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const step = (): void => {
      const el = audioRef.current;
      if (el !== null) setAt(el.currentTime);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const togglePlay = (): void => {
    const el = audioRef.current;
    if (el === null) return;
    if (el.paused) {
      if (duration > 0 && el.currentTime >= duration - 0.02) el.currentTime = 0;
      void el.play().catch(() => setPlaying(false));
    } else el.pause();
  };
  const seek = (t: number): void => {
    const clamped = Math.max(0, Math.min(duration, t));
    const el = audioRef.current;
    if (el !== null) el.currentTime = clamped;
    setAt(clamped);
  };

  // ── the room's own state ─────────────────────────────────────────────────
  const [tool, setTool] = useState<AudioToolId>('select');
  const [pinned, setPinned] = useState<number | null>(null);
  const [trim, setTrim] = useState<Trim | null>(null);
  const [notYet, setNotYet] = useState<{ name: string; why: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [toolBusy, setToolBusy] = useState(false);
  const [toolError, setToolError] = useState<string | null>(null);
  const [clipSel, setClipSel] = useState<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const clipInput = useRef<HTMLInputElement | null>(null);
  const cloneInput = useRef<HTMLInputElement | null>(null);
  const presetsRef = useRef<HTMLButtonElement | null>(null);
  const roomRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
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

  /* A pin, a trim, a selected clip belong to the take they were made on. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new take on the card resets them
  useEffect(() => {
    if (running?.kind === 'reread') return;
    setPinned(null);
    setTrim(null);
    setClipSel(null);
    setTool((t) => (t === 'presets' ? t : 'select'));
  }, [currentPath]);

  /* A new run on the list is the one to look at. */
  const newestRun = runs[0]?.at ?? 0;
  const seenRun = useRef(newestRun);
  useEffect(() => {
    if (newestRun !== seenRun.current) {
      seenRun.current = newestRun;
      choose(null);
    }
  }, [newestRun, choose]);

  /* Only a new take plays the loader's exit; a sentence read again has
     nothing to uncover, so its result is filed at once. */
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
  const fail = useCallback((e: unknown): void => {
    setToolError(sayIfRaw(e instanceof Error ? e.message : String(e), 'generate'));
  }, []);

  /** Keep a sound the editor made as the next version on the card. */
  const keep = async (
    sound: Sound,
    label: string,
    next: SoundMeta,
    kindOf: 'tool' | 'added' = 'tool',
  ): Promise<void> => {
    const path = await keepSound(sound, label);
    addVersion({ path, label, at: Date.now(), kind: kindOf }, next);
  };

  const withTool = async (work: () => Promise<void>): Promise<void> => {
    setToolBusy(true);
    setToolError(null);
    try {
      await work();
    } catch (e) {
      fail(e);
    } finally {
      setToolBusy(false);
    }
  };

  /** A sound file dropped or picked: the take itself with none up, else joined on at the end. */
  const addFile = (file: File): void => {
    void withTool(async () => {
      const add = await decodeFile(file);
      const base = snd;
      const name = fileBase(file.name);
      if (base === null || meta === null || current === null) {
        await keep(add, name, { kind: mode, text: '' }, 'added');
        return;
      }
      const was = clipsOf(meta, duration, nameOfTake);
      const joined = concat([base.sound, add]);
      await keep(joined, `Joined ${name}`, {
        ...meta,
        clips: [
          ...was,
          { name, note: 'From a file', start: duration, end: duration + durationOf(add) },
        ],
      });
      setPanelOpen(true);
    });
  };

  useEffect(() => {
    const consume = (): void => {
      const media = useStudioHandoff.getState().take('audio');
      if (media === null || media.kind !== 'audio') return;
      addVersion(
        { path: media.path, label: media.name, at: Date.now(), kind: 'added' },
        { kind: mode, text: '' },
      );
    };
    consume();
    return useStudioHandoff.subscribe(consume);
  }, [addVersion, mode]);

  const [dragOk, setDragOk] = useState<boolean | null>(null);
  const dragDepth = useRef(0);
  const hasFiles = (e: DragEvent<HTMLElement>): boolean =>
    Array.from(e.dataTransfer.types).includes('Files');

  // ── what the send runs ───────────────────────────────────────────────────
  const ctx = { hasSound, kind, tool, pinned };
  const sendKind = audioSendKind(ctx, prompt);
  const working = busy || enhancer.enhancing || toolBusy;
  const canSend =
    sendKind !== null &&
    !working &&
    blocked === undefined &&
    (sendKind === 'generate' || snd !== null);

  const speechRequest = (text: string, n: number) =>
    ({
      kind: 'audio',
      audioKind: 'speech',
      prompt: text,
      ...(speechModel !== '' ? { model: speechModel } : {}),
      ...(isCloned ? { refAudio } : { voice: voiceId }),
      ...(speed !== 1 ? { speed } : {}),
      n,
    }) as const;

  const soundRequest = (words: string) =>
    ({
      kind: 'audio',
      audioKind: mode,
      prompt: words,
      ...(model !== '' ? { model } : {}),
      seconds: seconds ?? (mode === 'sfx' ? 5 : 20),
      n: takes,
    }) as const;

  const speechMeta = (text: string, lines?: readonly Line[]): SoundMeta => ({
    kind: 'speech',
    text,
    voice: voiceName,
    pace: speed,
    ...(lines !== undefined ? { lines } : {}),
  });

  const runGenerate = async (asked: string): Promise<void> => {
    const words = asked.trim();
    if (mode === 'speech') {
      setRunning({ kind: 'card', sentences: splitSentences(words).length, takes });
      await run(speechRequest(words, takes), {
        label: words,
        finish: async (outputs) => {
          for (const o of outputs) setMeta(o.path, speechMeta(words));
          setPrompt('');
          return outputs;
        },
      });
      return;
    }
    const base = await enhancer.enhance(mode, words, model);
    const text = mode === 'music' ? composeMusic({ genre, words: base, bpm }) : base;
    setRunning({ kind: 'card', sentences: 0, takes });
    await run(soundRequest(text), {
      label: text,
      finish: async (outputs) => {
        for (const o of outputs) setMeta(o.path, { kind: mode, text });
        setPrompt('');
        return outputs;
      },
    });
  };

  const runChange = async (asked: string): Promise<void> => {
    if (meta === null) return;
    const change = asked.trim();
    let text: string;
    if (mode === 'music') {
      const last = tagsOf(meta.text);
      const rewritten = enhancer.enabled
        ? await enhancer.enhance('music', `${last.join(', ')}. Change: ${change}`, model)
        : changedTags(last, change);
      text = composeMusic({ genre, words: rewritten, bpm: bpmOf(tagsOf(change)) ?? bpm });
    } else {
      text = enhancer.enabled
        ? await enhancer.enhance('sfx', `${meta.text}, ${change}`, model)
        : `${meta.text}, ${change}`;
    }
    setRunning({ kind: 'card', sentences: 0, takes });
    await run(soundRequest(text), {
      label: text,
      finish: async (outputs) => {
        for (const o of outputs) setMeta(o.path, { kind: mode, text });
        setPrompt('');
        return outputs;
      },
    });
  };

  const runAppend = async (asked: string): Promise<void> => {
    const base = snd;
    const was = meta;
    if (base === null || was === null) return;
    const words = asked.trim();
    const oldLines = lines;
    setRunning({ kind: 'card', sentences: splitSentences(words).length, takes: 1 });
    await run(speechRequest(words, 1), {
      label: `Added “${words}”`,
      finish: async (outputs) =>
        Promise.all(
          outputs.map(async (o) => {
            const add = await decodeSound(o.path);
            const span = audibleSpan(add);
            const part = slice(add, span.start, span.end);
            const end = Math.min(durationOf(base.sound), audibleSpan(base.sound).end);
            const joined = concat([slice(base.sound, 0, end), part], APPEND_GAP);
            const from = end + APPEND_GAP;
            const added = placeSentences(envelope(part, 0.01), 0.01, splitSentences(words)).map(
              (l) => ({ text: l.text, start: l.start + from, end: l.end + from }),
            );
            const kept = remapLines(oldLines, [{ from: 0, to: end, at: 0 }]);
            const path = await keepSound(joined, `Added ${words}`);
            const clipsWere = was.clips;
            setMeta(path, {
              ...was,
              text: `${was.text} ${words}`.trim(),
              lines: [...kept, ...added],
              ...(clipsWere !== undefined && clipsWere.length > 0
                ? {
                    clips: [
                      ...trimClips(clipsWere, 0, end),
                      {
                        name: added[0]?.text ?? words,
                        note: noteOf(was),
                        start: end,
                        end: durationOf(joined),
                      },
                    ],
                  }
                : {}),
            });
            setPrompt('');
            return { ...o, path };
          }),
        ),
    });
  };

  const runReread = async (asked: string, index: number): Promise<void> => {
    const base = snd;
    const was = meta;
    const line = lines[index];
    if (base === null || was === null || line === undefined || current === null) return;
    const words = asked.trim();
    const oldLines = lines;
    setRunning({ kind: 'reread', line: index, on: current.path });
    await run(speechRequest(words, 1), {
      label: `Re-read sentence ${index + 1}`,
      finish: async (outputs) =>
        Promise.all(
          outputs.map(async (o) => {
            const add = await decodeSound(o.path);
            const span = audibleSpan(add);
            const part = slice(add, span.start, span.end);
            const out = splice(base.sound, line.start, line.end, part);
            const next = respliceLines(oldLines, index, words, durationOf(part));
            const delta = durationOf(part) - (line.end - line.start);
            const path = await keepSound(out, `Re-read sentence ${index + 1}`);
            setMeta(path, {
              ...was,
              text: next.map((l) => l.text).join(' '),
              lines: next,
              ...(was.clips !== undefined
                ? { clips: growClipsAt(was.clips, line.start + 0.01, delta) }
                : {}),
            });
            return { ...o, path };
          }),
        ),
    });
    setPinned(null);
    setTool('select');
    setPrompt('');
  };

  const onSend = (): void => {
    if (!canSend || sendKind === null) return;
    setToolError(null);
    clearError();
    const words = prompt;
    switch (sendKind) {
      case 'generate':
        void runGenerate(words);
        return;
      case 'change':
        void runChange(words);
        return;
      case 'append':
        void runAppend(words);
        return;
      case 'reread':
        if (pinned !== null) void runReread(words, pinned);
        return;
    }
  };

  // ── edits that need no model ─────────────────────────────────────────────
  const applyTrim = (): void => {
    const t = trim;
    const base = snd;
    if (t === null || base === null || meta === null) return;
    const len = t.end - t.start;
    const fi = fadeSeconds(t.fadeIn, len);
    const fo = fadeSeconds(t.fadeOut, len);
    const cutStart = t.start > 0.01;
    const cutEnd = t.end < duration - 0.01;
    if (!cutStart && !cutEnd && fi === 0 && fo === 0) {
      setTrim(null);
      setTool('select');
      return;
    }
    const label = [
      cutStart && cutEnd
        ? 'Trimmed both ends'
        : cutStart
          ? 'Trimmed the start'
          : cutEnd
            ? 'Trimmed the end'
            : '',
      fi > 0 && fo > 0 ? 'faded in and out' : fi > 0 ? 'faded in' : fo > 0 ? 'faded out' : '',
    ]
      .filter((s) => s !== '')
      .join(', ');
    const sentence = label.charAt(0).toUpperCase() + label.slice(1);
    void withTool(async () => {
      const out = fade(slice(base.sound, t.start, t.end), fi, fo);
      await keep(out, sentence, {
        ...meta,
        ...(meta.lines !== undefined || lines.length > 0
          ? { lines: remapLines(lines, [{ from: t.start, to: t.end, at: 0 }]) }
          : {}),
        ...(meta.clips !== undefined ? { clips: trimClips(meta.clips, t.start, t.end) } : {}),
      });
      setTrim(null);
      setTool('select');
    });
  };

  const cutAt = (t: number): void => {
    const base = snd;
    if (base === null || meta === null) return;
    const now = clipsOf(meta, duration, nameOfTake);
    const inClip = now.find((c) => t > c.start && t < c.end);
    const next =
      inClip !== undefined ? splitClips(now, t, partNames({ ...meta, lines }, inClip, t)) : null;
    if (next === null) {
      setToolError('Too close to the edge of a clip to cut there. Move a little further in.');
      return;
    }
    void withTool(async () => {
      await keep(base.sound, `Split at ${clock(t)}`, {
        ...meta,
        ...(lines.length > 0 ? { lines } : {}),
        clips: next,
      });
      setPanelOpen(true);
    });
  };

  const rearrange = (order: number[], label: string): void => {
    const base = snd;
    if (base === null || meta === null) return;
    const layout = arrangeClips(clips, order);
    void withTool(async () => {
      const out = concat(layout.segments.map((s) => slice(base.sound, s.from, s.to)));
      await keep(out, label, {
        ...meta,
        ...(lines.length > 0 ? { lines: remapLines(lines, layout.segments) } : {}),
        clips: layout.clips,
      });
      setClipSel(null);
    });
  };

  const addPause = (): void => {
    const base = snd;
    if (base === null || meta === null) return;
    const t = Math.max(0, Math.min(duration, at));
    void withTool(async () => {
      const out = insertAt(
        base.sound,
        t,
        silence(base.sound.rate, PAUSE, base.sound.channels.length),
      );
      await keep(out, `Added a pause at ${clock(t)}`, {
        ...meta,
        ...(lines.length > 0 ? { lines: growLinesAt(lines, t, PAUSE) } : {}),
        ...(meta.clips !== undefined ? { clips: growClipsAt(meta.clips, t, PAUSE) } : {}),
      });
    });
  };

  const cloneFrom = (file: File): void => {
    const clip = window.piDesktop.pathForFile(file);
    if (clip.length === 0) {
      setToolError("That clip isn't a file on this Mac, so a voice can't be cloned from it.");
      return;
    }
    void withTool(async () => {
      const sound = await decodeFile(file);
      const taken = new Set(cloned.map((v) => v.name));
      let name = 'My voice';
      for (let n = 2; taken.has(name); n++) name = `My voice ${n}`;
      const id = `clone:${Date.now().toString(36)}`;
      addVoice({ id, name, clip, seconds: durationOf(sound) });
      setRefAudio(clip);
      setVoice('');
      setModel('');
      if (mode !== 'speech') switchKind('speech');
      setSettingsOpen(true);
    });
  };

  // ── ▶ beside a voice: a sample, read once and kept ───────────────────────
  const sampleRef = useRef<HTMLAudioElement | null>(null);
  const [sampling, setSampling] = useState<string | null>(null);
  const [hearing, setHearing] = useState<string | null>(null);
  const playSample = (id: string, path: string): void => {
    sampleRef.current?.pause();
    const el = new Audio(soundUrl(path));
    sampleRef.current = el;
    el.onended = () => setHearing(null);
    el.onpause = () => setHearing((h) => (h === id ? null : h));
    setHearing(id);
    void el.play().catch(() => setHearing(null));
  };
  useEffect(() => () => sampleRef.current?.pause(), []);
  const onSample = (v: Voice): void => {
    if (hearing === v.id) {
      sampleRef.current?.pause();
      return;
    }
    const kept = samples[v.id];
    if (kept !== undefined) {
      playSample(v.id, kept);
      return;
    }
    if (sampling !== null) return;
    const sampleModel = speechModelFor(v.clip !== undefined, '', catalog);
    if (sampleModel === '') {
      setToolError(v.clip !== undefined ? AUDIO_NOT_YET.noClone : 'No speech model is available.');
      return;
    }
    setSampling(v.id);
    void window.piDesktop
      .invoke('gen:generate', {
        kind: 'audio',
        audioKind: 'speech',
        prompt: SAMPLE_LINE,
        model: sampleModel,
        ...(v.clip !== undefined ? { refAudio: v.clip } : { voice: v.id }),
        n: 1,
        requestId: `voice-sample-${Date.now().toString(36)}`,
      })
      .then((res) => {
        const path = res.outputs[0]?.path;
        if (res.error !== undefined && res.error !== '') fail(new Error(res.error));
        else if (path !== undefined) {
          setSample(v.id, path);
          playSample(v.id, path);
        }
      })
      .catch(fail)
      .finally(() => setSampling(null));
  };

  // ── tools ────────────────────────────────────────────────────────────────
  const closeAll = (): void => {
    setNotYet(null);
    setTrim(null);
    setPresetsOpen(false);
  };

  function switchKind(next: SoundKind): void {
    if (next === mode) return;
    closeAll();
    setPinned(null);
    setTool('select');
    setModel('');
    setSeconds(undefined);
    setMode(next);
    if (meta !== null && meta.kind !== next) startFresh();
  }

  const pickTool = (id: AudioToolId): void => {
    if (id === 'presets') {
      const open = !presetsOpen;
      setPresetsOpen(open);
      setTool(open ? 'presets' : 'select');
      return;
    }
    setPresetsOpen(false);
    setNotYet(null);
    setToolError(null);
    if (id !== 'pin') setPinned(null);
    if (id !== 'trim') setTrim(null);
    if (id === 'isolate') {
      // One action, not a mode: clean the take, keep the result as its next version.
      setTool('select');
      if (current === null || meta === null) return;
      const from = current.path;
      const keepMeta = meta;
      void withTool(async () => {
        const res = await window.piDesktop.invoke('gen:generate', {
          kind: 'audio',
          audioKind: 'speech',
          prompt: '',
          isolateFrom: from,
          n: 1,
          // Tagged as the room's own, so the chat does not open a card for it.
          requestId: `voice-isolate-${Date.now().toString(36)}`,
        });
        if (res.error !== undefined && res.error !== '') throw new Error(res.error);
        const path = res.outputs[0]?.path;
        if (path === undefined) throw new Error('The voice isolator finished without a file.');
        addVersion({ path, label: 'Voice isolated', at: Date.now(), kind: 'tool' }, keepMeta);
      });
      return;
    }
    if (id === 'pin') {
      if (kind !== 'speech') {
        setNotYet({
          name: 'Pin a change',
          why: kind === 'music' ? AUDIO_NOT_YET.pinMusic : AUDIO_NOT_YET.pinSfx,
        });
        setTool('select');
        return;
      }
      if (lines.length === 0) {
        setNotYet({ name: 'Pin a change', why: AUDIO_NOT_YET.noLines });
        setTool('select');
        return;
      }
      inputRef.current?.focus();
    }
    if (id === 'trim' && snd !== null) {
      setTrim({ start: 0, end: duration, fadeIn: 'off', fadeOut: 'off' });
      audioRef.current?.pause();
    }
    setTool(id);
  };

  const pinAt = (t: number): void => {
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    lines.forEach((l, i) => {
      const d = t < l.start ? l.start - t : t > l.end ? t - l.end : 0;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const line = lines[best];
    if (line === undefined) return;
    setPinned(best);
    setPrompt(line.text);
    window.setTimeout(() => {
      const el = inputRef.current;
      if (el !== null) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 0);
  };

  const pickPreset = (p: AudioPreset): void => {
    setPresetsOpen(false);
    setTool('select');
    if (p.kind !== mode) switchKind(p.kind);
    if (p.genre !== undefined) setGenre(p.genre);
    if (p.bpm !== undefined) setBpm(p.bpm);
    // A preset starts a sound: with a take of the same kind up, the card goes back to the start.
    if (hasSound && meta !== null && meta.kind === p.kind) startFresh();
    setPrompt(p.prompt);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const newSound = (): void => {
    closeAll();
    setPinned(null);
    setTool('select');
    startFresh();
  };

  // ── keys: the rail's letters, Space plays, Escape backs out one step ─────
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const typing =
        el !== null &&
        (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (e.key === 'Escape') {
        if (document.querySelector('[role="dialog"], [role="menu"]') !== null) return;
        if (pinned !== null) {
          setPinned(null);
          setPrompt('');
        } else if (trim !== null || notYet !== null) closeAll();
        else if (tool !== 'select') setTool('select');
        else if (!typing) exitModality();
        return;
      }
      if (typing) return;
      if (e.key === ' ' && snd !== null) {
        e.preventDefault();
        togglePlay();
        return;
      }
      const t = audioToolForKey(e.key);
      if (
        t !== null &&
        whyToolOff(t, { hasSound: snd !== null, waiting: job !== null }) === undefined
      ) {
        e.preventDefault();
        pickTool(t);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── geometry ─────────────────────────────────────────────────────────────
  const pendingCard = job !== null && (running === null || running.kind === 'card');
  const right = panelOpen ? 16 + PANEL_W + 20 : RAIL_CLEAR;
  const availW = Math.max(240, room.w - RAIL_CLEAR - right);
  const cardW = Math.min(CARD_MAX_W, availW);
  const cardX = Math.round(RAIL_CLEAR + (availW - cardW) / 2);
  const above = Math.max(0, room.h - (BAR_BOTTOM + barH));
  const metaRow = pendingCard ? 46 : 0;
  const waveH = Math.round(
    Math.max(WAVE_MIN, Math.min(WAVE_MAX, above - CARD_CHROME - metaRow - 2 * 30)),
  );
  const cardH = CARD_CHROME + waveH;
  const cardY = Math.round(Math.max(14, (above - cardH - metaRow) / 2));
  const rect = { x: cardX, y: cardY, w: cardW, h: cardH };
  const barW = Math.max(320, Math.min(BAR_MAX, room.w - 48));
  const barCx = panelOpen ? Math.max(barW / 2 + 16, cardX + cardW / 2) : room.w / 2;

  // ── the takes, for the strip ─────────────────────────────────────────────
  const takePaths = current?.version.takes ?? [];
  const [takePeaks, setTakePeaks] = useState<Record<string, number[]>>({});
  const takeKey = takePaths.join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the take list itself
  useEffect(() => {
    if (takePaths.length < 2) return;
    let live = true;
    for (const p of takePaths) {
      decodeSound(p)
        .then((s) => {
          if (live) setTakePeaks((m) => (m[p] !== undefined ? m : { ...m, [p]: peaksFor(p, s) }));
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [takeKey]);

  // ── what goes above the composer ─────────────────────────────────────────
  const strip = ((): JSX.Element | null => {
    if (notYet !== null) {
      return (
        <Strip name={notYet.name} testid="audio-strip-not-yet">
          <span className="ed-strip-note ed-strip-why" data-testid="editor-not-yet">
            {notYet.why}
          </span>
          <Button variant="accent" size="sm" onClick={() => setNotYet(null)}>
            Done
          </Button>
        </Strip>
      );
    }
    if (tool === 'trim' && trim !== null) {
      return (
        <Strip name="Trim" testid="audio-strip-trim">
          <span className="ae-strip-label">Fade in</span>
          <Segmented<FadeChoice>
            testid="audio-fade-in"
            value={trim.fadeIn}
            onChange={(v) => setTrim((x) => (x === null ? x : { ...x, fadeIn: v }))}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'short', label: 'Short' },
              { value: 'long', label: 'Long' },
            ]}
          />
          <span className="ae-strip-label">Fade out</span>
          <Segmented<FadeChoice>
            testid="audio-fade-out"
            value={trim.fadeOut}
            onChange={(v) => setTrim((x) => (x === null ? x : { ...x, fadeOut: v }))}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'short', label: 'Short' },
              { value: 'long', label: 'Long' },
            ]}
          />
          <Button
            variant="accent"
            size="sm"
            data-testid="audio-trim-done"
            disabled={toolBusy}
            onClick={applyTrim}
          >
            Done
          </Button>
        </Strip>
      );
    }
    if (tool === 'split' && snd !== null) {
      return (
        <Strip name="Split" testid="audio-strip-split">
          <span className="ed-strip-note">Click the wave where the cut goes</span>
          <Button
            variant="ghost"
            size="sm"
            className="ae-strip-ghost"
            data-testid="audio-cut-playhead"
            disabled={toolBusy || at <= 0.1 || at >= duration - 0.1}
            onClick={() => cutAt(at)}
          >
            Cut at {clock(at)}
          </Button>
          <Button variant="accent" size="sm" onClick={() => setTool('select')}>
            Done
          </Button>
        </Strip>
      );
    }
    if (current !== null && takePaths.length > 1 && tool === 'select' && !pendingCard) {
      return (
        <div className="ed-strip ed-cands ae-takes" data-testid="audio-takes-strip">
          <span className="ed-strip-name">{takePaths.length} takes</span>
          {takePaths.map((p, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: a take is its place in the run
              key={i}
              type="button"
              className="ae-take pd-focusable"
              data-on={p === current.path ? 'true' : undefined}
              aria-label={`Take ${i + 1}`}
              data-testid={`audio-take-${i + 1}`}
              onClick={() => choose(p)}
            >
              <span className="ae-take-n">{i + 1}</span>
              <Wave
                peaks={takePeaks[p] ?? (p === current.path && snd !== null ? snd.peaks : null)}
                width={84}
                height={26}
                pitch={3}
                bar={1.5}
                allAccent={p === current.path}
              />
            </button>
          ))}
        </div>
      );
    }
    return null;
  })();

  const problem =
    toolError ?? (error !== null && error !== '' ? sayIfRaw(error, 'generate') : null);

  const plusItems = (
    <>
      {hasSound ? (
        <DropdownMenuItem
          icon={<IconPencil size={16} />}
          description="Start again from the beginning"
          data-testid="editor-plus-new"
          onSelect={newSound}
        >
          New sound
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem
        icon={<IconFolderOpen size={16} />}
        description={
          hasSound ? 'A sound file, joined on at the end' : 'Edit a sound file from this Mac'
        }
        data-testid="audio-plus-join"
        onSelect={() => clipInput.current?.click()}
      >
        {hasSound ? 'Add a clip at the end…' : 'Add a sound…'}
      </DropdownMenuItem>
      {hasSound ? (
        <DropdownMenuItem
          icon={<IconClock size={16} />}
          description="Half a second of silence"
          data-testid="audio-plus-pause"
          onSelect={addPause}
        >
          Add a pause at the playhead
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        icon={<IconMic size={16} />}
        description="A few seconds of someone speaking"
        data-testid="audio-plus-clone"
        onSelect={() => cloneInput.current?.click()}
      >
        Clone a voice from a clip…
      </DropdownMenuItem>
    </>
  );

  // ── settings ─────────────────────────────────────────────────────────────
  const autoSpeech = speechModelFor(isCloned, '', catalog);
  const speechOptions: ModelOption[] = [
    {
      value: '',
      label: `Follows the voice · ${autoSpeech !== '' ? labelOf(autoSpeech) : 'none here'}`,
    },
    ...speechModels.map((m) => ({
      value: m.id,
      label: m.label,
      ...(m.reserved === true ? { disabled: true, hint: 'Not available yet' } : {}),
    })),
  ];
  const autoSound = mode === 'speech' ? '' : soundModelFor(mode, '', catalog);
  const soundOptions: ModelOption[] = [
    {
      value: '',
      label: `Recommended · ${autoSound !== '' ? shortModelLabel(labelOf(autoSound)) : 'none here'}`,
    },
    ...soundModels
      .filter((m) => (mode === 'music' ? !/sfx|small/.test(m.id) : true))
      .map((m) => ({
        value: m.id,
        label: m.label,
        ...(m.reserved === true ? { disabled: true, hint: 'Not available yet' } : {}),
      })),
  ];
  const presetLabel = labelOf(speechModelFor(false, '', catalog));
  const cloneLabel = labelOf(speechModelFor(true, '', catalog));
  const settings =
    kind === 'speech' ? (
      <VoiceSettingsBody
        voices={BUILT_IN_VOICES}
        yours={yours}
        voice={voiceId}
        onVoice={pickVoice}
        onClone={() => cloneInput.current?.click()}
        sampleOf={(id) => (sampling === id ? 'reading' : hearing === id ? 'playing' : 'idle')}
        onSample={onSample}
        pace={speed}
        onPace={setSpeed}
        takes={takes}
        onTakes={setCount}
        takesNote={
          oneTake
            ? 'Built-in voices read the same way every time, so they make one take.'
            : undefined
        }
        model={model}
        modelLabel={speechOptions.find((o) => o.value === model)?.label ?? labelOf(model)}
        models={speechOptions}
        onModel={setModel}
        modelHint={`Built-in voices use ${presetLabel}, which reads the same way every time. Your voices use ${cloneLabel}.`}
      />
    ) : kind === 'music' ? (
      <MusicSettingsBody
        genre={genre}
        onGenre={setGenre}
        bpm={bpm}
        onBpm={setBpm}
        seconds={seconds ?? 20}
        onSeconds={setSeconds}
        takes={takes}
        onTakes={setCount}
        model={model}
        modelLabel={soundOptions.find((o) => o.value === model)?.label ?? labelOf(model)}
        models={soundOptions}
        onModel={setModel}
        enhance={enhancer.enabled}
        onEnhance={enhancer.setEnabled}
      />
    ) : (
      <SoundSettingsBody
        seconds={seconds ?? 5}
        onSeconds={setSeconds}
        takes={takes}
        onTakes={setCount}
        model={model}
        modelLabel={soundOptions.find((o) => o.value === model)?.label ?? labelOf(model)}
        models={soundOptions}
        onModel={setModel}
        enhance={enhancer.enabled}
        onEnhance={enhancer.setEnabled}
      />
    );

  const kindChoices: ModelChoice[] = KINDS.map((k) => ({
    value: k.value,
    label: k.label,
    hint: k.hint,
  }));
  const footer =
    trim !== null
      ? `${secondsLabel(trim.end - trim.start)} after trimming · was ${secondsLabel(duration)}`
      : meta !== null && current !== null
        ? takeFooter(
            { ...meta, ...(clips.length > 1 ? { clips } : {}) },
            { index: current.take, count: current.version.takes.length },
            {
              label: current.version.model !== undefined ? labelOf(current.version.model) : '',
              ...(current.version.seed !== undefined ? { seed: current.version.seed } : {}),
            },
          )
        : '';
  const trimView =
    trim !== null
      ? {
          start: trim.start,
          end: trim.end,
          fadeIn: fadeSeconds(trim.fadeIn, trim.end - trim.start),
          fadeOut: fadeSeconds(trim.fadeOut, trim.end - trim.start),
        }
      : null;
  const pendingLine =
    job !== null
      ? audioWaitingLine(job, Date.now() - job.startedAt, {
          kind,
          takes: running?.kind === 'card' ? running.takes : running?.kind === 'reread' ? 1 : takes,
          ...(running?.kind === 'card' ? { sentences: running.sentences } : {}),
          ...(running?.kind === 'reread' ? { reread: running.line } : {}),
        })
      : '';

  // ── the room ─────────────────────────────────────────────────────────────
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop target for files; the room's controls are its own buttons
    <div
      className="ed-host ae-host"
      data-testid="audio-editor"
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
        const file = Array.from(e.dataTransfer.files).find((f) => studioAccepts('audio', f.name));
        if (file === undefined) {
          setDragOk(false);
          window.setTimeout(() => setDragOk(null), 2200);
          return;
        }
        setDragOk(null);
        addFile(file);
      }}
    >
      <input
        ref={clipInput}
        type="file"
        accept="audio/*"
        hidden
        data-testid="audio-file-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f !== undefined) addFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={cloneInput}
        type="file"
        accept="audio/*"
        hidden
        data-testid="audio-clone-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f !== undefined) cloneFrom(f);
          e.target.value = '';
        }}
      />
      {current !== null ? (
        // biome-ignore lint/a11y/useMediaCaption: a made sound has no caption track; its words are on the card
        <audio
          ref={audioRef}
          src={soundUrl(current.path)}
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => {
            setPlaying(false);
            if (audioRef.current !== null) setAt(audioRef.current.currentTime);
          }}
          onEnded={() => {
            setPlaying(false);
            setAt(duration);
          }}
          hidden
        />
      ) : null}
      {dragOk !== null ? (
        <div className="pd-studio-veil" data-ok={dragOk ? 'yes' : 'no'}>
          <span>
            {dragOk
              ? hasSound
                ? 'Drop to add it at the end'
                : 'Drop to edit this sound'
              : "This workspace can't use that file"}
          </span>
        </div>
      ) : null}

      <div className="ed-room" ref={roomRef}>
        {pendingCard && job !== null ? (
          <GeneratingCard
            rect={rect}
            label={job.prompt}
            progress={progressOf(job)}
            line={pendingLine}
            done={job.items !== undefined}
            onDone={() => {
              finishReveal();
              setRunning(null);
            }}
          />
        ) : current !== null && meta !== null ? (
          <TakeCard
            rect={rect}
            waveH={waveH}
            duration={duration}
            peaks={snd?.peaks ?? null}
            kind={kind}
            lines={lines}
            tags={tags}
            caption={meta.kind === 'sfx' ? meta.text : ''}
            grid={grid}
            clips={clips}
            at={at}
            playing={playing}
            onPlay={togglePlay}
            onSeek={seek}
            tool={tool}
            pinned={pinned}
            onPin={pinAt}
            rereading={
              running?.kind === 'reread' && running.on === current.path ? running.line : null
            }
            trim={trimView}
            onTrim={(edge, t) =>
              setTrim((x) => {
                if (x === null) return x;
                const next = clampTrim(
                  edge === 'start' ? t : x.start,
                  edge === 'end' ? t : x.end,
                  duration,
                  edge,
                );
                return { ...x, ...next };
              })
            }
            onCut={cutAt}
            footer={footer}
            problem={drawProblem}
          />
        ) : (
          <EditorStart
            title="Start a sound"
            line="Type words to read aloud, or describe music or a sound."
            cards={AUDIO_STARTERS.map(
              (p): StartCard => ({
                id: p.id,
                icon: STARTER_ICONS[p.id] ?? <IconWaveform size={24} />,
                title: p.title,
                line: p.hint,
                onPick: () => {
                  if (p.id === 'clone') {
                    switchKind('speech');
                    cloneInput.current?.click();
                    return;
                  }
                  if (p.kind !== mode) switchKind(p.kind);
                  if (p.genre !== undefined) setGenre(p.genre);
                  if (p.bpm !== undefined) setBpm(p.bpm);
                  setPrompt(p.prompt);
                  inputRef.current?.focus();
                },
              }),
            )}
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
                  testid="audio-add-clip"
                  onClick={() => clipInput.current?.click()}
                >
                  or drop a clip anywhere
                </EditorStartAction>
              </>
            }
            bottom={BAR_BOTTOM + barH}
          />
        )}

        <EditorRail<AudioToolId>
          tools={AUDIO_RAIL.map((t): RailItem<AudioToolId> | 'gap' => {
            if (t === 'gap') return t;
            const off = whyToolOff(t.id, {
              hasSound: snd !== null,
              waiting: job !== null || toolBusy,
            });
            return { ...t, icon: audioToolIcon(t.id), ...(off !== undefined ? { off } : {}) };
          })}
          active={tool}
          onTool={pickTool}
          refFor={(id) => (id === 'presets' ? presetsRef : undefined)}
        />
        <PresetsGallery
          open={presetsOpen}
          onOpenChange={(o) => {
            setPresetsOpen(o);
            if (!o && tool === 'presets') setTool('select');
          }}
          anchorRef={presetsRef}
          presets={AUDIO_PRESETS}
          sub="Each one starts a sound"
          onPick={(p) => {
            const preset = AUDIO_PRESETS.find((x) => x.id === p.id);
            if (preset !== undefined) pickPreset(preset);
          }}
        />

        {panelOpen ? (
          <EditorPanelShell label="History and clips">
            <PanelSection title="History" count={versions.length}>
              <HistoryList
                rows={versions.map((v) => ({
                  key: v.key,
                  label: v.label,
                  at: v.at,
                  current: v.key === current?.version.key,
                }))}
                empty="What you make and change here is listed in order."
                onPick={(key) => {
                  const first = versions.find((v) => v.key === key)?.takes[0];
                  if (first !== undefined) choose(first);
                }}
              />
            </PanelSection>
            <ClipsSection
              clips={clips}
              peaks={snd?.peaks ?? null}
              duration={duration}
              selected={clipSel}
              onSelect={(i) => {
                setClipSel(i);
                const c = clips[i];
                if (c !== undefined) seek(c.start);
              }}
              onMove={(i, by) => {
                const order = clips.map((_, k) => k);
                const j = i + by;
                if (j < 0 || j >= order.length) return;
                [order[i], order[j]] = [order[j] as number, order[i] as number];
                const c = clips[i];
                rearrange(order, `Moved ${c?.name ?? 'a clip'} ${by < 0 ? 'earlier' : 'later'}`);
              }}
              onRemove={(i) => {
                const c = clips[i];
                rearrange(
                  clips.map((_, k) => k).filter((k) => k !== i),
                  `Removed ${c?.name ?? 'a clip'}`,
                );
              }}
              onAdd={() => clipInput.current?.click()}
              busy={working || !hasSound}
            />
          </EditorPanelShell>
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
          ) : blocked !== undefined && (sendKind !== null || !hasSound) ? (
            <p className="ed-problem" role="status" data-testid="editor-blocked">
              <span>{blocked}</span>
            </p>
          ) : null}
          <EditorComposer
            text={prompt}
            onText={setPrompt}
            placeholder={audioPlaceholder(ctx)}
            canSend={canSend}
            onSend={onSend}
            chips={
              pinned !== null ? (
                <PinChip
                  pin={{ n: 1, label: `Sentence ${pinned + 1}` }}
                  op="Re-read"
                  onRemove={() => {
                    setPinned(null);
                    setPrompt('');
                  }}
                />
              ) : null
            }
            model={{
              label: kindLabel(mode),
              value: mode,
              choices: kindChoices,
              onChange: (v) => switchKind(v as SoundKind),
              title: 'What your words become',
            }}
            settingsLabel={settingsLabel(kind)}
            settingsOpen={settingsOpen}
            onSettingsOpen={setSettingsOpen}
            settings={settings}
            modules={
              <>
                <ModuleCard id={mode === 'speech' ? 'audio' : 'comfy'} place="studio" />
                {runModel !== '' ? <ModuleCard id={`weights:${runModel}`} place="studio" /> : null}
              </>
            }
            menu={plusItems}
            {...(busy && job?.cancellable === true ? { onStop: cancel } : {})}
            inputRef={inputRef}
          />
        </div>
      </div>
    </div>
  );
}
