/**
 * THE GUEST'S OPERATING SYSTEM — the one the sandbox downloads, and how it is checked.
 *
 * Debian's own arm64 cloud image: about 220 MB, a raw disk inside an xz tarball,
 * with cloud-init to set it up and the virtio drivers the Mac's virtualizer
 * speaks. It comes from Debian's servers with Debian's SHA-512 sums beside it;
 * the download is kept only if it matches.
 *
 * Windows is listed so the choice is visible, and marked unavailable: Apple's
 * Virtualization framework runs Linux and macOS guests only.
 */

export interface GuestImage {
  readonly id: string;
  /** What the setup sheet's OS menu says. */
  readonly label: string;
  /** Why it cannot be chosen, when it cannot. */
  readonly unavailable?: string;
  readonly base?: string;
  readonly file?: string;
  readonly sums?: string;
  /** The download's size, roughly, for the button before the size is known. */
  readonly approxMB?: number;
}

export const GUEST_IMAGES: readonly GuestImage[] = [
  {
    id: 'debian-13-arm64',
    label: 'Linux (Debian 13)',
    base: 'https://cloud.debian.org/images/cloud/trixie/latest/',
    file: 'debian-13-genericcloud-arm64.tar.xz',
    sums: 'SHA512SUMS',
    approxMB: 220,
  },
  {
    id: 'windows',
    label: 'Windows',
    unavailable: "Not on a Mac's own virtualizer, which runs Linux and macOS only.",
  },
];

export const DEFAULT_IMAGE = 'debian-13-arm64';

export function guestImage(id: string): GuestImage | undefined {
  return GUEST_IMAGES.find((i) => i.id === id);
}

/** The SHA-512 Debian lists for `file` in a SHA512SUMS text, or null. */
export function sha512For(sums: string, file: string): string | null {
  for (const line of sums.split('\n')) {
    const m = /^([0-9a-f]{128})\s+\*?(\S+)\s*$/.exec(line.trim());
    if (m !== null && m[2] === file) return m[1] ?? null;
  }
  return null;
}
