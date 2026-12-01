/**
 * THE SANDBOX COMPUTER, RUNNING — install, start, share, idle, stop.
 *
 * One Linux VM per Mac (packages/vm). Commands reach it through `bobble-vm exec`,
 * which asks this runtime (over the control line, vm-main.ts) to `ensure` it is
 * up: a VM that idled out is started and the call waits, the way a laptop wakes
 * for a key. It goes back to sleep after IDLE_MS with no command running.
 *
 * What it can see: only the folders the model may work in (shares()), each at
 * the path it has on the Mac. When those change — a folder added, the working
 * folder switched — the share is replaced live and the agent re-binds them.
 *
 * The memory guard can pause and stop it like any heavy run: the framework runs
 * the guest in a process of its own (`vmpid`), which is what is signalled.
 *
 * Electron-free (node only), so it is unit-testable and the dev script could
 * drive it; vm-main.ts gives it its paths, the window and the guard.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statfsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import {
  type AgentAddress,
  type AgentStatus,
  agentRequest,
  agentSocketPath,
  agentUp,
  assignSlots,
  fitSizes,
  GUEST_IMAGES,
  guestImage,
  type HostFacts,
  type InstalledVm,
  installGuest,
  type MountsResult,
  parseCheck,
  parseHelperEvent,
  readInstalled,
  readToken,
  recommendedSizes,
  uninstallGuest,
  type VmCheck,
  type VmSizes,
  vmBounds,
  writeInstalled,
} from '@bobble/vm';
import { isHomeDir, sandboxBaseDir } from '../sandbox';
import type { VmInstallProgress, VmPhase, VmSetupInfo, VmStatus } from './vm-contract';

/** Asleep after this long with no command running. */
export const IDLE_MS = 10 * 60_000;
const BOOT_WAIT_MS = 3 * 60_000;
/**
 * GIVE THE MAC ITS MEMORY BACK BETWEEN COMMANDS. A guest's page cache grows into
 * whatever it was given and keeps it: MEASURED 2026-11-30, a 4 GB sandbox beside
 * the chat model and the decision model put this 24 GB Mac under memory pressure,
 * and the guard held every run for ten minutes. After BALLOON_IDLE_MS with no
 * command the balloon takes the guest down to what it is using plus
 * BALLOON_HEADROOM_MIB, never below BALLOON_FLOOR_MIB (the guest gives the rest of
 * its pages back); the next command lets it out again before it runs.
 *
 * What it is USING, not a fixed floor: programs keep running between commands —
 * the sandbox desktop and its Firefox, a server — and a flat 1 GB took a guest
 * with Firefox open below what it held, so the guest's own OOM killer took
 * processes (2026-11-30: commands ended "the sandbox computer closed the
 * connection"). Page cache does not count: the guest drops it on demand.
 */
const BALLOON_IDLE_MS = 45_000;
const BALLOON_FLOOR_MIB = 1024;
const BALLOON_HEADROOM_MIB = 768;

/** Where the balloon may take a guest of `sizeMiB` that is using `usedMiB`; null to leave it. */
export function balloonTarget(sizeMiB: number, usedMiB: number | undefined): number | null {
  if (usedMiB === undefined || !Number.isFinite(usedMiB)) return null;
  const want = Math.ceil((usedMiB + BALLOON_HEADROOM_MIB) / 256) * 256;
  const target = Math.max(BALLOON_FLOOR_MIB, want);
  return target <= sizeMiB - 256 ? target : null;
}
const SETUP_WAIT_MS = 20 * 60_000;
/** How long an updated agent may take to answer again (it restarts in place). */
const AGENT_UPDATE_WAIT_MS = 20_000;

export interface GuardEntry {
  readonly pid: () => number | undefined;
  readonly cancel: (reason: string) => void;
}

export interface VmRuntimeOptions {
  /** Where it lives (~/Bobble/Sandbox). */
  readonly dir: string;
  /** The signed `bobble-vm` binary. */
  readonly helper: string;
  /** guest/agent.py, read when an install needs it. */
  readonly agentSource: () => string;
  /** The folders it starts out seeing: the working folder and those beside it. */
  readonly shares: () => readonly string[];
  /**
   * Whether a folder a command asks for may be shared: one the person gave (a
   * chat's own sandbox folder, a project folder or one added beside it).
   */
  readonly allowRoot: (root: string) => boolean;
  /** The chats' own sandbox folder: slot 0, so every sandboxed chat is covered. */
  readonly sandboxBase?: string;
  readonly onStatus: (s: VmStatus) => void;
  /** Register with the memory guard; returns the unregister. */
  readonly guard?: (entry: GuardEntry) => () => void;
  readonly idleMs?: number;
  readonly log?: (msg: string, data?: Record<string, unknown>) => void;
  readonly timezone?: string;
}

export interface VmRuntime {
  status(): VmStatus;
  setupInfo(): Promise<VmSetupInfo>;
  install(imageId: string, sizes: VmSizes): Promise<{ ok: boolean; message?: string }>;
  cancelInstall(): void;
  /**
   * Up and its agent answering, with `roots` (a command's folders) shared; starts
   * it if it must.
   */
  ensure(roots?: readonly string[]): Promise<AgentAddress>;
  stop(): Promise<void>;
  setEnabled(enabled: boolean): VmStatus;
  setSizes(s: { memoryMiB?: number; cpus?: number }): VmStatus;
  remove(): Promise<{ ok: boolean; message?: string }>;
  /** The allowed folders changed: share the new set if it is running. */
  refreshShares(): Promise<readonly string[]>;
  /** A command started / ended (the control line), for the idle clock. */
  beginCall(): void;
  endCall(): void;
  /** Whether commands should go to it now (set up and switched on). */
  inUse(): boolean;
  /** One request to its agent while it runs (never wakes it): null when asleep. */
  agentOp<T>(op: string, extra?: Record<string, unknown>, timeoutMs?: number): Promise<T | null>;
  dispose(): Promise<void>;
}

/** A path with its links resolved (/var → /private/var), or itself when it is not there. */
export function realOr(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * A folder a command may have shared: a chat's own sandbox folder (inside the
 * sandbox base, never the base itself), or one the person gave — a project's
 * folder or one added beside it, or inside one. Never `/` or the home folder.
 *
 * Compared by REAL path on both sides: the helper sends a command's real cwd,
 * while the app keeps folders as they were given (MEASURED 2026-11-30: a chat's
 * folder kept as /var/folders/… never matched the /private/var/folders/… its
 * command asked for, so the command ran in the guest's home instead).
 */
export function allowVmRoot(
  root: string,
  known: readonly string[],
  base: string = sandboxBaseDir(),
  home: string = os.homedir(),
  real: (p: string) => string = realOr,
): boolean {
  const r0 = real(root);
  const h = real(home);
  if (r0 === '/' || isHomeDir(r0, h)) return false;
  const inside = (r: string, dir: string) => r === dir || r.startsWith(`${dir}/`);
  if (r0.startsWith(`${real(base)}/`)) return true;
  return known.some((k0) => {
    const k = real(k0);
    return k !== '/' && !isHomeDir(k, h) && inside(r0, k);
  });
}

export function hostFacts(dir: string): HostFacts {
  let freeDiskGiB = 50;
  try {
    const probe = existingParent(dir);
    const s = statfsSync(probe);
    freeDiskGiB = (s.bavail * s.bsize) / 1024 ** 3;
  } catch {
    /* keep the guess */
  }
  return {
    memoryMiB: Math.round(os.totalmem() / 1024 ** 2),
    cpus: os.cpus().length,
    freeDiskGiB,
  };
}

function existingParent(p: string): string {
  let q = p;
  for (let i = 0; i < 20; i++) {
    try {
      statSync(q);
      return q;
    } catch {
      const up = path.dirname(q);
      if (up === q) return q;
      q = up;
    }
  }
  return q;
}

const GiB = (mib: number): string =>
  `${Number.isInteger(mib / 1024) ? mib / 1024 : (mib / 1024).toFixed(1)} GB`;

function lineFor(s: Omit<VmStatus, 'line'>): string {
  switch (s.phase) {
    case 'unsupported':
      return s.error ?? 'This Mac cannot run a sandbox computer.';
    case 'absent':
      return 'Not set up. Commands run on this Mac, inside the folders you allow.';
    case 'installing': {
      const p = s.install;
      if (p?.step === 'download') {
        const pct =
          p.total !== undefined && p.total > 0
            ? ` ${Math.floor(((p.received ?? 0) / p.total) * 100)}%`
            : '';
        return `Downloading Linux…${pct}`;
      }
      if (p?.step === 'verify') return 'Checking the download…';
      if (p?.step === 'unpack') return 'Unpacking…';
      if (p?.step === 'prepare') return 'Preparing its disk…';
      if (p?.step === 'first-start') return 'Starting it for the first time…';
      if (p?.step === 'tools') return 'Installing its tools (first start, a few minutes)…';
      return 'Setting up…';
    }
    case 'stopped':
      return s.enabled
        ? 'Asleep. It wakes when the model runs a command.'
        : 'Off. Commands run on this Mac, inside the folders you allow.';
    case 'starting':
      return 'Starting…';
    case 'running':
      return `Running${s.sizes !== undefined ? ` · ${GiB(s.sizes.memoryMiB)}` : ''}${
        s.usedMiB !== undefined ? ` (${GiB(s.usedMiB)} in use)` : ''
      }`;
    case 'stopping':
      return 'Going to sleep…';
    case 'error':
      return s.error ?? 'Something went wrong.';
  }
}

export function createVmRuntime(opts: VmRuntimeOptions): VmRuntime {
  const log = opts.log ?? (() => undefined);
  const idleMs = opts.idleMs ?? IDLE_MS;
  let phase: VmPhase = readInstalled(opts.dir) === null ? 'absent' : 'stopped';
  let install: VmInstallProgress | undefined;
  let installAbort: AbortController | null = null;
  let error: string | undefined;
  let child: ChildProcess | null = null;
  let ip: string | null = null;
  /** The relay into the agent is open (the helper said so). */
  let relayOpen = false;
  const sockPath = agentSocketPath(opts.dir);
  let vmpid: number | null = null;
  let usedMiB: number | undefined;
  let shared: Record<string, string> = {};
  /** Folders commands asked for since it started (each allowed by allowRoot). */
  const asked = new Set<string>();
  /* Real paths: the guest matches a command's real cwd against these. */
  const real = realOr;
  const wanted = (): string[] => [...opts.shares(), ...asked].map(real);
  const base = (): string | undefined =>
    opts.sandboxBase === undefined ? undefined : real(opts.sandboxBase);
  let unguard: (() => void) | null = null;
  let starting: Promise<AgentAddress> | null = null;
  let calls = 0;
  let idle: ReturnType<typeof setTimeout> | null = null;
  let balloonTimer: ReturnType<typeof setTimeout> | null = null;
  let ballooned = false;
  let check: VmCheck | null = null;
  let waiters: Array<(e: { ip?: string; exited?: boolean }) => void> = [];

  const record = (): InstalledVm | null => readInstalled(opts.dir);

  function diskBytes(): number | undefined {
    try {
      // Blocks actually held: the disk is sparse.
      return statSync(path.join(opts.dir, 'disk.raw')).blocks * 512;
    } catch {
      return undefined;
    }
  }

  function status(): VmStatus {
    const rec = record();
    const base: Omit<VmStatus, 'line'> = {
      phase,
      enabled: rec !== null && rec.enabled !== false,
      ...(install !== undefined && phase === 'installing' ? { install } : {}),
      ...(rec !== null ? { image: rec.image, sizes: rec.sizes } : {}),
      ...(ip !== null && phase === 'running' ? { ip } : {}),
      ...(usedMiB !== undefined && phase === 'running' ? { usedMiB } : {}),
      ...(rec !== null ? { diskBytes: diskBytes() } : {}),
      ...(phase === 'running' ? { shared: Object.values(shared) } : {}),
      ...(error !== undefined ? { error } : {}),
    };
    return { ...base, line: lineFor(base) };
  }

  const changed = (): void => opts.onStatus(status());
  const setPhase = (p: VmPhase, err?: string): void => {
    phase = p;
    error = err;
    changed();
  };

  async function helperCheck(): Promise<VmCheck | null> {
    if (check !== null) return check;
    check = await new Promise<VmCheck | null>((resolve) => {
      let out = '';
      try {
        const c = spawn(opts.helper, ['check'], { stdio: ['ignore', 'pipe', 'ignore'] });
        c.stdout?.on('data', (d) => {
          out += String(d);
        });
        c.on('error', () => resolve(null));
        c.on('close', () => resolve(parseCheck(out)));
      } catch {
        resolve(null);
      }
    });
    return check;
  }

  async function setupInfo(): Promise<VmSetupInfo> {
    const host = hostFacts(opts.dir);
    const c = await helperCheck();
    const why =
      c === null
        ? 'The sandbox helper is missing from this build.'
        : !c.supported
          ? 'This Mac cannot run virtual machines.'
          : !c.entitled
            ? 'The sandbox helper is not signed to run virtual machines.'
            : undefined;
    return {
      supported: why === undefined,
      ...(why !== undefined ? { why } : {}),
      host,
      bounds: vmBounds(host),
      recommended: recommendedSizes(host),
      images: GUEST_IMAGES,
      dir: opts.dir,
    };
  }

  function address(): AgentAddress | null {
    const token = readToken(opts.dir);
    return relayOpen && token !== null ? { socket: sockPath, token } : null;
  }

  function onHelperExit(code: number | null): void {
    child = null;
    ip = null;
    relayOpen = false;
    ballooned = false;
    if (balloonTimer !== null) clearTimeout(balloonTimer);
    balloonTimer = null;
    vmpid = null;
    usedMiB = undefined;
    shared = {};
    asked.clear();
    unguard?.();
    unguard = null;
    for (const w of waiters) w({ exited: true });
    waiters = [];
    if (phase === 'installing') return;
    // Asked to stop, or shut down by itself: asleep. Anything else is a fault.
    const clean = code === 0 || phase === 'stopping';
    setPhase(
      clean ? 'stopped' : 'error',
      clean ? undefined : (error ?? `It stopped unexpectedly (${code}).`),
    );
  }

  function spawnHelper(rec: InstalledVm): void {
    shared = assignSlots({}, wanted(), base()).slots;
    const args = [
      'run',
      '--dir',
      opts.dir,
      '--memory',
      String(rec.sizes.memoryMiB),
      '--cpus',
      String(rec.sizes.cpus),
      '--rosetta',
      '--agent-socket',
      sockPath,
      ...Object.entries(shared).flatMap(([n, p]) => ['--share', `${n}=${p}`]),
    ];
    const c = spawn(opts.helper, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    child = c;
    c.stdin?.on('error', () => undefined);
    createInterface({ input: c.stdout as NodeJS.ReadableStream }).on('line', (line) => {
      const e = parseHelperEvent(line);
      if (e === null) return;
      if (e.event === 'ip') {
        ip = e.ip;
      } else if (e.event === 'agent-socket') {
        relayOpen = true;
        for (const w of waiters) w({ ip: e.path });
        waiters = [];
      } else if (e.event === 'vmpid') {
        vmpid = e.pid;
        unguard?.();
        unguard =
          opts.guard?.({
            pid: () => vmpid ?? undefined,
            cancel: () => void stop(),
          }) ?? null;
      } else if (e.event === 'state' && e.state === 'error') {
        error = e.message ?? 'It could not start.';
        log('vm helper error', { message: e.message });
      }
    });
    let err = '';
    c.stderr?.on('data', (d) => {
      err = (err + String(d)).slice(-2000);
    });
    c.on('error', (e) => {
      error = String(e);
    });
    c.on('exit', (code) => {
      if (code !== 0 && err !== '') log('vm helper stderr', { err });
      onHelperExit(code);
    });
  }

  const waitFor = (ms: number): Promise<{ ip?: string; exited?: boolean }> =>
    new Promise((resolve) => {
      if (relayOpen) {
        resolve({ ip: sockPath });
        return;
      }
      const t = setTimeout(() => resolve({}), ms);
      waiters.push((e) => {
        clearTimeout(t);
        resolve(e);
      });
    });

  async function waitAgent(addr: AgentAddress, ms: number): Promise<AgentStatus | null> {
    const until = Date.now() + ms;
    while (Date.now() < until && child !== null) {
      const st = await agentUp(addr, 1500);
      if (st !== null) return st;
      await new Promise((r) => setTimeout(r, 500));
    }
    return null;
  }

  async function mount(addr: AgentAddress): Promise<void> {
    const r = await agentRequest<MountsResult>(addr, 'mounts', { map: shared }, 20_000);
    if (!r.ok) log('vm mounts incomplete', { failed: r.failed, message: r.message });
  }

  /**
   * THE AGENT THIS APP SHIPS, in a VM set up by an older one. The agent is written
   * once, at setup; when the bundled copy's hash differs from the one the guest
   * reports, the guest gets this copy and restarts in place. An agent too old to
   * report a hash or take an update keeps running as it is.
   */
  async function currentAgent(
    addr: AgentAddress,
    st: AgentStatus | null,
  ): Promise<AgentStatus | null> {
    const source = opts.agentSource();
    if (source === '' || st === null) return st;
    const want = createHash('sha256').update(source, 'utf8').digest('hex');
    if (st.agent === want) return st;
    try {
      const r = await agentRequest<{ ok: boolean; message?: string }>(
        addr,
        'update',
        { source: Buffer.from(source, 'utf8').toString('base64') },
        10_000,
      );
      if (!r.ok) {
        log('vm agent update refused', { message: r.message });
        return st;
      }
    } catch (e) {
      log('vm agent update not taken', { error: String(e), had: st.agent ?? 'none' });
      return st;
    }
    const until = Date.now() + AGENT_UPDATE_WAIT_MS;
    while (Date.now() < until && child !== null) {
      await new Promise((r) => setTimeout(r, 400));
      const next = await agentUp(addr, 1500);
      if (next?.agent === want) {
        log('vm agent updated', { from: st.agent ?? 'none' });
        return next;
      }
    }
    log('vm agent did not come back updated');
    return st;
  }

  /** Boot and bring it to `running`; during a first start, wait out the setup. */
  async function boot(firstStart: boolean): Promise<AgentAddress> {
    const rec = record();
    if (rec === null) throw new Error('The sandbox computer is not set up.');
    if (child === null) spawnHelper(rec);
    const got = await waitFor(BOOT_WAIT_MS);
    if (got.ip === undefined) {
      await stop();
      throw new Error(error ?? 'It started but its agent could not be reached.');
    }
    const addr = address();
    if (addr === null) throw new Error('Its token is missing; set it up again.');
    let st = await waitAgent(addr, BOOT_WAIT_MS);
    if (st === null) {
      await stop();
      throw new Error('It started but its agent never answered.');
    }
    if (rec.setUp !== true) {
      if (firstStart) {
        install = { step: 'tools' };
        changed();
      }
      const until = Date.now() + SETUP_WAIT_MS;
      while (!/done|error|disabled|degraded/.test(st?.cloudInit ?? '') && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2000));
        st = (await agentUp(addr, 3000)) ?? st;
      }
      writeInstalled(opts.dir, { ...(record() ?? rec), setUp: true });
      if (!/done/.test(st?.cloudInit ?? '')) {
        log('vm first-start setup did not finish cleanly', { cloudInit: st?.cloudInit });
      }
    }
    st = await currentAgent(addr, st);
    await mount(addr);
    if (st?.memTotalMiB !== undefined && st.memAvailableMiB !== undefined) {
      usedMiB = st.memTotalMiB - st.memAvailableMiB;
    }
    return addr;
  }

  /**
   * Folders wanted that no slot holds yet: each to a free slot (its own device,
   * so nothing in use is touched), then mounted. A folder that finds no free slot
   * is logged; the command runs without it.
   */
  async function refreshShares(): Promise<readonly string[]> {
    if (child === null || phase !== 'running') return [];
    const r = assignSlots(shared, wanted(), base());
    if (r.unplaced.length > 0) log('vm: no free share slot', { folders: r.unplaced });
    if (r.added.length === 0) return r.unplaced;
    shared = r.slots;
    for (const [tag, path] of r.added) {
      child.stdin?.write(`${JSON.stringify({ op: 'share', tag, path })}\n`);
    }
    await new Promise((res) => setTimeout(res, 200));
    const addr = address();
    if (addr !== null)
      await mount(addr).catch((e) => log('vm remount failed', { error: String(e) }));
    changed();
    return r.unplaced;
  }

  /** Take a command's folders: the ones allowed and not yet shared. */
  function ask(roots: readonly string[]): boolean {
    let added = false;
    for (const r of roots) {
      const clean = r.length > 1 ? r.replace(/\/+$/, '') : r;
      if (!clean.startsWith('/') || asked.has(clean) || !opts.allowRoot(clean)) continue;
      asked.add(clean);
      added = true;
    }
    return added;
  }

  async function ensure(roots: readonly string[] = []): Promise<AgentAddress> {
    const added = ask(roots);
    const addr = address();
    if (phase === 'running' && addr !== null) {
      if (!added) return addr;
      const unplaced = await refreshShares();
      /* Every slot held and this the only command: start afresh, when the slots
         are given out again from what is wanted now (a few seconds). With other
         commands running it carries on without the folder, and the guest says so. */
      if (unplaced.length === 0 || calls > 1) return address() ?? addr;
      log('vm: slots full, restarting to share', { folders: unplaced });
      const keep = [...asked];
      await stop();
      for (const k of keep) asked.add(k);
    }
    if (phase === 'installing') throw new Error('The sandbox computer is still being set up.');
    if (record() === null) throw new Error('The sandbox computer is not set up.');
    if (starting !== null) return starting;
    starting = (async () => {
      setPhase('starting');
      try {
        const a = await boot(false);
        setPhase('running');
        shrinkSoon();
        return a;
      } catch (e) {
        setPhase('error', e instanceof Error ? e.message : String(e));
        throw e;
      } finally {
        starting = null;
      }
    })();
    return starting;
  }

  async function stop(): Promise<void> {
    const c = child;
    if (c === null) return;
    if (phase !== 'installing') setPhase('stopping');
    c.stdin?.write('{"op":"stop"}\n');
    await new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        c.stdin?.write('{"op":"kill"}\n');
        setTimeout(() => {
          if (child === c) c.kill('SIGKILL');
          resolve();
        }, 3000);
      }, 25_000);
      c.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }

  /** Shrink the guest once it has been quiet a while (see BALLOON_IDLE_MS). */
  function shrinkSoon(): void {
    if (balloonTimer !== null) clearTimeout(balloonTimer);
    balloonTimer = null;
    if (calls > 0 || child === null) return;
    balloonTimer = setTimeout(() => {
      balloonTimer = null;
      void (async () => {
        const size = record()?.sizes.memoryMiB ?? 0;
        const addr = address();
        if (calls !== 0 || child === null || phase !== 'running' || addr === null) return;
        // Ask first (it never wakes the guest: this runs only while it is up).
        const st = await agentUp(addr, 3000);
        const used =
          st?.memTotalMiB !== undefined && st.memAvailableMiB !== undefined
            ? st.memTotalMiB - st.memAvailableMiB
            : undefined;
        const target = balloonTarget(size, used);
        if (target === null || calls !== 0 || child === null || phase !== 'running') return;
        child.stdin?.write(`${JSON.stringify({ op: 'memory', mib: target })}\n`);
        ballooned = true;
      })();
    }, BALLOON_IDLE_MS);
  }

  /** All of its memory back, before a command runs. */
  function growNow(): void {
    if (balloonTimer !== null) clearTimeout(balloonTimer);
    balloonTimer = null;
    if (!ballooned || child === null) return;
    const size = record()?.sizes.memoryMiB;
    if (size !== undefined) child.stdin?.write(`${JSON.stringify({ op: 'memory', mib: size })}\n`);
    ballooned = false;
  }

  function armIdle(): void {
    if (idle !== null) clearTimeout(idle);
    idle = null;
    if (calls > 0 || child === null) return;
    idle = setTimeout(() => {
      idle = null;
      if (calls === 0 && phase === 'running') {
        log('vm idle: going to sleep');
        void stop();
      }
    }, idleMs);
  }

  async function installFlow(imageId: string, sizes: VmSizes): Promise<void> {
    const image = guestImage(imageId);
    if (image === undefined) throw new Error('No such system.');
    const fitted = fitSizes(sizes, hostFacts(opts.dir));
    installAbort = new AbortController();
    install = { step: 'download' };
    setPhase('installing');
    await installGuest(
      {
        dir: opts.dir,
        image,
        sizes: fitted,
        agentSource: opts.agentSource(),
        ...(opts.timezone !== undefined ? { timezone: opts.timezone } : {}),
      },
      (p) => {
        install = p;
        changed();
      },
      installAbort.signal,
    );
    installAbort = null;
    install = { step: 'first-start' };
    changed();
    await boot(true);
    install = undefined;
    setPhase('running');
    armIdle();
    shrinkSoon();
  }

  return {
    status,
    setupInfo,
    async install(imageId, sizes) {
      if (phase === 'installing') return { ok: false, message: 'Already setting up.' };
      const info = await setupInfo();
      if (!info.supported) return { ok: false, message: info.why ?? 'Not supported here.' };
      void installFlow(imageId, sizes).catch((e) => {
        installAbort = null;
        install = undefined;
        const aborted = e instanceof Error && e.name === 'AbortError';
        const rec = record();
        setPhase(
          aborted ? (rec === null ? 'absent' : 'stopped') : 'error',
          aborted ? undefined : e instanceof Error ? e.message : String(e),
        );
        log('vm install failed', { error: String(e) });
      });
      return { ok: true };
    },
    cancelInstall() {
      installAbort?.abort();
    },
    ensure,
    stop,
    setEnabled(enabled) {
      const rec = record();
      if (rec !== null) writeInstalled(opts.dir, { ...rec, enabled });
      changed();
      return status();
    },
    setSizes(s) {
      const rec = record();
      if (rec !== null) {
        const sizes = fitSizes(
          { ...rec.sizes, ...s, diskGiB: rec.sizes.diskGiB },
          hostFacts(opts.dir),
        );
        writeInstalled(opts.dir, { ...rec, sizes: { ...sizes, diskGiB: rec.sizes.diskGiB } });
      }
      changed();
      return status();
    },
    async remove() {
      if (phase === 'installing') installAbort?.abort();
      await stop();
      try {
        uninstallGuest(opts.dir);
      } catch (e) {
        return { ok: false, message: String(e) };
      }
      setPhase('absent');
      return { ok: true };
    },
    refreshShares,
    beginCall() {
      calls += 1;
      if (idle !== null) clearTimeout(idle);
      idle = null;
      growNow();
    },
    endCall() {
      calls = Math.max(0, calls - 1);
      armIdle();
      shrinkSoon();
    },
    async agentOp<T>(op: string, extra: Record<string, unknown> = {}, timeoutMs = 10_000) {
      const addr = address();
      if (phase !== 'running' || addr === null) return null;
      try {
        return await agentRequest<T>(addr, op, extra, timeoutMs);
      } catch (e) {
        log('vm agent request failed', { op, error: String(e) });
        return null;
      }
    },
    inUse() {
      const rec = record();
      return rec !== null && rec.setUp === true && rec.enabled !== false;
    },
    async dispose() {
      if (idle !== null) clearTimeout(idle);
      installAbort?.abort();
      await stop();
    },
  };
}

/** Read the agent source once per install. */
export function readAgentSource(file: string): string {
  return readFileSync(file, 'utf8');
}
