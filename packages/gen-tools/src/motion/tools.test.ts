/**
 * The `motion` commands: how they read what a model types, and — with
 * MOTION_LIVE=1 where the module is installed — the whole path through the
 * registered tools, sealed: find a block, make it, look at it, check it.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ToolDefinition } from '@mariozechner/pi-coding-agent';
import { describe, expect, it, vi } from 'vitest';
import { isInstalled, readMotionInstall } from './manifest.js';
import {
  MOTION_TOOLS,
  makeFromPrompt,
  parseValues,
  recoverSpilledValues,
  registerMotionTools,
  slugOf,
} from './tools.js';

describe('parseValues', () => {
  it('reads key=value pairs, JSON and objects alike', () => {
    expect(parseValues('title=Tidewell; accent=#0f766e')).toEqual({
      title: 'Tidewell',
      accent: '#0f766e',
    });
    expect(parseValues('{"title":"Tidewell","count":3}')).toEqual({ title: 'Tidewell', count: 3 });
    expect(parseValues({ title: 'Tidewell' })).toEqual({ title: 'Tidewell' });
    // A value may hold commas and equals signs past the first.
    expect(parseValues('subtitle=Fast, local, yours\ncta=a=b')).toEqual({
      subtitle: 'Fast, local, yours',
      cta: 'a=b',
    });
    expect(parseValues(undefined)).toEqual({});
    expect(parseValues('no pairs here')).toEqual({});
  });
});

describe('values as Bolt typed them (2026-10-25)', () => {
  it('takes quotes off a value and reads a typed \\n as a line break', () => {
    expect(parseValues('text="Tidewell\\nStop leaks before they start"; color="#008080"')).toEqual({
      text: 'Tidewell\nStop leaks before they start',
      color: '#008080',
    });
  });
  it('recovers `--set text "…" --set color "#008080"` spilled into the block name', () => {
    const blocks = [
      {
        name: 'weight-wave',
        title: 'Weight Wave',
        description: '',
        tags: [],
        width: 1920,
        height: 1080,
        duration: 6,
        variables: [
          { id: 'text', type: 'string' },
          { id: 'color', type: 'color' },
          { id: 'background', type: 'color' },
        ],
        files: [],
        dir: '/x',
      },
    ];
    const r = recoverSpilledValues(
      'weight-wave Tidewell\\nStop leaks before they start #008080',
      'color',
      blocks,
    );
    expect(r?.block.name).toBe('weight-wave');
    expect(r?.values).toEqual({ text: 'Tidewell\nStop leaks before they start', color: '#008080' });
    expect(recoverSpilledValues('weight-wave', undefined, blocks)).toBeNull();
    expect(recoverSpilledValues('no-such-block words', undefined, blocks)).toBeNull();
  });
});

describe('slugOf', () => {
  it('makes a folder name of anything', () => {
    expect(slugOf('Tidewell launch — v2!')).toBe('tidewell-launch-v2');
    expect(slugOf('***')).toBe('motion');
    expect(slugOf('Tidewell_launch_card.mp4')).toBe('tidewell-launch-card');
  });
});

const install = readMotionInstall();
const live = process.env.MOTION_LIVE === '1' && isInstalled(install);

function collect(): Map<string, ToolDefinition> {
  const tools = new Map<string, ToolDefinition>();
  const pi = {
    registerTool: (def: ToolDefinition) => tools.set(def.name, def),
    on: () => {},
    events: { emit: () => {}, on: () => () => {} },
  };
  if (!isInstalled(install)) return tools;
  registerMotionTools(pi as never, { install });
  return tools;
}

type Out = {
  content: { type: string; text?: string }[];
  isError?: boolean;
  details?: Record<string, unknown>;
};
const call = async (
  tools: Map<string, ToolDefinition>,
  name: string,
  params: Record<string, unknown>,
  cwd: string,
): Promise<Out> =>
  (await (tools.get(name) as ToolDefinition).execute('c1', params as never, undefined, undefined, {
    cwd,
  } as never)) as unknown as Out;
const said = (o: Out): string => o.content.map((c) => c.text ?? '').join('');

describe.skipIf(!live)('motion commands, live and sealed', () => {
  it('registers all five', () => {
    expect([...collect().keys()].sort()).toEqual([...MOTION_TOOLS].sort());
  });

  it('finds a block, makes it an MP4, looks at it and checks it', async () => {
    const tools = collect();
    const cwd = mkdtempSync(path.join(tmpdir(), 'motion-tools-'));
    const found = await call(tools, 'motion_blocks', { query: 'kinetic word weight' }, cwd);
    expect(said(found)).toContain('weight-wave');

    const made = await call(
      tools,
      'motion_make',
      {
        block: 'weight-wave',
        set: 'text=TIDEWELL; color=#5eead4; background=#062b30',
        name: 'Tidewell',
      },
      cwd,
    );
    if (made.isError === true) console.log(said(made));
    expect(made.isError).not.toBe(true);
    const mp4 = path.join(cwd, 'motion', 'tidewell', 'renders', 'tidewell.mp4');
    // The result NAMES the file on a line of its own — what the thread mounts.
    expect(said(made).split('\n')).toContain(mp4);
    expect(existsSync(mp4)).toBe(true);
    const probe = execFileSync((install as { ffprobe: string }).ffprobe, [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height',
      '-of',
      'compact',
      mp4,
    ]).toString();
    expect(probe).toContain('codec_name=h264');

    const look = await call(tools, 'motion_look', { project: 'motion/tidewell', at: '0.5,2' }, cwd);
    if (look.isError === true) console.log(said(look));
    expect(look.isError).not.toBe(true);
    const frames = (look.details?.frames ?? []) as string[];
    expect(frames.length).toBeGreaterThan(0);
    for (const f of frames) expect(existsSync(f)).toBe(true);

    const check = await call(tools, 'motion_check', { project: 'motion/tidewell' }, cwd);
    console.log('check:', said(check).slice(0, 400));
    expect(typeof said(check)).toBe('string');
  }, 600_000);

  it('makes a motion-graphics prompt into an MP4 in one call (generate_video --model hyperframes)', async () => {
    if (!isInstalled(install)) return;
    const cwd = mkdtempSync(path.join(tmpdir(), 'motion-prompt-'));
    const out = (await makeFromPrompt(
      { install },
      { prompt: 'A 6-second animated intro title for my YouTube channel "Byte Sized"', cwd },
    )) as unknown as Out;
    if (out.isError === true) console.log(said(out));
    expect(out.isError).not.toBe(true);
    expect(said(out)).toContain('"Byte Sized" as its');
    const file = out.details?.file as string;
    expect(said(out).split('\n')).toContain(file);
    expect(existsSync(file)).toBe(true);
    console.log('prompt →', out.details?.block, file);
  }, 600_000);

  it('names the nearest blocks when the name is wrong', async () => {
    const out = await call(collect(), 'motion_make', { block: 'weight wave' }, tmpdir());
    expect(out.isError).toBe(true);
    expect(said(out)).toContain('weight-wave');
  });
});

describe('motion_make with the composer on this Mac', () => {
  it('a brief goes to the composer, and there are no blocks to go looking through', async () => {
    const tools = new Map<string, { execute: (...a: unknown[]) => Promise<unknown> }>();
    const pi = {
      registerTool: (t: { name: string; execute: (...a: unknown[]) => Promise<unknown> }) =>
        tools.set(t.name, t),
    };
    const compose = vi.fn(async () => ({ content: [{ type: 'text', text: 'made' }], details: {} }));
    registerMotionTools(pi as never, {
      install: { registry: '/nowhere' } as never,
      compose: compose as never,
    });
    expect(tools.has('motion_blocks')).toBe(false);
    await tools.get('motion_make')?.execute('id', { brief: 'A title card' }, undefined, undefined, {
      cwd: '/tmp/x',
    });
    expect(compose).toHaveBeenCalledWith({ prompt: 'A title card', cwd: '/tmp/x' });
  });
});
