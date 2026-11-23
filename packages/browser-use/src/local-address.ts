/**
 * A FILE IN THE WORKSPACE IS OPENED AS A FILE — NEVER SEARCHED FOR.
 *
 * MEASURED 2026-11-22 (Flash-Next, a reconstruction run): `browser navigate
 * test/preview.html?t=14.5` went to a web search, with the local path as the query —
 * the address bar's rule for words with no host. That sends something from this Mac
 * to a search engine, which nothing may do (the user: a person's work never leaves
 * the Mac). And `index.html` alone reads as a domain to that rule.
 *
 * So the model's address is looked at first, against its workspace: a file there
 * opens as `file://` (its ?query and #hash kept); an address that names a local file
 * that is not there is an error that says so; anything else goes on unchanged.
 */
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Extensions that mean a file on disk, not a web host's top-level domain. */
const FILE_EXT = /\.(?:html?|svg|png|jpe?g|gif|webp|pdf|json|txt|md|csv|mp4|webm|xml|css|js)$/i;

export type LocalAddress = { url: string } | { error: string };

export function localAddress(raw: string, root: string | undefined): LocalAddress {
  const value = raw.trim();
  // Anything with a scheme (https:, file:, data:, about:…) is already an address.
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value === '') return { url: value };
  const cut = value.search(/[?#]/);
  const pathPart = cut === -1 ? value : value.slice(0, cut);
  const suffix = cut === -1 ? '' : value.slice(cut);
  const expanded = pathPart.startsWith('~/') ? path.join(homedir(), pathPart.slice(2)) : pathPart;
  const base = root !== undefined && root !== '' ? root : process.cwd();
  const abs = path.isAbsolute(expanded) ? expanded : path.resolve(base, expanded);
  if (existsSync(abs)) {
    const file = statSync(abs).isDirectory() ? path.join(abs, 'index.html') : abs;
    if (existsSync(file)) return { url: `${pathToFileURL(file).href}${suffix}` };
  }
  const looksLocal =
    path.isAbsolute(expanded) ||
    pathPart.startsWith('./') ||
    pathPart.startsWith('../') ||
    FILE_EXT.test(pathPart);
  if (looksLocal) {
    return {
      error: `There is no ${pathPart} in your workspace, so there is nothing to open. Check the path with \`ls\`, then navigate to it again.`,
    };
  }
  return { url: value };
}
