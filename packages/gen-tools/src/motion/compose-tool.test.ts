import { describe, expect, it } from 'vitest';
import type { GenBridge } from '../gen-bridge-client.js';
import { composedText, composeFromPrompt } from './compose-tool.js';

const block = async () =>
  ({
    content: [
      { type: 'text', text: 'Rendered weight-wave (1920x1080, 6 s):\n/x/motion/w/renders/w.mp4' },
    ],
    details: { file: '/x/motion/w/renders/w.mp4', project: '/x/motion/w' },
  }) as never;

describe('generate_video composed from the brief', () => {
  it('returns the composed video and its project', async () => {
    const bridge: GenBridge = {
      request: async () =>
        ({
          ok: true,
          file: '/c/motion/tidewell/renders/tidewell.mp4',
          project: '/c/motion/tidewell',
          seconds: 6,
          scenes: [{ id: 'tidewell', duration: 6, clean: true, issues: [], rendered: true }],
        }) as never,
    };
    const r = await composeFromPrompt(bridge, { prompt: 'a title card', cwd: '/c' }, block);
    expect((r.details as { file?: string }).file).toBe('/c/motion/tidewell/renders/tidewell.mp4');
    expect((r.content[0] as { text: string }).text).toContain(
      'Composed from the brief: 1 scene, 6.0 s:',
    );
  });

  it('falls back to a block, and says why, when the composer cannot make it', async () => {
    const bridge: GenBridge = {
      request: async () => {
        throw new Error('the motion composer exited');
      },
    };
    const r = await composeFromPrompt(bridge, { prompt: 'a title card', cwd: '/c' }, block);
    expect((r.details as { file?: string }).file).toBe('/x/motion/w/renders/w.mp4');
    expect((r.content[0] as { text: string }).text).toMatch(
      /^The composer could not make it \(the motion composer exited\), so a block was used\./,
    );
  });

  it('names a scene the check still flags', () => {
    expect(
      composedText({
        ok: true,
        file: '/f.mp4',
        project: '/p',
        scenes: [
          {
            id: 'hook',
            duration: 3,
            clean: false,
            issues: ['text_below_floor: 22 px'],
            rendered: true,
          },
        ],
      }),
    ).toContain("Still flagged by HyperFrames' check: hook (text_below_floor: 22 px).");
  });
});
