/**
 * Gmail's two MIME jobs: build the message Bobble sends (or saves as a draft),
 * and read the body out of a message Gmail returns.
 *
 * Ported from google_workspace_mcp (MIT — see ../NOTICE):
 *   - `_prepare_gmail_message`: a reply gets "Re: " unless it has it, and the
 *     `In-Reply-To` / `References` headers that thread it in the recipient's
 *     client;
 *   - `_extract_message_bodies` + `_format_body_content`: walk the parts
 *     breadth-first, keep the first text/plain and the first text/html, and
 *     prefer the plain one unless it is empty or a placeholder ("view this email
 *     in your browser"), in which case the HTML, reduced to text, is the body.
 *
 * Headers are never injectable: a CR or LF in any header value is dropped, and
 * a non-ASCII subject or name is RFC 2047-encoded. The body is UTF-8, base64
 * (so no line of it can be read as a header or as the end of the message).
 */
import { htmlToText } from './html-text.js';

export interface OutgoingMail {
  readonly to: string;
  readonly cc?: string;
  readonly subject: string;
  readonly body: string;
  /** The Message-ID of the mail being replied to. */
  readonly inReplyTo?: string;
  /** The thread's Message-IDs, oldest first. */
  readonly references?: string;
}

/** A header value with no way to start another header. */
export function headerValue(v: string): string {
  return v.replace(/[\r\n\0]+/g, ' ').trim();
}

/** RFC 2047 "encoded-word" for a header that is not plain ASCII. */
export function encodeHeaderWord(v: string): string {
  const clean = headerValue(v);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

export function replySubject(subject: string): string {
  const s = headerValue(subject);
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

/** The RFC 2822 message, as text. Pure. */
export function buildMimeMessage(mail: OutgoingMail): string {
  const subject = mail.inReplyTo !== undefined ? replySubject(mail.subject) : mail.subject;
  const lines = [
    `To: ${headerValue(mail.to)}`,
    ...(mail.cc !== undefined && mail.cc.trim() !== '' ? [`Cc: ${headerValue(mail.cc)}`] : []),
    `Subject: ${encodeHeaderWord(subject)}`,
    ...(mail.inReplyTo !== undefined ? [`In-Reply-To: ${headerValue(mail.inReplyTo)}`] : []),
    ...(mail.references !== undefined && mail.references.trim() !== ''
      ? [`References: ${headerValue(mail.references)}`]
      : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    (
      Buffer.from(mail.body.replace(/\r?\n/g, '\r\n'), 'utf8')
        .toString('base64')
        .match(/.{1,76}/g) ?? []
    ).join('\r\n'),
  ];
  return lines.join('\r\n');
}

/** Gmail's `raw`: the message, base64url. */
export function buildRawMessage(mail: OutgoingMail): string {
  return Buffer.from(buildMimeMessage(mail), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// ── reading ─────────────────────────────────────────────────────────────────

export interface GmailPart {
  readonly mimeType?: string;
  readonly filename?: string;
  readonly headers?: readonly { readonly name: string; readonly value: string }[];
  readonly body?: {
    readonly data?: string;
    readonly size?: number;
    readonly attachmentId?: string;
  };
  readonly parts?: readonly GmailPart[];
}

export function decodeBase64Url(data: string): string {
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

/** The first text/plain and first text/html part, breadth-first. */
export function extractBodies(payload: GmailPart): { text: string; html: string } {
  let text = '';
  let html = '';
  const queue: GmailPart[] = payload.parts !== undefined ? [...payload.parts] : [payload];
  while (queue.length > 0) {
    const part = queue.shift() as GmailPart;
    const data = part.body?.data;
    if (data !== undefined && data !== '') {
      if (part.mimeType === 'text/plain' && text === '') text = decodeBase64Url(data);
      else if (part.mimeType === 'text/html' && html === '') html = decodeBase64Url(data);
    }
    if (part.mimeType?.startsWith('multipart/') && part.parts !== undefined)
      queue.push(...part.parts);
  }
  if (payload.parts !== undefined && payload.body?.data) {
    const data = decodeBase64Url(payload.body.data);
    if (payload.mimeType === 'text/plain' && text === '') text = data;
    else if (payload.mimeType === 'text/html' && html === '') html = data;
  }
  return { text, html };
}

const PLACEHOLDERS = [
  'your client does not support html',
  'view this email in your browser',
  'open this email in your browser',
];
const FOOTER_MARKERS = ['mailing list', 'unsubscribe', 'manage preferences'];
const HTML_LONGER_BY = 80;

/** The body to show: plain text unless it is empty or a placeholder. */
export function readableBody(bodies: { text: string; html: string }): string {
  const plain = bodies.text.trim();
  const fromHtml = bodies.html.trim() === '' ? '' : htmlToText(bodies.html);
  const plainLow = plain.replace(/\s+/g, ' ').toLowerCase();
  const htmlLow = fromHtml.replace(/\s+/g, ' ').toLowerCase();
  const lowValue =
    plainLow !== '' &&
    (PLACEHOLDERS.some((m) => plainLow.includes(m)) ||
      (FOOTER_MARKERS.some((m) => plainLow.includes(m)) &&
        htmlLow.length >= plainLow.length + HTML_LONGER_BY) ||
      (htmlLow.length >= plainLow.length + HTML_LONGER_BY && htmlLow.endsWith(plainLow)));
  if (fromHtml !== '' && (plain === '' || plain.includes('<!--') || lowValue)) return fromHtml;
  return plain !== '' ? plain : '[no readable text in this message]';
}

/** One header by name (case-insensitive), or ''. */
export function header(part: GmailPart, name: string): string {
  const n = name.toLowerCase();
  return part.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? '';
}

/** Attachment names in a message, for "(2 attachments: a.pdf, b.png)". */
export function attachmentNames(payload: GmailPart): string[] {
  const out: string[] = [];
  const walk = (p: GmailPart) => {
    if (p.filename !== undefined && p.filename !== '' && p.body?.attachmentId !== undefined) {
      out.push(p.filename);
    }
    for (const c of p.parts ?? []) walk(c);
  };
  walk(payload);
  return out;
}
