/**
 * INSTALLING THE SANDBOX COMPUTER — download, check, unpack, size, seed.
 *
 * Everything lands in one folder (`dir`): the raw disk the VM boots, its token,
 * the cloud-init seed, and `sandbox.json` saying what was installed and how big.
 * The download resumes where it stopped (a `.part` file and an HTTP range), is
 * kept only if its SHA-512 matches Debian's list, and is deleted once unpacked.
 * The disk is grown to the chosen size as a sparse file — it takes only what the
 * guest writes — and cloud-init grows the guest's filesystem into it on first boot.
 *
 * Electron-free: main runs it, and so does the dev script that boots a VM
 * without the app (scripts/sandbox-dev.mjs).
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { metaData, networkConfig, userData } from './cloud-init.js';
import { type GuestImage, sha512For } from './image.js';
import type { VmSizes } from './sizes.js';

export type InstallStep = 'download' | 'verify' | 'unpack' | 'prepare';

export interface InstallProgress {
  readonly step: InstallStep;
  readonly received?: number;
  readonly total?: number;
}

export interface InstallPlan {
  readonly dir: string;
  readonly image: GuestImage;
  readonly sizes: VmSizes;
  readonly agentSource: string;
  readonly timezone?: string;
}

/** What `sandbox.json` holds. */
export interface InstalledVm {
  readonly image: string;
  readonly sizes: VmSizes;
  readonly installedAt: number;
  /** Set once the first boot's setup has finished (tools installed). */
  readonly setUp?: boolean;
  /** Commands go to it. Off, they run on the Mac as before (it stays installed). */
  readonly enabled?: boolean;
}

export const RECORD = 'sandbox.json';

export function readInstalled(dir: string): InstalledVm | null {
  try {
    const o = JSON.parse(readFileSync(path.join(dir, RECORD), 'utf8')) as InstalledVm;
    return typeof o.image === 'string' && existsSync(path.join(dir, 'disk.raw')) ? o : null;
  } catch {
    return null;
  }
}

export function writeInstalled(dir: string, rec: InstalledVm): void {
  writeFileSync(path.join(dir, RECORD), `${JSON.stringify(rec, null, 2)}\n`);
}

export function readToken(dir: string): string | null {
  try {
    const t = readFileSync(path.join(dir, 'token'), 'utf8').trim();
    return /^[0-9a-f]{32,128}$/.test(t) ? t : null;
  } catch {
    return null;
  }
}

/** Run a program to its end; rejects with its stderr when it fails. */
function run(cmd: string, args: readonly string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr?.on('data', (d) => {
      err += String(d);
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${cmd} failed (${code}): ${err.trim().slice(0, 400)}`)),
    );
  });
}

async function sha512File(file: string): Promise<string> {
  const h = createHash('sha512');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}

/** Fetch `url` into `dest`, resuming a `.part` left by an earlier try. */
async function download(
  url: string,
  dest: string,
  onProgress: (p: InstallProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  const part = `${dest}.part`;
  const have = existsSync(part) ? statSync(part).size : 0;
  const res = await fetch(url, {
    ...(have > 0 ? { headers: { Range: `bytes=${have}-` } } : {}),
    ...(signal !== undefined ? { signal } : {}),
  });
  if (res.status === 416) {
    // Already whole.
    renameSync(part, dest);
    return;
  }
  if (!res.ok || res.body === null) throw new Error(`download failed: HTTP ${res.status}`);
  const resumed = res.status === 206;
  const start = resumed ? have : 0;
  const length = Number(res.headers.get('content-length') ?? 0);
  const total = length > 0 ? start + length : undefined;
  let received = start;
  let lastAt = 0;
  const body = Readable.fromWeb(res.body as never);
  body.on('data', (chunk: Buffer) => {
    received += chunk.length;
    const now = Date.now();
    if (now - lastAt > 200) {
      lastAt = now;
      onProgress({ step: 'download', received, ...(total !== undefined ? { total } : {}) });
    }
  });
  await pipeline(body, createWriteStream(part, { flags: resumed ? 'a' : 'w' }));
  onProgress({ step: 'download', received, ...(total !== undefined ? { total } : {}) });
  renameSync(part, dest);
}

/** Download, check, unpack and seed the guest into `plan.dir`. */
export async function installGuest(
  plan: InstallPlan,
  onProgress: (p: InstallProgress) => void = () => undefined,
  signal?: AbortSignal,
): Promise<InstalledVm> {
  const { dir, image } = plan;
  if (image.base === undefined || image.file === undefined || image.sums === undefined) {
    throw new Error(image.unavailable ?? `${image.label} cannot be installed`);
  }
  mkdirSync(dir, { recursive: true });
  const tarball = path.join(dir, image.file);
  const disk = path.join(dir, 'disk.raw');

  if (!existsSync(disk)) {
    const sumsRes = await fetch(image.base + image.sums, signal !== undefined ? { signal } : {});
    if (!sumsRes.ok) throw new Error(`could not read the checksums: HTTP ${sumsRes.status}`);
    const want = sha512For(await sumsRes.text(), image.file);
    if (want === null) throw new Error(`the checksum list does not name ${image.file}`);

    if (!existsSync(tarball)) await download(image.base + image.file, tarball, onProgress, signal);
    onProgress({ step: 'verify' });
    const got = await sha512File(tarball);
    if (got !== want) {
      rmSync(tarball, { force: true });
      throw new Error('the download did not match Debian’s checksum (it was deleted; try again)');
    }
    onProgress({ step: 'unpack' });
    await run('tar', ['-xJf', tarball, '-C', dir]);
    if (!existsSync(disk)) throw new Error('the image held no disk.raw');
    rmSync(tarball, { force: true });
  }

  onProgress({ step: 'prepare' });
  const want = plan.sizes.diskGiB * 1024 ** 3;
  if (statSync(disk).size < want) truncateSync(disk, want);

  const token = randomBytes(32).toString('hex');
  writeFileSync(path.join(dir, 'token'), token, { mode: 0o600 });
  const seedDir = path.join(dir, 'seed');
  rmSync(seedDir, { recursive: true, force: true });
  mkdirSync(seedDir);
  const instanceId = `bobble-${randomUUID().slice(0, 8)}`;
  writeFileSync(
    path.join(seedDir, 'user-data'),
    userData({
      token,
      agentSource: plan.agentSource,
      instanceId,
      ...(plan.timezone !== undefined ? { timezone: plan.timezone } : {}),
    }),
  );
  writeFileSync(path.join(seedDir, 'meta-data'), metaData({ instanceId }));
  writeFileSync(path.join(seedDir, 'network-config'), networkConfig());
  const iso = path.join(dir, 'seed.iso');
  rmSync(iso, { force: true });
  await run('hdiutil', [
    'makehybrid',
    '-iso',
    '-joliet',
    '-default-volume-name',
    'cidata',
    '-o',
    iso,
    seedDir,
  ]);
  rmSync(seedDir, { recursive: true, force: true });

  const rec: InstalledVm = { image: image.id, sizes: plan.sizes, installedAt: Date.now() };
  writeInstalled(dir, rec);
  return rec;
}

/** Remove the sandbox computer: its disk and everything beside it. */
export function uninstallGuest(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
