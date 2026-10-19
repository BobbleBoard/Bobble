/**
 * THE VIDEO WORKSPACE'S EDITOR LAYOUT — direction A, "the clip on the table"
 * (deliverables/ui-design/video-editor/proto-a/RATIONALE.md).
 *
 * The Image editor's room with a clip where the picture was: the player in the
 * middle with the shot bar of its frames under it, the tool rail on the left,
 * the chat composer under it with one "Video settings" chip, takes in a strip
 * above the composer, and History and Shots behind one toggle in the top bar.
 * The rules are in video-model.ts; the memory in video-store.ts; the player and
 * its bar in VideoPlayer.tsx. Everything that is not video is the editors'
 * shared parts (../EditorParts, ../EditorComposer, ../EditorStart).
 *
 * It shares everything that is not layout with the Simple layout: the same
 * drafts (what you typed, shape, size, length, model, the enhancer, steps and
 * seed), the same job slot (one generation per room, its Stop and its reveal)
 * and the same runs — so switching layouts mid-thought loses nothing, and a
 * clip made here is in Simple's list and the other way round.
 */
import { sayIfRaw } from '@bobble/shared';
import {
  Button,
  DropdownMenuItem,
  Glyph,
  IconBolt,
  IconClose,
  IconFilm,
  IconImage,
  IconPencil,
  IconPhone,
  IconUpload,
  IconVideo,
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
import { exportFile } from '../../../media/media-actions';
import { PendingMediaCard } from '../../../media/PendingMediaCard';
import { useGenStore } from '../../../state/gen-store';
import { exitModality, useModalityStore } from '../../../state/modality-store';
import { useStudioHandoff } from '../../../state/studio-handoff';
import { aspectOf } from '../../StudioRun';
import { useStudioDraft } from '../../studio-draft';
import { useEnhancer } from '../../use-enhancer';
import { studioAccepts } from '../../use-handoff';
import { studioBlockedReason, useStudio } from '../../use-studio';
import { EXAMPLES, SHAPES, type Shape } from '../../video-options';
import { rectStyle, WaitingLine } from '../EditorCanvas';
import { EditorComposer } from '../EditorComposer';
import {
  EditorPanelShell,
  EditorRail,
  HistoryList,
  type HistoryRow,
  PanelSection,
  PresetsGallery,
  type RailItem,
  Strip,
} from '../EditorParts';
import { EditorStart, EditorStartAction } from '../EditorStart';
import { videoToolIcon } from '../editor-icons';
import { fitPicture, LOADER_MAX_BOARD, type Preset } from '../editor-model';
import { AddShotMenu, ShotsList, TakesStrip, VideoSettingsBody } from './VideoParts';
import { BAR_GAP, BAR_H, type PlayerHandle, usePlayhead, VideoPlayer } from './VideoPlayer';
import { clipInfo, grabFrame } from './video-frames';
import {
  addShot,
  canJoin,
  clock,
  frameRateOf,
  isWholeTake,
  joinWithNext,
  recommendedVideoModel,
  replaceShot,
  type Shot,
  seconds,
  shortModelName,
  shotLength,
  splitAt,
  type Take,
  toggleShot,
  trimLabel,
  trimShot,
  VIDEO_NOT_YET,
  VIDEO_PRESETS,
  VIDEO_RAIL,
  type VideoToolId,
  videoPlaceholder,
  videoSendKind,
  videoToolForKey,
  videoToolOff,
  wholeShot,
} from './video-model';
import { takeSrc, useVideoDoc, useVideoEditor } from './video-store';
import '../../../tripo/tripo.css';
import '../editor.css';
import './video-editor.css';

const RAIL_CLEAR = 84;
const PANEL_W = 256;
const BAR_BOTTOM = 18;
const BAR_MAX = 700;

type NotYetVideo = keyof typeof VIDEO_NOT_YET;

let shotSeq = 0;
const newShotId = (): string => {
  shotSeq += 1;
  return `shot:${Date.now().toString(36)}:${shotSeq}`;
};

export function VideoEditor(): JSX.Element {
  // ── the knobs: the Simple layout's own drafts ───────────────────────────
  const [prompt, setPrompt] = useStudioDraft('video', 'prompt', '');
  const [model, setModel] = useStudioDraft('video', 'model', '');
  const [shape, setShape] = useStudioDraft<Shape>('video', 'shape', 'landscape');
  const [long, setLong] = useStudioDraft<number>('video', 'long', 512);
  const [length, setLength] = useStudioDraft<number>('video', 'seconds', 4);
  const [steps] = useStudioDraft<number | ''>('video', 'steps', '');
  const [seed] = useStudioDraft<number | ''>('video', 'seed', '');
  const size = (SHAPES.find((x) => x.value === shape) ?? SHAPES[0]).of(long);
  const enhancer = useEnhancer(useCallback((next: string) => setPrompt(next), [setPrompt]));

  const catalog = useGenStore((s) => s.catalog);
  const models = useMemo(() => catalog.filter((m) => m.modality === 'video'), [catalog]);
  const blocked = studioBlockedReason(models, 'video');
  const recommended = recommendedVideoModel(models);
  const resolved = model !== '' ? model : (recommended?.id ?? null);
  const resolvedLabel = models.find((m) => m.id === resolved)?.label;
  const engineName =
    resolvedLabel !== undefined
      ? shortModelName(resolvedLabel)
      : models.length > 0
        ? 'Recommended'
        : '';
  const modelChoices = [
    {
      value: '',
      label:
        recommended !== null ? `Recommended · ${shortModelName(recommended.label)}` : 'Recommended',
    },
    ...models.map((m) => ({
      value: m.id,
      label: m.label,
      ...(m.reserved === true ? { disabled: true, hint: 'Not available yet' } : {}),
    })),
  ];

  const { busy, error, runs, job, run, cancel, finishReveal, clearError } = useStudio('video');
  const doc = useVideoDoc();
  const { takes, shots, cut, take, selected } = doc;
  const panelOpen = useVideoEditor((s) => s.panelOpen);
  const sound = useVideoEditor((s) => s.sound);
  const durations = useVideoEditor((s) => s.durations);
  const sizes = useVideoEditor((s) => s.sizes);
  const edits = useVideoEditor((s) => s.edits);
  const currentEdit = useVideoEditor((s) => s.currentEdit);
  const storeProblem = useVideoEditor((s) => s.problem);
  useEffect(() => useVideoEditor.getState().setEngine(engineName), [engineName]);
  /* History and Shots are closed by default, and closed again on leaving. */
  useEffect(() => () => useVideoEditor.getState().setPanelOpen(false), []);

  // ── the room's own state ─────────────────────────────────────────────────
  const [tool, setTool] = useState<VideoToolId>('select');
  const [notYet, setNotYet] = useState<NotYetVideo | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [toolError, setToolError] = useState<string | null>(null);
  const [grabbing, setGrabbing] = useState(false);
  /** The cut when Trim opened, so Escape can put it back. */
  const trimFrom = useRef<{ shots: readonly Shot[] | null } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const presetsRef = useRef<HTMLButtonElement | null>(null);
  const roomRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const player = useRef<PlayerHandle | null>(null);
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

  const hasClip = take !== null || (cut && shots.length > 0);
  const moving = cut ? true : take?.kind === 'video';
  const onScreen = shots[selected]?.path ?? take?.path ?? null;

  /* Each take's length and size, read once, so the strip and the bar can say them. */
  const noteClip = useVideoEditor((s) => s.noteClip);
  const unread = takes
    .filter((t) => t.kind === 'video' && durations[t.path] === undefined)
    .map((t) => `${t.path}\t${takeSrc(t)}`)
    .join('\n');
  useEffect(() => {
    for (const line of unread.split('\n')) {
      if (line === '') continue;
      const [path = '', src = ''] = line.split('\t');
      clipInfo(src)
        .then((info) => {
          if (info.duration > 0) noteClip(path, info.duration, { w: info.width, h: info.height });
        })
        .catch(() => undefined);
    }
  }, [unread, noteClip]);

  const durationOf = useCallback(
    async (t: { path: string; src?: string }): Promise<number> => {
      const known = useVideoEditor.getState().durations[t.path];
      if (known !== undefined && known > 0) return known;
      const info = await clipInfo(takeSrc(t));
      if (info.duration > 0) noteClip(t.path, info.duration, { w: info.width, h: info.height });
      return info.duration;
    },
    [noteClip],
  );

  /** The cut as it stands, every shot with its length known — before any edit. */
  const materialize = useCallback(async (): Promise<Shot[]> => {
    const out: Shot[] = [];
    for (const s of shots) {
      if (s.duration > 0) out.push(s);
      else {
        const d = await durationOf(s);
        out.push({ ...s, duration: d, out: s.out > 0 ? s.out : d });
      }
    }
    return out;
  }, [shots, durationOf]);

  /* A new take on the list is the one to look at: alone, or in the selected shot. */
  const newestRun = runs[0]?.at ?? 0;
  const seenRun = useRef(newestRun);
  useEffect(() => {
    if (newestRun === seenRun.current) return;
    seenRun.current = newestRun;
    const s = useVideoEditor.getState();
    const newest = takes[takes.length - 1];
    if (s.shots === null || newest === undefined || newest.kind !== 'video') {
      s.choose(null);
      return;
    }
    const index = s.selected;
    void durationOf(newest).then((d) => {
      if (!(d > 0)) return;
      const live = useVideoEditor.getState();
      if (live.shots === null) return;
      live.setShots(
        replaceShot(live.shots, index, wholeShot(newest, d, newShotId())),
        `${newest.label} in shot ${index + 1}`,
        index,
      );
    });
  }, [newestRun, takes, durationOf]);

  /* A clock for the waiting line, only while something runs. */
  const [, tick] = useState(0);
  useEffect(() => {
    if (job === null) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [job]);

  // ── clips handed to the room, dropped on it, or added ───────────────────
  const addClip = useVideoEditor((s) => s.addClip);
  useEffect(() => {
    const consume = (): void => {
      const media = useStudioHandoff.getState().take('video');
      if (media === null) return;
      if (media.kind === 'image') {
        setNotYet('firstFrame');
        return;
      }
      if (media.kind !== 'video') return;
      addClip({
        path: media.path,
        name: media.name,
        at: Date.now(),
        ...(media.previewUrl !== undefined ? { src: media.previewUrl } : {}),
      });
    };
    consume();
    return useStudioHandoff.subscribe(consume);
  }, [addClip]);

  /** Add the first usable clip in a drop or a pick. 'picture' when it was one. */
  const addFiles = useCallback(
    (files: readonly File[]): 'added' | 'picture' | 'none' => {
      const clip = files.find((f) => studioAccepts('video', f.name));
      if (clip !== undefined) {
        const path = window.piDesktop.pathForFile(clip);
        if (path.length === 0) return 'none';
        addClip({ path, name: clip.name, at: Date.now(), src: URL.createObjectURL(clip) });
        return 'added';
      }
      return files.some((f) => studioAccepts('image', f.name)) ? 'picture' : 'none';
    },
    [addClip],
  );
  const [drag, setDrag] = useState<'ok' | 'picture' | 'no' | null>(null);
  const dragDepth = useRef(0);
  const hasFiles = (e: DragEvent<HTMLElement>): boolean =>
    Array.from(e.dataTransfer.types).includes('Files');

  // ── what the send runs ───────────────────────────────────────────────────
  const ctx = { hasClip, tool, shots: shots.length, selected };
  const kind = videoSendKind(ctx, prompt);
  const working = busy || enhancer.enhancing;
  const canSend = kind !== null && !working && blocked === undefined;

  const onSend = (): void => {
    if (!canSend) return;
    setToolError(null);
    clearError();
    const asked = prompt;
    void (async () => {
      const base = await enhancer.enhance('video', asked, model);
      await run({
        kind: 'video',
        prompt: base,
        size,
        seconds: length,
        fps: frameRateOf(resolved),
        ...(model !== '' ? { model } : {}),
        ...(steps !== '' ? { steps } : {}),
        ...(seed !== '' ? { seed } : {}),
      });
    })();
  };

  // ── takes, shots and edits ───────────────────────────────────────────────
  const chooseTake = (t: Take): void => {
    setToolError(null);
    if (!cut) {
      useVideoEditor.getState().choose(t.path);
      return;
    }
    if (t.kind !== 'video') {
      setToolError('An animation can only be shown on its own, not as a shot in a video.');
      return;
    }
    // The take already in the selected shot: nothing to swap (and its trim stays).
    if (shots[selected]?.path === t.path) return;
    void durationOf(t).then((d) => {
      if (!(d > 0)) return;
      const s = useVideoEditor.getState();
      if (s.shots === null) return;
      s.setShots(
        replaceShot(s.shots, s.selected, wholeShot(t, d, newShotId())),
        `${t.label} in shot ${s.selected + 1}`,
      );
    });
  };

  const joinTake = (t: Take): void => {
    setToolError(null);
    if (t.kind !== 'video' || (!cut && take?.kind === 'image')) {
      setToolError("An animation can't be joined into a video; only video clips can.");
      return;
    }
    void (async () => {
      const base = await materialize();
      const d = await durationOf(t);
      if (!(d > 0)) {
        setToolError("That take can't be read, so it can't be joined.");
        return;
      }
      const next = addShot(base, selected, wholeShot(t, d, newShotId()));
      const live = next.filter((x) => x.off !== true).length;
      useVideoEditor
        .getState()
        .setShots(next, `Joined into ${live} shots`, Math.min(next.length - 1, selected + 1));
    })();
  };

  const selectShot = (index: number): void => {
    useVideoEditor.getState().select(index);
    const s = shots[index];
    if (s === undefined || s.off === true) return;
    let at = 0;
    for (let i = 0; i < index; i++) {
      const p = shots[i] as Shot;
      if (p.off !== true) at += shotLength(p);
    }
    player.current?.seek(at);
  };

  const toggleOff = (index: number): void => {
    void (async () => {
      const base = await materialize();
      const s = base[index];
      if (s === undefined) return;
      useVideoEditor
        .getState()
        .setShots(
          toggleShot(base, index),
          s.off === true ? `Put shot ${index + 1} back` : `Left shot ${index + 1} out`,
        );
    })();
  };

  // ── tools ────────────────────────────────────────────────────────────────
  const endTrim = (keep: boolean): void => {
    const from = trimFrom.current;
    trimFrom.current = null;
    setTag(null);
    setNote(null);
    if (from === null) return;
    const s = useVideoEditor.getState();
    if (!keep) {
      if (from.shots === null) s.choose(take?.path ?? null);
      else s.setShots(from.shots);
      return;
    }
    const before = from.shots;
    const now = s.shots;
    if (now === null) return;
    const changed =
      before === null ? !isWholeTake(now) : JSON.stringify(before) !== JSON.stringify(now);
    if (!changed) {
      // Trim opened on an uncut take and closed with nothing cut: still uncut.
      if (before === null) s.choose(take?.path ?? null);
      return;
    }
    const sel = now[s.selected];
    const many = now.filter((x) => x.off !== true).length > 1;
    s.setShots(
      now,
      sel !== undefined ? trimLabel(s.selected + 1, many, shotLength(sel)) : 'Trimmed',
    );
  };

  const closeAll = (): void => {
    setNotYet(null);
    setPresetsOpen(false);
    if (tool === 'trim') endTrim(true);
  };

  const pickTool = (id: VideoToolId): void => {
    setToolError(null);
    if (id === 'presets') {
      const open = !presetsOpen;
      setPresetsOpen(open);
      setTool(open ? 'presets' : 'select');
      return;
    }
    setPresetsOpen(false);
    if (tool === 'trim' && id !== 'trim') endTrim(true);
    if (id === 'extend') {
      setNotYet('extend');
      setTool('select');
      return;
    }
    setNotYet(null);
    if (id === 'trim' && tool !== 'trim') {
      trimFrom.current = { shots: cut ? useVideoEditor.getState().shots : null };
      void materialize().then((base) => {
        if (base.length > 0) useVideoEditor.getState().setShots(base);
      });
      player.current?.pause();
    }
    if (id === 'frame') player.current?.pause();
    setTool(id);
    if (id === 'select') inputRef.current?.focus();
  };

  const onTrim = (index: number, inT: number, outT: number): void => {
    const s = useVideoEditor.getState();
    const list = s.shots;
    if (list === null) return;
    const target = list[index];
    if (target === undefined) return;
    s.setShots(list.map((x, i) => (i === index ? trimShot(x, inT, outT) : x)));
  };

  const doSplit = (): void => {
    const list = useVideoEditor.getState().shots;
    if (list === null) return;
    const t = player.current?.time() ?? 0;
    const next = splitAt(list, t, newShotId());
    if (next === null) {
      setNote('Move the playhead into the shot, away from its ends, to split it there.');
      return;
    }
    setNote(null);
    let index = 0;
    for (let i = 0; i < next.length; i++)
      if (next[i]?.id !== list[i]?.id) {
        index = i;
        break;
      }
    // History keeps the split as its own edit; Trim goes on from it.
    useVideoEditor.getState().setShots(next, `Split shot ${index + 1} at ${clock(t)}`, index + 1);
    trimFrom.current = { shots: next };
  };

  const doJoin = (): void => {
    const s = useVideoEditor.getState();
    const list = s.shots;
    if (list === null) return;
    const i = canJoin(list, s.selected)
      ? s.selected
      : canJoin(list, s.selected - 1)
        ? s.selected - 1
        : -1;
    if (i < 0) return;
    const next = joinWithNext(list, i);
    s.setShots(next, `Joined shots ${i + 1} and ${i + 2}`, i);
    trimFrom.current = { shots: next };
  };

  const grab = async (dest: 'image' | 'save'): Promise<void> => {
    const v = player.current?.video() ?? null;
    if (v === null) return;
    const b64 = grabFrame(v);
    if (b64 === null) {
      setToolError("Couldn't read that frame. Try another moment.");
      return;
    }
    setGrabbing(true);
    try {
      const at = clock(player.current?.time() ?? 0);
      const name = `${take?.prompt ?? 'video'} frame ${at}`;
      const res = await window.piDesktop.invoke('editor:save-picture', { base64: b64, name });
      if (!res.ok) {
        setToolError(res.reason);
        return;
      }
      const file = res.path.split('/').pop() ?? 'frame.png';
      if (dest === 'save') {
        exportFile(res.path, file);
        return;
      }
      useStudioHandoff.getState().offer('image', {
        path: res.path,
        name: file,
        kind: 'image',
        ...(take !== null ? { prompt: take.prompt } : {}),
      });
      setTool('select');
      useModalityStore.getState().setView('image');
    } catch {
      setToolError("Couldn't keep that frame. Try again.");
    } finally {
      setGrabbing(false);
    }
  };

  const pickPreset = (p: Preset): void => {
    setPresetsOpen(false);
    setTool('select');
    if (p.notYet !== undefined) {
      setNotYet('firstFrame');
      return;
    }
    setNotYet(null);
    setPrompt(p.prompt);
    inputRef.current?.focus();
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
        if (notYet !== null) setNotYet(null);
        else if (tool === 'trim') {
          endTrim(false);
          setTool('select');
        } else if (tool !== 'select') setTool('select');
        else if (!typing) exitModality();
        return;
      }
      if (typing) return;
      const t = videoToolForKey(e.key);
      if (t === null) return;
      if (videoToolOff(t, { hasClip, moving }) !== null && t !== 'extend') return;
      e.preventDefault();
      pickTool(t);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── geometry ─────────────────────────────────────────────────────────────
  const pendingCard = job !== null;
  /* The video's frame is its first shot's shape — the shape an export takes —
     so the player and the shot bar hold still while the selection moves; a
     shot of another shape plays inside it, whole. */
  const frameShot = shots.find((s) => s.off !== true) ?? shots[0];
  const framePath = frameShot?.path ?? onScreen;
  const takeSize = framePath !== null && framePath !== undefined ? sizes[framePath] : undefined;
  const aspect = pendingCard
    ? (aspectOf(job?.size) ?? 16 / 9)
    : takeSize !== undefined && takeSize.h > 0
      ? takeSize.w / takeSize.h
      : (aspectOf(size) ?? 16 / 9);
  const right = panelOpen ? 16 + PANEL_W + 20 : RAIL_CLEAR;
  const box = fitPicture(room, aspect, {
    left: RAIL_CLEAR,
    right,
    top: 22,
    bottom: BAR_BOTTOM + barH + 22 + BAR_GAP + BAR_H,
  });
  const barW = Math.max(320, Math.min(BAR_MAX, room.w - 48));
  const barCx = panelOpen ? Math.max(barW / 2 + 16, box.x + box.w / 2) : room.w / 2;

  // ── what goes above the composer ─────────────────────────────────────────
  const selShot = shots[selected];
  const strip = ((): JSX.Element | null => {
    if (notYet !== null) {
      return (
        <Strip
          name={notYet === 'extend' ? 'Extend' : 'From a picture'}
          testid={`video-strip-${notYet}`}
        >
          <span className="ed-strip-note ed-strip-why" data-testid="video-not-yet">
            {VIDEO_NOT_YET[notYet]}
          </span>
          <Button variant="accent" size="sm" onClick={() => setNotYet(null)}>
            Done
          </Button>
        </Strip>
      );
    }
    if (tool === 'trim' && selShot !== undefined) {
      const joinable = canJoin(shots, selected) || canJoin(shots, selected - 1);
      return (
        <Strip name="Trim" testid="video-strip-trim">
          <span className="ved-readout">
            In <b data-testid="video-trim-in-readout">{clock(selShot.in)}</b>
          </span>
          <span className="ved-readout">
            Out <b data-testid="video-trim-out-readout">{clock(selShot.out)}</b>
          </span>
          <span className="ed-strip-note" data-testid="video-trim-length">
            {shotLength(selShot).toFixed(1)} of {selShot.duration.toFixed(1)} s
          </span>
          {note !== null ? <span className="ed-strip-note ed-strip-why">{note}</span> : null}
          <Button variant="ghost" size="sm" data-testid="video-split" onClick={doSplit}>
            Split
          </Button>
          {joinable ? (
            <Button variant="ghost" size="sm" data-testid="video-join" onClick={doJoin}>
              Join
            </Button>
          ) : null}
          <Button
            variant="accent"
            size="sm"
            data-testid="video-trim-done"
            onClick={() => {
              endTrim(true);
              setTool('select');
            }}
          >
            Done
          </Button>
        </Strip>
      );
    }
    if (tool === 'frame') {
      return (
        <Strip name="Grab a frame" testid="video-strip-frame">
          <PlayheadReadout />
          <Button
            variant="ghost"
            size="sm"
            data-testid="video-frame-save"
            disabled={grabbing}
            onClick={() => void grab('save')}
          >
            Save as picture…
          </Button>
          <Button
            variant="accent"
            size="sm"
            data-testid="video-frame-image"
            disabled={grabbing}
            onClick={() => void grab('image')}
          >
            To Image Workspace
          </Button>
        </Strip>
      );
    }
    if (takes.length > 1 && tool === 'select' && !pendingCard) {
      return (
        <TakesStrip
          takes={takes}
          onScreen={onScreen}
          durations={durations}
          onChoose={chooseTake}
          onJoin={joinTake}
        />
      );
    }
    return null;
  })();

  const problem =
    toolError ??
    storeProblem ??
    (error !== null && error !== '' ? sayIfRaw(error, 'generate') : null);

  // ── History rows ────────────────────────────────────────────────────────
  const inVideo = new Set(shots.filter((s) => s.off !== true).map((s) => s.path));
  const historyRows: HistoryRow[] = [
    ...takes.map((t) => ({
      key: `take:${t.path}`,
      label: t.label,
      at: t.at,
      title: `${t.label}: ${t.prompt}`,
      current: !cut && take?.path === t.path,
      branch: !inVideo.has(t.path),
    })),
    ...edits.map((e) => ({
      key: e.key,
      label: e.label,
      at: e.at,
      current: cut && currentEdit === e.key,
    })),
  ]
    .sort((a, b) => a.at - b.at)
    /* A take made and not used hangs off the line — never the first row, which
       has no line above it to hang from. */
    .map((row, i) => (i === 0 && 'branch' in row ? { ...row, branch: false } : row));

  // ── the room ─────────────────────────────────────────────────────────────
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop target for files; the room's controls are its own buttons
    <div
      className="ed-host"
      data-testid="video-editor"
      data-tool={tool}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current += 1;
        setDrag('ok');
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDrag(null);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        const got = addFiles(Array.from(e.dataTransfer.files));
        if (got === 'added') {
          setDrag(null);
          return;
        }
        setDrag(got === 'picture' ? 'picture' : 'no');
        window.setTimeout(() => setDrag(null), 2600);
      }}
    >
      <input
        ref={fileRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,.m4v"
        hidden
        data-testid="video-file-input"
        onChange={(e) => {
          const got = addFiles(Array.from(e.target.files ?? []));
          if (got === 'picture') setNotYet('firstFrame');
          e.target.value = '';
        }}
      />
      {drag !== null ? (
        <div className="pd-studio-veil" data-ok={drag === 'ok' ? 'yes' : 'no'}>
          <span>
            {drag === 'ok'
              ? 'Drop to add this clip'
              : drag === 'picture'
                ? "Starting from a picture isn't available yet"
                : "This workspace can't use that file"}
          </span>
        </div>
      ) : null}

      <div className="ed-room" ref={roomRef}>
        {pendingCard && job !== null ? (
          <>
            <div
              className="ed-doc ed-doc--pending"
              style={rectStyle(box)}
              data-testid="video-pending"
            >
              <PendingMediaCard
                kind="video"
                label={job.prompt}
                progressKey={`studio:video:${job.startedAt}`}
                aspect={aspect}
                width={box.w}
                maxBoard={LOADER_MAX_BOARD}
                {...(job.total !== undefined && job.total > 0 && job.step !== undefined
                  ? { progress: Math.min(1, job.step / job.total), steps: job.total }
                  : {})}
                {...(job.items !== undefined && job.items.length > 0 ? { item: job.items[0] } : {})}
                onRevealed={finishReveal}
              />
            </div>
            <WaitingLine
              box={box}
              job={job}
              takes={1}
              extra={`${seconds(length)} at ${(job.size ?? size).replace('x', ' × ')}`}
              onStop={job.cancellable ? cancel : undefined}
            />
          </>
        ) : take !== null && take.kind === 'image' && !cut ? (
          <div className="ved-still" style={rectStyle(box)} data-testid="video-still">
            {/* biome-ignore lint/a11y/useAltText: the take on screen; its words are in History */}
            <img src={takeSrc(take)} draggable={false} />
          </div>
        ) : hasClip && shots.length > 0 ? (
          <VideoPlayer
            shots={shots}
            selected={selected}
            onSelect={(i) => useVideoEditor.getState().select(i)}
            box={box}
            trimming={tool === 'trim'}
            onTrim={onTrim}
            sound={sound}
            onClip={noteClip}
            handle={player}
            tag={tag}
            onTag={setTag}
          />
        ) : (
          <EditorStart
            title="Start a video"
            line="Describe a shot below, or drop in a clip to trim and join."
            cardTestid="video-starter"
            cards={[
              {
                id: 'shot',
                icon: <IconVideo size={24} />,
                title: 'Describe a shot',
                line: 'One subject, one action, one place',
                onPick: () => {
                  setShape('landscape');
                  setLength(4);
                  setPrompt(EXAMPLES[0] ?? '');
                  inputRef.current?.focus();
                },
              },
              {
                id: 'draft',
                icon: <IconBolt size={24} />,
                title: 'Quick draft',
                line: 'Two seconds at the smallest size',
                onPick: () => {
                  setLength(2);
                  setLong(512);
                  setPrompt(EXAMPLES[1] ?? '');
                  inputRef.current?.focus();
                },
              },
              {
                id: 'vertical',
                icon: <IconPhone size={24} />,
                title: 'Vertical clip',
                line: '9:16, made for a phone',
                onPick: () => {
                  setShape('portrait');
                  setLength(4);
                  setPrompt(EXAMPLES[2] ?? '');
                  inputRef.current?.focus();
                },
              },
              {
                id: 'clip',
                icon: <IconFilm size={24} />,
                title: 'Add a clip',
                line: 'Trim or join one from this Mac',
                onPick: () => fileRef.current?.click(),
              },
            ]}
            actions={
              <>
                <EditorStartAction
                  strong
                  icon={<Glyph name="presets" size={14} />}
                  testid="video-all-presets"
                  onClick={() => {
                    setPresetsOpen(true);
                    setTool('presets');
                  }}
                >
                  All presets
                </EditorStartAction>
                <EditorStartAction
                  icon={<IconUpload size={14} />}
                  testid="video-add-clip"
                  onClick={() => fileRef.current?.click()}
                >
                  or drop a clip anywhere
                </EditorStartAction>
              </>
            }
            bottom={BAR_BOTTOM + barH}
          />
        )}

        <EditorRail<VideoToolId>
          tools={VIDEO_RAIL.map((t): RailItem<VideoToolId> | 'gap' => {
            if (t === 'gap') return t;
            const off = videoToolOff(t.id, { hasClip, moving });
            return {
              ...t,
              icon: videoToolIcon(t.id),
              ...(off !== null ? { off, explains: hasClip && t.id === 'extend' } : {}),
            };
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
          presets={VIDEO_PRESETS}
          sub={hasClip ? 'Each one makes a new take' : 'Each one starts a clip'}
          onPick={pickPreset}
        />

        {panelOpen ? (
          <EditorPanelShell label="History and shots">
            <PanelSection title="History" count={historyRows.length}>
              <HistoryList
                rows={historyRows}
                empty="What you make and change here is listed in order."
                onPick={(key) => {
                  if (key.startsWith('take:')) useVideoEditor.getState().choose(key.slice(5));
                  else useVideoEditor.getState().restore(key);
                }}
              />
            </PanelSection>
            <PanelSection
              title="Shots"
              count={shots.length}
              action={
                <AddShotMenu takes={takes.filter((t) => t.kind === 'video')} onJoin={joinTake} />
              }
            >
              <ShotsList
                shots={shots}
                takes={takes}
                selected={selected}
                onSelect={selectShot}
                onToggle={toggleOff}
              />
            </PanelSection>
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
                  useVideoEditor.getState().setProblem(null);
                  clearError();
                }}
              >
                <IconClose size={12} />
              </button>
            </p>
          ) : blocked !== undefined && kind === 'generate' ? (
            <p className="ed-problem" role="status" data-testid="editor-blocked">
              <span>{blocked}</span>
            </p>
          ) : null}
          <EditorComposer
            text={prompt}
            onText={setPrompt}
            placeholder={videoPlaceholder(ctx)}
            canSend={canSend}
            onSend={onSend}
            modules={
              <>
                <ModuleCard id="comfy" place="studio" />
                {model !== '' ? <ModuleCard id={`weights:${model}`} place="studio" /> : null}
              </>
            }
            menu={
              <>
                {hasClip ? (
                  <DropdownMenuItem
                    icon={<IconPencil size={16} />}
                    description="Start again from a description"
                    data-testid="video-plus-new"
                    onSelect={() => {
                      closeAll();
                      setTool('select');
                      useVideoEditor.getState().startFresh();
                    }}
                  >
                    New video
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  icon={<IconFilm size={16} />}
                  description="Trim it, or join it to this video"
                  data-testid="video-plus-add"
                  onSelect={() => fileRef.current?.click()}
                >
                  Add a clip…
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<IconImage size={16} />}
                  description="Not available yet"
                  data-testid="video-plus-first-frame"
                  onSelect={() => {
                    closeAll();
                    setTool('select');
                    setNotYet('firstFrame');
                  }}
                >
                  A picture as the first frame
                </DropdownMenuItem>
              </>
            }
            settingsLabel="Video settings"
            settingsClassName="ved-settings"
            settingsOpen={settingsOpen}
            onSettingsOpen={setSettingsOpen}
            settings={
              <VideoSettingsBody
                shape={shape}
                onShape={setShape}
                long={long}
                onLong={setLong}
                size={size}
                length={length}
                onLength={setLength}
                sound={sound}
                onSound={(v) => useVideoEditor.getState().setSound(v)}
                model={model}
                onModel={setModel}
                models={modelChoices}
                resolvedModel={resolved}
                enhance={enhancer.enabled}
                onEnhance={enhancer.setEnabled}
              />
            }
            inputRef={inputRef}
          />
        </div>
      </div>
    </div>
  );
}

/** "At 0:01.6" — the playhead, live, without re-rendering the room. */
function PlayheadReadout(): JSX.Element {
  const t = usePlayhead((s) => s.t);
  return (
    <span className="ved-readout" data-testid="video-frame-at">
      At <b>{clock(t)}</b>
    </span>
  );
}
