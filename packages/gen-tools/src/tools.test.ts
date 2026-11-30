import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getModel } from '@bobble/gen-service';
import type { ExtensionAPI, ToolDefinition } from '@mariozechner/pi-coding-agent';
import { describe, expect, it } from 'vitest';
import type { GenBridge } from './gen-bridge-client.ts';
import type { GenBridgeMethod } from './gen-contract.ts';
import {
  dataChartPrompt,
  EDIT_IMAGE_TOOL,
  GENERATE_IMAGE_TOOL,
  GENERATE_SVG_TOOL,
  GENERATE_VIDEO_TOOL,
  parseSize,
  registerGenTools,
  saveOutputs,
  svgMarkupPrompt,
  videoResultText,
} from './tools.ts';

type Handler = (params: Record<string, unknown> | undefined) => unknown;

class FakeBridge implements GenBridge {
  readonly calls: Array<{ method: GenBridgeMethod; params?: Record<string, unknown> }> = [];
  readonly handlers = new Map<GenBridgeMethod, Handler>();
  on(method: GenBridgeMethod, handler: Handler): this {
    this.handlers.set(method, handler);
    return this;
  }
  async request<T>(method: GenBridgeMethod, params?: Record<string, unknown>): Promise<T> {
    this.calls.push({ method, params });
    const handler = this.handlers.get(method);
    if (handler === undefined) throw new Error(`no fake handler for ${method}`);
    return handler(params) as T;
  }
}

function collectTools(
  bridge: GenBridge | null,
  readImage?: (p: string) => Promise<Buffer>,
): Map<string, ToolDefinition> {
  const tools = new Map<string, ToolDefinition>();
  const pi = {
    registerTool: (def: ToolDefinition) => tools.set(def.name, def),
  } as unknown as ExtensionAPI;
  registerGenTools(pi, { bridge, readImage });
  return tools;
}

async function run(tools: Map<string, ToolDefinition>, params: Record<string, unknown>) {
  const tool = tools.get(GENERATE_IMAGE_TOOL);
  if (tool === undefined) throw new Error('missing generate_image tool');
  // biome-ignore lint/suspicious/noExplicitAny: minimal ctx stub for tests.
  return tool.execute('call-1', params as any, undefined, undefined, {} as any);
}

async function runVideo(tools: Map<string, ToolDefinition>, params: Record<string, unknown>) {
  const tool = tools.get(GENERATE_VIDEO_TOOL);
  if (tool === undefined) throw new Error('missing generate_video tool');
  // biome-ignore lint/suspicious/noExplicitAny: minimal ctx stub for tests.
  return tool.execute('call-1', params as any, undefined, undefined, {} as any);
}

// biome-ignore lint/suspicious/noExplicitAny: reach into the untyped details bag.
const details = (r: { details: unknown }) => r.details as any;

describe('parseSize', () => {
  it('parses WxH and rounds to a multiple of 16', () => {
    expect(parseSize('512x512')).toEqual({ width: 512, height: 512 });
    expect(parseSize('257x257')).toEqual({ width: 256, height: 256 });
  });
  it('clamps to the supported range', () => {
    expect(parseSize('16x16')).toEqual({ width: 256, height: 256 });
    expect(parseSize('4000x4000')).toEqual({ width: 1536, height: 1536 });
  });
  it('defaults to 1024x1024 on garbage / missing', () => {
    expect(parseSize(undefined)).toEqual({ width: 1024, height: 1024 });
    expect(parseSize('big')).toEqual({ width: 1024, height: 1024 });
  });

  it("takes the caller's default, because a clip is not a still", () => {
    // 1024² is a good picture and a bad video: four times the pixels of a job
    // already measured at 521s on this machine.
    const video = { width: 640, height: 352 };
    expect(parseSize(undefined, video)).toEqual(video);
    expect(parseSize('nonsense', video)).toEqual(video);
    expect(parseSize('768x512', video)).toEqual({ width: 768, height: 512 });
  });
});

describe('generate_image tool', () => {
  it('registers the tool with no model menu: the user sets the model, the model never picks one', () => {
    /* The user (2026-11-25): a non-default model "should be configured by the
       user never prompted". A menu let the 4B pick a model the person never
       chose, and a missing pick put its download card in front of them. */
    const tools = collectTools(new FakeBridge());
    const tool = tools.get(GENERATE_IMAGE_TOOL);
    expect(tool?.label).toBe('Generate: Image');
    expect(tool?.description).toContain('Qwen-Image 2.1');
    expect(tool?.description).not.toContain('z-image-turbo');
    expect(tool?.description).not.toContain('flux2-klein-4b');
    // biome-ignore lint/suspicious/noExplicitAny: the TypeBox schema's properties.
    expect(Object.keys((tool?.parameters as any).properties)).not.toContain('model');
  });

  it('reports unavailable when no bridge (loaded outside Pi Desktop)', async () => {
    const tools = collectTools(null);
    const res = await run(tools, { prompt: 'a cat' });
    expect(details(res).ok).toBe(false);
    expect(details(res).error).toContain('bridge unavailable');
  });

  it('ignores a model the model names anyway, and runs the default', async () => {
    const bridge = new FakeBridge().on('generate', () => ({
      jobId: 'j',
      outputs: [{ outputPath: '/out/c.png', modality: 'image', seed: 1 }],
    }));
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    const res = await run(tools, { prompt: 'a cat', model: 'stable-diffusion-xl' });
    expect(details(res).ok).toBe(true);
    expect(details(res).model).toBe('qwen-image-2.1-turbo');
    expect(bridge.calls[0]?.params?.model).toBeUndefined();
  });

  it('enqueues via the bridge and returns paths + the model footnote + image blocks', async () => {
    const bridge = new FakeBridge().on('generate', (params) => ({
      jobId: 'job-9',
      outputs: [
        {
          outputPath: '/out/a.png',
          modality: 'image',
          model: params?.model,
          seed: 1,
          width: 512,
          height: 512,
        },
        {
          outputPath: '/out/b.png',
          modality: 'image',
          model: params?.model,
          seed: 2,
          width: 512,
          height: 512,
        },
      ],
    }));
    const reads: string[] = [];
    const readImage = async (p: string): Promise<Buffer> => {
      reads.push(p);
      return Buffer.from(`png:${p}`);
    };
    const tools = collectTools(bridge, readImage);

    const res = await run(tools, {
      prompt: 'a fox',
      size: '512x512',
      n: 2,
    });

    // The generate RPC carried the normalised params, and no model: the app
    // runs the user's.
    expect(bridge.calls[0]?.method).toBe('generate');
    expect(bridge.calls[0]?.params).toMatchObject({
      prompt: 'a fox',
      n: 2,
    });
    expect(bridge.calls[0]?.params?.model).toBeUndefined();

    expect(details(res).ok).toBe(true);
    expect(details(res).jobId).toBe('job-9');
    // Text lists both paths + the FOOTNOTE with the model + license.
    const text = (res.content.find((c) => c.type === 'text') as { text: string }).text;
    expect(text).toContain('/out/a.png');
    expect(text).toContain('/out/b.png');
    expect(text).toContain('Model: Qwen-Image 2.1 Turbo (qwen-image-2.1-turbo, research-nc)');
    /* Where the person sees them — the chat. "On the canvas" was untrue since
       generation moved into the thread, and a 12B read it as "shown already,
       elsewhere" (the visual-learner student, 2026-10-01). */
    expect(text.split('\n')[0]).toBe('Generated 2 images, shown in the chat:');
    expect(text).not.toMatch(/canvas/i);
    // Both images attached as image blocks.
    const images = res.content.filter((c) => c.type === 'image');
    expect(images).toHaveLength(2);
    expect(reads).toEqual(['/out/a.png', '/out/b.png']);
  });

  it('saves the picture where the user said (save_to), and says so', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gen-tools-save-'));
    const src = path.join(dir, 'cand0.png');
    writeFileSync(src, 'png-bytes');
    const bridge = new FakeBridge().on('generate', (params) => ({
      jobId: 'job-2',
      outputs: [{ outputPath: src, modality: 'image', model: params?.model, seed: 1 }],
    }));
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    const folder = path.join(dir, 'book', 'pages');
    // A trailing slash says "folder" — a bare name with one picture is the file.
    const res = await run(tools, {
      prompt: 'Title slide: a tree with a hidden forest',
      save_to: `${folder}/`,
    });
    const text = (res.content.find((c) => c.type === 'text') as { text: string }).text;
    const saved = path.join(folder, 'title-slide-a-tree-with-a-hidden-forest.png');
    expect(text).toContain(`Saved to:\n  1. ${saved}`);
    expect(readFileSync(saved, 'utf8')).toBe('png-bytes');
    rmSync(dir, { recursive: true, force: true });
  });

  it('footnotes the default model, the one the app runs', async () => {
    const bridge = new FakeBridge().on('generate', () => ({
      jobId: 'job-1',
      outputs: [{ outputPath: '/out/x.png', modality: 'image', seed: 1 }],
    }));
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    const res = await run(tools, { prompt: 'a tree' });
    expect(details(res).model).toBe('qwen-image-2.1-turbo');
  });

  it('footnotes the model that drew it, when the base drew (a Mac without Turbo)', async () => {
    const bridge = new FakeBridge().on('generate', () => ({
      jobId: 'job-2',
      outputs: [{ outputPath: '/out/y.png', modality: 'image', model: 'qwen-image-2.1', seed: 1 }],
    }));
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    const res = await run(tools, { prompt: 'a tree' });
    expect(details(res).model).toBe('qwen-image-2.1');
  });

  it('surfaces a generator error as a structured (never-thrown) result', async () => {
    const bridge = new FakeBridge().on('generate', () => {
      throw new Error('metal out of memory');
    });
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    const res = await run(tools, { prompt: 'a cat', model: 'z-image-turbo' });
    expect(details(res).ok).toBe(false);
    expect(details(res).error).toContain('metal out of memory');
  });
});

describe('generate_video tool', () => {
  const okVideo = (params?: Record<string, unknown>) => ({
    jobId: 'vid-7',
    outputs: [{ outputPath: '/out/clip.mp4', modality: 'video', model: params?.model, seed: 3 }],
    posterFramePath: '/out/poster.png',
  });

  it('registers the tool and advertises the catalog video models', () => {
    const tools = collectTools(new FakeBridge());
    const tool = tools.get(GENERATE_VIDEO_TOOL);
    expect(tool?.label).toBe('Generate: Video');
    expect(tool?.description).toContain('hyperframes');
    expect(tool?.description).toContain('ltx-2.5-distilled');
  });

  it('reports unavailable when no bridge (loaded outside Pi Desktop)', async () => {
    const tools = collectTools(null);
    const res = await runVideo(tools, { prompt: 'a wave' });
    expect(details(res).ok).toBe(false);
    expect(details(res).error).toContain('bridge unavailable');
  });

  it('rejects an unknown model against the catalog', async () => {
    const tools = collectTools(new FakeBridge());
    const res = await runVideo(tools, { prompt: 'a wave', model: 'sora' });
    expect(details(res).ok).toBe(false);
    expect(details(res).error).toContain('unknown video model');
  });

  it('routes a motion-graphics prompt to hyperframes by default', async () => {
    const bridge = new FakeBridge().on('generateVideo', okVideo);
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    await runVideo(tools, { prompt: 'animated title card with kinetic typography' });
    expect(bridge.calls[0]?.method).toBe('generateVideo');
    expect(bridge.calls[0]?.params?.model).toBe('hyperframes');
  });

  /*
   * FOOTAGE GOES TO A FOOTAGE MODEL. This pinned `defaultVideoModel()`, which is
   * HyperFrames: listed first, recommended and runnable with no weights. MEASURED
   * 2026-11-30 in the media-stages probe: "aerial shot of ocean waves rolling onto
   * a beach, photorealistic" was answered "Motion graphics are written as a
   * HyperFrames page" wherever Bobble motion is installed, so every footage
   * request without a model was refused. Earlier still it pinned a `reserved`
   * model that could not run; a footage model must be runnable too.
   */
  describe('footage and motion graphics, with Bobble motion installed', () => {
    const LTX = 'ltx-2.5-distilled';
    function withMotion(bridge: GenBridge) {
      const motionCalls: string[] = [];
      const tools = new Map<string, ToolDefinition>();
      const pi = {
        registerTool: (def: ToolDefinition) => tools.set(def.name, def),
      } as unknown as ExtensionAPI;
      registerGenTools(pi, {
        bridge,
        readImage: async () => Buffer.from('x'),
        motion: async ({ prompt }) => {
          motionCalls.push(prompt);
          return { content: [{ type: 'text', text: 'motion page written' }], details: {} };
        },
      });
      return { tools, motionCalls };
    }

    it('footage, with LTX installed: LTX makes the clip', async () => {
      const bridge = new FakeBridge().on('generateVideo', okVideo);
      const { tools, motionCalls } = withMotion(bridge);
      const res = await runVideo(tools, {
        prompt: 'Aerial shot of ocean waves rolling onto a sandy beach at sunset, photorealistic',
      });
      expect(bridge.calls[0]?.params?.model).toBe(LTX);
      expect(getModel(LTX)?.reserved).not.toBe(true);
      expect(motionCalls).toEqual([]);
      expect(details(res).ok).toBe(true);
      const text = (res.content.find((c) => c.type === 'text') as { text: string }).text;
      expect(text).toContain('/out/clip.mp4');
    });

    it('footage, without LTX: says to fetch it, never "write a page"', async () => {
      // What the app throws when the footage model's download is turned down
      // (apps/desktop/electron/gen/asset-gate.ts, AssetDeclinedError).
      const bridge = new FakeBridge().on('generateVideo', () => {
        throw new Error(
          `Download declined for "${getModel(LTX)?.label}" (${LTX}); generation cannot continue.`,
        );
      });
      const { tools, motionCalls } = withMotion(bridge);
      const res = await runVideo(tools, { prompt: 'a fox running through snow, cinematic' });
      expect(bridge.calls[0]?.params?.model).toBe(LTX);
      expect(motionCalls).toEqual([]);
      expect(details(res).ok).toBe(false);
      const error = details(res).error as string;
      expect(error).toContain('not on this Mac yet');
      expect(error).toContain(`accept its download (about ${getModel(LTX)?.approxSizeGB} GB)`);
      expect(error).not.toContain('motion new');
    });

    it('a motion-graphics prompt still goes to HyperFrames, the motion path', async () => {
      const bridge = new FakeBridge().on('generateVideo', okVideo);
      const { tools, motionCalls } = withMotion(bridge);
      await runVideo(tools, { prompt: 'an animated title card with kinetic typography' });
      expect(motionCalls).toEqual(['an animated title card with kinetic typography']);
      expect(bridge.calls).toHaveLength(0);
    });
  });

  it('enqueues via the bridge and returns the path + footnote + the poster-frame image', async () => {
    const bridge = new FakeBridge().on('generateVideo', okVideo);
    const reads: string[] = [];
    const readImage = async (p: string): Promise<Buffer> => {
      reads.push(p);
      return Buffer.from(`png:${p}`);
    };
    const tools = collectTools(bridge, readImage);

    const res = await runVideo(tools, {
      prompt: 'a fox running',
      model: 'ltx-2.5-distilled',
      size: '768x512',
      seconds: 4,
    });

    expect(bridge.calls[0]?.method).toBe('generateVideo');
    expect(bridge.calls[0]?.params).toMatchObject({
      prompt: 'a fox running',
      model: 'ltx-2.5-distilled',
      seconds: 4,
    });

    expect(details(res).ok).toBe(true);
    expect(details(res).jobId).toBe('vid-7');
    const text = (res.content.find((c) => c.type === 'text') as { text: string }).text;
    expect(text).toContain('/out/clip.mp4');
    expect(text).toContain(
      'Model: LTX-2.5 22B distilled (video + audio) (ltx-2.5-distilled, ltx-2-community)',
    );
    // The extracted poster frame is attached for self-critique.
    const images = res.content.filter((c) => c.type === 'image');
    expect(images).toHaveLength(1);
    expect(reads).toEqual(['/out/poster.png']);
  });

  it('omits the self-critique image when no poster frame was extracted', async () => {
    const bridge = new FakeBridge().on('generateVideo', () => ({
      jobId: 'vid-8',
      outputs: [{ outputPath: '/out/c.mp4', modality: 'video', model: 'hyperframes' }],
      // posterFramePath absent (extraction failed)
    }));
    const reads: string[] = [];
    const tools = collectTools(bridge, async (p) => {
      reads.push(p);
      return Buffer.from('x');
    });
    const res = await runVideo(tools, { prompt: 'a spinning logo', model: 'hyperframes' });
    expect(details(res).ok).toBe(true);
    expect(res.content.filter((c) => c.type === 'image')).toHaveLength(0);
    expect(reads).toEqual([]);
  });

  it('surfaces a generator error as a structured (never-thrown) result', async () => {
    const bridge = new FakeBridge().on('generateVideo', () => {
      throw new Error('comfyui not configured');
    });
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    const res = await runVideo(tools, { prompt: 'a wave', model: 'ltx-2.5-distilled' });
    expect(details(res).ok).toBe(false);
    expect(details(res).error).toContain('comfyui not configured');
  });

  /*
   * ONE ANIMATION, ONE FILE IN THE TEXT. The user: "rendered 120 induvidual frames,
   * each of which was placed as it's own png card in the chat, severely
   * cluttering it." The thread mounts every absolute media path this text names
   * (apps/desktop/src/chat/thread-media.ts), so the text must name exactly one.
   */
  describe('a HyperFrames animation', () => {
    const DIR = '/Users/j/Bobble/generated/rising-bars';
    const animation = (animated: boolean) => ({
      jobId: 'vid-hf',
      outputs: [
        {
          outputPath: animated ? `${DIR}/animation.png` : `${DIR}/frames/frame_120.png`,
          modality: 'image',
          model: 'hyperframes',
          seed: 42,
          width: 640,
          height: 352,
          frames: { dir: `${DIR}/frames`, count: 121, fps: 24, animated },
        },
      ],
      posterFramePath: `${DIR}/poster.png`,
    });
    /** Every absolute path in the text that ends in a media extension — what becomes a card. */
    const mediaPaths = (text: string) =>
      [...text.matchAll(/(?<![:\w/])(\/[^\s()]+\.(png|jpe?g|webp|gif|mp4|webm|mov|wav|mp3))/g)].map(
        (m) => m[1],
      );
    const textOf = (res: { content: ReadonlyArray<{ type: string; text?: string }> }) =>
      res.content.find((c) => c.type === 'text')?.text ?? '';

    it('names ONE file — the animated PNG — however many frames made it', async () => {
      const bridge = new FakeBridge().on('generateVideo', () => animation(true));
      const tools = collectTools(bridge, async () => Buffer.from('poster'));
      const text = textOf(
        await runVideo(tools, { prompt: 'kinetic typography', model: 'hyperframes' }),
      );
      expect(mediaPaths(text)).toEqual([`${DIR}/animation.png`]);
      expect(text.match(/^\s+\d+\. /gm)).toHaveLength(1);
      expect(text).toContain('121 frames at 24 fps (5.0 s), looping');
      expect(text).toContain('ONE animated PNG');
    });

    it('names the frames by their FOLDER, never one by one', async () => {
      const bridge = new FakeBridge().on('generateVideo', () => animation(true));
      const tools = collectTools(bridge, async () => Buffer.from('poster'));
      const text = textOf(
        await runVideo(tools, { prompt: 'kinetic typography', model: 'hyperframes' }),
      );
      expect(text).toContain(`in the folder ${DIR}/frames/\n`);
      expect(text).not.toContain('frame_0');
    });

    it('still attaches the poster, so the model can see what it made', async () => {
      const reads: string[] = [];
      const bridge = new FakeBridge().on('generateVideo', () => animation(true));
      const tools = collectTools(bridge, async (p) => {
        reads.push(p);
        return Buffer.from('poster');
      });
      const res = await runVideo(tools, { prompt: 'kinetic typography', model: 'hyperframes' });
      expect(reads).toEqual([`${DIR}/poster.png`]);
      expect(res.content.filter((c) => c.type === 'image')).toHaveLength(1);
      expect(details(res).outputs).toHaveLength(1);
    });

    it('says plainly when the frames could not be joined, and still names one file', async () => {
      const bridge = new FakeBridge().on('generateVideo', () => animation(false));
      const tools = collectTools(bridge, async () => Buffer.from('poster'));
      const text = textOf(
        await runVideo(tools, { prompt: 'kinetic typography', model: 'hyperframes' }),
      );
      expect(text).toContain('could not be joined into one animated PNG');
      expect(text).toContain('the last frame on its own');
      expect(mediaPaths(text)).toEqual([`${DIR}/frames/frame_120.png`]);
    });
  });

  it('lists a real video as one file, shown in the chat', () => {
    const text = videoResultText(
      [{ outputPath: '/out/clip.mp4', modality: 'video', model: 'wan', seed: 3 }],
      'Model: Wan',
    );
    expect(text).toBe(
      'Generated 1 video, shown in the chat:\n  1. /out/clip.mp4 (seed 3)\nModel: Wan',
    );
  });
});

function collectSvgTools(bridge: GenBridge | null): Map<string, ToolDefinition> {
  const tools = new Map<string, ToolDefinition>();
  const pi = {
    registerTool: (def: ToolDefinition) => tools.set(def.name, def),
  } as unknown as ExtensionAPI;
  registerGenTools(pi, { bridge, svg: true });
  return tools;
}

async function runSvg(tools: Map<string, ToolDefinition>, params: Record<string, unknown>) {
  const tool = tools.get(GENERATE_SVG_TOOL);
  if (tool === undefined) throw new Error('missing generate_svg tool');
  // biome-ignore lint/suspicious/noExplicitAny: minimal ctx stub for tests.
  return tool.execute('call-1', params as any, undefined, undefined, {} as any);
}

describe('generate_svg tool', () => {
  const okSvg = (params: Record<string, unknown> | undefined) => ({
    outputs: [
      {
        outputPath: `${(params?.outPath as string) ?? '/Generated/heart'}/01.svg`,
        paths: 1,
        source: 'prompt',
        stop: 'eos',
        tokPerSec: 60,
        tokens: 40,
      },
    ],
  });

  it("names the cases where nobody says 'SVG': a site's graphics, a simple illustration", () => {
    const tool = collectSvgTools(new FakeBridge()).get(GENERATE_SVG_TOOL);
    expect(tool?.description).toMatch(/website|logo|illustration/i);
    expect(tool?.description).toContain('checked with present');
  });

  it('passes a fenced out path through to the bridge', async () => {
    const bridge = new FakeBridge().on('generateSvg', okSvg);
    const root = process.cwd();
    const tools = collectSvgTools(bridge);
    const res = await runSvg(tools, { prompt: 'a gear', out: 'assets/gear.svg' });
    expect(details(res).ok).toBe(true);
    expect(bridge.calls[0]?.params?.outPath).toBe(`${root}/assets/gear.svg`);
    // the reply tells the model HOW to use it — an <img>, not the markup.
    const text = (res.content as Array<{ text?: string }>).map((c) => c.text ?? '').join('');
    expect(text).toContain('assets/gear.svg');
    expect(text).toContain('<img');
  });

  it('says the drawing is in the chat — never "on the canvas", where drawings no longer go', async () => {
    const tools = collectSvgTools(new FakeBridge().on('generateSvg', okSvg));
    const res = await runSvg(tools, { prompt: 'a red heart, flat colours, centered' });
    const text = (res.content as Array<{ text?: string }>).map((c) => c.text ?? '').join('');
    expect(text).toMatch(/^Made 1 SVG:\n {2}1\. \/Generated\/heart\/01\.svg — 1 path/);
    expect(text).toContain('It shows in the chat');
    expect(text).not.toMatch(/canvas/i);
  });

  it('answers markup in its own name, never the picture tool’s', async () => {
    // MEASURED: the icon set's refusals read "`media generate image` failed".
    const bridge = new FakeBridge().on('generateSvg', okSvg);
    const res = await runSvg(collectSvgTools(bridge), {
      prompt: '<svg viewBox="0 0 24 24"></svg>',
    });
    const text = (res.content as Array<{ text?: string }>).map((c) => c.text ?? '').join('');
    expect(text).toMatch(/^generate_svg failed: That prompt is SVG markup/);
    expect(bridge.calls).toHaveLength(0);
  });

  it('refuses an out path that climbs out of the working folder', async () => {
    const bridge = new FakeBridge().on('generateSvg', okSvg);
    const res = await runSvg(collectSvgTools(bridge), {
      prompt: 'a gear',
      out: '../../etc/evil.svg',
    });
    expect(details(res).ok).toBe(false);
    expect(details(res).error).toContain('inside the working folder');
    expect(bridge.calls.length).toBe(0);
  });

  it('needs a prompt or an image', async () => {
    const res = await runSvg(collectSvgTools(new FakeBridge()), {});
    expect(details(res).ok).toBe(false);
  });

  /* MEASURED 2026-10-22: `svg present bicycle.svg` drew "present" over the
     bicycle the model had written by hand. */
  it('never draws over a file that is there, and sends a show word to present', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'pd-svg-out-'));
    const was = process.env.BOBBLE_WORKSPACE_ROOT;
    process.env.BOBBLE_WORKSPACE_ROOT = root;
    try {
      writeFileSync(path.join(root, 'bicycle.svg'), '<svg/>');
      const bridge = new FakeBridge().on('generateSvg', okSvg);
      const tools = collectSvgTools(bridge);
      const show = await runSvg(tools, { prompt: 'present', out: 'bicycle.svg' });
      expect(details(show).error).toMatch(/to show bicycle\.svg, run `present bicycle\.svg`/);
      const over = await runSvg(tools, { prompt: 'a red bicycle, flat', out: 'bicycle.svg' });
      expect(details(over).error).toMatch(/bicycle\.svg is already there/);
      expect(details(over).error).toContain('svg --edit bicycle.svg');
      expect(bridge.calls).toHaveLength(0);
      expect(readFileSync(path.join(root, 'bicycle.svg'), 'utf8')).toBe('<svg/>');
      // A new name still draws.
      const fresh = await runSvg(tools, { prompt: 'a red bicycle, flat', out: 'bike-2.svg' });
      expect(details(fresh).ok).toBe(true);
    } finally {
      if (was === undefined) delete process.env.BOBBLE_WORKSPACE_ROOT;
      else process.env.BOBBLE_WORKSPACE_ROOT = was;
    }
  });
});

describe('saveOutputs', () => {
  const fake = () => {
    const copies: Array<[string, string]> = [];
    const dirs: string[] = [];
    return {
      copies,
      dirs,
      deps: {
        copy: async (from: string, to: string) => void copies.push([from, to]),
        ensureDir: async (d: string) => void dirs.push(d),
        isDir: async () => false,
      },
    };
  };

  it('does nothing without a destination', async () => {
    const f = fake();
    expect(await saveOutputs(['/g/a.png'], undefined, 'x', f.deps)).toEqual({ paths: [] });
    expect(f.copies).toEqual([]);
  });

  it('treats a .png path as the file, numbering further candidates beside it', async () => {
    const f = fake();
    const r = await saveOutputs(['/g/a.png', '/g/b.png'], '/pics/fox.png', 'a fox', f.deps);
    expect(r.paths).toEqual(['/pics/fox.png', '/pics/fox-2.png']);
    expect(f.dirs).toEqual(['/pics']);
    expect(f.copies).toEqual([
      ['/g/a.png', '/pics/fox.png'],
      ['/g/b.png', '/pics/fox-2.png'],
    ]);
  });

  it('treats anything else as a folder and names the pictures from the prompt', async () => {
    const f = fake();
    const r = await saveOutputs(
      ['/g/a.png', '/g/b.png'],
      '/pics/book/',
      "Bramble's discovery — a fox looking up",
      f.deps,
    );
    expect(r.paths).toEqual([
      '/pics/book/bramble-s-discovery-a-fox-looking-up-1.png',
      '/pics/book/bramble-s-discovery-a-fox-looking-up-2.png',
    ]);
    expect(f.dirs).toEqual(['/pics/book']);
  });

  it('reads a bare name (no extension, one picture) as the file, and a trailing slash as a folder', async () => {
    const f = fake();
    const one = await saveOutputs(['/g/a.png'], '/pics/book/title-slide', 'title', f.deps);
    expect(one.paths).toEqual(['/pics/book/title-slide.png']);
    const many = await saveOutputs(
      ['/g/a.png', '/g/b.png'],
      '/pics/book/title-slide',
      'title',
      f.deps,
    );
    expect(many.paths).toEqual([
      '/pics/book/title-slide/title-1.png',
      '/pics/book/title-slide/title-2.png',
    ]);
    const slash = await saveOutputs(['/g/a.png'], '/pics/book/', 'title', f.deps);
    expect(slash.paths).toEqual(['/pics/book/title.png']);
    const existing = await saveOutputs(['/g/a.png'], '/pics/book', 'title', {
      ...f.deps,
      isDir: async () => true,
    });
    expect(existing.paths).toEqual(['/pics/book/title.png']);
  });

  /* FOUND by the visual suite (4B): `--save_to=lighthouse-sunset.svg` made a
     FOLDER of that name with the PNG inside, and every write of the .svg failed. */
  it('reads a name with any other extension as the file, with the extension the bytes have', async () => {
    const f = fake();
    const one = await saveOutputs(['/g/a.png'], '/w/lighthouse-sunset.svg', 'a lighthouse', f.deps);
    expect(one.paths).toEqual(['/w/lighthouse-sunset.png']);
    expect(f.dirs).toEqual(['/w']);
    const two = await saveOutputs(['/g/a.png', '/g/b.png'], '/w/hero.gif', 'hero', f.deps);
    expect(two.paths).toEqual(['/w/hero.png', '/w/hero-2.png']);
  });

  /* MEASURED: `--save_to=cow-on-the-moon.png` landed in pi's cwd, a level above
     the working folder the prompt had named, and `present cow-on-the-moon.png`
     found nothing there. */
  it('roots a relative destination at the working folder, not at pi’s cwd', async () => {
    const f = fake();
    const r = await saveOutputs(['/g/a.png'], 'cow-on-the-moon.png', 'a cow', {
      ...f.deps,
      root: '/work/image-of-a-cow',
    });
    expect(r.paths).toEqual(['/work/image-of-a-cow/cow-on-the-moon.png']);
    const folder = await saveOutputs(['/g/a.png'], 'pics', 'a cow', {
      ...f.deps,
      root: '/work/image-of-a-cow',
    });
    expect(folder.paths).toEqual(['/work/image-of-a-cow/pics.png']);
  });

  it('reads `/name.png` — a bare name with a slipped root slash — as the working folder', async () => {
    const f = fake();
    const r = await saveOutputs(['/g/a.png'], '/cow-on-the-moon.png', 'a cow', {
      ...f.deps,
      root: '/work/image-of-a-cow',
    });
    expect(r.paths).toEqual(['/work/image-of-a-cow/cow-on-the-moon.png']);
    // A real absolute path is left alone.
    const abs = await saveOutputs(['/g/a.png'], '/pics/book/cow.png', 'a cow', f.deps);
    expect(abs.paths).toEqual(['/pics/book/cow.png']);
  });

  it('keeps the name but not a wrong extension: the bytes are PNG', async () => {
    const f = fake();
    const r = await saveOutputs(['/g/cand0.png'], '/pics/fox-storybook.jpg', 'fox', f.deps);
    expect(r.paths).toEqual(['/pics/fox-storybook.png']);
  });

  it('expands ~ and reports a destination it could not write instead of throwing', async () => {
    const f = fake();
    const r = await saveOutputs(['/g/a.png'], '~/Pictures/x', 'p', {
      ...f.deps,
      copy: async () => {
        throw new Error('EACCES: permission denied');
      },
    });
    expect(f.dirs[0]?.startsWith('/')).toBe(true);
    // One picture, a bare name: the file is x.png and its folder is made.
    expect(f.dirs[0]?.endsWith('/Pictures')).toBe(true);
    expect(r.error).toContain('EACCES');
    expect(r.paths).toEqual([]);
  });
});

describe('svgMarkupPrompt — markup is saved, not described', () => {
  it('answers a prompt that is SVG markup, with or without its XML line and comments', () => {
    // MEASURED (4B): six thousand characters of its own markup sent as the prompt.
    expect(
      svgMarkupPrompt('<?xml version="1.0" encoding="UTF-8"?> <svg xmlns="x"><rect/></svg>'),
    ).toMatch(/write it to a \.svg file, then present/);
    expect(svgMarkupPrompt('<!-- a proof --> <svg viewBox="0 0 10 10"></svg>')).not.toBeNull();
    expect(svgMarkupPrompt('  <svg>')).not.toBeNull();
  });

  it('names the math command when the markup is a maths or physics figure (MEASURED: the cube, d/dx sin x)', () => {
    const cube =
      '<svg viewBox="0 0 400 300"><polygon points="50,200 350,200"/><text>molecule</text><text>u</text></svg>';
    expect(svgMarkupPrompt(cube)).toMatch(/the math command draws it .* `math --help`/);
    expect(svgMarkupPrompt('<svg><text>Why d/dx(sin x) = cos x</text></svg>')).toMatch(
      /math --help/,
    );
    // An icon is not a maths figure.
    expect(svgMarkupPrompt('<svg viewBox="0 0 24 24"><path d="M3 12h18"/></svg>')).not.toMatch(
      /math/,
    );
  });

  it('lets a description through, even one that mentions svg', () => {
    expect(svgMarkupPrompt('a red lighthouse on a green cliff, flat, centered')).toBeNull();
    expect(svgMarkupPrompt('an <svg> style heart icon')).toBeNull();
    expect(svgMarkupPrompt(undefined)).toBeNull();
  });
});

describe('dataChartPrompt — a chart of numbers is not a picture', () => {
  it('refuses the prompt a 4B actually wrote for a bar chart of four figures', () => {
    const p =
      'A vertical bar chart showing units sold (in thousands) by year. Years on x-axis: 2021, 2022, ' +
      '2023, 2024. Bar heights: 2021=12, 2022=19, 2023=27, 2024=35. Include title "Units Sold by Year".';
    expect(dataChartPrompt(p)).toMatch(/chart bar "Title" --labels/);
  });

  it('lets art through — chart words without data', () => {
    expect(dataChartPrompt('a poster of a stock chart going up, flat illustration')).toBeNull();
    expect(dataChartPrompt('a red fox in a forest, watercolour')).toBeNull();
    // Two numbers is a size, not a dataset.
    expect(dataChartPrompt('bar chart aesthetic wallpaper 1920x1080')).toBeNull();
  });
});

describe('edit_image tool', () => {
  const edit = async (tools: Map<string, ToolDefinition>, params: Record<string, unknown>) => {
    const tool = tools.get(EDIT_IMAGE_TOOL);
    if (tool === undefined) throw new Error('missing edit_image tool');
    // biome-ignore lint/suspicious/noExplicitAny: minimal ctx stub for tests.
    return tool.execute('call-1', params as any, undefined, undefined, {} as any);
  };

  it('edits through the same model as generate_image: the picture goes as inputImage', async () => {
    /* Until 2026-11-25 edit_image lived in the harness and ran the 3D studio's
       Mage-Flow-Edit-Turbo, which most Macs do not have: "not downloaded yet.
       Open Bobble 3D → Image", and no card. */
    const dir = mkdtempSync(path.join(tmpdir(), 'edit-'));
    const src = path.join(dir, 'sheet.png');
    writeFileSync(src, 'png');
    const bridge = new FakeBridge().on('generate', () => ({
      jobId: 'job-e',
      outputs: [{ outputPath: '/out/edited.png', modality: 'image', seed: 3 }],
    }));
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    const res = await edit(tools, { image_path: src, instruction: 'make the suit green' });
    expect(bridge.calls[0]?.method).toBe('generate');
    expect(bridge.calls[0]?.params).toMatchObject({
      prompt: 'make the suit green',
      inputImage: src,
    });
    expect(bridge.calls[0]?.params?.model).toBeUndefined();
    expect(details(res).ok).toBe(true);
    const text = (res.content.find((c) => c.type === 'text') as { text: string }).text;
    expect(text.split('\n')[0]).toBe(`Edited 1 image from ${src} (unchanged), shown in the chat:`);
    expect(text).toContain('/out/edited.png');
    // The model sees what came back, so it can look and edit again.
    expect(res.content.some((c) => c.type === 'image')).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });

  it('a relative path is the working folder', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'edit-'));
    writeFileSync(path.join(dir, 'a.png'), 'png');
    const before = process.env.BOBBLE_WORKSPACE_ROOT;
    process.env.BOBBLE_WORKSPACE_ROOT = dir;
    try {
      const bridge = new FakeBridge().on('generate', () => ({
        jobId: 'j',
        outputs: [{ outputPath: '/out/b.png', modality: 'image', seed: 1 }],
      }));
      const tools = collectTools(bridge, async () => Buffer.from('x'));
      await edit(tools, { image_path: 'a.png', instruction: 'brighter' });
      expect(bridge.calls[0]?.params?.inputImage).toBe(path.join(dir, 'a.png'));
    } finally {
      if (before === undefined) delete process.env.BOBBLE_WORKSPACE_ROOT;
      else process.env.BOBBLE_WORKSPACE_ROOT = before;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('says plainly when there is no picture at the path, without starting a job', async () => {
    const bridge = new FakeBridge();
    const tools = collectTools(bridge, async () => Buffer.from('x'));
    const res = await edit(tools, { image_path: '/nope/missing.png', instruction: 'x' });
    expect(details(res).ok).toBe(false);
    expect(details(res).error).toContain('there is no picture at /nope/missing.png');
    expect(bridge.calls).toHaveLength(0);
  });
});
