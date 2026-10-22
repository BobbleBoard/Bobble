/**
 * The canonical Apple-apps tool NAMES, in one dependency-free module.
 *
 * These are the single source of truth for the connector tool identifiers. They
 * live apart from {@link ./index.ts} (which pulls in typebox + the AppleScript /
 * sqlite runners) so other packages — notably `@bobble/harness`'s toolset
 * presets — can import the names WITHOUT dragging in the whole extension.
 * Importing the constant (vs. hand-typing the string) makes a rename a COMPILE
 * error instead of a silent runtime miss (the same discipline as
 * `@bobble/browser-use/tool-names`).
 *
 * APPLE APPS IS A CONNECTOR NOW, OFF BY DEFAULT (the user, 2026-10-09: "have the
 * apple stuffs as a connector aswell, rather than having apple stuffs default").
 * Every name is `apple_<app>_<verb>`, so in CLI mode the command reads
 * `apple calendar list` (the harness's pathFor drops the group word). What is
 * switched on arrives at pi's spawn as {@link APPLE_APPS_ENV}; with nothing on,
 * only {@link APPLE_STATUS_TOOL} registers, and it says how the user turns the
 * apps on — a command is reached for where a prompt line is not.
 *
 * Re-exported from `./index.ts` and exposed as the
 * `@bobble/mac-connectors/tool-names` subpath for cheap name-only imports.
 */

/** The apps the connector reaches, in the order the UI lists them. */
export const APPLE_APPS = [
  'mail',
  'calendar',
  'contacts',
  'reminders',
  'notes',
  'messages',
] as const;
export type AppleApp = (typeof APPLE_APPS)[number];

/** The apps that existed before Notes joined — what the migration keeps on. */
export const APPLE_APPS_BEFORE_NOTES: readonly AppleApp[] = [
  'mail',
  'calendar',
  'contacts',
  'reminders',
  'messages',
];

/**
 * The env the app sets at every pi spawn: the switched-on apps, comma-separated.
 * Empty or absent = the connector is off (only `apple status` registers).
 */
export const APPLE_APPS_ENV = 'BOBBLE_APPLE_APPS';

export const APPLE_CALENDAR_LIST_TOOL = 'apple_calendar_list';
export const APPLE_CALENDAR_CREATE_TOOL = 'apple_calendar_create';
export const APPLE_REMINDERS_LIST_TOOL = 'apple_reminders_list';
export const APPLE_REMINDERS_CREATE_TOOL = 'apple_reminders_create';
export const APPLE_CONTACTS_SEARCH_TOOL = 'apple_contacts_search';
export const APPLE_MAIL_SEARCH_TOOL = 'apple_mail_search';
export const APPLE_MAIL_READ_TOOL = 'apple_mail_read';
export const APPLE_NOTES_SEARCH_TOOL = 'apple_notes_search';
export const APPLE_NOTES_READ_TOOL = 'apple_notes_read';
export const APPLE_NOTES_CREATE_TOOL = 'apple_notes_create';
export const APPLE_MESSAGES_CHATS_TOOL = 'apple_messages_chats';
export const APPLE_MESSAGES_RECENT_TOOL = 'apple_messages_recent';
export const APPLE_MESSAGES_SEARCH_TOOL = 'apple_messages_search';
export const APPLE_MESSAGES_SEND_TOOL = 'apple_messages_send';
/** Always registered: what is on, what macOS still has to allow, how to turn it on. */
export const APPLE_STATUS_TOOL = 'apple_status';

/** Each app's tools, in registration order. */
export const APPLE_TOOLS_BY_APP: Readonly<Record<AppleApp, readonly string[]>> = {
  mail: [APPLE_MAIL_SEARCH_TOOL, APPLE_MAIL_READ_TOOL],
  calendar: [APPLE_CALENDAR_LIST_TOOL, APPLE_CALENDAR_CREATE_TOOL],
  contacts: [APPLE_CONTACTS_SEARCH_TOOL],
  reminders: [APPLE_REMINDERS_LIST_TOOL, APPLE_REMINDERS_CREATE_TOOL],
  notes: [APPLE_NOTES_SEARCH_TOOL, APPLE_NOTES_READ_TOOL, APPLE_NOTES_CREATE_TOOL],
  messages: [
    APPLE_MESSAGES_CHATS_TOOL,
    APPLE_MESSAGES_RECENT_TOOL,
    APPLE_MESSAGES_SEARCH_TOOL,
    APPLE_MESSAGES_SEND_TOOL,
  ],
};

/** Every tool name this connector can register, status first. */
export const APPLE_CONNECTOR_TOOLS: readonly string[] = [
  APPLE_STATUS_TOOL,
  ...APPLE_APPS.flatMap((app) => APPLE_TOOLS_BY_APP[app]),
];

/**
 * Tools that put something in front of ANOTHER person. Each asks the user every
 * time (tool-bus confirmOutward); an unattended run forbids them outright.
 */
export const APPLE_OUTWARD_TOOLS: readonly string[] = [APPLE_MESSAGES_SEND_TOOL];

/**
 * THE OLD NAMES STILL WORK. A routine written last month, a model that learned
 * `calendar_list_events`, a `use({tool:"mail_recent"})` — each resolves to the
 * tool that does that job now (the harness's `use` and its outward/forbid lists
 * read this table). `mail_recent` is `apple mail search` with no query.
 */
export const LEGACY_APPLE_TOOL_ALIASES: Readonly<Record<string, string>> = {
  calendar_list_events: APPLE_CALENDAR_LIST_TOOL,
  calendar_create_event: APPLE_CALENDAR_CREATE_TOOL,
  reminders_list: APPLE_REMINDERS_LIST_TOOL,
  reminders_create: APPLE_REMINDERS_CREATE_TOOL,
  contacts_search: APPLE_CONTACTS_SEARCH_TOOL,
  mail_search: APPLE_MAIL_SEARCH_TOOL,
  mail_recent: APPLE_MAIL_SEARCH_TOOL,
  mail_read: APPLE_MAIL_READ_TOOL,
  messages_recent: APPLE_MESSAGES_RECENT_TOOL,
  messages_send: APPLE_MESSAGES_SEND_TOOL,
};

/** The current name for a tool name, old or new (unknown names come back as given). */
export function currentAppleToolName(name: string): string {
  return LEGACY_APPLE_TOOL_ALIASES[name] ?? name;
}

/**
 * Read the env list into known apps, in canonical order, without duplicates.
 * Anything unrecognised is dropped; empty/absent means off.
 */
export function parseAppleApps(raw: string | undefined): AppleApp[] {
  if (raw === undefined) return [];
  const wanted = new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s !== ''),
  );
  return APPLE_APPS.filter((app) => wanted.has(app));
}

/**
 * READ ONLY, STRICTLY, BY DEFAULT (the user, 2026-10-10: "a strict by default
 * read only toggle on messages and emails specifically would be much needed").
 * The apps whose sending is OFF: their send command is never registered, so no
 * model can reach it, whatever the permission mode. The app sets it at every
 * pi spawn from Settings; ABSENT means the strict default (Messages read only),
 * so a pi started any other way can read but never send. Empty = sending on
 * (still asked about every time — tool-bus confirmOutward).
 */
export const APPLE_READ_ONLY_ENV = 'BOBBLE_APPLE_READ_ONLY';

/** The apps a read-only switch governs: the ones that can send. (Mail only reads today.) */
export const APPLE_SENDING_APPS: readonly AppleApp[] = ['messages'];

/** The read-only apps from the env — the strict default when it is absent. */
export function parseAppleReadOnly(raw: string | undefined): AppleApp[] {
  if (raw === undefined) return [...APPLE_SENDING_APPS];
  return parseAppleApps(raw).filter((a) => APPLE_SENDING_APPS.includes(a));
}

/** Blender, through Blender Lab's own MCP add-on (blender.ts) — registered only where Blender is installed. */
export const BLENDER_RUN_TOOL = 'blender_run';
export const BLENDER_SCENE_TOOL = 'blender_scene';
export const BLENDER_RENDER_TOOL = 'blender_render';
export const BLENDER_INSTALL_TOOL = 'blender_install';
export const BLENDER_API_TOOL = 'blender_api';
export const BLENDER_TOOLS = [
  BLENDER_SCENE_TOOL,
  BLENDER_RUN_TOOL,
  BLENDER_RENDER_TOOL,
  BLENDER_INSTALL_TOOL,
  BLENDER_API_TOOL,
] as const;

/** Godot, through its own binary run headless (godot.ts) — registered only where Godot is installed. */
export const GODOT_NEW_TOOL = 'godot_new';
export const GODOT_RUN_TOOL = 'godot_run';
export const GODOT_SCRIPT_TOOL = 'godot_script';
export const GODOT_CHECK_TOOL = 'godot_check';
export const GODOT_SCENE_TOOL = 'godot_scene';
export const GODOT_SHOT_TOOL = 'godot_shot';
export const GODOT_API_TOOL = 'godot_api';
export const GODOT_TOOLS = [
  GODOT_NEW_TOOL,
  GODOT_SCENE_TOOL,
  GODOT_SCRIPT_TOOL,
  GODOT_RUN_TOOL,
  GODOT_CHECK_TOOL,
  GODOT_SHOT_TOOL,
  GODOT_API_TOOL,
] as const;
