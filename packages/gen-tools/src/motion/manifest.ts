/**
 * WHERE THE MOTION MODULE IS — HeyGen's HyperFrames and what it renders with,
 * assembled under the app's cache (tools/motion-setup/setup.mjs writes
 * `motion.json`). The `motion` commands exist only where every piece is on
 * disk, as `godot` exists only where Godot is. Pure but for the file reads.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export interface MotionInstall {
  readonly version: string;
  /** hyperframes' own bin/hyperframes.mjs. */
  readonly cli: string;
  /** node_modules holding the libraries blocks load from a CDN (gsap, three, d3…). */
  readonly vendor: string;
  /** The block registry at the release's tag. */
  readonly registry: string;
  /** The HOME it runs under. */
  readonly home: string;
  readonly chrome: string;
  readonly ffmpeg: string;
  readonly ffprobe: string;
  /** The font pack's folder (fonts.ts), when setup fetched one. */
  readonly fonts?: string;
}

/** The module's folder: <app cache>/gen/hyperframes. */
export function motionRoot(env: NodeJS.ProcessEnv = process.env): string {
  const cache = env.BOBBLE_CACHE_DIR ?? path.join(homedir(), '.cache', 'bobble');
  return path.join(cache, 'gen', 'hyperframes');
}

/** The install, or what is missing from it. */
export function readMotionInstall(
  root: string = motionRoot(),
  exists: (p: string) => boolean = existsSync,
  read: (p: string) => string = (p) => readFileSync(p, 'utf8'),
): MotionInstall | { readonly missing: readonly string[] } {
  const file = path.join(root, 'motion.json');
  if (!exists(file)) return { missing: ['the motion module'] };
  let m: Partial<Record<keyof MotionInstall, unknown>>;
  try {
    m = JSON.parse(read(file));
  } catch {
    return { missing: ['a readable motion.json'] };
  }
  const keys: (keyof MotionInstall)[] = [
    'cli',
    'vendor',
    'registry',
    'home',
    'chrome',
    'ffmpeg',
    'ffprobe',
  ];
  const missing = keys.filter((k) => typeof m[k] !== 'string' || !exists(m[k] as string));
  if (missing.length > 0) return { missing: missing.map((k) => `its ${k}`) };
  return {
    version: typeof m.version === 'string' ? m.version : '',
    cli: m.cli as string,
    vendor: m.vendor as string,
    registry: m.registry as string,
    home: m.home as string,
    chrome: m.chrome as string,
    ffmpeg: m.ffmpeg as string,
    ffprobe: m.ffprobe as string,
    ...(typeof m.fonts === 'string' && exists(m.fonts) ? { fonts: m.fonts } : {}),
  };
}

export function isInstalled(
  r: MotionInstall | { readonly missing: readonly string[] },
): r is MotionInstall {
  return !('missing' in r);
}
