/**
 * The Google Workspace connector's tool NAMES and env keys, dependency-free —
 * the harness's capability list, the desktop's settings and activity rows import
 * them without pulling in the extension.
 *
 * Every name is `google_<service>_<verb>`, so in CLI mode the command reads
 * `google mail search` (the harness's pathFor drops the group word). What is on
 * arrives at pi's spawn as {@link GOOGLE_ENV}: the ticked services, set only
 * while the connector is ON and SIGNED IN. Otherwise only
 * {@link GOOGLE_STATUS_TOOL} registers and says what is missing.
 */

/** The services, in the order the UI lists them. */
export const GOOGLE_SERVICES = [
  'mail',
  'calendar',
  'drive',
  'docs',
  'sheets',
  'tasks',
  'contacts',
] as const;
export type GoogleService = (typeof GOOGLE_SERVICES)[number];

/** How much the person lets Bobble do: read only, or read and write. */
export type GoogleAccess = 'read' | 'read-write';

/** The ticked services, comma-separated — set only while on AND signed in. */
export const GOOGLE_ENV = 'PI_DESKTOP_GOOGLE';
/** `off` | `setup` (on, not signed in) | `on` — what `google status` explains. */
export const GOOGLE_STATE_ENV = 'PI_DESKTOP_GOOGLE_STATE';
/** `read` | `read-write`. */
export const GOOGLE_ACCESS_ENV = 'PI_DESKTOP_GOOGLE_ACCESS';
/** The bridge into main that hands out short-lived access tokens. */
export const GOOGLE_SOCK_ENV = 'PI_GOOGLE_SOCK';
export const GOOGLE_TOKEN_ENV = 'PI_GOOGLE_TOKEN';
/**
 * A fake Google for probes: every `https://*.googleapis.com` URL is sent here
 * instead. Honoured ONLY with `PI_DESKTOP_E2E=1`.
 */
export const GOOGLE_API_BASE_ENV = 'PI_GOOGLE_API_BASE';

export const GOOGLE_STATUS_TOOL = 'google_status';
export const GOOGLE_MAIL_SEARCH_TOOL = 'google_mail_search';
export const GOOGLE_MAIL_READ_TOOL = 'google_mail_read';
export const GOOGLE_MAIL_DRAFT_TOOL = 'google_mail_draft';
export const GOOGLE_MAIL_SEND_TOOL = 'google_mail_send';
export const GOOGLE_CALENDAR_LIST_TOOL = 'google_calendar_list';
export const GOOGLE_CALENDAR_CREATE_TOOL = 'google_calendar_create';
export const GOOGLE_DRIVE_SEARCH_TOOL = 'google_drive_search';
export const GOOGLE_DRIVE_READ_TOOL = 'google_drive_read';
export const GOOGLE_DRIVE_DOWNLOAD_TOOL = 'google_drive_download';
export const GOOGLE_DRIVE_UPLOAD_TOOL = 'google_drive_upload';
export const GOOGLE_DOCS_APPEND_TOOL = 'google_docs_append';
export const GOOGLE_SHEETS_READ_TOOL = 'google_sheets_read';
export const GOOGLE_SHEETS_WRITE_TOOL = 'google_sheets_write';
export const GOOGLE_TASKS_LIST_TOOL = 'google_tasks_list';
export const GOOGLE_TASKS_ADD_TOOL = 'google_tasks_add';
export const GOOGLE_CONTACTS_SEARCH_TOOL = 'google_contacts_search';

/** Each service's tools: the read ones, then the ones that write. */
export const GOOGLE_TOOLS_BY_SERVICE: Readonly<
  Record<GoogleService, { readonly read: readonly string[]; readonly write: readonly string[] }>
> = {
  mail: {
    read: [GOOGLE_MAIL_SEARCH_TOOL, GOOGLE_MAIL_READ_TOOL],
    write: [GOOGLE_MAIL_DRAFT_TOOL, GOOGLE_MAIL_SEND_TOOL],
  },
  calendar: { read: [GOOGLE_CALENDAR_LIST_TOOL], write: [GOOGLE_CALENDAR_CREATE_TOOL] },
  drive: {
    read: [GOOGLE_DRIVE_SEARCH_TOOL, GOOGLE_DRIVE_READ_TOOL, GOOGLE_DRIVE_DOWNLOAD_TOOL],
    write: [GOOGLE_DRIVE_UPLOAD_TOOL],
  },
  docs: { read: [], write: [GOOGLE_DOCS_APPEND_TOOL] },
  sheets: { read: [GOOGLE_SHEETS_READ_TOOL], write: [GOOGLE_SHEETS_WRITE_TOOL] },
  tasks: { read: [GOOGLE_TASKS_LIST_TOOL], write: [GOOGLE_TASKS_ADD_TOOL] },
  contacts: { read: [GOOGLE_CONTACTS_SEARCH_TOOL], write: [] },
};

/** The tools a set of services registers at an access level. */
export function googleToolsFor(services: readonly GoogleService[], access: GoogleAccess): string[] {
  return services.flatMap((s) => [
    ...GOOGLE_TOOLS_BY_SERVICE[s].read,
    ...(access === 'read-write' ? GOOGLE_TOOLS_BY_SERVICE[s].write : []),
  ]);
}

/** Every tool name this connector can register, status first. */
export const GOOGLE_CONNECTOR_TOOLS: readonly string[] = [
  GOOGLE_STATUS_TOOL,
  ...googleToolsFor(GOOGLE_SERVICES, 'read-write'),
];

/** Tools that put something in front of another person. Always asked about. */
export const GOOGLE_OUTWARD_TOOLS: readonly string[] = [GOOGLE_MAIL_SEND_TOOL];

/** The env list → known services, canonical order. Empty/absent = none. */
export function parseGoogleServices(raw: string | undefined): GoogleService[] {
  if (raw === undefined) return [];
  const wanted = new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s !== ''),
  );
  return GOOGLE_SERVICES.filter((s) => wanted.has(s));
}

/** The names the person reads, per service. */
export const GOOGLE_SERVICE_NAMES: Readonly<Record<GoogleService, string>> = {
  mail: 'Gmail',
  calendar: 'Calendar',
  drive: 'Drive',
  docs: 'Docs',
  sheets: 'Sheets',
  tasks: 'Tasks',
  contacts: 'Contacts',
};
