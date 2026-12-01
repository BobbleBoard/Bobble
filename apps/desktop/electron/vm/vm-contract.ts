/**
 * The sandbox computer's IPC contract — a Linux VM the model's commands run in
 * (the user, 2026-11-28: "real sandbox, VM that everything runs in by default …
 * really smooth setup where they say 'allocate <slider> storage, <slider>
 * memory, OS <dropdown win/linux>, w/ reccomended already put, and then a
 * download button"). Composed into the app-wide maps in ../ipc-contract.ts.
 */
import type { GuestImage, HostFacts, InstallStep, VmBounds, VmSizes } from '@bobble/vm';

/**
 * Where the sandbox computer is:
 *   unsupported  this Mac cannot run one (or the helper is not signed for it)
 *   absent       not set up; commands run on the Mac, inside the allowed folders
 *   installing   downloading, checking, unpacking, then the first start's setup
 *   stopped      set up and asleep; the next command starts it
 *   starting     booting, until its agent answers and the folders are mounted
 *   running      commands run in it
 *   stopping     shutting down
 *   error        the last start or install failed; `error` says why
 */
export type VmPhase =
  | 'unsupported'
  | 'absent'
  | 'installing'
  | 'stopped'
  | 'starting'
  | 'running'
  | 'stopping'
  | 'error';

export interface VmInstallProgress {
  readonly step: InstallStep | 'first-start' | 'tools';
  readonly received?: number;
  readonly total?: number;
}

export interface VmStatus {
  readonly phase: VmPhase;
  /** One line saying where it is, in words (the chip menu, the settings panel). */
  readonly line: string;
  /** Commands go to it (when it is set up). Off, they run on the Mac as before. */
  readonly enabled: boolean;
  readonly install?: VmInstallProgress;
  readonly image?: string;
  readonly sizes?: VmSizes;
  /** Its address on the Mac's private VM network, while it runs. */
  readonly ip?: string;
  /** What the guest is using right now, while it runs. */
  readonly usedMiB?: number;
  /** The disk's real size on the Mac (it is sparse: only what was written). */
  readonly diskBytes?: number;
  /** Folders it can see (each at its own path), while it runs. */
  readonly shared?: readonly string[];
  readonly error?: string;
}

export interface VmSetupInfo {
  readonly supported: boolean;
  /** Why not, when not. */
  readonly why?: string;
  readonly host: HostFacts;
  readonly bounds: VmBounds;
  readonly recommended: VmSizes;
  readonly images: readonly GuestImage[];
  /** Where it will live. */
  readonly dir: string;
}

export type VmInvokeMap = {
  'vm:status': { request: undefined; response: VmStatus };
  'vm:setup-info': { request: undefined; response: VmSetupInfo };
  /** Download and set up; resolves when the download is under way (progress is pushed). */
  'vm:install': {
    request: { image: string; sizes: VmSizes };
    response: { ok: boolean; message?: string };
  };
  'vm:cancel-install': { request: undefined; response: { ok: boolean } };
  'vm:start': { request: undefined; response: { ok: boolean; message?: string } };
  'vm:stop': { request: undefined; response: { ok: boolean } };
  'vm:set-enabled': { request: { enabled: boolean }; response: VmStatus };
  /** Memory and processors for the next start (the disk is set at install). */
  'vm:set-sizes': { request: { memoryMiB?: number; cpus?: number }; response: VmStatus };
  /** Delete it: the disk and everything beside it. */
  'vm:remove': { request: undefined; response: { ok: boolean; message?: string } };
  /**
   * Its desktop: whether it is installed and running; `install` starts the
   * install (or a stopped desktop). Never wakes a VM that is asleep.
   */
  'vm:desktop': { request: { install?: boolean }; response: VmDesktopStatus };
  /** The desktop as a PNG, while the VM and its desktop run (the canvas view). */
  'vm:desktop-shot': {
    request: undefined;
    response: { ok: boolean; png?: string; width?: number; height?: number; message?: string };
  };
};

export interface VmDesktopStatus {
  readonly ok: boolean;
  readonly installed?: boolean;
  readonly running?: boolean;
  /** idle, installing, done, error */
  readonly job?: string;
  readonly message?: string;
}

export const VM_INVOKE_CHANNELS = [
  'vm:status',
  'vm:setup-info',
  'vm:install',
  'vm:cancel-install',
  'vm:start',
  'vm:stop',
  'vm:set-enabled',
  'vm:set-sizes',
  'vm:remove',
  'vm:desktop',
  'vm:desktop-shot',
] as const satisfies readonly (keyof VmInvokeMap)[];

export type VmEventMap = {
  /** Every change of the sandbox computer's status. */
  'vm:changed': VmStatus;
};
