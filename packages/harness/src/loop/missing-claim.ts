/**
 * A REPLY THAT HANDS OVER A FILE THAT IS NOT THERE.
 *
 * MEASURED 2026-11-25 (Flash-Next, the fight-game sheet made generic): its compositing
 * script failed at the first `magick` (an operator IM7 does not have), `set -e` stopped
 * it, and every file after it was never made. Twelve calls later it ended: "Done …
 * Final image: `fightgame_generic.png`", with a table of the changes — and the `cp` that
 * would have made that file had answered "No such file or directory". The same
 * afternoon, in the person's maths chat, it wrote "Rendering looks good" about pictures
 * whose render had failed. The person read the chat as lying about the files; the chat
 * was right and the reply was not.
 *
 * So at the end of a turn: every file the final reply names (in backticks, or a bare
 * name with an extension) that is not on disk, relative to the workspace, sends the turn
 * back once — with the failure that would have made it, when one of the turn's results
 * mentions it.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

interface MessageLike {
  readonly role?: unknown;
  readonly content?: unknown;
  readonly isError?: unknown;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((c) => {
      const b = c as { type?: unknown; text?: unknown };
      return b?.type === 'text' && typeof b.text === 'string' ? b.text : '';
    })
    .join('');
}

/** Extensions a person would expect to open. */
const FILE =
  /\.(png|jpe?g|webp|gif|svg|pdf|mp4|webm|mov|gif|html?|pptx|docx|xlsx|csv|json|md|txt|py|js|ts|glb|gltf|obj|stl|wav|mp3|zip)$/i;

/** The files a reply names: `code spans` first, then bare names with an extension. */
export function namedFiles(reply: string): string[] {
  const out = new Set<string>();
  for (const m of reply.matchAll(/`([^`\n]{1,200})`/g)) {
    const t = (m[1] ?? '').trim();
    if (FILE.test(t) && !/\s/.test(t) && !/^https?:/.test(t)) out.add(t);
  }
  for (const m of reply.matchAll(
    /(?:^|[\s(])((?:~\/|\.{0,2}\/)?[\w.\-/]+\.[A-Za-z0-9]{2,5})(?=[\s),.;:]|$)/gm,
  )) {
    const t = m[1] ?? '';
    if (FILE.test(t) && !/^https?:/.test(t) && !/^\d+\.\d+/.test(t)) out.add(t);
  }
  return [...out];
}

/** The first file the final reply names that is not there, with the failure behind it. */
export function missingClaim(
  messages: readonly unknown[],
  root: string,
  exists: (abs: string) => boolean = existsSync,
): { file: string; failure: string | null } | null {
  const msgs = messages as MessageLike[];
  const last = [...msgs].reverse().find((m) => m?.role === 'assistant');
  if (last === undefined) return null;
  const reply = textOf(last.content);
  if (reply.trim() === '') return null;
  for (const file of namedFiles(reply)) {
    const abs = file.startsWith('~/')
      ? path.join(homedir(), file.slice(2))
      : path.isAbsolute(file)
        ? file
        : path.join(root, file);
    if (exists(abs)) continue;
    // A path given from inside the folder the turn worked in: `renders/x.mp4` for
    // `motion/x/renders/x.mp4`.
    if (!path.isAbsolute(file) && !file.startsWith('~/') && namedByItsTail(msgs, file, root, exists))
      continue;
    // A bare name may live in a subfolder the reply did not spell out: only flag it
    // when the turn's own results say it was not made.
    const base = path.basename(file);
    const failure = [...msgs]
      .reverse()
      .filter((m) => m?.role === 'toolResult')
      .map((m) => textOf(m.content))
      .find(
        (t) =>
          t.includes(base) &&
          /no such file|not found|does not exist|unable to open|ENOENT/i.test(t),
      );
    if (failure === undefined && !file.includes('/')) continue;
    const line =
      failure === undefined
        ? null
        : (
            failure.split('\n').find((l) => l.includes(base) || /error|no such|unable/i.test(l)) ??
            ''
          )
            .trim()
            .slice(0, 240);
    return { file, failure: line === '' ? null : line };
  }
  return null;
}

export function missingClaimNudge(m: { file: string; failure: string | null }): string {
  const why = m.failure === null ? '' : ` The command that should have made it said: ${m.failure}.`;
  return (
    `Your reply hands over \`${m.file}\`, but there is no such file in the workspace.${why} ` +
    'Find the step that failed, make the file, look at it, and only then say it is done.'
  );
}

/**
 * Whether the turn made or used a file whose path ENDS with `file`, and it is there.
 * MEASURED 2026-11-25 (Inkling, a motion graphic): the reply said
 * `renders/openmind-launch.mp4`, short for `motion/openmind-launch/renders/…`, which the
 * render had just written. Checked only against the workspace, it was flagged as
 * missing, and the model copied a 4 MB render to a second place to satisfy the check.
 * Pure but for `exists`.
 */
export function namedByItsTail(
  messages: readonly unknown[],
  file: string,
  root: string,
  exists: (abs: string) => boolean,
): boolean {
  const tail = file.replace(/^\.\//, '');
  const esc = tail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`((?:~/|/)?[\\w.\\-/]*/)${esc}(?![\\w.\\-/])`, 'g');
  const seen = new Set<string>();
  for (const m of messages as { content?: unknown }[]) {
    const parts = Array.isArray(m?.content) ? (m.content as Record<string, unknown>[]) : [];
    const texts = [
      textOf(m?.content),
      ...parts.filter((b) => b?.type === 'toolCall').map((b) => JSON.stringify(b.arguments ?? {})),
    ];
    for (const t of texts) {
      for (const hit of t.matchAll(re)) {
        const prefix = hit[1] ?? '';
        if (seen.has(prefix)) continue;
        seen.add(prefix);
        const abs = prefix.startsWith('~/')
          ? path.join(homedir(), prefix.slice(2), tail)
          : path.isAbsolute(prefix)
            ? path.join(prefix, tail)
            : path.join(root, prefix, tail);
        if (exists(abs)) return true;
      }
    }
  }
  return false;
}
