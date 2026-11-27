/**
 * A CDN SCRIPT IS A LOCAL FILE. HyperFrames' blocks and its starter load their
 * libraries from jsDelivr — MEASURED across the v0.8.194 registry: gsap@3.14.2
 * in 567 files, three@0.147.0 in 24, gsap@3.15.0, d3@7 and topojson-client@3.1.0
 * in a handful. Sealed (seal.ts), that load fails and the animation never runs.
 * So every such URL is rewritten to the same file under the project's
 * `assets/vendor/`, copied from the copies the module keeps. A library the
 * module does not keep is left as it is and named, so the caller can say why it
 * will not load. Pure: what to copy is returned, not done.
 */

/** package@version as the URL has it → the folder under the module's node_modules. */
export const VENDORED: Readonly<Record<string, string>> = {
  'gsap@3.14.2': 'gsap',
  'gsap@3': 'gsap',
  'gsap@3.15.0': 'gsap315',
  'three@0.147.0': 'three',
  'd3@7': 'd3',
  'topojson-client@3.1.0': 'topojson-client',
  /* The Lottie player. The 45-second launch film (HyperFrames, 2026-11-27) plays the
     person's Robot.lottie through lottie-web from jsDelivr; sealed, it never loaded, and
     a reconstruction could only draw its own robot. */
  'lottie-web@5.12.2': 'lottie-web',
  'lottie-web@5': 'lottie-web',
};

const CDN_URL =
  /https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)@([a-z0-9.^~-]+)\/([^"'\s)<>]+)/gi;

export interface VendorCopy {
  /** The folder under the module's node_modules. */
  readonly pkgDir: string;
  /** The file inside it, as the URL names it (e.g. dist/gsap.min.js). */
  readonly file: string;
  /** Where it goes in the project, root-relative (assets/vendor/…). */
  readonly dest: string;
}

/** Rewrite every vendored CDN URL in `html`; name the ones that are not. */
export function rewriteCdn(html: string): {
  html: string;
  copies: VendorCopy[];
  unvendored: string[];
} {
  const copies = new Map<string, VendorCopy>();
  const unvendored = new Set<string>();
  const out = html.replace(CDN_URL, (url, pkg: string, version: string, file: string) => {
    const key = `${pkg}@${version}`;
    const pkgDir = VENDORED[key];
    if (pkgDir === undefined) {
      unvendored.add(key);
      return url;
    }
    const dest = `assets/vendor/${key}/${file}`;
    copies.set(dest, { pkgDir, file, dest });
    return dest;
  });
  return { html: out, copies: [...copies.values()], unvendored: [...unvendored] };
}
