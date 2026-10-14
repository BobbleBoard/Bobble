/**
 * The overview panel's facts, worked out from the chat itself — pure, so each
 * card's numbers are tested without a window.
 *
 * Every number here is derived from something the chat really did: a write or
 * edit call that came back without an error, a generate tool's own list of
 * files. Nothing is estimated; a fact that cannot be known is left out, and
 * the card leaves out its row.
 */
import type { ArtifactCandidate, ChatMsg } from '@pi-desktop/engine';
import type { FileFamily } from '@pi-desktop/ui';
import { fileExtensionOf, fileTypeOf } from '@pi-desktop/ui';
import type { PermissionMode } from '../../../electron/settings/settings-contract';
import { allFileWrites, basename, dirname, resolvePath } from '../canvas/file-writes';
import { editDiffLines } from '../edit-diff';
import { MEDIA_TOOLS, mediaFromToolResult } from '../thread-media';

/** The panel's fixed width. */
export const OVERVIEW_WIDTH = 296;

/**
 * The narrowest the chat column may get with the panel docked beside it —
 * about 55 characters of reply text, still a comfortable line.
 */
export const CHAT_MIN_WIDTH = 420;

/**
 * Dock the panel beside the chat, or float it over the right edge?
 *
 * The chat keeps priority: the panel docks only when the chat column would
 * still be {@link CHAT_MIN_WIDTH} wide with it there. `mainWidth` is the chat
 * column as it is now and `panelLayoutWidth` what the panel takes from the
 * row right now (0 while it floats) — so the question is the same whether the
 * panel is docked, floating or mid-slide, and the answer cannot flap.
 */
export function overviewPlacement(input: {
  mainWidth: number;
  panelLayoutWidth: number;
  width?: number;
  minChat?: number;
}): 'dock' | 'overlay' {
  const wouldBe = input.mainWidth + input.panelLayoutWidth - (input.width ?? OVERVIEW_WIDTH);
  return wouldBe >= (input.minChat ?? CHAT_MIN_WIDTH) ? 'dock' : 'overlay';
}

/** `/Users/<name>/x` → `~/x`. The renderer does not know HOME; a Mac's is always here. */
export function abbreviateHome(p: string): string {
  const home = /^\/(?:Users|home)\/(?!Shared(?:\/|$))[^/]+(?=\/|$)/.exec(p);
  return home === null ? p : `~${p.slice(home[0].length)}`;
}

export interface FolderView {
  /** What the row says: the project's name, or "No project". */
  readonly name: string;
  /** Where it is, muted beside the name — null when there is nothing to add. */
  readonly where: string | null;
}

/**
 * The folder row. A real folder reads as its name plus where it lives
 * (`report-notes  ~/Bobble`), so the name is not said twice; a chat with no
 * project of its own says so, in the composer chip's words.
 */
export function folderView(input: {
  folder: string | null;
  projectName?: string | null;
  sandbox: boolean;
}): FolderView | null {
  const folder = (input.folder ?? '').replace(/\/+$/, '');
  const named = input.projectName !== undefined && input.projectName !== null;
  if (input.sandbox)
    return { name: named ? (input.projectName as string) : 'No project', where: null };
  if (folder === '') return null;
  const base = basename(folder);
  if (named && input.projectName !== base) {
    return { name: input.projectName as string, where: abbreviateHome(folder) };
  }
  const parent = dirname(folder);
  return { name: base, where: parent === '' ? null : abbreviateHome(parent) };
}

/** The permission mode in plain words. */
export function permissionWords(mode: PermissionMode): string {
  if (mode === 'bypass') return 'Runs everything without asking';
  if (mode === 'review-all') return 'Asks before every action';
  return 'Asks before risky commands';
}

/** The Context bar's tone: amber above three quarters, red above nine tenths. */
export function contextTone(value: number): 'ok' | 'warn' | 'danger' {
  if (value > 0.9) return 'danger';
  if (value > 0.75) return 'warn';
  return 'ok';
}

/** `7618` → `7,618`. */
export function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

// ── Outputs ────────────────────────────────────────────────────────────────

export interface OutputRow {
  /** Absolute path — the row opens it. */
  readonly path: string;
  readonly name: string;
  readonly ext: string;
  readonly family: FileFamily;
  /** The muted word on the right: "Text", "Code", "Image", "Spreadsheet". */
  readonly label: string;
}

/**
 * The muted type word for a file. The glyph already prints the extension on
 * the page and the name carries it too, so the word says the KIND instead.
 */
export function outputTypeLabel(path: string): string {
  if (fileExtensionOf(path) === '') return 'File';
  return fileTypeOf(path).label;
}

/** Tool-call ids in transcript order, and which of them came back with an error. */
function callIndex(messages: readonly ChatMsg[]): {
  order: Map<string, number>;
  done: Set<string>;
  errored: Set<string>;
} {
  const order = new Map<string, number>();
  const done = new Set<string>();
  const errored = new Set<string>();
  for (const m of messages) {
    if (m.kind === 'assistant') {
      for (const b of m.blocks) if (b.type === 'toolCall') order.set(b.id, order.size);
    } else if (m.kind === 'toolResult') {
      done.add(m.toolCallId);
      if (m.isError) errored.add(m.toolCallId);
    }
  }
  return { order, done, errored };
}

/**
 * Files this chat wrote or edited, and media it generated — newest first, one
 * row per file.
 *
 * From the TRANSCRIPT, not only the store's artifact list: that list is never
 * cleared on a chat switch and is empty for a chat reopened from disk, so on
 * its own it would show another chat's files and none of this one's. Artifact
 * entries are still merged in, but only for calls this transcript contains.
 * A write that failed, or has not finished, made nothing yet and is left out.
 */
export function chatOutputs(
  messages: readonly ChatMsg[],
  artifacts: readonly ArtifactCandidate[],
  cwd: string | undefined,
): OutputRow[] {
  const { order, done, errored } = callIndex(messages);
  /** Newest touch per path; a call's several files keep their listed order. */
  const rank = new Map<string, number>();
  const note = (path: string, at: number): void => {
    if (path === '') return;
    if ((rank.get(path) ?? -1) < at) rank.set(path, at);
  };
  const SLOT = 1000;

  for (const w of allFileWrites(messages, cwd)) {
    if (w.running || w.failed === true || errored.has(w.callId)) continue;
    note(w.path, (order.get(w.callId) ?? 0) * SLOT);
  }
  for (const a of artifacts) {
    if (a.kind !== 'file' || (a.op !== 'write' && a.op !== 'edit')) continue;
    const id = a.toolCallId;
    if (id === undefined || !order.has(id) || !done.has(id) || errored.has(id)) continue;
    note(resolvePath(cwd, a.path), (order.get(id) ?? 0) * SLOT);
  }
  for (const m of messages) {
    if (m.kind !== 'toolResult' || !MEDIA_TOOLS.has(m.toolName)) continue;
    const at = (order.get(m.toolCallId) ?? 0) * SLOT;
    mediaFromToolResult(m.toolName, m.text, m.isError).forEach((item, i) => {
      // Listed first = made first, so a later candidate ranks a hair newer.
      note(item.path, at + i);
    });
  }

  return [...rank.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([path]) => {
      const type = fileTypeOf(path);
      return {
        path,
        name: basename(path),
        ext: fileExtensionOf(path),
        family: type.family === 'folder' ? 'file' : type.family,
        label: outputTypeLabel(path),
      };
    });
}

// ── Changes ────────────────────────────────────────────────────────────────

export interface ChatChanges {
  /** Distinct files a successful write or edit touched. */
  readonly files: number;
  readonly added: number;
  readonly deleted: number;
}

/**
 * What this chat changed on disk: the files, and the lines added and removed.
 *
 * Every successful call counts — a file edited three times contributes all
 * three hunks, diffed the way the thread and the canvas draw them
 * (edit-diff.ts), so the numbers match what the person can open and read. A
 * whole-file write counts its lines as added: what it replaced was never in
 * the transcript, so it is not counted rather than guessed. A shell redirect
 * names a file but not its lines, so it counts as a file only.
 */
export function chatChanges(messages: readonly ChatMsg[], cwd: string | undefined): ChatChanges {
  const { errored } = callIndex(messages);
  const paths = new Set<string>();
  let added = 0;
  let deleted = 0;
  for (const w of allFileWrites(messages, cwd)) {
    if (w.running || w.failed === true || errored.has(w.callId)) continue;
    paths.add(w.path);
    const hunks = w.hunks ?? (w.edit !== undefined ? [w.edit] : []);
    if (hunks.length > 0) {
      for (const h of hunks) {
        const d = editDiffLines(h.oldText, h.newText);
        added += d.added;
        deleted += d.deleted;
      }
    } else if (w.contentHint !== undefined) {
      added += editDiffLines(undefined, w.contentHint).added;
    }
  }
  return { files: paths.size, added, deleted };
}

// ── Background ─────────────────────────────────────────────────────────────

export interface BackgroundRow {
  readonly id: string;
  readonly title: string;
  readonly state: 'running' | 'queued';
  /** A short word or count on the right; absent when the spinner says it all. */
  readonly status?: string;
}

const MODALITY_WORD: Record<string, string> = {
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
};

function sentenceCase(word: string): string {
  return word.length === 0 ? word : word[0]?.toUpperCase() + word.slice(1);
}

/**
 * What is working for THIS chat right now: its reply, a generation it asked
 * for, its subagents, and the messages queued behind the reply.
 */
export function backgroundRows(input: {
  replying: boolean;
  generation: {
    id: string;
    modality: string;
    prompt?: string;
    step?: number;
    total?: number;
  } | null;
  subagents: readonly { childId: string; title: string; running: boolean; statusLabel?: string }[];
  queued: readonly { text: string }[];
}): BackgroundRow[] {
  const rows: BackgroundRow[] = [];
  if (input.replying) rows.push({ id: 'reply', title: 'Reply', state: 'running' });
  const gen = input.generation;
  if (gen !== null) {
    const word = MODALITY_WORD[gen.modality] ?? sentenceCase(gen.modality);
    const prompt = gen.prompt?.trim() ?? '';
    rows.push({
      id: `gen:${gen.id}`,
      title: prompt === '' ? word : `${word} · ${prompt}`,
      state: 'running',
      ...(gen.total !== undefined && gen.total > 0 && gen.step !== undefined
        ? { status: `${gen.step} of ${gen.total}` }
        : {}),
    });
  }
  for (const c of input.subagents) {
    if (!c.running) continue;
    const label = c.statusLabel?.trim() ?? '';
    rows.push({
      id: `agent:${c.childId}`,
      title: c.title,
      state: 'running',
      ...(label !== '' ? { status: sentenceCase(label) } : {}),
    });
  }
  input.queued.forEach((q, i) => {
    const text = q.text.trim().split('\n')[0] ?? '';
    rows.push({
      id: `queued:${i}`,
      title: text === '' ? 'Message' : text,
      state: 'queued',
      status: 'Queued',
    });
  });
  return rows;
}

/** The card's header line: "2 running", "1 running · 1 queued", "Nothing running". */
export function backgroundSummary(rows: readonly BackgroundRow[]): string {
  const running = rows.filter((r) => r.state === 'running').length;
  const queued = rows.length - running;
  if (running > 0 && queued > 0) return `${running} running · ${queued} queued`;
  if (running > 0) return `${running} running`;
  if (queued > 0) return `${queued} queued`;
  return 'Nothing running';
}
