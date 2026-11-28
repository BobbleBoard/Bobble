import { describe, expect, it } from 'vitest';
import {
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
  clock,
  composeMusic,
  currentSoundOf,
  fadeSeconds,
  growClipsAt,
  kindOfModel,
  metaFor,
  partNames,
  progressOf,
  readsTheSameEveryTime,
  rulerTicks,
  settingsLabel,
  soundModelFor,
  soundVersionsOf,
  speechModelFor,
  splitClips,
  tagsOf,
  takeFooter,
  takeName,
  trimClips,
  whyToolOff,
} from './audio-model';

describe('the composer', () => {
  const room = { hasSound: true, kind: 'speech' as const, tool: 'select' as const, pinned: null };

  it('makes a sound from words when there is none', () => {
    expect(audioSendKind({ ...room, hasSound: false }, 'Hello.')).toBe('generate');
    expect(audioSendKind({ ...room, hasSound: false }, '  ')).toBe(null);
  });

  it('adds speech at the end, re-reads a pinned sentence, and changes music for the next take', () => {
    expect(audioSendKind(room, 'And one more thing.')).toBe('append');
    expect(audioSendKind({ ...room, tool: 'pin', pinned: 1 }, 'New words.')).toBe('reread');
    expect(audioSendKind({ ...room, tool: 'pin' }, 'New words.')).toBe(null);
    expect(audioSendKind({ ...room, kind: 'music' }, 'brighter')).toBe('change');
    expect(audioSendKind({ ...room, kind: 'music', tool: 'pin', pinned: 0 }, 'brighter')).toBe(
      null,
    );
  });

  it('names what the send will do', () => {
    expect(audioPlaceholder({ ...room, hasSound: false })).toBe('Type the words to read aloud…');
    expect(audioPlaceholder({ ...room, hasSound: false, kind: 'music' })).toBe(
      'Describe the music…',
    );
    expect(audioPlaceholder(room)).toBe('Type words to add at the end…');
    expect(audioPlaceholder({ ...room, kind: 'sfx' })).toBe('Describe a change for the next take…');
    expect(audioPlaceholder({ ...room, tool: 'pin' })).toBe('Click a sentence to read it again…');
  });

  it('the settings chip says what it sets', () => {
    expect(settingsLabel('speech')).toBe('Voice settings');
    expect(settingsLabel('music')).toBe('Music settings');
    expect(settingsLabel('sfx')).toBe('Sound settings');
  });
});

describe('the rail', () => {
  it('picks a tool by its letter', () => {
    expect(audioToolForKey('r')).toBe('trim');
    expect(audioToolForKey('S')).toBe('split');
    expect(audioToolForKey('x')).toBe(null);
  });

  it('says why a tool cannot act yet', () => {
    expect(whyToolOff('trim', { hasSound: false, waiting: false })).toBe('Make a sound first');
    expect(whyToolOff('split', { hasSound: true, waiting: true })).toBe('Wait for the take');
    expect(whyToolOff('presets', { hasSound: false, waiting: true })).toBe(undefined);
    expect(whyToolOff('pin', { hasSound: true, waiting: false })).toBe(undefined);
  });
});

describe('voices', () => {
  const catalog = [
    { id: 'qwen3-tts-1.7b', backend: 'mlx-audio' },
    { id: 'qwen3-tts-voices', backend: 'mlx-audio' },
    { id: 'chatterbox', backend: 'torch-tts', reserved: true },
    { id: 'stable-audio-3-music', backend: 'comfyui' },
  ];

  it('the model follows the voice', () => {
    // A built-in voice is CustomVoice's; a clip to copy needs a Base model.
    expect(speechModelFor(false, '', catalog)).toBe('qwen3-tts-voices');
    expect(speechModelFor(true, '', catalog)).toBe('qwen3-tts-1.7b');
    expect(speechModelFor(true, 'dia-1.6b', catalog)).toBe('dia-1.6b');
  });

  it('the built-in voices are CustomVoice speakers', () => {
    expect(BUILT_IN_VOICES.map((v) => v.id)).toContain('aiden');
    expect(BUILT_IN_VOICES.some((v) => v.id.startsWith('af_'))).toBe(false);
  });

  it('a cloned voice with no model that can clone has none', () => {
    expect(speechModelFor(true, '', [{ id: 'qwen3-tts-voices', backend: 'mlx-audio' }])).toBe('');
  });

  it('the Qwen3-TTS readers sample, so a second take differs', () => {
    expect(readsTheSameEveryTime('qwen3-tts-voices')).toBe(false);
    expect(readsTheSameEveryTime('qwen3-tts-1.7b')).toBe(false);
  });
});

describe('music tags', () => {
  it('reads tags out of words', () => {
    expect(tagsOf('lo-fi, piano. vinyl crackle; 84 bpm')).toEqual([
      'Lo-fi',
      'Piano',
      'Vinyl crackle',
      '84 BPM',
    ]);
    expect(tagsOf('piano, Piano')).toEqual(['Piano']);
  });

  it('composes the genre, the words and the tempo', () => {
    expect(composeMusic({ genre: 'Lo-fi', words: 'piano, vinyl crackle', bpm: 84 })).toBe(
      'Lo-fi, Piano, Vinyl crackle, 84 BPM',
    );
    expect(composeMusic({ words: 'lo-fi, piano, 100 bpm', genre: 'Lo-fi', bpm: 84 })).toBe(
      'Lo-fi, Piano, 84 BPM',
    );
  });

  it('a change adds to the last tags; a new tempo replaces the old', () => {
    expect(changedTags(['Lo-fi', 'Piano', '84 BPM'], 'soft brushed drums')).toBe(
      'Lo-fi, Piano, Soft brushed drums, 84 BPM',
    );
    expect(changedTags(['Lo-fi', '84 BPM'], 'faster, 100 bpm')).toBe('Lo-fi, Faster, 100 BPM');
  });

  it('finds the tempo, and bar lines from it', () => {
    expect(bpmOf(['Lo-fi', '84 BPM'])).toBe(84);
    expect(bpmOf(['Lo-fi'])).toBe(null);
    const bars = barTimes(20, 120);
    expect(bars[0]).toBe(2);
    expect(bars.at(-1)).toBe(18);
    expect(barTimes(20, null)).toEqual([]);
  });
});

describe('trim', () => {
  it('fades in proportion, within bounds', () => {
    expect(fadeSeconds('off', 10)).toBe(0);
    expect(fadeSeconds('short', 20)).toBeCloseTo(1.4, 5);
    expect(fadeSeconds('long', 20)).toBeCloseTo(3.6, 5);
    expect(fadeSeconds('long', 60)).toBe(4);
    expect(fadeSeconds('short', 1)).toBe(0.12);
  });

  it('keeps the handles in order and apart', () => {
    expect(clampTrim(-1, 30, 20, 'start')).toEqual({ start: 0, end: 20 });
    expect(clampTrim(5, 5.1, 20, 'start')).toEqual({ start: 4.85, end: 5.1 });
    expect(clampTrim(5, 5.1, 20, 'end').end).toBeCloseTo(5.25, 5);
  });
});

describe('time', () => {
  it('reads like the design', () => {
    expect(clock(3.42)).toBe('0:03.4');
    expect(clock(9.4)).toBe('0:09.4');
    expect(clock(75.06)).toBe('1:15.0');
    expect(clock(3.9, false)).toBe('0:03');
  });

  it('labels the ruler at a step that keeps labels apart', () => {
    const ten = rulerTicks(9.4, 1300);
    expect(ten.map((t) => t.label).slice(0, 3)).toEqual(['0:00', '0:01', '0:02']);
    const twenty = rulerTicks(20, 1300);
    expect(twenty[1]?.label).toBe('0:02');
    expect(rulerTicks(0, 100)).toEqual([]);
  });
});

describe('versions and takes', () => {
  const runs = [
    {
      prompt: 'Welcome back.',
      at: 100,
      model: 'kokoro-82m',
      items: [
        { path: '/g/a.wav', kind: 'audio' },
        { path: '/g/b.wav', kind: 'audio' },
      ],
    },
    { prompt: 'A picture', at: 50, items: [{ path: '/g/p.png', kind: 'image' }] },
  ];

  it('lists every sound, oldest first, and only sounds', () => {
    const v = soundVersionsOf(runs, [
      { path: '/e/trim.wav', label: 'Trimmed', at: 200, kind: 'tool' },
    ]);
    expect(v.map((x) => x.label)).toEqual(['Welcome back.', 'Trimmed']);
    expect(v[0]?.takes).toEqual(['/g/a.wav', '/g/b.wav']);
  });

  it('the card shows the chosen take, else the newest, and nothing older than "New sound"', () => {
    const v = soundVersionsOf(runs, []);
    expect(currentSoundOf(v, null, null)?.path).toBe('/g/a.wav');
    expect(currentSoundOf(v, '/g/b.wav', null)?.take).toBe(1);
    expect(currentSoundOf(v, null, 150)).toBe(null);
  });

  it('a take from the Simple layout gets its kind from its model', () => {
    expect(kindOfModel('stable-audio-3-sfx')).toBe('sfx');
    expect(kindOfModel('stable-audio-3-music')).toBe('music');
    expect(kindOfModel('qwen3-tts-1.7b')).toBe('speech');
    const v = soundVersionsOf(runs, [])[0];
    if (v === undefined) throw new Error('no version');
    expect(metaFor('/g/a.wav', v, {}, 'music')).toEqual({ kind: 'speech', text: 'Welcome back.' });
  });

  it('the footer says voice and pace for speech, model and seed for music, and the take', () => {
    expect(
      takeFooter(
        { kind: 'speech', text: '', voice: 'My voice', pace: 1 },
        { index: 0, count: 3 },
        { label: 'Qwen3-TTS (1.7B)' },
      ),
    ).toBe('My voice · Normal pace · take 1 of 3');
    expect(
      takeFooter(
        { kind: 'music', text: '' },
        { index: 1, count: 1 },
        { label: 'Stable Audio 3 small (music)', seed: 41206 },
      ),
    ).toBe('Stable Audio 3 small · seed 41207');
  });
});

describe('clips', () => {
  const clips: Clip[] = [
    { name: 'Speech', note: 'Speech', start: 0, end: 9.4 },
    { name: 'Sting', note: 'From a file', start: 9.4, end: 13.4 },
  ];

  it('a split cuts the clip under the playhead in two', () => {
    const out = splitClips(clips, 3, ['One', 'Two']);
    expect(out?.map((c) => [c.name, c.start, c.end])).toEqual([
      ['One', 0, 3],
      ['Two', 3, 9.4],
      ['Sting', 9.4, 13.4],
    ]);
    expect(splitClips(clips, 9.42, ['a', 'b'])).toBe(null);
  });

  it('clips moved or removed are laid end to end', () => {
    const moved = arrangeClips(clips, [1, 0]);
    expect(moved.clips.map((c) => [c.name, c.start, c.end])).toEqual([
      ['Sting', 0, 4],
      ['Speech', 4, 13.4],
    ]);
    expect(moved.segments).toEqual([
      { from: 9.4, to: 13.4, at: 0 },
      { from: 0, to: 9.4, at: 4 },
    ]);
    expect(arrangeClips(clips, [1]).clips.length).toBe(1);
  });

  it('a trim clips the clips', () => {
    const out = trimClips(clips, 1, 11);
    expect(out[0]?.start).toBe(0);
    expect(out[0]?.end).toBeCloseTo(8.4, 5);
    expect(out[1]?.end).toBeCloseTo(10, 5);
  });
});

describe('waiting', () => {
  it('counts what it honestly can', () => {
    expect(audioWaitingLine({}, 0, { kind: 'speech', takes: 3, sentences: 3 })).toBe(
      'Reading 3 sentences · 3 takes',
    );
    expect(audioWaitingLine({ step: 14, total: 30 }, 28_000, { kind: 'music', takes: 2 })).toBe(
      'Step 14 of 30 · about 32 s left · 2 takes',
    );
    expect(audioWaitingLine({}, 0, { kind: 'speech', takes: 1, reread: 1 })).toBe(
      'Reading sentence 2 again',
    );
    expect(audioWaitingLine({ note: 'Loading the model…' }, 0, { kind: 'sfx', takes: 1 })).toBe(
      'Loading the model…',
    );
  });

  it('a percentage only when steps are counted', () => {
    expect(progressOf({ step: 1, total: 1 })).toBe(undefined);
    expect(progressOf({ step: 15, total: 30 })).toBe(0.5);
  });
});

describe('clips through edits', () => {
  const clips: Clip[] = [
    { name: 'A', note: 'Speech', start: 0, end: 4 },
    { name: 'B', note: 'From a file', start: 4, end: 6 },
  ];

  it('a pause or a longer sentence grows the clip it lands in and moves the rest', () => {
    expect(growClipsAt(clips, 2, 0.5).map((c) => [c.start, c.end])).toEqual([
      [0, 4.5],
      [4.5, 6.5],
    ]);
    // At a seam, the pause belongs to the end of the clip before it.
    expect(growClipsAt(clips, 4, 0.5).map((c) => [c.start, c.end])).toEqual([
      [0, 4.5],
      [4.5, 6.5],
    ]);
  });

  it('names a take and the halves of a split by their words', () => {
    const meta = {
      kind: 'speech' as const,
      text: 'One. Two.',
      lines: [
        { text: 'One.', start: 0.2, end: 1 },
        { text: 'Two.', start: 1.5, end: 2.5 },
      ],
    };
    expect(takeName(meta, 'label')).toBe('One.');
    expect(partNames(meta, { name: 'One.', note: '', start: 0, end: 3 }, 1.2)).toEqual([
      'One.',
      'Two.',
    ]);
    expect(takeName({ kind: 'music', text: 'Lo-fi, Piano, 84 BPM' }, 'x')).toBe('Lo-fi Piano');
    expect(
      partNames({ kind: 'music', text: '' }, { name: 'Bed', note: '', start: 0, end: 9 }, 4),
    ).toEqual(['Bed (1)', 'Bed (2)']);
  });

  it('music and effects run on the model made for each, when it is here', () => {
    const catalog = [
      { id: 'stable-audio-3-music', backend: 'comfyui' },
      { id: 'stable-audio-3-sfx', backend: 'comfyui' },
      { id: 'ace-step', backend: 'comfyui', reserved: true },
    ];
    expect(soundModelFor('music', '', catalog)).toBe('stable-audio-3-music');
    expect(soundModelFor('sfx', '', catalog)).toBe('stable-audio-3-sfx');
    expect(soundModelFor('music', 'ace-step', catalog)).toBe('ace-step');
    expect(soundModelFor('sfx', '', [])).toBe('');
  });
});
