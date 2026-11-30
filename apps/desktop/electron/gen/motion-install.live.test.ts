/**
 * BOBBLE MOTION, FETCHED FOR REAL into a throwaway folder — MOTION_LIVE=1 only
 * (it downloads ~400 MB). The Mac's own Chrome and FFmpeg are hidden from it,
 * so the headless shell and the static FFmpeg are fetched, checked against
 * their pins and unpacked too; then each piece is run.
 *
 *   MOTION_LIVE=1 npx vitest run electron/gen/motion-install.live.test.ts
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isInstalled, readMotionInstall } from '@bobble/gen-tools/motion/manifest';
import { describe, expect, it } from 'vitest';
import { installMotion } from './motion-install';

const live = process.env.MOTION_LIVE === '1';

describe.skipIf(!live)('Bobble motion, fetched for real', () => {
  it('installs every piece with no npm, no git and none of the Mac’s own tools', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'motion-live-'));
    const home = mkdtempSync(path.join(tmpdir(), 'motion-home-'));
    const hidden = ['/opt/homebrew', '/usr/local', '/opt/local', '/Applications'];
    const exists = (p: string): boolean => !hidden.some((h) => p.startsWith(h)) && existsSync(p);
    const notes: string[] = [];
    const t0 = Date.now();
    try {
      await installMotion(
        (d, pct) => notes.push(`${d}${pct === undefined ? '' : ` ${Math.round(pct * 100)}%`}`),
        {
          root,
          home,
          env: {},
          exists,
        },
      );
      console.log(`installed in ${Math.round((Date.now() - t0) / 1000)} s; ${notes.length} notes`);
      const m = readMotionInstall(root);
      expect(isInstalled(m)).toBe(true);
      if (!isInstalled(m)) return;
      expect(m.chrome.startsWith(root)).toBe(true);
      expect(m.ffmpeg.startsWith(root)).toBe(true);
      const ff = execFileSync(m.ffmpeg, ['-version']).toString().split('\n')[0];
      const fp = execFileSync(m.ffprobe, ['-version']).toString().split('\n')[0];
      const ch = execFileSync(m.chrome, ['--version']).toString().trim();
      const hf = execFileSync('node', [m.cli, '--version'], {
        env: { ...process.env, HOME: m.home },
      })
        .toString()
        .trim();
      console.log({ ff, fp, ch, hf, fonts: m.fonts });
      expect(ff).toMatch(/^ffmpeg version/);
      expect(fp).toMatch(/^ffprobe version/);
      expect(ch).toMatch(/Chrome/);
      expect(hf).toContain('0.8.194');
      expect(existsSync(path.join(m.fonts ?? '', 'fonts.json'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  }, 1_800_000);
});
