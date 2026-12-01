/**
 * WHICH OF THE MAC'S FOLDERS THE SANDBOX COMPUTER SEES — and at what path.
 *
 * Only the folders the model may work in are shared: the chats' sandbox folder,
 * the working folder, the folders added beside it (the user, 2026-11-29: "add a
 * single or few folders that by default are the only placed the model can
 * access"). Each appears in the guest at the SAME path it has on the Mac, so a
 * path the model reads with a file tool is the path its commands use, and the
 * rest of the Mac is simply not there.
 *
 * Each folder rides in a slot (a virtio-fs device, tag bobble0…); the agent mounts
 * the slots under /mnt/bobble and binds a command's folders at their own paths.
 */

/** How many folders a running VM can be given (the helper's SHARE_SLOTS). */
export const SHARE_SLOTS = 12;
export const slotTag = (i: number): string => `bobble${i}`;

export interface SlotAssignment {
  /** Every slot in use: tag → the folder's path on the Mac. */
  readonly slots: Record<string, string>;
  /** The slots this call gave out, to send to the helper and mount. */
  readonly added: ReadonlyArray<readonly [string, string]>;
  /** Folders that did not fit (every slot is in use). */
  readonly unplaced: readonly string[];
}

/**
 * GIVE FOLDERS SLOTS. Each slot is a virtio-fs device of its own and keeps its
 * folder for as long as the VM runs: giving a folder to a free slot touches
 * nothing in use (MEASURED 2026-11-30: replacing one shared device's contents
 * left a running command's open files stale — "virtio-fs: response too short").
 * Slot 0 holds `base`, the chats' own sandbox folder, whose subfolders cover
 * every sandboxed chat. A folder inside one already held needs no slot of its own.
 */
export function assignSlots(
  current: Readonly<Record<string, string>>,
  wanted: readonly string[],
  base?: string,
): SlotAssignment {
  const slots: Record<string, string> = { ...current };
  const added: Array<readonly [string, string]> = [];
  const unplaced: string[] = [];
  const held = (p: string) =>
    Object.values(slots).some((root) => p === root || p.startsWith(`${root}/`));
  if (base !== undefined && slots[slotTag(0)] === undefined) {
    const b = stripSlash(base);
    slots[slotTag(0)] = b;
    added.push([slotTag(0), b]);
  }
  const clean = [...new Set(wanted.filter((p) => p.startsWith('/')).map(stripSlash))].sort(
    (a, b) => a.length - b.length,
  );
  for (const p of clean) {
    if (held(p)) continue;
    let free = -1;
    for (let i = 1; i < SHARE_SLOTS; i++) {
      if (slots[slotTag(i)] === undefined) {
        free = i;
        break;
      }
    }
    if (free === -1) {
      unplaced.push(p);
      continue;
    }
    slots[slotTag(free)] = p;
    added.push([slotTag(free), p]);
  }
  return { slots, added, unplaced };
}

/** True when `p` is one of the shared folders or inside one. */
export function isShared(p: string, map: Readonly<Record<string, string>>): boolean {
  const q = stripSlash(p);
  return Object.values(map).some((root) => q === root || q.startsWith(`${root}/`));
}

function stripSlash(p: string): string {
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
}

/**
 * Where the helper opens the agent's relay socket: inside the VM's folder when the
 * path fits a unix socket (about 100 bytes), else a short one in /tmp named for
 * the folder.
 */
export function agentSocketPath(dir: string): string {
  const inside = `${dir.replace(/\/+$/, '')}/agent.sock`;
  if (Buffer.byteLength(inside) <= 100) return inside;
  let h = 0;
  for (const c of dir) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return `/tmp/bobble-vm-${h.toString(16)}.sock`;
}
