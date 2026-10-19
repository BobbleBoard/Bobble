/**
 * The Image editor's rules: what the round send runs, what the composer says,
 * where the picture sits, how a pin's region and a crop are cut, which picture
 * is on the canvas, and which tools say plainly that they cannot run yet.
 */
import { describe, expect, it } from 'vitest';
import {
  type ComposerContext,
  centredCrop,
  currentOf,
  discRadius,
  EDIT_PRESETS,
  engineRate,
  fitPicture,
  imageToolOff,
  NO_PICTURE,
  NOT_YET,
  placeholderFor,
  presetsFor,
  RAIL,
  RAIL_TOOLS,
  ratioOf,
  regionBox,
  START_PRESETS,
  scaledSize,
  sendKind,
  toolForKey,
  versionsOf,
  waitingLine,
} from './editor-model';

const base: ComposerContext = {
  hasPicture: true,
  tool: 'select',
  pin: null,
  cropMode: 'crop',
  cropChoice: '16:9',
  removingBackground: false,
  addingText: false,
};

describe('the rail', () => {
  it('is six tools in three groups, split by air', () => {
    expect(RAIL_TOOLS.map((t) => t.id)).toEqual([
      'select',
      'pin',
      'erase',
      'markup',
      'crop',
      'presets',
    ]);
    expect(RAIL.filter((t) => t === 'gap')).toHaveLength(2);
    expect(RAIL[4]).toBe('gap');
    expect(RAIL[6]).toBe('gap');
  });

  it('picks a tool by its key, either case', () => {
    expect(toolForKey('c')).toBe('pin');
    expect(toolForKey('R')).toBe('crop');
    expect(toolForKey('x')).toBeNull();
  });

  it('dims only the tools that truly cannot run, each with its reason', () => {
    // The start: Select and Presets are ready; what works on a picture waits for one.
    expect(imageToolOff('select', false)).toBeNull();
    expect(imageToolOff('presets', false)).toBeNull();
    for (const id of ['pin', 'erase', 'markup', 'crop'] as const) {
      expect(imageToolOff(id, false)).toBe(NO_PICTURE);
    }
    // A picture up: everything with an engine runs; Erase and Markup say why not.
    expect(imageToolOff('pin', true)).toBeNull();
    expect(imageToolOff('crop', true)).toBeNull();
    expect(imageToolOff('erase', true)).toBe('Not available yet');
    expect(imageToolOff('markup', true)).toBe('Not available yet');
  });
});

describe("the engine chip's pace", () => {
  it('says steps a second for a picture and seconds a step for a clip, once honest', () => {
    expect(engineRate(14, 42, 'per-second')).toBe('0.33 steps/s');
    expect(engineRate(5, 375, 'per-step')).toBe('75 s a step');
    expect(engineRate(2, 400, 'per-step')).toBe('3 min a step');
    expect(engineRate(1, 40, 'per-step')).toBeNull();
    expect(engineRate(3, 0, 'per-second')).toBeNull();
  });
});

describe('what the send runs', () => {
  it('generates with nothing on the canvas, edits the whole picture with one', () => {
    expect(sendKind({ ...base, hasPicture: false }, 'a fox')).toBe('generate');
    expect(sendKind(base, 'warmer light')).toBe('edit');
  });

  it('has nothing to run with no words, except a crop or a scale', () => {
    expect(sendKind(base, '   ')).toBeNull();
    expect(sendKind({ ...base, hasPicture: false }, '')).toBeNull();
    expect(sendKind({ ...base, tool: 'crop' }, '')).toBe('crop');
    expect(sendKind({ ...base, tool: 'crop', cropMode: 'scale' }, '')).toBe('scale');
  });

  it('never runs Extend — it has no engine', () => {
    expect(sendKind({ ...base, tool: 'crop', cropMode: 'extend' }, 'more sky')).toBeNull();
  });

  it('runs a pin only once there is a pin and words for it', () => {
    expect(sendKind({ ...base, tool: 'pin' }, 'a red bow')).toBeNull();
    expect(sendKind({ ...base, tool: 'pin', pin: 1 }, '')).toBeNull();
    expect(sendKind({ ...base, tool: 'pin', pin: 1 }, 'a red bow')).toBe('region');
  });

  it('makes a scene behind a cutout from words, and nothing while text is being set', () => {
    expect(sendKind({ ...base, removingBackground: true }, 'a beach')).toBe('scene');
    expect(sendKind({ ...base, removingBackground: true }, '')).toBeNull();
    expect(sendKind({ ...base, addingText: true }, 'anything')).toBeNull();
  });

  it('lets the unavailable tools fall back to a whole-picture edit rather than a dead send', () => {
    expect(sendKind({ ...base, tool: 'erase' }, 'remove the cup')).toBe('edit');
    expect(sendKind({ ...base, tool: 'markup' }, 'bigger ears')).toBe('edit');
  });
});

describe('the placeholder names what the send will do', () => {
  it('says it plainly in each state', () => {
    expect(placeholderFor({ ...base, hasPicture: false })).toBe('Describe a picture…');
    expect(placeholderFor(base)).toBe('Describe a change to the whole picture…');
    expect(placeholderFor({ ...base, tool: 'pin' })).toBe('Click the picture to pin a change…');
    expect(placeholderFor({ ...base, tool: 'pin', pin: 2 })).toBe('Describe the change at pin 2…');
    expect(placeholderFor({ ...base, tool: 'crop' })).toBe('Press send to crop to 16:9');
    expect(placeholderFor({ ...base, tool: 'crop', cropMode: 'scale', cropChoice: '50%' })).toBe(
      'Press send to scale to 50%',
    );
  });
});

describe('not yet', () => {
  it('names the missing kind of model for each tool without an engine', () => {
    expect(NOT_YET.erase).toMatch(/inpainting model/);
    expect(NOT_YET.markup).toMatch(/model that reads them/);
    expect(NOT_YET.extend).toMatch(/outpainting model/);
    expect(NOT_YET.upscale).toMatch(/upscaling model/);
    for (const reason of Object.values(NOT_YET)) {
      expect(reason).toMatch(/isn't available yet/);
      expect(reason).not.toMatch(/error|exception|undefined/i);
    }
  });
});

describe('fitPicture', () => {
  it('fills the free area at the picture shape, centred', () => {
    const r = fitPicture({ w: 1200, h: 800 }, 1, { left: 100, right: 100, top: 20, bottom: 180 });
    expect(r).toEqual({ x: 300, y: 20, w: 600, h: 600 });
  });

  it('is limited by the width for a wide picture', () => {
    const r = fitPicture({ w: 1000, h: 1000 }, 2, { left: 0, right: 0, top: 0, bottom: 0 });
    expect(r).toEqual({ x: 0, y: 250, w: 1000, h: 500 });
  });

  it('survives a bad aspect and a room not measured yet', () => {
    expect(fitPicture({ w: 0, h: 0 }, Number.NaN, { left: 0, right: 0, top: 0, bottom: 0 }).w).toBe(
      1,
    );
  });
});

describe('crop and scale', () => {
  it('reads a ratio label', () => {
    expect(ratioOf('16:9')).toBeCloseTo(16 / 9);
    expect(ratioOf('50%')).toBeNull();
  });

  it('takes the largest centred box of the shape', () => {
    expect(centredCrop(960, 640, 16 / 9)).toEqual({ x: 0, y: 50, width: 960, height: 540 });
    expect(centredCrop(960, 640, 1)).toEqual({ x: 160, y: 0, width: 640, height: 640 });
    expect(centredCrop(960, 640, 9 / 16)).toEqual({ x: 300, y: 0, width: 360, height: 640 });
  });

  it('scales by a percentage, never to nothing', () => {
    expect(scaledSize(960, 640, 50)).toEqual({ width: 480, height: 320 });
    expect(scaledSize(3, 3, 1)).toEqual({ width: 1, height: 1 });
  });
});

describe("a pin's region", () => {
  const picture = { width: 960, height: 640 };

  it('is the object with a margin of context, inside the picture', () => {
    const r = regionBox(picture, { x: 500, y: 300 }, { x: 380, y: 160, width: 300, height: 380 });
    expect(r.x).toBeLessThan(380);
    expect(r.y).toBeLessThan(160);
    expect(r.x + r.width).toBeGreaterThan(680);
    expect(r.y + r.height).toBeLessThanOrEqual(640);
  });

  it('is a disc around the pin with no object, a sixth of the short side', () => {
    expect(discRadius(picture)).toBe(107);
    expect(regionBox(picture, { x: 480, y: 320 })).toEqual({
      x: 373,
      y: 213,
      width: 214,
      height: 214,
    });
  });

  it('slides back inside at an edge instead of shrinking', () => {
    const r = regionBox(picture, { x: 5, y: 5 });
    expect(r).toEqual({ x: 0, y: 0, width: 214, height: 214 });
  });

  it('is never smaller than the engine can use', () => {
    const r = regionBox(picture, { x: 500, y: 300 }, { x: 499, y: 299, width: 2, height: 2 });
    expect(r.width).toBeGreaterThanOrEqual(96);
    expect(r.height).toBeGreaterThanOrEqual(96);
  });
});

describe('versions', () => {
  const runs = [
    { prompt: 'Warmer', at: 300, items: [{ path: '/g/b.png', kind: 'image' }] },
    {
      prompt: 'A fox',
      at: 100,
      items: [
        { path: '/g/a1.png', kind: 'image' },
        { path: '/g/a2.png', kind: 'image' },
      ],
    },
  ];
  const own = [{ path: '/e/crop.png', label: 'Crop to 16:9', at: 200, kind: 'tool' as const }];

  it('lists runs and the editor’s own versions oldest first', () => {
    const v = versionsOf(runs, own);
    expect(v.map((x) => x.label)).toEqual(['A fox', 'Crop to 16:9', 'Warmer']);
    expect(v[0]?.takes).toEqual(['/g/a1.png', '/g/a2.png']);
  });

  it('puts the newest on the canvas unless a take was chosen', () => {
    const v = versionsOf(runs, own);
    expect(currentOf(v, null, null)?.path).toBe('/g/b.png');
    expect(currentOf(v, '/g/a2.png', null)).toMatchObject({
      path: '/g/a2.png',
      version: { label: 'A fox' },
    });
    // A chosen file that is gone falls back to the newest.
    expect(currentOf(v, '/gone.png', null)?.path).toBe('/g/b.png');
  });

  it('shows the start after "New picture" until something newer exists', () => {
    const v = versionsOf(runs, own);
    expect(currentOf(v, null, 400)).toBeNull();
    expect(currentOf(v, null, 250)?.path).toBe('/g/b.png');
  });
});

describe('the waiting line', () => {
  it('counts steps, estimates honestly, and names the takes', () => {
    expect(waitingLine({ step: 14, total: 30 }, 42_000, 4)).toBe(
      'Step 14 of 30 · about 48 s left · 4 takes',
    );
    expect(waitingLine({}, 3_000, 1)).toBe('Getting ready…');
    expect(waitingLine({ note: 'Loading the model' }, 3_000, 1)).toBe('Loading the model');
    expect(waitingLine({ step: 30, total: 30 }, 90_000, 1)).toBe('Finishing…');
  });

  it('ends with what is being made, when the room says', () => {
    expect(waitingLine({ step: 5, total: 8 }, 300_000, 1, '4 s at 768 × 432')).toBe(
      'Step 5 of 8 · about 3 min left · 4 s at 768 × 432',
    );
    expect(waitingLine({}, 1_000, 1, '')).toBe('Getting ready…');
  });
});

describe('presets', () => {
  it('start pictures with nothing on the canvas and edit the picture with one', () => {
    expect(presetsFor(false)).toBe(START_PRESETS);
    expect(presetsFor(true)).toBe(EDIT_PRESETS);
    expect(START_PRESETS.slice(0, 4).map((p) => p.title)).toEqual([
      'Character sheet',
      'Product shot',
      'UI screen',
      'Device mockup',
    ]);
  });

  it('marks the one with no engine yet, and gives every other one words to send', () => {
    const notYet = EDIT_PRESETS.filter((p) => p.notYet !== undefined);
    expect(notYet.map((p) => p.id)).toEqual(['expand']);
    for (const p of [...START_PRESETS, ...EDIT_PRESETS]) {
      if (p.notYet === undefined) expect(p.prompt.length).toBeGreaterThan(10);
    }
    for (const p of EDIT_PRESETS) if (p.notYet === undefined) expect(p.strength).toBeDefined();
  });
});
