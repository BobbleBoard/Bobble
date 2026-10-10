/**
 * Gmail — search (headers), read (one message or its thread), draft, send.
 *
 * A send never happens here without the caller having asked the person first
 * (index.ts runs tool-bus confirmOutward with the exact recipients and text);
 * these functions only talk to Google.
 */
import type { GoogleClient } from '../http.js';
import {
  attachmentNames,
  buildRawMessage,
  extractBodies,
  type GmailPart,
  header,
  readableBody,
} from '../mime.js';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface MailSummary {
  readonly id: string;
  readonly threadId: string;
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly date: string;
  readonly snippet: string;
  readonly unread: boolean;
}

interface GmailMessage {
  readonly id: string;
  readonly threadId: string;
  readonly snippet?: string;
  readonly labelIds?: readonly string[];
  readonly payload?: GmailPart;
}

function summary(m: GmailMessage): MailSummary {
  const p = m.payload ?? {};
  return {
    id: m.id,
    threadId: m.threadId,
    from: header(p, 'From'),
    to: header(p, 'To'),
    subject: header(p, 'Subject') || '(no subject)',
    date: header(p, 'Date'),
    snippet: (m.snippet ?? '')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&'),
    unread: (m.labelIds ?? []).includes('UNREAD'),
  };
}

/** Messages matching a Gmail query (`from:sam is:unread newer_than:7d`), newest first. */
export async function searchMail(
  g: GoogleClient,
  query: string,
  limit = 10,
  signal?: AbortSignal,
): Promise<MailSummary[]> {
  const list = await g.json<{ messages?: { id: string }[] }>('mail', 'GET', `${API}/messages`, {
    query: { q: query, maxResults: Math.min(Math.max(limit, 1), 25) },
    ...(signal !== undefined ? { signal } : {}),
  });
  const out: MailSummary[] = [];
  for (const { id } of list.messages ?? []) {
    const m = await g.json<GmailMessage>(
      'mail',
      'GET',
      `${API}/messages/${encodeURIComponent(id)}`,
      {
        // format=metadata with no metadataHeaders returns every header.
        query: { format: 'metadata' },
        ...(signal !== undefined ? { signal } : {}),
      },
    );
    out.push(summary(m));
  }
  return out;
}

export interface MailBody extends MailSummary {
  readonly cc: string;
  readonly messageId: string;
  readonly references: string;
  readonly body: string;
  readonly attachments: readonly string[];
}

function full(m: GmailMessage): MailBody {
  const p = m.payload ?? {};
  return {
    ...summary(m),
    cc: header(p, 'Cc'),
    messageId: header(p, 'Message-ID') || header(p, 'Message-Id'),
    references: header(p, 'References'),
    body: readableBody(extractBodies(p)),
    attachments: attachmentNames(p),
  };
}

/** One message, whole. */
export async function readMail(
  g: GoogleClient,
  id: string,
  signal?: AbortSignal,
): Promise<MailBody> {
  const m = await g.json<GmailMessage>('mail', 'GET', `${API}/messages/${encodeURIComponent(id)}`, {
    query: { format: 'full' },
    ...(signal !== undefined ? { signal } : {}),
  });
  return full(m);
}

/** Every message in a thread, oldest first. */
export async function readThread(
  g: GoogleClient,
  threadId: string,
  signal?: AbortSignal,
): Promise<MailBody[]> {
  const t = await g.json<{ messages?: GmailMessage[] }>(
    'mail',
    'GET',
    `${API}/threads/${encodeURIComponent(threadId)}`,
    { query: { format: 'full' }, ...(signal !== undefined ? { signal } : {}) },
  );
  return (t.messages ?? []).map(full);
}

export interface Compose {
  readonly to: string;
  readonly cc?: string;
  readonly subject: string;
  readonly body: string;
  /** A message id to reply to: threads the reply and adds Re: / In-Reply-To / References. */
  readonly replyTo?: string;
}

/** The raw message and thread for a compose, fetching the original when it is a reply. */
export async function prepareCompose(
  g: GoogleClient,
  c: Compose,
  signal?: AbortSignal,
): Promise<{ raw: string; threadId?: string; subject: string }> {
  if (c.replyTo === undefined || c.replyTo.trim() === '') {
    return {
      raw: buildRawMessage({
        to: c.to,
        ...(c.cc !== undefined ? { cc: c.cc } : {}),
        subject: c.subject,
        body: c.body,
      }),
      subject: c.subject,
    };
  }
  const original = await readMail(g, c.replyTo.trim(), signal);
  const subject = c.subject.trim() !== '' ? c.subject : original.subject;
  const references = [original.references, original.messageId].filter((r) => r !== '').join(' ');
  const raw = buildRawMessage({
    to: c.to,
    ...(c.cc !== undefined ? { cc: c.cc } : {}),
    subject,
    body: c.body,
    ...(original.messageId !== '' ? { inReplyTo: original.messageId } : {}),
    ...(references !== '' ? { references } : {}),
  });
  return {
    raw,
    threadId: original.threadId,
    subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
  };
}

/** Save a draft (sends nothing). */
export async function createDraft(
  g: GoogleClient,
  c: Compose,
  signal?: AbortSignal,
): Promise<{ id: string; messageId: string; subject: string }> {
  const prepared = await prepareCompose(g, c, signal);
  const r = await g.json<{ id: string; message?: { id: string } }>(
    'mail',
    'POST',
    `${API}/drafts`,
    {
      json: {
        message: {
          raw: prepared.raw,
          ...(prepared.threadId !== undefined ? { threadId: prepared.threadId } : {}),
        },
      },
      ...(signal !== undefined ? { signal } : {}),
    },
  );
  return { id: r.id, messageId: r.message?.id ?? '', subject: prepared.subject };
}

/** What a saved draft says — shown to the person before it is sent. */
export async function readDraft(
  g: GoogleClient,
  draftId: string,
  signal?: AbortSignal,
): Promise<MailBody> {
  const d = await g.json<{ id: string; message: GmailMessage }>(
    'mail',
    'GET',
    `${API}/drafts/${encodeURIComponent(draftId)}`,
    { query: { format: 'full' }, ...(signal !== undefined ? { signal } : {}) },
  );
  return full(d.message);
}

/** Send a saved draft. Call only after the person said yes. */
export async function sendDraft(
  g: GoogleClient,
  draftId: string,
  signal?: AbortSignal,
): Promise<{ id: string }> {
  const r = await g.json<{ id: string }>('mail', 'POST', `${API}/drafts/send`, {
    json: { id: draftId },
    ...(signal !== undefined ? { signal } : {}),
  });
  return { id: r.id };
}

/** Send a new message (or reply). Call only after the person said yes. */
export async function sendRaw(
  g: GoogleClient,
  raw: string,
  threadId: string | undefined,
  signal?: AbortSignal,
): Promise<{ id: string }> {
  const r = await g.json<{ id: string }>('mail', 'POST', `${API}/messages/send`, {
    json: { raw, ...(threadId !== undefined ? { threadId } : {}) },
    ...(signal !== undefined ? { signal } : {}),
  });
  return { id: r.id };
}
