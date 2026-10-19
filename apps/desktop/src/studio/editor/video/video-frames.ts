/**
 * A CLIP'S FRAMES, READ IN THE WINDOW — for the shot bar, the takes strip and
 * the Shots panel, and the one frame Grab a frame keeps.
 *
 * No ffmpeg is bundled, so main cannot cut stills out of a clip; the window
 * can: a hidden, muted `<video>` is seeked to each moment and drawn onto a
 * canvas. Done once per clip (cached by URL), a few dozen small frames, in the
 * background — a shot bar that fills in a beat after the clip appears is fine;
 * one that blocks the room while it reads is not.
 *
 * Everything here is best effort: a clip that will not decode leaves the bar
 * its plain dark segment, never an error.
 */

/** What a clip is, once its metadata has loaded. */
export interface ClipInfo {
  readonly duration: number;
  readonly width: number;
  readonly height: number;
}

export interface ClipFrames extends ClipInfo {
  /** The moments read, in seconds, ascending. */
  readonly times: readonly number[];
  /** One small JPEG data URL per moment. */
  readonly urls: readonly string[];
}

/** Frames read per clip: enough for a shot bar 1000 px wide at 40 px tall. */
const FRAMES_PER_CLIP = 24;
/** The height frames are drawn at — the shot bar's 40 px, at 2× for a retina panel. */
const FRAME_H = 80;

const infos = new Map<string, Promise<ClipInfo>>();
const frames = new Map<string, Promise<ClipFrames>>();

function once(video: HTMLVideoElement, event: string, ms = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (): void => {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', fail);
      resolve();
    };
    const fail = (): void => {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', fail);
      reject(new Error('the clip could not be read'));
    };
    const timer = setTimeout(fail, ms);
    video.addEventListener(event, done);
    video.addEventListener('error', fail);
  });
}

function hiddenVideo(src: string): HTMLVideoElement {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.playsInline = true;
  v.crossOrigin = 'anonymous';
  v.src = src;
  return v;
}

/**
 * A recorded stream (a `MediaRecorder` webm) reports an Infinity duration
 * until it has been seeked past its end; seeking far ahead makes it learn.
 */
async function realDuration(v: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(v.duration) && v.duration > 0) return v.duration;
  v.currentTime = 1e7;
  await once(v, 'seeked').catch(() => undefined);
  const d = v.duration;
  v.currentTime = 0;
  await once(v, 'seeked').catch(() => undefined);
  return Number.isFinite(d) && d > 0 ? d : 0;
}

/** A clip's length and size. Cached per URL. */
export function clipInfo(src: string): Promise<ClipInfo> {
  let p = infos.get(src);
  if (p === undefined) {
    p = (async () => {
      const v = hiddenVideo(src);
      v.preload = 'metadata';
      await once(v, 'loadedmetadata');
      const duration = await realDuration(v);
      const info = { duration, width: v.videoWidth, height: v.videoHeight };
      v.removeAttribute('src');
      v.load();
      return info;
    })();
    p.catch(() => infos.delete(src));
    infos.set(src, p);
  }
  return p;
}

/** A clip's frames, read once. Cached per URL. */
export function clipFrames(src: string, count = FRAMES_PER_CLIP): Promise<ClipFrames> {
  let p = frames.get(src);
  if (p === undefined) {
    p = (async () => {
      const v = hiddenVideo(src);
      await once(v, 'loadeddata');
      const duration = await realDuration(v);
      const w = v.videoWidth || 16;
      const h = v.videoHeight || 9;
      const canvas = document.createElement('canvas');
      canvas.height = FRAME_H;
      canvas.width = Math.max(1, Math.round((FRAME_H * w) / h));
      const ctx = canvas.getContext('2d');
      const times: number[] = [];
      const urls: string[] = [];
      if (ctx !== null && duration > 0) {
        for (let i = 0; i < count; i++) {
          const t = Math.min(duration - 0.01, ((i + 0.5) / count) * duration);
          v.currentTime = Math.max(0, t);
          await once(v, 'seeked');
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          times.push(t);
          urls.push(canvas.toDataURL('image/jpeg', 0.72));
        }
      }
      v.removeAttribute('src');
      v.load();
      return { duration, width: w, height: h, times, urls };
    })();
    p.catch(() => frames.delete(src));
    frames.set(src, p);
  }
  return p;
}

/** The frame read nearest to `t`, or undefined before any are read. */
export function frameNear(set: ClipFrames | undefined, t: number): string | undefined {
  if (set === undefined || set.urls.length === 0) return undefined;
  let best = 0;
  for (let i = 1; i < set.times.length; i++) {
    if (Math.abs((set.times[i] as number) - t) < Math.abs((set.times[best] as number) - t)) {
      best = i;
    }
  }
  return set.urls[best];
}

/**
 * The frame on screen, at the clip's own size, as PNG bytes (base64) — what
 * Grab a frame keeps through `editor:save-picture`.
 */
export function grabFrame(video: HTMLVideoElement): string | null {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!(w > 0) || !(h > 0)) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return null;
  try {
    ctx.drawImage(video, 0, 0, w, h);
    const url = canvas.toDataURL('image/png');
    return url.slice(url.indexOf(',') + 1);
  } catch {
    return null;
  }
}
