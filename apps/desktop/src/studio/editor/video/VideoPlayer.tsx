/**
 * THE CLIP ON THE TABLE: the player and, under it, the shot bar.
 *
 * The player is the app's own clip player (VideoSurface's anatomy and its big
 * rounded play triangle, no circle while paused) — but it plays a CUT: the
 * shots in order, each from its in point to its out point, switching file at a
 * seam. Nothing is encoded to play a trim or a join; the ranges simply play in
 * order (the design's "No backend" row for trim, join and play in the app).
 *
 * The shot bar is the design's one new surface: the video's frames in one row,
 * one segment per shot (its frames read by video-frames.ts), the shot the tools
 * act on ringed in the text colour, a teal playhead, and the time. While Trim
 * is on, the selected shot is drawn at its whole clip with what is cut away
 * dimmed and two teal handles to drag.
 *
 * Keys, while the player or the bar has focus — VideoSurface's own: Space or K
 * plays and pauses, ← → move 5 s, J L 10 s.
 */
import {
  type JSX,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { create } from 'zustand';
import { GlyphPause, GlyphPlay, seekForKey } from '../../../media/VideoSurface';
import { rectStyle } from '../EditorCanvas';
import type { Rect } from '../editor-model';
import { type ClipFrames, clipFrames, frameNear } from './video-frames';
import {
  atX,
  barLayout,
  clock,
  locate,
  nextPlaying,
  type Shot,
  startOf,
  tilesFor,
  tileTimes,
  totalLength,
  trimShot,
  xOf,
} from './video-model';
import { takeSrc } from './video-store';

/** The shot bar's height, the air above it, and the time's column. */
export const BAR_H = 40;
export const BAR_GAP = 14;
const TIME_W = 112;
const SEG_GAP = 3;

/**
 * The playhead, for the few things outside the player that show it (a
 * strip's "at 0:01.6"): a tiny store, so a clip playing at 60 frames a second
 * re-renders those readouts and not the whole room.
 */
export const usePlayhead = create<{ readonly t: number }>(() => ({ t: 0 }));

/** What the room can ask of the player from outside. */
export interface PlayerHandle {
  readonly video: () => HTMLVideoElement | null;
  /** The video's clock now, in seconds. */
  readonly time: () => number;
  readonly seek: (t: number) => void;
  readonly pause: () => void;
}

export function VideoPlayer({
  shots,
  selected,
  onSelect,
  box,
  trimming,
  onTrim,
  sound,
  onClip,
  handle,
  tag,
  onTag,
}: {
  shots: readonly Shot[];
  selected: number;
  onSelect: (index: number) => void;
  /** The player's rectangle in the room. */
  box: Rect;
  /** Trim is on: the selected shot is drawn whole, with handles. */
  trimming: boolean;
  /** A handle moved: the selected shot's new range (live). */
  onTrim: (index: number, inT: number, outT: number) => void;
  sound: boolean;
  /** A clip's length and size, read from its file. */
  onClip: (path: string, duration: number, size: { w: number; h: number }) => void;
  handle: MutableRefObject<PlayerHandle | null>;
  /** A pill at the player's top left ("Shot 3 · in point"). */
  tag?: string | null;
  onTag?: (tag: string | null) => void;
}): JSX.Element {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const shotsRef = useRef(shots);
  shotsRef.current = shots;
  const [cur, setCur] = useState(0);
  const curRef = useRef(0);
  curRef.current = cur;
  const [t, setT] = useState(0);
  const tRef = useRef(0);
  tRef.current = t;
  const [playing, setPlaying] = useState(false);
  /* The loaded clip's shape: a clip the box's own shape fills it (no hairline of
     letterbox from rounding); one of another shape is shown whole. */
  const [clipAspect, setClipAspect] = useState<number | null>(null);
  const pending = useRef<{ local: number; play: boolean } | null>(null);
  const total = totalLength(shots);

  /* ── loading a shot and seeking in it ── */
  const load = useCallback((index: number, local: number, play: boolean): void => {
    const v = videoRef.current;
    const s = shotsRef.current[index];
    if (v === null || s === undefined) return;
    setCur(index);
    curRef.current = index;
    const url = takeSrc(s);
    if (v.dataset.src !== url) {
      v.dataset.src = url;
      pending.current = { local, play };
      v.src = url;
      return;
    }
    v.currentTime = local;
    if (play) void v.play().catch(() => undefined);
  }, []);

  const seek = useCallback(
    (time: number): void => {
      const list = shotsRef.current;
      const at = locate(list, Math.max(0, time));
      if (at === null) return;
      const v = videoRef.current;
      load(at.index, at.local, v !== null && !v.paused);
      setT(startOf(list, at.index) + (at.local - (list[at.index]?.in ?? 0)));
    },
    [load],
  );

  handle.current = {
    video: () => videoRef.current,
    time: () => tRef.current,
    seek,
    pause: () => videoRef.current?.pause(),
  };

  /* The first shot, as soon as there is one; and the clip again if its file changed. */
  const firstKey = shots.map((s) => `${s.path}:${s.off === true ? 0 : 1}`).join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-anchored when the shots' files change, not on every range drag
  useEffect(() => {
    const list = shotsRef.current;
    if (list.length === 0) return;
    const index = curRef.current < list.length ? curRef.current : 0;
    const at = locate(list, tRef.current) ?? { index, local: list[index]?.in ?? 0 };
    load(at.index, at.local, false);
  }, [firstKey, load]);

  /* A range changed under the playhead (a trim): keep the playhead inside it. */
  useEffect(() => {
    const v = videoRef.current;
    const s = shots[cur];
    if (v === null || s === undefined || pending.current !== null) return;
    if (v.currentTime < s.in - 0.01 || v.currentTime > s.out + 0.01) {
      v.currentTime = Math.min(Math.max(v.currentTime, s.in), s.out);
    }
    setT(startOf(shots, cur) + (Math.min(Math.max(v.currentTime, s.in), s.out) - s.in));
  }, [shots, cur]);

  /* Trim opens on the selected shot: at its in point, unless the playhead is
     already in it (where Split would cut). */
  // biome-ignore lint/correctness/useExhaustiveDependencies: on Trim opening, not on every range change
  useEffect(() => {
    if (!trimming || curRef.current === selected) return;
    const s = shotsRef.current[selected];
    if (s === undefined) return;
    load(selected, s.in, false);
    setT(startOf(shotsRef.current, selected));
  }, [trimming, load]);

  /* ── the element's own events ── */
  useEffect(() => {
    const v = videoRef.current;
    if (v === null) return;
    const meta = (): void => {
      const path = shotsRef.current[curRef.current]?.path;
      if (path !== undefined && Number.isFinite(v.duration) && v.duration > 0) {
        onClip(path, v.duration, { w: v.videoWidth, h: v.videoHeight });
      }
      if (v.videoWidth > 0 && v.videoHeight > 0) setClipAspect(v.videoWidth / v.videoHeight);
      const want = pending.current;
      if (want !== null) {
        pending.current = null;
        v.currentTime = want.local;
        if (want.play) void v.play().catch(() => undefined);
      }
    };
    const onPlay = (): void => setPlaying(true);
    const onPause = (): void => setPlaying(false);
    const onSeeked = (): void => {
      const list = shotsRef.current;
      const s = list[curRef.current];
      if (s === undefined) return;
      setT(startOf(list, curRef.current) + Math.max(0, Math.min(v.currentTime, s.out) - s.in));
    };
    v.addEventListener('loadedmetadata', meta);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('seeked', onSeeked);
    return () => {
      v.removeEventListener('loadedmetadata', meta);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('seeked', onSeeked);
    };
  }, [onClip]);

  /* ── playing across seams: a frame clock while it plays ── */
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const step = (): void => {
      const v = videoRef.current;
      const list = shotsRef.current;
      const s = list[curRef.current];
      if (v === null || s === undefined) return;
      if (v.currentTime >= s.out - 0.02 || v.ended) {
        const next = nextPlaying(list, curRef.current);
        if (next === null) {
          v.pause();
          setT(totalLength(list));
          return;
        }
        load(next, list[next]?.in ?? 0, true);
      } else {
        setT(startOf(list, curRef.current) + Math.max(0, v.currentTime - s.in));
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, load]);

  useEffect(() => {
    const v = videoRef.current;
    if (v !== null) v.muted = !sound;
  }, [sound]);

  useEffect(() => {
    usePlayhead.setState({ t });
  }, [t]);

  const toggle = (): void => {
    const v = videoRef.current;
    if (v === null) return;
    if (!v.paused) {
      v.pause();
      return;
    }
    const list = shotsRef.current;
    if (tRef.current >= totalLength(list) - 0.05) {
      const first = locate(list, 0);
      if (first !== null) load(first.index, first.local, true);
      return;
    }
    const s = list[curRef.current];
    if (s !== undefined && (v.currentTime < s.in || v.currentTime >= s.out - 0.02)) {
      load(curRef.current, s.in, true);
      return;
    }
    void v.play().catch(() => undefined);
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'BUTTON') return;
    const want = seekForKey(e.key);
    if (want === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (want === 'toggle') toggle();
    else seek(Math.min(total, Math.max(0, tRef.current + want)));
  };

  /* ── the shot bar ── */
  const trackW = Math.max(0, box.w - TIME_W);
  const expand = trimming ? selected : null;
  const layout = useMemo(() => barLayout(shots, trackW, SEG_GAP, expand), [shots, trackW, expand]);
  const at = locate(shots, t);
  const headX = at !== null ? xOf(layout, at.index, at.local) : 0;
  const frames = useClipFramesFor(shots);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const scrubTo = (clientX: number): void => {
    const el = trackRef.current;
    if (el === null) return;
    const x = clientX - el.getBoundingClientRect().left;
    const hit = atX(layout, x);
    if (hit === null) return;
    const s = shots[hit.index];
    if (s === undefined) return;
    if (hit.index !== selected) onSelect(hit.index);
    const local = Math.min(Math.max(hit.local, s.in), s.out);
    const time = startOf(shots, hit.index) + (local - s.in);
    load(hit.index, local, false);
    setT(time);
  };

  const onTrackDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).closest('.ved-handle') !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    videoRef.current?.pause();
    scrubTo(e.clientX);
  };

  /* A handle moved: the player shows THAT shot at that edge, and the playhead
     sits on it — whichever shot was loaded before. */
  const showEdge = (index: number, range: Shot, side: 'in' | 'out'): void => {
    const local = side === 'in' ? range.in : Math.max(range.in, range.out - 0.04);
    load(index, local, false);
    setT(startOf(shotsRef.current, index) + (local - range.in));
  };

  const dragHandle = (side: 'in' | 'out') => (e: ReactPointerEvent<HTMLSpanElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const el = trackRef.current;
    const seg = layout.find((g) => g.index === selected);
    const s = shots[selected];
    if (el === null || seg === undefined || s === undefined) return;
    videoRef.current?.pause();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const left = el.getBoundingClientRect().left;
    const move = (clientX: number): void => {
      const x = clientX - left - seg.x;
      const local =
        seg.from + Math.max(0, Math.min(1, x / Math.max(1, seg.w))) * (seg.to - seg.from);
      const live = shotsRef.current[selected] ?? s;
      const next = side === 'in' ? trimShot(live, local, live.out) : trimShot(live, live.in, local);
      onTrim(selected, next.in, next.out);
      showEdge(selected, next, side);
      onTag?.(`Shot ${selected + 1} · ${side === 'in' ? 'in point' : 'out point'}`);
    };
    move(e.clientX);
    const onMove = (ev: PointerEvent): void => move(ev.clientX);
    const onUp = (): void => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  /* The arrow keys on a handle: a tenth of a second at a time, the frame shown. */
  const nudgeHandle = (side: 'in' | 'out', by: number): void => {
    const live = shotsRef.current[selected];
    if (live === undefined) return;
    const n =
      side === 'in'
        ? trimShot(live, live.in + by, live.out)
        : trimShot(live, live.in, live.out + by);
    onTrim(selected, n.in, n.out);
    showEdge(selected, n, side);
    onTag?.(`Shot ${selected + 1} · ${side === 'in' ? 'in point' : 'out point'}`);
  };

  const many = shots.filter((s) => s.off !== true).length > 1;

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: relays the player's keys, as VideoSurface does */}
      <div
        className="ved-player pd-media-stage"
        data-testid="video-player"
        style={rectStyle(box)}
        onKeyDown={onKeyDown}
      >
        {/* biome-ignore lint/a11y/useMediaCaption: a generated clip has no caption track to offer. */}
        <video
          ref={videoRef}
          className="ved-player-el"
          style={{ objectFit: fitOf(clipAspect, box) }}
          data-testid="video-player-el"
          crossOrigin="anonymous"
          preload="auto"
          playsInline
          tabIndex={0}
          onClick={toggle}
        />
        {tag !== undefined && tag !== null ? (
          <span className="pd-pending-phase ved-tag" data-testid="video-player-tag">
            {tag}
          </span>
        ) : null}
        <button
          type="button"
          className="pd-media-bigplay pd-focusable"
          data-playing={playing ? 'true' : undefined}
          data-testid="video-play"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={toggle}
        >
          {playing ? <GlyphPause /> : <GlyphPlay />}
        </button>
      </div>

      <div
        className="ved-bar"
        data-testid="video-shotbar"
        style={{ left: box.x, top: box.y + box.h + BAR_GAP, width: box.w, height: BAR_H }}
      >
        <div
          ref={trackRef}
          className="ved-track pd-focusable"
          style={{ width: trackW }}
          data-many={many ? 'true' : undefined}
          role="slider"
          tabIndex={0}
          aria-label="Shot bar"
          aria-valuemin={0}
          aria-valuemax={Math.round(total * 10) / 10}
          aria-valuenow={Math.round(t * 10) / 10}
          aria-valuetext={`${clock(t)} of ${clock(total)}`}
          onKeyDown={onKeyDown}
          onPointerDown={onTrackDown}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) scrubTo(e.clientX);
          }}
        >
          {layout.map((seg) => {
            const s = shots[seg.index];
            if (s === undefined) return null;
            const set = frames[takeSrc(s)];
            const tiles = tileTimes(seg.from, seg.to, tilesFor(seg.w, BAR_H));
            const trim = trimming && seg.index === selected && s.duration > 0;
            const inF = trim ? s.in / s.duration : 0;
            const outF = trim ? s.out / s.duration : 1;
            return (
              <div
                key={s.id}
                className="ved-seg"
                data-on={seg.index === selected ? 'true' : undefined}
                data-trim={trim ? 'true' : undefined}
                data-testid={`video-seg-${seg.index}`}
                style={{ left: seg.x, width: seg.w }}
              >
                <span className="ved-seg-frames">
                  {tiles.map((time, i) => {
                    const url = frameNear(set, time);
                    return url !== undefined ? (
                      // biome-ignore lint/a11y/useAltText: frames of the clip, decoration under the scrubber
                      // biome-ignore lint/suspicious/noArrayIndexKey: a tile is its place in the strip
                      <img key={i} src={url} draggable={false} />
                    ) : (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a tile is its place in the strip
                      <i key={i} />
                    );
                  })}
                </span>
                {many ? <span className="ved-seg-name">{seg.index + 1}</span> : null}
                {trim ? (
                  <>
                    <i className="ved-dim" style={{ left: 0, width: `${inF * 100}%` }} />
                    <i className="ved-dim" style={{ left: `${outF * 100}%`, right: 0 }} />
                    <span
                      className="ved-trim"
                      data-testid="video-trim-range"
                      style={{ left: `${inF * 100}%`, width: `${(outF - inF) * 100}%` }}
                    >
                      <span
                        className="ved-handle ved-handle--in"
                        data-testid="video-trim-in"
                        role="slider"
                        tabIndex={0}
                        aria-label="In point"
                        aria-valuemin={0}
                        aria-valuemax={s.duration}
                        aria-valuenow={s.in}
                        onPointerDown={dragHandle('in')}
                        onKeyDown={(e) => {
                          const by =
                            e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0;
                          if (by === 0) return;
                          e.preventDefault();
                          e.stopPropagation();
                          nudgeHandle('in', by);
                        }}
                      />
                      <span
                        className="ved-handle ved-handle--out"
                        data-testid="video-trim-out"
                        role="slider"
                        tabIndex={0}
                        aria-label="Out point"
                        aria-valuemin={0}
                        aria-valuemax={s.duration}
                        aria-valuenow={s.out}
                        onPointerDown={dragHandle('out')}
                        onKeyDown={(e) => {
                          const by =
                            e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0;
                          if (by === 0) return;
                          e.preventDefault();
                          e.stopPropagation();
                          nudgeHandle('out', by);
                        }}
                      />
                    </span>
                  </>
                ) : null}
              </div>
            );
          })}
          {headX !== null && layout.length > 0 ? (
            <span className="ved-playhead" data-testid="video-playhead" style={{ left: headX }} />
          ) : null}
        </div>
        <span className="ved-time" data-testid="video-time">
          <b>{clock(t)}</b>/ {clock(total)}
        </span>
      </div>
    </>
  );
}

/** Each shot's clip frames, read in the background and kept by URL. */
function useClipFramesFor(shots: readonly Shot[]): Readonly<Record<string, ClipFrames>> {
  const [sets, setSets] = useState<Record<string, ClipFrames>>({});
  const urls = [...new Set(shots.map((s) => takeSrc(s)))].join('\n');
  useEffect(() => {
    let live = true;
    for (const url of urls.split('\n')) {
      if (url === '') continue;
      clipFrames(url)
        .then((set) => {
          if (live) setSets((cur) => (cur[url] === set ? cur : { ...cur, [url]: set }));
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [urls]);
  return sets;
}

/** Cover when the clip is the box's shape (within 3%), contain when it is not. */
function fitOf(clipAspect: number | null, box: Rect): 'cover' | 'contain' {
  if (clipAspect === null || !(box.h > 0)) return 'contain';
  const boxAspect = box.w / box.h;
  return Math.abs(clipAspect - boxAspect) / boxAspect < 0.03 ? 'cover' : 'contain';
}
