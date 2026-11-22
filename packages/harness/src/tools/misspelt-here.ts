/**
 * `cd` INTO THIS VERY FOLDER, MISTYPED.
 *
 * MEASURED 2026-11-22 (minimal-prompt trial, Spark-X2.6 4B, headed): building a
 * landing page, the model ran `cd /private/var/folders/…/6bw0000gn/…/make-a-landing-page
 * && …` three times. Its own working folder, copied from a `pwd` with one zero
 * dropped from a 40-character temp-folder name. Each try answered "No such file
 * or directory" and nothing said WHICH folder it had meant: the existing notes
 * list the parent, which did not exist either.
 *
 * A missing path that is the working folder (or a path inside it) give or take a
 * few typed characters is that folder: say so, and say the `cd` is not needed —
 * every command already starts there.
 */

/** Edit distance, capped: anything past `cap` is just "far". */
function distance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const v = Math.min(
        (prev[j] ?? 0) + 1,
        (cur[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length] ?? cap + 1;
}

const strip = (p: string): string => p.replace(/^\/private(?=\/)/, '').replace(/\/+$/, '');

/**
 * The note for a missing `path` that is `cwd` (or inside it) mistyped, or null.
 * `cwd` is the chat's working folder as the shell sees it.
 */
export function misspeltHereNote(path: string, cwd: string): string | null {
  const want = strip(cwd);
  const got = strip(path);
  if (got === want || want.length < 12) return null;
  // The missing path, cut to the working folder's depth: that part is the typo.
  const depth = want.split('/').length;
  const head = got.split('/').slice(0, depth).join('/');
  if (head === want) return null;
  if (distance(head, want, 3) > 3) return null;
  const rest = got.split('/').slice(depth).join('/');
  return (
    `[That path is this chat's own folder with a typo in it. Every command already starts in ` +
    `that folder: drop the \`cd\` and use relative paths${rest === '' ? '' : ` ("${rest}")`}.]`
  );
}
