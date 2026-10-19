/**
 * The Video editor's rules: which tools can run, what the send makes, how the
 * shots play end to end, how trim, split and join change them, where a moment
 * sits on the shot bar, and what an export encodes.
 */
import { describe, expect, it } from 'vitest';
import {
  addShot,
  atX,
  barLayout,
  canJoin,
  clock,
  cutOf,
  docOf,
  exportProblem,
  frameRateOf,
  isWholeTake,
  joinWithNext,
  lengthLine,
  locate,
  MIN_SHOT,
  makesSound,
  NO_CLIP,
  nextPlaying,
  recommendedVideoModel,
  replaceShot,
  type Shot,
  seconds,
  shortModelName,
  sizeLine,
  splitAt,
  startOf,
  takesOf,
  tilesFor,
  tileTimes,
  toggleShot,
  totalLength,
  trimLabel,
  trimShot,
  VIDEO_NOT_YET,
  VIDEO_RAIL,
  videoPlaceholder,
  videoSendKind,
  videoToolForKey,
  videoToolOff,
  wholeShot,
  xOf,
} from './video-model';

const shot = (id: string, path: string, duration: number, inn = 0, out = duration): Shot => ({
  id,
  path,
  duration,
  in: inn,
  out,
});

/* The design's teaser: wide 4 s, the sun 2 s, close at dusk trimmed to 2.8 s. */
const THREE: Shot[] = [
  shot('a', '/v/wide.mp4', 4),
  shot('b', '/v/sun.mp4', 2),
  shot('c', '/v/close.mp4', 4, 0.4, 3.2),
];

describe('the rail', () => {
  it('is Select, Trim, Extend | Grab a frame | Presets', () => {
    expect(VIDEO_RAIL.map((t) => (t === 'gap' ? '|' : t.id))).toEqual([
      'select',
      'trim',
      'extend',
      '|',
      'frame',
      '|',
      'presets',
    ]);
    expect(videoToolForKey('t')).toBe('trim');
    expect(videoToolForKey('F')).toBe('frame');
    expect(videoToolForKey('q')).toBeNull();
  });

  it('dims only what truly cannot run, with the reason', () => {
    const none = { hasClip: false, moving: false };
    expect(videoToolOff('select', none)).toBeNull();
    expect(videoToolOff('presets', none)).toBeNull();
    expect(videoToolOff('trim', none)).toBe(NO_CLIP);
    expect(videoToolOff('frame', none)).toBe(NO_CLIP);
    expect(videoToolOff('extend', none)).toBe(NO_CLIP);
    const clip = { hasClip: true, moving: true };
    expect(videoToolOff('trim', clip)).toBeNull();
    expect(videoToolOff('frame', clip)).toBeNull();
    // Extend has no backend: dimmed, and its strip says the whole reason.
    expect(videoToolOff('extend', clip)).toBe('Not available yet');
    expect(VIDEO_NOT_YET.extend).toMatch(/only start from words/);
    // An animation (HyperFrames) is a moving picture, not a seekable video.
    expect(videoToolOff('trim', { hasClip: true, moving: false })).toMatch(/video clip/);
  });
});

describe('the composer', () => {
  const ctx = { hasClip: true, tool: 'select' as const, shots: 1, selected: 0 };

  it('makes a take from words, and nothing while a tool owns the moment', () => {
    expect(videoSendKind(ctx, 'a red boat')).toBe('generate');
    expect(videoSendKind(ctx, '   ')).toBeNull();
    expect(videoSendKind({ ...ctx, tool: 'trim' }, 'words')).toBeNull();
    expect(videoSendKind({ ...ctx, tool: 'frame' }, 'words')).toBeNull();
  });

  it('names what send will do', () => {
    expect(videoPlaceholder({ ...ctx, hasClip: false })).toBe('Describe a shot…');
    expect(videoPlaceholder(ctx)).toBe('Describe a new take…');
    expect(videoPlaceholder({ ...ctx, shots: 3, selected: 2 })).toBe(
      'Describe a new take of shot 3…',
    );
    expect(videoPlaceholder({ ...ctx, tool: 'trim' })).toMatch(/Drag the ends, then Done/);
  });
});

describe('models and cost', () => {
  const catalog = [
    { id: 'ltx-2.5-distilled', label: 'LTX-2.5 22B distilled (video + audio)' },
    { id: 'wan2.1-t2v-1.3b', label: 'Wan2.1 T2V (1.3B)', recommended: true },
    { id: 'ltx-2', label: 'LTX-2 distilled (safetensors, default)', reserved: true },
  ];

  it('resolves Recommended the way main does: a runnable recommended model', () => {
    expect(recommendedVideoModel(catalog)?.id).toBe('wan2.1-t2v-1.3b');
    expect(recommendedVideoModel([catalog[2] as (typeof catalog)[number]])?.id).toBe('ltx-2');
    expect(recommendedVideoModel([])).toBeNull();
  });

  it('shortens a catalog label to the name the top bar has room for', () => {
    expect(shortModelName('LTX-2.5 22B distilled (video + audio)')).toBe('LTX-2.5');
    expect(shortModelName('Wan2.1 T2V (1.3B)')).toBe('Wan2.1 T2V');
    expect(shortModelName('MiniMax H3 (pruned, Q3)')).toBe('MiniMax H3');
  });

  it('asks each graph for frames at the rate it renders, so a 4 s clip is 4 s', () => {
    expect(frameRateOf('wan2.1-t2v-1.3b')).toBe(16);
    expect(frameRateOf('ltx-2.5-distilled')).toBe(24);
    expect(frameRateOf(undefined)).toBe(24);
    expect(makesSound('ltx-2.5-distilled')).toBe(true);
    expect(makesSound('wan2.1-t2v-1.3b')).toBe(false);
  });

  it('names a length in frames, and in minutes only from a measured run', () => {
    expect(lengthLine(4, '768x432', 'ltx-2.5-distilled')).toBe(
      '96 frames. About 9 min, measured on an M5 Pro.',
    );
    expect(lengthLine(4, '768x432', 'wan2.1-t2v-1.3b')).toBe(
      '64 frames. About 10 min, measured on an M5 Pro.',
    );
    expect(lengthLine(2, '768x432', 'minimax-h3')).toBe('48 frames.');
    expect(sizeLine('768x432', 768)).toBe('768 × 432. The size the model was trained at.');
  });
});

describe('takes', () => {
  it('numbers every take oldest first, runs and added clips together', () => {
    const takes = takesOf(
      [
        { prompt: 'second', at: 20, items: [{ path: '/v/2.mp4', kind: 'video' }] },
        { prompt: 'first', at: 10, items: [{ path: '/v/1.mp4', kind: 'video' }] },
        { prompt: 'a song', at: 15, items: [{ path: '/v/x.wav', kind: 'audio' }] },
      ],
      [{ path: '/clips/from-this-mac/mine.mov', name: 'mine.mov', at: 30, src: 'blob:1' }],
    );
    expect(takes.map((t) => [t.label, t.prompt])).toEqual([
      ['Take 1', 'first'],
      ['Take 2', 'second'],
      ['Take 3', 'mine.mov'],
    ]);
    expect(takes[2]?.src).toBe('blob:1');
  });
});

describe('playing shots end to end', () => {
  it('adds up what plays, and skips what is left out', () => {
    expect(totalLength(THREE)).toBeCloseTo(8.8, 6);
    expect(startOf(THREE, 2)).toBeCloseTo(6, 6);
    const left = toggleShot(THREE, 1);
    expect(left[1]?.off).toBe(true);
    expect(totalLength(left)).toBeCloseTo(6.8, 6);
    expect(nextPlaying(left, 0)).toBe(2);
    expect(toggleShot(left, 1)[1]?.off).toBeUndefined();
  });

  it('finds the shot and the clip moment for any time on the video', () => {
    expect(locate(THREE, 0)).toEqual({ index: 0, local: 0 });
    expect(locate(THREE, 4.5)).toEqual({ index: 1, local: 0.5 });
    // Shot 3 starts at 6.0 on the video and 0.4 in its clip.
    const at = locate(THREE, 6.4);
    expect(at?.index).toBe(2);
    expect(at?.local).toBeCloseTo(0.8, 6);
    // Past the end: the last frame of the last shot.
    expect(locate(THREE, 99)).toEqual({ index: 2, local: 3.2 });
    expect(locate([], 1)).toBeNull();
  });

  it('is the take on screen, whole, until something is cut or joined', () => {
    expect(docOf(null, null, {})).toEqual([]);
    const doc = docOf(null, { path: '/v/1.mp4' }, { '/v/1.mp4': 4 });
    expect(doc).toHaveLength(1);
    expect(doc[0]).toMatchObject({ path: '/v/1.mp4', in: 0, out: 4 });
    expect(docOf(THREE, { path: '/v/1.mp4' }, {})).toEqual(THREE);
  });
});

describe('trim', () => {
  const s = shot('a', '/v/a.mp4', 4);

  it('keeps the range inside the clip and never shorter than a sliver', () => {
    expect(trimShot(s, 0.4, 3.2)).toMatchObject({ in: 0.4, out: 3.2 });
    expect(trimShot(s, -1, 9)).toMatchObject({ in: 0, out: 4 });
    const pinched = trimShot(s, 3.95, 4);
    expect(pinched.out - pinched.in).toBeCloseTo(MIN_SHOT, 6);
    const crossed = trimShot(s, 3, 1);
    expect(crossed.out - crossed.in).toBeGreaterThanOrEqual(MIN_SHOT - 1e-9);
    expect(crossed.in).toBeGreaterThanOrEqual(0);
  });

  it('says what it did in History', () => {
    expect(trimLabel(3, true, 2.8)).toBe('Trimmed shot 3 to 2.8 s');
    expect(trimLabel(1, false, 2)).toBe('Trimmed to 2 s');
  });
});

describe('split and join', () => {
  it('cuts the shot under the playhead in two', () => {
    const split = splitAt(THREE, 1.5, 'a2');
    expect(split).not.toBeNull();
    expect(split?.map((x) => [x.id, x.in, x.out])).toEqual([
      ['a', 0, 1.5],
      ['a2', 1.5, 4],
      ['b', 0, 2],
      ['c', 0.4, 3.2],
    ]);
    expect(totalLength(split ?? [])).toBeCloseTo(8.8, 6);
  });

  it('will not leave a sliver at either end', () => {
    expect(splitAt(THREE, 0.05, 'x')).toBeNull();
    expect(splitAt(THREE, 3.95, 'x')).toBeNull();
  });

  it('puts a split back together, and only a split', () => {
    const split = splitAt(THREE, 1.5, 'a2') ?? [];
    expect(canJoin(split, 0)).toBe(true);
    expect(joinWithNext(split, 0).map((x) => [x.id, x.in, x.out])).toEqual([
      ['a', 0, 4],
      ['b', 0, 2],
      ['c', 0.4, 3.2],
    ]);
    // Different clips are not two halves of one cut.
    expect(canJoin(THREE, 0)).toBe(false);
    expect(joinWithNext(THREE, 0)).toEqual(THREE);
  });

  it('joins another take on after the selected shot, or swaps one in', () => {
    const added = addShot(THREE, 0, wholeShot({ path: '/v/new.mp4' }, 2, 'n'));
    expect(added.map((x) => x.id)).toEqual(['a', 'n', 'b', 'c']);
    expect(addShot(THREE, 99, shot('z', '/v/z.mp4', 1)).at(-1)?.id).toBe('z');
    const swapped = replaceShot(THREE, 2, wholeShot({ path: '/v/redo.mp4' }, 4, 'r'));
    expect(swapped[2]).toMatchObject({ path: '/v/redo.mp4', in: 0, out: 4 });
    expect(totalLength(swapped)).toBeCloseTo(10, 6);
  });
});

describe('the shot bar', () => {
  it('lays the shots out by length with gaps, and maps time to place and back', () => {
    const layout = barLayout(THREE, 885, 3);
    expect(layout).toHaveLength(3);
    const usable = 885 - 6;
    expect(layout[0]?.w).toBeCloseTo((usable * 4) / 8.8, 6);
    expect(layout[1]?.x).toBeCloseTo((usable * 4) / 8.8 + 3, 6);
    // The playhead at shot 3, clip 0.4 s (its in point) is its left edge.
    expect(xOf(layout, 2, 0.4)).toBeCloseTo(layout[2]?.x ?? -1, 6);
    const back = atX(layout, (layout[2]?.x ?? 0) + (layout[2]?.w ?? 0) / 2);
    expect(back?.index).toBe(2);
    expect(back?.local).toBeCloseTo(1.8, 6);
    // A gap belongs to the shot on its left; beyond the ends, the ends.
    expect(atX(layout, -20)).toEqual({ index: 0, local: 0 });
    expect(atX(layout, 9999)?.local).toBeCloseTo(3.2, 6);
  });

  it('draws the shot being trimmed at its whole clip, dimmed ends and all', () => {
    const layout = barLayout(THREE, 1000, 0, 2);
    expect(layout[2]?.from).toBe(0);
    expect(layout[2]?.to).toBe(4);
    expect(layout[2]?.w).toBeCloseTo((1000 * 4) / 10, 6);
  });

  it('leaves out what is left out', () => {
    expect(barLayout(toggleShot(THREE, 1), 900, 3).map((g) => g.index)).toEqual([0, 2]);
  });

  it('fills a segment with frames, each at its tile`s middle', () => {
    expect(tilesFor(160, 40)).toBe(3);
    expect(tilesFor(10, 40)).toBe(1);
    expect(tileTimes(0, 4, 4)).toEqual([0.5, 1.5, 2.5, 3.5]);
  });
});

describe('export', () => {
  const takes = takesOf(
    [
      { prompt: 'wide', at: 1, items: [{ path: '/v/wide.mp4', kind: 'video' }] },
      { prompt: 'sun', at: 2, items: [{ path: '/v/sun.mp4', kind: 'video' }] },
      { prompt: 'close', at: 3, items: [{ path: '/v/close.mp4', kind: 'video' }] },
      { prompt: 'title card', at: 4, items: [{ path: '/v/title.png', kind: 'image' }] },
    ],
    [],
  );
  const wide = { w: 768, h: 432 };

  it('encodes the shots that play, in order', () => {
    expect(cutOf(toggleShot(THREE, 1))).toEqual([
      { path: '/v/wide.mp4', start: 0, end: 4 },
      { path: '/v/close.mp4', start: 0.4, end: 3.2 },
    ]);
  });

  it('copies one untouched take instead of encoding it', () => {
    expect(isWholeTake([shot('a', '/v/a.mp4', 4)])).toBe(true);
    expect(isWholeTake([shot('a', '/v/a.mp4', 4, 0.4, 4)])).toBe(false);
    expect(isWholeTake(THREE)).toBe(false);
  });

  it('says plainly when a video cannot be one file', () => {
    const sizes = { '/v/wide.mp4': wide, '/v/sun.mp4': wide, '/v/close.mp4': wide };
    expect(exportProblem(THREE, takes, sizes)).toBeNull();
    expect(exportProblem([], takes, sizes)).toMatch(/nothing to export/);
    expect(exportProblem(THREE, takes, { ...sizes, '/v/sun.mp4': { w: 432, h: 768 } })).toMatch(
      /different sizes/,
    );
    expect(exportProblem([...THREE, shot('t', '/v/title.png', 3)], takes, sizes)).toMatch(
      /animation/,
    );
  });
});

describe('words', () => {
  it('says the clock to a tenth and lengths as the takes do', () => {
    expect(clock(1.6)).toBe('0:01.6');
    expect(clock(8.8)).toBe('0:08.8');
    expect(clock(64.25)).toBe('1:04.3');
    expect(clock(-1)).toBe('0:00.0');
    expect(seconds(4)).toBe('4 s');
    expect(seconds(2.84)).toBe('2.8 s');
  });
});
