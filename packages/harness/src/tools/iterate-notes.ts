/**
 * ITERATE ON THE FILE, NOT IN THE HEAD.
 *
 * The user (2026-11-22): "write a file initially with the draft and prefer edits
 * rather than rewriting a slightly different version each time, this encourages real
 * visual iteration … rather than deliberating and guessing over where coordinates of
 * the pelican's feet are over and over until it's sure it has it the first time …
 * we don't want one shots or expect them to be good, we want real iteration."
 *
 * MEASURED the same day over the weekend's headed runs (Spark 4B, Flash-Next,
 * Inkling, Qwen 27B): 17 of the 18 writes that replaced an existing file were 70–99%
 * the file it replaced, and the thinking before a write often ran 1.5–3.5× the size of
 * the file it then wrote (23K characters of it before a 7K SVG). Said where it happens
 * (memory `pi-desktop-moment-of-action`): a write that was mostly a copy says so with
 * the cheaper way, and the first drawing or page a chat writes says how to look at it.
 */
import path from 'node:path';

const MIN_LINES = 12;
const KEPT_SHARE = 0.7;

/** The note for a write that sent a whole file again to change a part of it, or null. */
export function rewriteNote(before: string | null, after: string): string | null {
  if (before === null) return null;
  const lines = (t: string) =>
    t
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
  const old = lines(before);
  if (old.length < MIN_LINES) return null;
  const pool = new Map<string, number>();
  for (const l of lines(after)) pool.set(l, (pool.get(l) ?? 0) + 1);
  let kept = 0;
  for (const l of old) {
    const n = pool.get(l) ?? 0;
    if (n > 0) {
      kept += 1;
      pool.set(l, n - 1);
    }
  }
  if (kept / old.length < KEPT_SHARE || kept === old.length) return null;
  const changed = old.length - kept;
  return (
    `(${kept} of these ${old.length} lines were already in the file: this sent all of it again to change ` +
    `${changed}. Change a file with \`edit\` — only the lines that change go out, and the rest stays exactly as it was.)`
  );
}

/** Drawings and pages: what a person looks at. */
const LOOKABLE = /\.(svg|html?)$/i;

/** The note for the first drawing or page a session writes: look at it now, and how. */
export function lookNote(said: string): string | null {
  if (!LOOKABLE.test(said)) return null;
  const how = /\.svg$/i.test(said)
    ? `\`qlmanage -t -s 1280 -o ${path.dirname(said) || '.'} ${said}\` makes \`${said}.png\`; \`read\` it`
    : `\`qlmanage -t -s 1280 -o ${path.dirname(said) || '.'} ${said}\` makes \`${said}.png\` (scripts do not run there: for that, \`browser navigate\` it and \`browser snapshot --screenshot\`); \`read\` it`;
  return `(Look at this first version now, before changing anything: ${how}. Then fix what you see with \`edit\`.)`;
}

/**
 * The files a bash line rewrites whole through a heredoc: `cat > f << EOF`,
 * `cat <<'EOF' > f`, `cat >f <<-EOF`. MEASURED 2026-11-22 (Inkling on maya, headed):
 * zero write or edit calls in 85; its 15 KB generator was rewritten whole through
 * `cat > make_svg.py << 'PYEOF'` again and again, where the write tool's note never
 * saw it. Appending (`>>`) is not a rewrite and is not listed.
 */
export function heredocTargets(command: string): string[] {
  const out: string[] = [];
  const forms = [
    /(?:^|[\n;&|]\s*)cat\s*>(?!>)\s*(['"]?)([^\s'"<>|;&]+)\1\s*<<-?\s*['"]?\w+['"]?/g,
    /(?:^|[\n;&|]\s*)cat\s*<<-?\s*['"]?\w+['"]?\s*>(?!>)\s*(['"]?)([^\s'"<>|;&]+)\1/g,
  ];
  for (const re of forms) {
    for (const m of command.matchAll(re)) {
      const target = m[2];
      if (target !== undefined && target !== '/dev/null' && !out.includes(target)) out.push(target);
    }
  }
  return out;
}
