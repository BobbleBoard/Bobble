import { formatBytes } from './attachment-view';

/**
 * Build the message body pi actually receives from the typed text + attached
 * text files. The send path is otherwise images-only, so text-file contents are
 * folded in as fenced blocks; the visible bubble echoes only the typed text.
 *
 * Shared by the composer's `submit()` and predictive prefill so the prefilled
 * draft is BYTE-IDENTICAL to the sent message — that exact match is what lets the
 * real turn reuse the prefill's KV instead of re-prefilling.
 *
 * EVERYTHING WITH A FILE BEHIND IT IS NAMED BY ITS PATH (2026-09-24). The user: "why
 * not handle this natively so that any image(s)/files/folders... can be pasted
 * into the input box". A PDF, a zip or a folder cannot be folded into a prompt,
 * but the model has tools that can open them — all it lacked was where they are.
 * So each gets one line at the START of the message, ahead of the folds:
 *
 *   Attached image: attachments/fox.png (PNG, 1.2 MB)       also sent as pixels
 *   Attached file: attachments/Q3 report.pdf (PDF, 2.3 MB)
 *   Attached folder: attachments/garden-project
 *
 * and a text file's fold names its path where its bare name used to be
 * (`Attached file \`attachments/notes.md\`:`), so the model can edit the file it
 * was shown. The path is the one inside the model's workspace (2026-11-29, see
 * {@link modelPaths}); until then it was the file's own absolute path. A picture gets its line too, so "make it warmer" can reach
 * `edit_image` with a path. Every one of these is fixed the moment the thing is
 * attached, which is what keeps them inside the prefix predictive prefill primes
 * — nothing here may depend on what is typed after (attachment-prefill.ts).
 */
/** `quote`: a passage of the thread the person is referring to (D21, Reference). */
export type AttachmentKind = 'image' | 'text' | 'file' | 'folder' | 'quote';

export interface TextFileAttachment {
  /** `text` when absent — the only kind there was before paths. */
  readonly kind?: AttachmentKind;
  readonly name: string;
  readonly text?: string;
  /** Where it is on disk — absent for a paste, which never was a file. */
  readonly path?: string;
  /** A file's size, for its line. */
  readonly bytes?: number;
  /**
   * What its line says it is, verbatim — a message being edited keeps the
   * words it was sent with (`PDF, 2.3 MB`) rather than recomputing them.
   */
  readonly detail?: string;
}

/** An installed connector, as the composer knows it. */
export interface ActivatableConnector {
  /** What `/` inserts: the slug the user typed, without the slash. */
  readonly slug: string;
  /** The human name, for the sentence the model reads. */
  readonly name: string;
}

/**
 * Which connectors this draft turns on, in the order they appear.
 *
 * A `/gmail` in the text is a request, not a decoration: the user asked for the
 * pill to also "add this cli tool to the set if not already there". Reading it
 * back out of the text — rather than tracking it in state beside the text — is
 * what makes deleting the pill undo the activation, with no second thing to keep
 * in sync.
 *
 * `(?![\w-])` rather than a word boundary so `/gmail-drafts` does not match
 * `/gmail`, and a leading boundary so a path like `src/gmail` never does.
 */
export function activatedConnectors(
  raw: string,
  connectors: readonly ActivatableConnector[],
): ActivatableConnector[] {
  const seen = new Set<string>();
  const found: { at: number; connector: ActivatableConnector }[] = [];
  for (const c of connectors) {
    if (seen.has(c.slug)) continue;
    const at = new RegExp(`(?:^|[^\\w/-])/${escapeRegExp(c.slug)}(?![\\w-])`).exec(raw)?.index;
    if (at === undefined) continue;
    seen.add(c.slug);
    found.push({ at, connector: c });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.connector);
}

function escapeRegExp(v: string): string {
  return v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The one line that tells the model a connector is live — appended to THIS
 * message, deliberately, and never added to the system prompt.
 *
 * The user: "not in the system prompt redoing prefill just right here append to the
 * message new cli tool activated by the user 'gmail', <others> this/these
 * tool(s) is/are now ready for use." The system prompt is the cached prefix; a
 * word added to it re-prefills the entire conversation, which is the exact cost
 * this app spends its effort avoiding. A line at the end of the user's own
 * message costs the tokens of the line.
 */
export function connectorActivationLine(connectors: readonly ActivatableConnector[]): string {
  if (connectors.length === 0) return '';
  const names = connectors.map((c) => `\`${c.slug}\` (${c.name})`).join(', ');
  const plural = connectors.length > 1;
  return (
    `[New CLI ${plural ? 'tools' : 'tool'} activated by the user: ${names}. ` +
    `${plural ? 'These tools are' : 'This tool is'} ready for use now — run ` +
    `${connectors.map((c) => `\`${c.slug} --help\``).join(' / ')} to see what ` +
    `${plural ? 'they' : 'it'} can do.]`
  );
}

/** A path that can stand on a line of its own (or in the fold's backticks). */
function lineSafe(p: string | undefined): p is string {
  return p !== undefined && p !== '' && !/[\r\n`]/.test(p);
}

/**
 * THE MODEL'S WORLD IS ITS WORKSPACE. The user (2026-11-29), on a picture question
 * whose answer ended "coordinate present /var/folders/4h/…/T/pd-home-…/Bobble/
 * attachments/image-f48718a910ef.png": "as far as it's concerned its workspace is a
 * folder it's in, that's its top level … an attachments folder can exist in it that
 * contains all attachments so it can re access any of them, but to access that it's
 * just cd attachments".
 *
 * So the message names each attached thing as `attachments/<name>`, and the send
 * puts it there in the chat's workspace (pi-connect placeAttachments → main
 * attachments:place). Something already inside the workspace keeps its own place,
 * said relative (`src/app.ts`, `./notes.md`). The name is decided here, from the
 * attachments alone, so the primed draft and the sent message stay the same bytes.
 */
export const ATTACHMENTS_FOLDER = 'attachments';

/** Where each `attachments/<name>` the model was told about comes from, for the send to place. */
const placeSources = new Map<string, string>();

/** The file or folder an `attachments/<name>` stands for, when this window named it. */
export function attachmentSource(modelPath: string): string | undefined {
  return placeSources.get(modelPath);
}

/** `/private/var/x` and `/var/x` are one place on macOS. */
function samePlace(p: string): string {
  return p.replace(/^\/private(?=\/(?:var|tmp|etc)\/)/, '').replace(/\/+$/, '');
}

/** `p` relative to `workspace` when it is inside it (`./name` at the top), else null. */
function insideWorkspace(p: string, workspace: string): string | null {
  const w = samePlace(workspace);
  const a = samePlace(p);
  if (w === '' || !a.startsWith(`${w}/`)) return null;
  const rel = a.slice(w.length + 1);
  return rel.includes('/') ? rel : `./${rel}`;
}

/**
 * The path the model is given for each attachment, aligned with `attachments`
 * (null for a paste or a quote, which never was a file).
 */
export function modelPaths(
  attachments: readonly TextFileAttachment[],
  workspace: string | null = null,
): (string | null)[] {
  const said = attachments.map((a): string | null => {
    const kind = a.kind ?? 'text';
    if (kind === 'quote' || !lineSafe(a.path)) return null;
    return workspace !== null && workspace !== '' ? insideWorkspace(a.path, workspace) : null;
  });
  // A name already in the workspace's attachments folder is taken.
  const prefix = `${ATTACHMENTS_FOLDER}/`;
  const taken = new Set(
    said
      .filter((s): s is string => s?.startsWith(prefix) === true)
      .map((s) => s.slice(prefix.length)),
  );
  const bySource = new Map<string, string>();
  return attachments.map((a, i) => {
    const kind = a.kind ?? 'text';
    if (kind === 'quote' || !lineSafe(a.path)) return null;
    const inside = said[i];
    if (inside !== null && inside !== undefined) return inside;
    const again = bySource.get(a.path);
    if (again !== undefined) return again;
    const base =
      a.path
        .replace(/[\\/]+$/, '')
        .split(/[\\/]/)
        .pop() || 'attachment';
    const dot = kind === 'folder' ? -1 : base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = dot > 0 ? base.slice(dot) : '';
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${stem}-${n}${ext}`;
    taken.add(name);
    const out = `${prefix}${name}`;
    bySource.set(a.path, out);
    placeSources.set(out, a.path);
    return out;
  });
}

/** `PDF`, `JPEG` — the extension as a person says it; '' for none. */
function extensionLabel(p: string): string {
  const base = p.split(/[\\/]/).pop() ?? p;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toUpperCase() : '';
}

/**
 * The line that names an image, a file or a folder to the model — or null for
 * a text attachment (its fold is its line) and for anything without a path.
 *
 * A file's line always ends in `(what it is[, size])`, a folder's never does:
 * that is what lets attached-files.ts read the path back exactly, spaces and
 * brackets in folder names included.
 */
export function attachmentLine(
  a: TextFileAttachment,
  /** What the line calls it — the model's path (see {@link modelPaths}); the file's own by default. */
  said: string | null | undefined = a.path,
): string | null {
  const kind = a.kind ?? 'text';
  if (kind === 'text' || kind === 'quote' || !lineSafe(a.path) || !lineSafe(said ?? undefined)) {
    return null;
  }
  const at = said as string;
  if (kind === 'folder') return `Attached folder: ${at}`;
  if (a.detail !== undefined && a.detail !== '' && !/[()\r\n]/.test(a.detail)) {
    return `Attached ${kind}: ${at} (${a.detail})`;
  }
  const what = extensionLabel(a.path) || (kind === 'image' ? 'image' : 'file');
  const size = a.bytes !== undefined ? formatBytes(a.bytes) : '';
  return `Attached ${kind}: ${at} (${size === '' ? what : `${what}, ${size}`})`;
}

/**
 * A PASSAGE THE PERSON IS REFERRING TO (D21, the user 2026-11-26: highlight text in a
 * message, Reference, and it rides in the next message). Said to the model as a
 * quote under a line that says what it is; attached-files.ts reads it back out into
 * the sent message's quote card. Empty lines inside the passage stay quoted (`>`).
 */
export const QUOTE_HEAD = 'Referring to this passage:';
export function quoteBlock(text: string): string {
  const lines = text.split('\n').map((l) => (l.trim() === '' ? '>' : `> ${l}`));
  return `${QUOTE_HEAD}\n${lines.join('\n')}`;
}

export function buildAgentMessage(
  raw: string,
  attachments: readonly TextFileAttachment[],
  connectors: readonly ActivatableConnector[] = [],
  /** The chat's workspace, when it has one: a file already in it keeps its own place. */
  workspace: string | null = null,
): string {
  const said = modelPaths(attachments, workspace);
  const lines = attachments
    .map((a, i) => attachmentLine(a, said[i]))
    .filter((l): l is string => l !== null)
    .join('\n');
  const fileBlocks = attachments
    .map((a, i) => ({ a, at: said[i] }))
    .filter(({ a }) => (a.kind ?? 'text') === 'text')
    .map(
      ({ a, at }) =>
        `Attached file \`${at !== null && at !== undefined ? at : a.name}\`:\n\`\`\`\n${a.text ?? ''}\n\`\`\``,
    )
    .join('\n\n');
  const quotes = attachments
    .filter((a) => a.kind === 'quote' && (a.text ?? '').trim() !== '')
    .map((a) => quoteBlock((a.text ?? '').trim()))
    .join('\n\n');
  const head = [lines, fileBlocks, quotes].filter((part) => part.length > 0).join('\n\n');
  const activation = connectorActivationLine(activatedConnectors(raw, connectors));
  const body = head.length === 0 ? raw : raw.length > 0 ? `${head}\n\n${raw}` : head;
  return activation === '' ? body : body.length > 0 ? `${body}\n\n${activation}` : activation;
}
