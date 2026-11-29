/**
 * NO TOOL HANDS THE MODEL ITS WORKSPACE'S ABSOLUTE PATH.
 *
 * The user (2026-11-22): "these paths should never be this convoluted … it should
 * all be totally clean, 100% of the time". write, edit and read already answer in
 * workspace-relative paths (sandbox-fs.ts), but every other tool printed whatever it
 * printed. MEASURED the same day, the motion teach run: `motion new` said "Write its
 * page: /private/var/folders/4h/…/make-a-15-second-motion-graphic-presenting/
 * workspace/motion/survey-findings/index.html"; Spark copied that path, mistyped it
 * twice (a space before `workspace`, then a wrong folder name), and got there only
 * when it used `motion/survey-findings/…`, which it could have from the start.
 *
 * So the workspace's own path, in either spelling (macOS's `/var` is `/private/var`),
 * becomes a relative one in a tool's output: `<root>/a/b` → `a/b`, `<root>` alone →
 * `.`. Every command already starts in the workspace, so the relative path works
 * wherever the absolute one did. A path that merely contains the root as text inside
 * another path is left alone (the boundary check), and paths outside the workspace
 * stay as they are.
 */

const PATH_CHAR = String.raw`[\w./~-]`;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The root alone on a line: what `pwd` prints. A bare "." there read as broken.
 * MEASURED 2026-11-29 (Inkling's 3D run): `pwd` answered "." and the model called it
 * "bizarre" and spent its next calls checking where it was. Still no absolute path.
 */
export const ROOT_LINE = '. (the workspace: every command starts here)';

/** The text with each root (longest first) written relative to it. */
export function relativizeRoots(text: string, roots: readonly string[]): string {
  const unique = [...new Set(roots.map((r) => r.replace(/\/+$/, '')).filter((r) => r.length > 1))];
  unique.sort((a, b) => b.length - a.length);
  let out = text;
  for (const root of unique) {
    if (!out.includes(root)) continue;
    out = out.replace(new RegExp(`^${escapeRe(root)}/?$`, 'gm'), ROOT_LINE);
    const re = new RegExp(`(?<!${PATH_CHAR})${escapeRe(root)}(/|(?!${PATH_CHAR}))`, 'g');
    out = out.replace(re, (_m, slash: string) => (slash === '/' ? '' : '.'));
  }
  return out;
}

interface TextPart {
  readonly type?: unknown;
  readonly text?: unknown;
}

/**
 * A tool result's content with the roots made relative, or null when nothing
 * changed. A `read`'s file text is left as the file has it — what the model copies
 * into an edit's oldText must match the file byte for byte.
 */
export function cleanResultPaths(
  toolName: string,
  content: readonly unknown[],
  roots: readonly string[],
): unknown[] | null {
  if (toolName === 'read') return null;
  let changed = false;
  const next = content.map((part) => {
    const p = part as TextPart;
    if (p?.type !== 'text' || typeof p.text !== 'string') return part;
    const text = relativizeRoots(p.text, roots);
    if (text === p.text) return part;
    changed = true;
    return { ...(part as object), text };
  });
  return changed ? next : null;
}
