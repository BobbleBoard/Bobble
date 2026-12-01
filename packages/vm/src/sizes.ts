/**
 * HOW BIG THE SANDBOX COMPUTER IS — the setup sheet's sliders and what they start at.
 *
 * The user (2026-11-28): "allocate <slider> storage, <slider> memory, OS <dropdown
 * win/linux>, w/ reccomended already put, and then a download button". The
 * recommendation leaves the Mac its models: memory is the scarce thing on a Mac
 * that runs its own chat model (a 24 GB Mac gets 4 GB, not half), processors are a
 * few of the many, and storage is a ceiling, not a reservation (the disk file is
 * sparse: it holds only what the guest writes).
 */

export interface HostFacts {
  /** The Mac's memory. */
  readonly memoryMiB: number;
  /** The Mac's processors. */
  readonly cpus: number;
  /** Free space where the VM will live. */
  readonly freeDiskGiB: number;
}

export interface VmSizes {
  readonly memoryMiB: number;
  readonly cpus: number;
  readonly diskGiB: number;
}

export interface Range {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export interface VmBounds {
  readonly memoryMiB: Range;
  readonly cpus: Range;
  readonly diskGiB: Range;
}

/** The least the guest runs on, and storage left for the Mac. */
const MIN_MEMORY_MIB = 2048;
const MIN_DISK_GIB = 12;
const DISK_HEADROOM_GIB = 20;
const MAX_DISK_GIB = 512;

/** What the sliders allow: never more than half the Mac's memory, two processors kept back. */
export function vmBounds(host: HostFacts): VmBounds {
  const memMax = Math.max(MIN_MEMORY_MIB, Math.floor(host.memoryMiB / 2 / 1024) * 1024);
  const cpuMax = Math.max(1, host.cpus - 2);
  const diskMax = Math.max(
    MIN_DISK_GIB,
    Math.min(MAX_DISK_GIB, Math.floor(host.freeDiskGiB - DISK_HEADROOM_GIB)),
  );
  return {
    memoryMiB: { min: MIN_MEMORY_MIB, max: memMax, step: 1024 },
    cpus: { min: 1, max: cpuMax, step: 1 },
    diskGiB: { min: MIN_DISK_GIB, max: diskMax, step: 4 },
  };
}

const clamp = (v: number, r: Range): number => Math.min(r.max, Math.max(r.min, v));

/** The values the sheet starts at. */
export function recommendedSizes(host: HostFacts): VmSizes {
  const b = vmBounds(host);
  const gib = host.memoryMiB / 1024;
  const memoryMiB = gib <= 16 ? 2048 : gib <= 32 ? 4096 : gib <= 64 ? 6144 : 8192;
  const cpus = Math.min(4, Math.max(2, Math.floor(host.cpus / 3)));
  return {
    memoryMiB: clamp(memoryMiB, b.memoryMiB),
    cpus: clamp(cpus, b.cpus),
    diskGiB: clamp(32, b.diskGiB),
  };
}

/** Sizes asked for, held to what the Mac allows (a stale saved value, a bad IPC). */
export function fitSizes(want: Partial<VmSizes>, host: HostFacts): VmSizes {
  const b = vmBounds(host);
  const rec = recommendedSizes(host);
  return {
    memoryMiB: clamp(Math.round(want.memoryMiB ?? rec.memoryMiB), b.memoryMiB),
    cpus: clamp(Math.round(want.cpus ?? rec.cpus), b.cpus),
    diskGiB: clamp(Math.round(want.diskGiB ?? rec.diskGiB), b.diskGiB),
  };
}
