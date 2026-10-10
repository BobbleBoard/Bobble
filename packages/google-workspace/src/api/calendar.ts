/**
 * Google Calendar — list events in a window, create one.
 *
 * All-day vs timed is ported from google_workspace_mcp's
 * `gcalendar/calendar_helpers.py` (MIT — see ../../NOTICE): an all-day event's
 * boundary is a `date`, and its END is exclusive (a one-day event on the 9th
 * ends on the 10th), so it is shown as the day(s) it covers; a timed one is a
 * `dateTime` with its offset. Creating mirrors that: a start given as a bare
 * date makes an all-day event whose end is the day after the last day.
 *
 * An event WITH attendees makes Google email them invitations — that is
 * outward, and index.ts asks the person first; without attendees it only
 * writes to their own calendar.
 */
import type { GoogleClient } from '../http.js';

const API = 'https://www.googleapis.com/calendar/v3';

export interface CalEvent {
  readonly id: string;
  readonly title: string;
  readonly start: string;
  readonly end: string;
  readonly allDay: boolean;
  readonly location?: string;
  readonly attendees: readonly string[];
  readonly link?: string;
}

interface Boundary {
  readonly date?: string;
  readonly dateTime?: string;
  readonly timeZone?: string;
}
interface RawEvent {
  readonly id: string;
  readonly summary?: string;
  readonly status?: string;
  readonly start?: Boundary;
  readonly end?: Boundary;
  readonly location?: string;
  readonly attendees?: readonly { readonly email?: string; readonly self?: boolean }[];
  readonly hangoutLink?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The day before a `YYYY-MM-DD` (an all-day end is exclusive). */
export function dayBefore(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** The day after a `YYYY-MM-DD`. */
export function dayAfter(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function eventFromRaw(e: RawEvent): CalEvent {
  const allDay = e.start?.date !== undefined && e.start.dateTime === undefined;
  const start = e.start?.dateTime ?? e.start?.date ?? '';
  let end = e.end?.dateTime ?? e.end?.date ?? '';
  if (allDay && DATE.test(end)) end = dayBefore(end);
  return {
    id: e.id,
    title: e.summary ?? '(no title)',
    start,
    end,
    allDay,
    ...(e.location !== undefined ? { location: e.location } : {}),
    attendees: (e.attendees ?? [])
      .filter((a) => a.self !== true && a.email)
      .map((a) => a.email as string),
    ...(e.hangoutLink !== undefined ? { link: e.hangoutLink } : {}),
  };
}

/** A local date/time the model typed → RFC 3339 (bare date → start of that day, local). */
export function toRfc3339(local: string): string {
  const t = local.trim();
  if (DATE.test(t)) return new Date(`${t}T00:00:00`).toISOString();
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(t)) return new Date(t).toISOString();
  return new Date(t.replace(' ', 'T')).toISOString();
}

export async function listEvents(
  g: GoogleClient,
  opts: { from: string; to: string; calendar?: string; query?: string; limit?: number },
  signal?: AbortSignal,
): Promise<CalEvent[]> {
  const cal = encodeURIComponent(opts.calendar?.trim() || 'primary');
  const r = await g.json<{ items?: RawEvent[] }>(
    'calendar',
    'GET',
    `${API}/calendars/${cal}/events`,
    {
      query: {
        timeMin: toRfc3339(opts.from),
        timeMax: toRfc3339(opts.to),
        singleEvents: true,
        orderBy: 'startTime',
        maxResults: Math.min(Math.max(opts.limit ?? 50, 1), 250),
        ...(opts.query !== undefined && opts.query.trim() !== '' ? { q: opts.query } : {}),
      },
      ...(signal !== undefined ? { signal } : {}),
    },
  );
  return (r.items ?? []).filter((e) => e.status !== 'cancelled').map(eventFromRaw);
}

export interface NewEvent {
  readonly title: string;
  readonly start: string;
  readonly end: string;
  readonly attendees?: readonly string[];
  readonly location?: string;
  readonly notes?: string;
  readonly calendar?: string;
  readonly timeZone?: string;
}

/** The request body for a new event. Pure. */
export function eventBody(e: NewEvent): Record<string, unknown> {
  const allDay = DATE.test(e.start.trim());
  const tz = e.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const boundary = (v: string, isEnd: boolean) => {
    const t = v.trim();
    if (allDay) return { date: isEnd ? dayAfter(DATE.test(t) ? t : t.slice(0, 10)) : t };
    return { dateTime: toRfc3339(t), timeZone: tz };
  };
  return {
    summary: e.title,
    start: boundary(e.start, false),
    end: boundary(e.end, true),
    ...(e.location !== undefined ? { location: e.location } : {}),
    ...(e.notes !== undefined ? { description: e.notes } : {}),
    ...(e.attendees !== undefined && e.attendees.length > 0
      ? { attendees: e.attendees.map((email) => ({ email })) }
      : {}),
  };
}

export async function createEvent(
  g: GoogleClient,
  e: NewEvent,
  signal?: AbortSignal,
): Promise<CalEvent> {
  const cal = encodeURIComponent(e.calendar?.trim() || 'primary');
  const invites = (e.attendees ?? []).length > 0;
  const r = await g.json<RawEvent>('calendar', 'POST', `${API}/calendars/${cal}/events`, {
    query: { sendUpdates: invites ? 'all' : 'none' },
    json: eventBody(e),
    ...(signal !== undefined ? { signal } : {}),
  });
  return eventFromRaw(r);
}
