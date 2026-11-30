/**
 * Built-in ("preinstalled") connectors — pi's own bundled tool surfaces that
 * ship inside the app rather than launching an external MCP server. They are
 * always on (never installed, never removed, never spawned), so they carry
 * `kind:'builtin'` + a sentinel empty `command`; the connectors-main IPC no-ops
 * install/remove/enable for them, and the gallery renders a static "Preinstalled"
 * affordance instead of the "+" add button.
 *
 * The set spans two provenance tiers (this distinction drives the gallery
 * sections — see connector-sections.ts):
 *   - Video editing is genuinely OURS (`firstParty:true`)
 *     — the "By us" section.
 *   (HyperFrames, HeyGen's motion-graphics tool, was preinstalled here until
 *   2026-11-29; it is now the installable Bobble motion module connector —
 *   BOBBLE_MOTION_CONNECTOR below.)
 *
 * Their static {@link KnownConnector.tools} lists are the "real content" the
 * detail view shows — no schema fetch / server spawn is needed to describe what
 * a builtin does. Video editing is a typed
 * ffmpeg façade (`video_edit` / `extract_frames` / `probe`).
 *
 * The Apple apps and Google Workspace connectors are not here: they are
 * {@link APP_CONNECTORS} (`kind:'app'`) — first-party, switched on and off,
 * never a server. The five always-on `mac-*` cards they replace are gone.
 *
 * Merged to the FRONT of {@link KNOWN_CONNECTORS} so they cross the connectors
 * IPC in `catalog` and land first in their sections.
 */
import type { KnownConnector } from './detect-apps';

const BOBBLE_MOTION_DESCRIPTION =
  'Motion graphics in the chat — animated titles, charts and explainers written as HTML and ' +
  "rendered to video on this Mac by HeyGen's HyperFrames (Apache-2.0), with its blocks and " +
  "fonts. Uses this Mac's Chrome and FFmpeg when it has them; no model weights.";

const VIDEO_EDITING_DESCRIPTION =
  'A typed ffmpeg façade — trim, concat, overlay, extract frames, and probe ' +
  'video, with safe argv (no shell).';

const DATA_VISUALS_DESCRIPTION =
  'Charts drawn from their numbers, in the chat — bar, stacked, horizontal bar, line, area, ' +
  'scatter, donut — as an interactive card (hover values, chart/table toggle, open in the canvas), ' +
  'with the SVG written into the project. Pure, on-device, no model weights.';

/**
 * OmniSVG — a MODEL connector (`kind:'model'`). The user: "add a connector that's
 * for this model ... the connector can just be called OmniSVG, for making svgs,
 * and then a simple cli tool ... svg <optional prompt> --image <optional
 * reference image path(s)>".
 *
 * Installing it downloads `omnisvg-1.1-4b` (a Q8_0 GGUF plus its vision tower,
 * ~5.1 GB) into the ordinary models directory. Nothing else changes: the
 * `generate_svg` tool is registered whether or not the files are there, and
 * says so plainly when they are not. In CLI mode the tool IS the `svg` command.
 */
export const OMNISVG_CONNECTOR: KnownConnector = {
  id: 'omnisvg',
  name: 'OmniSVG',
  icon: '✒️',
  category: 'design',
  description:
    'Make SVGs — icons, logos, symbols, flat illustrations — from a description or by tracing ' +
    'a reference image. Runs on-device (OmniSVG 1.1, Apache-2.0). Downloads ~5 GB once.',
  homepage: 'https://github.com/OmniSVG/OmniSVG',
  kind: 'model',
  modelId: 'omnisvg-1.1-4b',
  firstParty: true,
  official: false,
  popular: true,
  tools: [
    {
      name: 'generate_svg',
      description:
        'svg <prompt> --image <path> — an SVG from a description, a reference image, or both.',
    },
  ],
  template: {
    id: 'omnisvg',
    name: 'OmniSVG',
    icon: '✒️',
    description: 'SVG generation, on-device.',
    command: '',
  },
};

/**
 * The built-in connectors. Each has an empty `template.command` sentinel (it
 * never runs as a server) and a static tool list for the detail view. Icons are
 * neutral line-art glyphs from `connector-icons`.
 */
const CLI_TOOLS_DESCRIPTION =
  'Every tool as a command behind `bash` — `tools`, `tools search`, `<command> --help`. ' +
  'Specialists and subagents run on it by default: the same reach as the JSON schemas at a ' +
  'fraction of the prompt. Switch it in Settings → Harness → Tool interface.';

export const BUILTIN_CONNECTORS: KnownConnector[] = [
  {
    /*
     * THE CLI, AS A CONNECTOR CARD. The user: "ensure there is a cli connector for
     * the specialists that is by default there and enabled, cli tools are a
     * good context saver so it's important that they're just the same power
     * as schemas." The mode itself is the harness's (tool-cli-bridge.ts) and
     * the switch lives in Settings; this card is where a person discovers that
     * it exists and that it is on. Its "tools" are the three ways in.
     */
    id: 'cli-tools',
    name: 'CLI tools',
    kind: 'builtin',
    firstParty: true,
    official: true,
    category: 'dev',
    icon: '⌨️',
    description: CLI_TOOLS_DESCRIPTION,
    tools: [
      { name: 'tools', description: 'List every command group the session has on PATH.' },
      { name: 'tools search', description: 'Find a command by what it does.' },
      {
        name: '<command> --help',
        description: 'The arguments of any command, from its own schema.',
      },
    ],
    template: {
      id: 'cli-tools',
      name: 'CLI tools',
      icon: '⌨️',
      description: CLI_TOOLS_DESCRIPTION,
      command: '',
    },
  },
  {
    /*
     * DATA VISUALS — the user (2026-09-16), Claude's inline chart beside ours:
     * "we need parity on these datavisuals … this can be a connector". The
     * `chart` tool is pure TypeScript and always registered (harness
     * chart-tool.ts); this card is where a person discovers that a chart of
     * numbers is one call away and what its command looks like.
     */
    id: 'data-visuals',
    name: 'Data visuals',
    kind: 'builtin',
    firstParty: true,
    official: true,
    category: 'analytics',
    icon: '📊',
    description: DATA_VISUALS_DESCRIPTION,
    popular: true,
    tools: [
      {
        name: 'chart',
        description:
          'chart <type> "<title>" --labels "…" --values "…" — a bar, stacked, hbar, line, area, scatter or donut chart of the numbers, shown inline.',
      },
    ],
    template: {
      id: 'data-visuals',
      name: 'Data visuals',
      icon: '📊',
      description: DATA_VISUALS_DESCRIPTION,
      command: '',
    },
  },
  {
    id: 'video-editing',
    name: 'Video editing',
    kind: 'builtin',
    // Genuinely ours — the "By us" section.
    firstParty: true,
    official: true,
    category: 'media',
    icon: '✂️',
    description: VIDEO_EDITING_DESCRIPTION,
    tools: [
      {
        name: 'video_edit',
        description: 'Trim / concat / overlay / burn subtitles via a safe ffmpeg façade.',
      },
      { name: 'extract_frames', description: 'Extract still frames from a clip.' },
      { name: 'probe', description: 'Read a media file’s streams and metadata.' },
    ],
    template: {
      id: 'video-editing',
      name: 'Video editing',
      icon: '✂️',
      description: VIDEO_EDITING_DESCRIPTION,
      command: '',
    },
  },
];

/** Ids of the built-in connectors (stable set). */
export const BUILTIN_CONNECTOR_IDS: readonly string[] = BUILTIN_CONNECTORS.map((c) => c.id);

/**
 * Model connectors — installable, but not servers. Kept apart from
 * {@link BUILTIN_CONNECTORS} on purpose: "builtin" means preinstalled and
 * never installed, and the tests hold that line. These are merged to the front
 * of the catalog beside the builtins.
 */
export const MODEL_CONNECTORS: KnownConnector[] = [OMNISVG_CONNECTOR];

const BOBBLE_3D_DESCRIPTION =
  'Make 3D models in the chat — a mesh from a description or a picture, then texture, ' +
  "split into parts, rig or retopologise it — on the 3D studio's own engine, on-device. " +
  'The result turns right in the conversation.';

/**
 * Bobble 3D — a MODULE connector (`kind:'module'`): the 3D studio's engine,
 * offered to the CHAT. The user (2026-09-17): "3d should be a connector that gets
 * recommended for install upon installing the 3d studio module, the card for
 * during generation/texturing/segmentation/rigging … should just be a little
 * embedded viewport rotatable".
 *
 * The engine belongs to the studio (gen module `3d`); this card is the chat's
 * use of it. It has its own on/off — a person who installed the studio finds
 * it under "Recommended for you" rather than finding two new tools in every
 * chat — and installing it from a Mac with no engine installs the engine first
 * (the same download the studio's card runs). Its two tools register at pi's
 * spawn (PI_BOBBLE_3D_READY), like OmniSVG's `svg`; in CLI mode they are
 * `3d generate` and `3d refine`.
 */
export const BOBBLE_3D_CONNECTOR: KnownConnector = {
  id: 'bobble-3d',
  name: 'Bobble 3D',
  icon: '🧊',
  category: 'creative',
  description: BOBBLE_3D_DESCRIPTION,
  kind: 'module',
  moduleId: '3d',
  firstParty: true,
  official: true,
  popular: true,
  tools: [
    {
      name: 'generate_3d',
      description:
        '3d generate <prompt> --image <path> — a textured mesh from a description, a picture, or both.',
    },
    {
      name: 'refine_3d',
      description:
        '3d refine <model> --op texture|segment|rig|retopo — texture, split into parts, rig or retopologise a model the chat has.',
    },
  ],
  template: {
    id: 'bobble-3d',
    name: 'Bobble 3D',
    icon: '🧊',
    description: "3D generation for the chat, on the studio's engine.",
    command: '',
  },
};

/**
 * Bobble motion — a MODULE connector (`kind:'module'`) over HeyGen's
 * HyperFrames. The user (2026-11-29): "upon fetching Bobble motion connector
 * (have it as that) fetch fonts, for rendering and ffmpeg, try to use
 * something on the system if possible otherwise install with motion module
 * whats needed." Installing it fetches the module (desktop
 * gen/motion-install.ts): the packages, the blocks, the font pack, and Chrome
 * and FFmpeg only where the Mac has none. It was the preinstalled HyperFrames
 * card, which had nothing behind it on a Mac that never ran the setup script.
 * HyperFrames is HeyGen's; the module and its sealed commands are ours.
 */
export const BOBBLE_MOTION_CONNECTOR: KnownConnector = {
  id: 'bobble-motion',
  name: 'Bobble motion',
  icon: '🎞️',
  category: 'creative',
  description: BOBBLE_MOTION_DESCRIPTION,
  homepage: 'https://github.com/heygen-com/hyperframes',
  kind: 'module',
  moduleId: 'motion',
  firstParty: true,
  official: true,
  tools: [
    { name: 'motion_new', description: 'motion new — start a motion piece from a brief.' },
    { name: 'motion_blocks', description: 'motion blocks — the ready-made blocks to build from.' },
    { name: 'motion_make', description: 'motion make — write or change a scene.' },
    { name: 'motion_render', description: 'motion render — render the piece to a video.' },
    { name: 'motion_look', description: 'motion look — frames of the render, to check by eye.' },
    { name: 'motion_check', description: 'motion check — lint the piece before rendering.' },
  ],
  template: {
    id: 'bobble-motion',
    name: 'Bobble motion',
    icon: '🎞️',
    description: 'Motion graphics for the chat, rendered on this Mac.',
    command: '',
  },
};

/**
 * Module connectors — the studios' engines as chat tools. Installable (the
 * engine, when it is missing) and switchable, never servers, never in the
 * registry; their state lives in settings (`moduleConnectors`) beside the
 * engine's own presence. Merged beside the model connectors.
 */
export const MODULE_CONNECTORS: KnownConnector[] = [BOBBLE_3D_CONNECTOR, BOBBLE_MOTION_CONNECTOR];

const APPLE_APPS_DESCRIPTION =
  'Mail, Calendar, Contacts, Reminders, Notes and Messages on this Mac — read them, add to them, ' +
  'and send a message only after you say yes. Everything stays on this Mac.';

const GOOGLE_WORKSPACE_DESCRIPTION =
  'Gmail, Google Calendar and contacts from the Google accounts on this Mac, each added once ' +
  "with Google's own sign-in. Bobble talks to Google straight from this Mac.";

/**
 * THE APP CONNECTORS (`kind:'app'`) — the user (2026-10-09): "have a google
 * workspace connector and have the apple stuffs as a connector aswell, rather
 * than having apple stuffs default". First-party, off by default, switched from
 * onboarding, Settings → Extensions, this gallery or the composer's + menu.
 * Never a server and never in the registry: their state is a setting
 * (`appleApps` / `googleWorkspace`), read at pi's spawn — plus, for Google, a
 * sign-in. Their tools are commands (`apple …`, `google …`); the static lists
 * below are what the detail view shows.
 */
export const APPLE_APPS_CONNECTOR: KnownConnector = {
  id: 'apple-apps',
  name: 'Apple apps',
  icon: '',
  category: 'comms',
  description: APPLE_APPS_DESCRIPTION,
  kind: 'app',
  firstParty: true,
  official: true,
  popular: true,
  tools: [
    {
      name: 'apple calendar list | create',
      description: 'Calendar events, and new ones on your own calendar.',
    },
    { name: 'apple reminders list | create', description: 'Reminders, and new ones.' },
    { name: 'apple contacts search', description: 'People, with their emails and numbers.' },
    {
      name: 'apple mail search | read',
      description: 'Mail by subject, sender or unread; one message whole.',
    },
    {
      name: 'apple notes search | read | create',
      description: 'Notes (a locked note is listed, never read).',
    },
    {
      name: 'apple messages chats | recent | search',
      description: 'Conversations by name, recent and unread messages (needs Full Disk Access).',
    },
    { name: 'apple messages send', description: 'An iMessage — you are asked first, every time.' },
  ],
  template: {
    id: 'apple-apps',
    name: 'Apple apps',
    icon: '',
    description: APPLE_APPS_DESCRIPTION,
    command: '',
  },
};

export const GOOGLE_WORKSPACE_CONNECTOR: KnownConnector = {
  id: 'google-workspace',
  name: 'Google',
  icon: '',
  category: 'comms',
  description: GOOGLE_WORKSPACE_DESCRIPTION,
  kind: 'app',
  firstParty: true,
  official: true,
  popular: true,
  tools: [
    {
      name: 'google mail search | read | draft',
      description: 'Gmail by search, one message or thread, drafts.',
    },
    { name: 'google mail send', description: 'An email — you are asked first, every time.' },
    {
      name: 'google calendar list | create',
      description: 'Events; one with invitees asks you before Google emails them.',
    },
    {
      name: 'google drive search | read | download | upload',
      description: 'Files: Docs as Markdown, Sheets as CSV; uploads are shared with nobody.',
    },
    { name: 'google docs append', description: 'Add text to the end of a Doc.' },
    { name: 'google sheets read | write', description: 'A range as CSV; write or append rows.' },
    { name: 'google tasks list | add', description: 'Google Tasks.' },
    { name: 'google contacts search', description: 'People in your Google Contacts.' },
  ],
  template: {
    id: 'google-workspace',
    name: 'Google',
    icon: '',
    description: GOOGLE_WORKSPACE_DESCRIPTION,
    command: '',
  },
};

/** The app connectors, merged beside the model and module connectors. */
export const APP_CONNECTORS: KnownConnector[] = [APPLE_APPS_CONNECTOR, GOOGLE_WORKSPACE_CONNECTOR];
