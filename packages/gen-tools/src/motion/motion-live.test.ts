/**
 * THE REAL THING, SEALED (MOTION_LIVE=1): a block from the module's registry,
 * set up by prepareBlockProject and rendered by HyperFrames through runSealed —
 * no network but localhost, its own home. Skipped where the module is not.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBlocks, prepareBlockProject } from './blocks.js';
import { isInstalled, readMotionInstall } from './manifest.js';
import { runSealed } from './seal.js';

const install = readMotionInstall();
const live = process.env.MOTION_LIVE === '1' && isInstalled(install);

describe.skipIf(!live)('motion, live', () => {
  it('renders a block with its variables set, to an MP4', async () => {
    if (!isInstalled(install)) return;
    const block = loadBlocks(install.registry).find((b) => b.name === 'weight-wave');
    expect(block).toBeDefined();
    const dir = mkdtempSync(path.join(tmpdir(), 'motion-live-'));
    const p = prepareBlockProject({
      block: block as never,
      values: { text: 'TIDEWELL', color: '#5eead4', background: '#062b30' },
      dir,
      vendorDir: install.vendor,
    });
    const r = await runSealed(
      install,
      [
        'render',
        '--quiet',
        '-c',
        p.entry,
        '--variables',
        JSON.stringify(p.variables),
        '-o',
        'renders/out.mp4',
      ],
      {
        cwd: dir,
        timeoutMs: 180_000,
      },
    );
    if (r.code !== 0) console.log(r.stdout.slice(-2000), r.stderr.slice(-2000));
    expect(r.code).toBe(0);
    const mp4 = path.join(dir, 'renders', 'out.mp4');
    expect(existsSync(mp4)).toBe(true);
    const probe = execFileSync(install.ffprobe, [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,nb_frames',
      '-of',
      'compact',
      mp4,
    ]).toString();
    console.log(probe.trim(), readdirSync(dir));
    expect(probe).toContain('codec_name=h264');
    process.env.MOTION_LIVE_OUT = mp4;
    console.log(`MP4 ${mp4}`);
  }, 240_000);
});
