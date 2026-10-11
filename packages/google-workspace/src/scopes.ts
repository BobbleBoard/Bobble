/**
 * WHICH GOOGLE PERMISSIONS EACH SERVICE NEEDS, at each access level.
 *
 * Ported from google_workspace_mcp's `auth/scopes.py` (MIT — see ../NOTICE):
 * the per-service scope groups, the read-only split, and the hierarchy in which
 * a broad scope covers narrower ones (gmail.modify covers gmail.readonly).
 * Narrowed to what Bobble's commands use: Gmail drafts and sends need
 * `gmail.compose` (which covers sending a draft and a new message), never
 * `gmail.modify`; Drive writes need only `drive.file` (files Bobble made or the
 * person opened with it), never all of Drive.
 *
 * Also here: the Google API each service needs turned on in the person's Cloud
 * project, for the "turn on the <X> API" sentence and its link.
 */
import type { GoogleAccess, GoogleService } from './tool-names.js';

const S = 'https://www.googleapis.com/auth/';
export const SCOPE = {
  email: `${S}userinfo.email`,
  openid: 'openid',
  gmailRead: `${S}gmail.readonly`,
  gmailCompose: `${S}gmail.compose`,
  gmailModify: `${S}gmail.modify`,
  calendar: `${S}calendar`,
  calendarRead: `${S}calendar.readonly`,
  calendarEvents: `${S}calendar.events`,
  drive: `${S}drive`,
  driveRead: `${S}drive.readonly`,
  driveFile: `${S}drive.file`,
  docs: `${S}documents`,
  docsRead: `${S}documents.readonly`,
  sheets: `${S}spreadsheets`,
  sheetsRead: `${S}spreadsheets.readonly`,
  tasks: `${S}tasks`,
  tasksRead: `${S}tasks.readonly`,
  contactsRead: `${S}contacts.readonly`,
} as const;

/** Who the person is — always asked, so "Connected as …" can be said. */
export const BASE_SCOPES: readonly string[] = [SCOPE.openid, SCOPE.email];

const READ: Readonly<Record<GoogleService, readonly string[]>> = {
  mail: [SCOPE.gmailRead],
  calendar: [SCOPE.calendarRead],
  drive: [SCOPE.driveRead],
  docs: [SCOPE.docsRead, SCOPE.driveRead],
  sheets: [SCOPE.sheetsRead, SCOPE.driveRead],
  tasks: [SCOPE.tasksRead],
  contacts: [SCOPE.contactsRead],
};

const WRITE: Readonly<Record<GoogleService, readonly string[]>> = {
  mail: [SCOPE.gmailRead, SCOPE.gmailCompose],
  calendar: [SCOPE.calendarRead, SCOPE.calendarEvents],
  drive: [SCOPE.driveRead, SCOPE.driveFile],
  docs: [SCOPE.docs, SCOPE.driveRead],
  sheets: [SCOPE.sheets, SCOPE.driveRead],
  tasks: [SCOPE.tasks],
  contacts: [SCOPE.contactsRead],
};

/** A broad scope covers these narrower ones (google_workspace_mcp SCOPE_HIERARCHY). */
const COVERS: Readonly<Record<string, readonly string[]>> = {
  [SCOPE.gmailModify]: [SCOPE.gmailRead, SCOPE.gmailCompose],
  [SCOPE.drive]: [SCOPE.driveRead, SCOPE.driveFile],
  [SCOPE.calendar]: [SCOPE.calendarRead, SCOPE.calendarEvents],
  [SCOPE.docs]: [SCOPE.docsRead],
  [SCOPE.sheets]: [SCOPE.sheetsRead],
  [SCOPE.tasks]: [SCOPE.tasksRead],
};

/** What one service needs at an access level; a read-only service only ever reads. */
function needs(
  s: GoogleService,
  access: GoogleAccess,
  readOnly: readonly GoogleService[],
): readonly string[] {
  return access === 'read-write' && !readOnly.includes(s) ? WRITE[s] : READ[s];
}

/** The scopes to ask for, base included, without duplicates. */
export function scopesFor(
  services: readonly GoogleService[],
  access: GoogleAccess,
  readOnly: readonly GoogleService[] = [],
): string[] {
  return [...new Set([...BASE_SCOPES, ...services.flatMap((s) => needs(s, access, readOnly))])];
}

/** Does what Google granted cover what a service needs? */
export function covers(granted: readonly string[], needed: readonly string[]): boolean {
  const have = new Set(granted);
  for (const g of granted) for (const c of COVERS[g] ?? []) have.add(c);
  return needed.every((n) => have.has(n));
}

/** The services Google did NOT grant (the person unticked a box on its consent screen). */
export function missingServices(
  granted: readonly string[],
  services: readonly GoogleService[],
  access: GoogleAccess,
  readOnly: readonly GoogleService[] = [],
): GoogleService[] {
  return services.filter((s) => !covers(granted, needs(s, access, readOnly)));
}

/** The Google API (service name) each service calls — what "turn on the API" means. */
export const SERVICE_API: Readonly<Record<GoogleService, { name: string; id: string }>> = {
  mail: { name: 'Gmail API', id: 'gmail.googleapis.com' },
  calendar: { name: 'Google Calendar API', id: 'calendar-json.googleapis.com' },
  drive: { name: 'Google Drive API', id: 'drive.googleapis.com' },
  docs: { name: 'Google Docs API', id: 'docs.googleapis.com' },
  sheets: { name: 'Google Sheets API', id: 'sheets.googleapis.com' },
  tasks: { name: 'Google Tasks API', id: 'tasks.googleapis.com' },
  contacts: { name: 'People API', id: 'people.googleapis.com' },
};

/** One link that turns on every API the services need, in the person's project. */
export function enableApisUrl(services: readonly GoogleService[]): string {
  const ids = [...new Set(services.map((s) => SERVICE_API[s].id))];
  return `https://console.cloud.google.com/flows/enableapi?apiid=${ids.join(',')}`;
}
