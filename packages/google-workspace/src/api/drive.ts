/**
 * Google Drive — search, read (Docs as Markdown, Sheets as CSV, Slides as
 * text), download into the working folder, upload (nothing is shared).
 *
 * The file-type words map to Google's MIME types as google_workspace_mcp's
 * `gdrive/drive_helpers.py` maps them (MIT — see ../../NOTICE).
 */
import { docToMarkdown } from '../docs-markdown.js';
import { type GoogleClient, GoogleRequestError } from '../http.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const DOCS_API = 'https://docs.googleapis.com/v1/documents';

export const GOOGLE_MIME = {
  folder: 'application/vnd.google-apps.folder',
  doc: 'application/vnd.google-apps.document',
  sheet: 'application/vnd.google-apps.spreadsheet',
  slides: 'application/vnd.google-apps.presentation',
} as const;

/** `--type` words → MIME types. */
export const FILE_TYPES: Readonly<Record<string, string>> = {
  doc: GOOGLE_MIME.doc,
  docs: GOOGLE_MIME.doc,
  document: GOOGLE_MIME.doc,
  sheet: GOOGLE_MIME.sheet,
  sheets: GOOGLE_MIME.sheet,
  spreadsheet: GOOGLE_MIME.sheet,
  slides: GOOGLE_MIME.slides,
  presentation: GOOGLE_MIME.slides,
  folder: GOOGLE_MIME.folder,
  pdf: 'application/pdf',
};

export interface DriveFile {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly modifiedTime?: string;
  readonly webViewLink?: string;
  readonly size?: string;
}

/** Escape a value inside a Drive query's single quotes. */
export function driveQuote(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** The Drive `q` for a search. Pure. */
export function searchQuery(text: string, type?: string): string {
  const parts = ['trashed = false'];
  const t = text.trim();
  if (t !== '')
    parts.push(`(name contains '${driveQuote(t)}' or fullText contains '${driveQuote(t)}')`);
  const mime = type !== undefined ? FILE_TYPES[type.trim().toLowerCase()] : undefined;
  if (mime !== undefined) parts.push(`mimeType = '${mime}'`);
  return parts.join(' and ');
}

const FIELDS = 'id,name,mimeType,modifiedTime,webViewLink,size';

export async function searchFiles(
  g: GoogleClient,
  text: string,
  opts: { type?: string; limit?: number } = {},
  signal?: AbortSignal,
): Promise<DriveFile[]> {
  if (opts.type !== undefined && FILE_TYPES[opts.type.trim().toLowerCase()] === undefined) {
    throw new GoogleRequestError(
      `--type is one of: doc, sheet, slides, pdf, folder (not "${opts.type}").`,
    );
  }
  const r = await g.json<{ files?: DriveFile[] }>('drive', 'GET', `${API}/files`, {
    query: {
      q: searchQuery(text, opts.type),
      pageSize: Math.min(Math.max(opts.limit ?? 20, 1), 100),
      fields: `files(${FIELDS})`,
      orderBy: text.trim() === '' ? 'modifiedTime desc' : undefined,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    },
    ...(signal !== undefined ? { signal } : {}),
  });
  return r.files ?? [];
}

export async function fileInfo(
  g: GoogleClient,
  id: string,
  signal?: AbortSignal,
): Promise<DriveFile> {
  return g.json<DriveFile>('drive', 'GET', `${API}/files/${encodeURIComponent(id)}`, {
    query: { fields: FIELDS, supportsAllDrives: true },
    ...(signal !== undefined ? { signal } : {}),
  });
}

async function exportAs(
  g: GoogleClient,
  id: string,
  mime: string,
  signal?: AbortSignal,
): Promise<string> {
  const res = await g.raw('drive', 'GET', `${API}/files/${encodeURIComponent(id)}/export`, {
    query: { mimeType: mime },
    ...(signal !== undefined ? { signal } : {}),
  });
  return res.text();
}

/** The bytes of a stored (non-Google) file. */
export async function downloadBytes(
  g: GoogleClient,
  id: string,
  signal?: AbortSignal,
): Promise<Buffer> {
  const res = await g.raw('drive', 'GET', `${API}/files/${encodeURIComponent(id)}`, {
    query: { alt: 'media', supportsAllDrives: true },
    ...(signal !== undefined ? { signal } : {}),
  });
  return Buffer.from(await res.arrayBuffer());
}

export type ReadResult =
  | {
      readonly kind: 'text';
      readonly file: DriveFile;
      readonly text: string;
      readonly format: string;
    }
  | { readonly kind: 'binary'; readonly file: DriveFile; readonly bytes: Buffer };

const TEXTY = /^(text\/|application\/(json|xml|javascript|x-yaml|yaml|csv))/;

/**
 * A file as something the model can read: a Doc as Markdown (through the Docs
 * API when Docs is on, else Drive's own Markdown export), a Sheet as CSV (its
 * first sheet), Slides as text, a text file as itself; anything else as bytes
 * for the caller to save into the working folder.
 */
export async function readFile(
  g: GoogleClient,
  id: string,
  opts: { docsApi?: boolean } = {},
  signal?: AbortSignal,
): Promise<ReadResult> {
  const file = await fileInfo(g, id, signal);
  if (file.mimeType === GOOGLE_MIME.doc) {
    if (opts.docsApi === true) {
      const doc = await g.json<unknown>('docs', 'GET', `${DOCS_API}/${encodeURIComponent(id)}`, {
        query: { includeTabsContent: true },
        ...(signal !== undefined ? { signal } : {}),
      });
      return { kind: 'text', file, text: docToMarkdown(doc), format: 'markdown' };
    }
    return {
      kind: 'text',
      file,
      text: await exportAs(g, id, 'text/markdown', signal),
      format: 'markdown',
    };
  }
  if (file.mimeType === GOOGLE_MIME.sheet) {
    return {
      kind: 'text',
      file,
      text: await exportAs(g, id, 'text/csv', signal),
      format: 'csv (first sheet)',
    };
  }
  if (file.mimeType === GOOGLE_MIME.slides) {
    return {
      kind: 'text',
      file,
      text: await exportAs(g, id, 'text/plain', signal),
      format: 'text',
    };
  }
  if (file.mimeType === GOOGLE_MIME.folder) {
    throw new GoogleRequestError(
      `"${file.name}" is a folder — search inside it with google drive search.`,
    );
  }
  if (file.mimeType.startsWith('application/vnd.google-apps.')) {
    throw new GoogleRequestError(`"${file.name}" is a Google file type Bobble cannot read yet.`);
  }
  const bytes = await downloadBytes(g, id, signal);
  if (TEXTY.test(file.mimeType)) {
    return { kind: 'text', file, text: bytes.toString('utf8'), format: file.mimeType };
  }
  return { kind: 'binary', file, bytes };
}

/**
 * Upload a local file to the person's own Drive. `as` converts it to a Doc,
 * Sheet or Slides deck — Drive itself does the import (a .docx, .xlsx or .pptx
 * included). Shares nothing.
 */
export async function uploadFile(
  g: GoogleClient,
  input: {
    name: string;
    bytes: Buffer;
    mimeType: string;
    as?: 'doc' | 'sheet' | 'slides';
    folder?: string;
  },
  signal?: AbortSignal,
): Promise<DriveFile> {
  const target = input.as === undefined ? undefined : GOOGLE_MIME[input.as];
  const meta = {
    name:
      target !== undefined
        ? input.name.replace(/\.(md|markdown|txt|csv|html|docx|xlsx|pptx)$/i, '')
        : input.name,
    ...(target !== undefined ? { mimeType: target } : {}),
    ...(input.folder !== undefined && input.folder !== '' ? { parents: [input.folder] } : {}),
  };
  const boundary = `bobble-${Date.now().toString(36)}`;
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
    ),
    input.bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return g.json<DriveFile>('drive', 'POST', UPLOAD, {
    query: { uploadType: 'multipart', fields: FIELDS, supportsAllDrives: true },
    body,
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    ...(signal !== undefined ? { signal } : {}),
  });
}
