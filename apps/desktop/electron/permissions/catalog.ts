/**
 * EVERY macOS PERMISSION BOBBLE ASKS FOR, IN WORDS A PERSON CAN DECIDE ON.
 *
 * The user (2026-11-26): "when permissions are not granted, currently everything
 * becomes silent failure, everything needs to be clearly explained by a popup,
 * options (yes, what this grants. no, what this stops you from being able to do
 * with bobble) and then guide through the process seamlessly".
 *
 * So each permission carries:
 *   - what saying yes lets Bobble do, and what saying no stops;
 *   - how macOS asks (its own dialog, once or every time, or only in System
 *     Settings) and what that dialog's buttons say, so its popup is never a
 *     surprise;
 *   - the System Settings pane, and whether Bobble must reopen for a grant to
 *     count.
 *
 * MEASURED / documented macOS behaviour these rules follow:
 *   - Screen Recording's own dialog appears ONCE per app, ever. After a "no",
 *     only System Settings can change it, and macOS reports "never asked" and
 *     "denied" the same way.
 *   - A Screen Recording grant counts only after the app reopens. System
 *     Settings offers "Quit & Reopen"; Bobble offers its own Restart.
 *   - Accessibility's dialog can be raised again. Raising it also puts Bobble
 *     in the Accessibility list (switched off), which is the step people miss.
 *   - A grant belongs to the app's signature. One made for an older copy (the
 *     bundle id before the rename, an ad-hoc build) shows as ON in System
 *     Settings and still does nothing. Removing the entry and asking again is
 *     the fix (`tccutil reset`).
 *
 * Pure: no Electron, so the renderer and the tests import it as is.
 */

export type PermissionId =
  | 'accessibility'
  | 'screen-recording'
  | 'microphone'
  | 'automation'
  | 'full-disk-access';

/**
 * How the permission stands. `denied` covers "never asked" for the panes where
 * macOS cannot tell them apart (Screen Recording, Accessibility, Full Disk
 * Access); `not-asked` is only reported where macOS can say it (Microphone).
 */
export type PermissionState = 'granted' | 'denied' | 'not-asked' | 'restricted' | 'unknown';

/** How macOS lets an app ask. */
export type AskStyle =
  /** Its own dialog, which can be raised again (Accessibility). */
  | 'dialog'
  /** Its own dialog once per app; afterwards only System Settings (Screen Recording). */
  | 'dialog-once'
  /** A dialog the first time, an Allow/Don't Allow answer (Microphone, Automation). */
  | 'allow-dialog'
  /** No dialog at all: the person turns it on in System Settings (Full Disk Access). */
  | 'settings-only';

export interface PermissionInfo {
  readonly id: PermissionId;
  /** The pane's own name in System Settings › Privacy & Security. */
  readonly pane: string;
  /** The question the sheet asks. */
  readonly question: string;
  /** One line under it: why it comes up at all. */
  readonly lede: string;
  /** What a yes lets Bobble do. */
  readonly yes: readonly string[];
  /** What a no stops. Everything else keeps working; this says what does not. */
  readonly no: readonly string[];
  readonly ask: AskStyle;
  /** What macOS shows next, said before it shows it. */
  readonly whatMacosShows: string;
  /** The steps in System Settings, when it comes to that. */
  readonly settingsSteps: readonly string[];
  readonly settingsUrl: string;
  /** A grant counts only after Bobble reopens. */
  readonly needsRestart: boolean;
  /** The TCC service name, for resetting a stale entry (`tccutil reset <service>`). */
  readonly tccService: string | null;
}

const PRIVACY = 'x-apple.systempreferences:com.apple.preference.security?';

export const PERMISSIONS: Readonly<Record<PermissionId, PermissionInfo>> = {
  accessibility: {
    id: 'accessibility',
    pane: 'Accessibility',
    question: 'Let Bobble click and type in other apps?',
    lede: 'macOS calls this Accessibility. Bobble uses it only when you ask it to do something in an app.',
    yes: [
      'Click, type and use menus in the apps you let it use, in the background, without moving your pointer',
      'Read what is in another app’s window, and the text you select, when you ask about it',
      'Keep your keyboard yours: if an app Bobble opened jumps forward, your typing goes back to your app',
    ],
    no: [
      'Bobble cannot click, type or choose menu items in other apps (macOS silently drops them)',
      'The quick panel cannot read or replace the text you select',
      'Chat, files, the browser, Blender and every other tool keep working',
    ],
    ask: 'dialog',
    whatMacosShows:
      'macOS will say Bobble “would like to control this computer”. Choose Open System Settings, then switch Bobble on.',
    settingsSteps: [
      'Find Bobble in the list and switch it on.',
      'macOS asks for your password or Touch ID to confirm.',
    ],
    settingsUrl: `${PRIVACY}Privacy_Accessibility`,
    needsRestart: false,
    tccService: 'Accessibility',
  },
  'screen-recording': {
    id: 'screen-recording',
    pane: 'Screen & System Audio Recording',
    question: 'Let Bobble see other apps’ windows?',
    lede: 'macOS calls this Screen Recording. Bobble records nothing: it takes a picture of a window when it needs to look, and the picture never leaves your Mac.',
    yes: [
      'See the app it is using, so it can find buttons by looking and check its own work',
      'Show you the app it is working in, live, in the canvas',
      'Ask about any window, an area you drag, or your whole screen from the quick panel',
    ],
    no: [
      'Bobble works from the window’s text alone, and misses anything drawn (pictures, canvases, games)',
      'No live view of the app it is using, and no screen or window pictures in the quick panel',
    ],
    ask: 'dialog-once',
    whatMacosShows:
      'macOS will show its own Screen Recording dialog. Choose Open System Settings, then switch Bobble on. macOS shows that dialog only once; after that, System Settings is the way.',
    settingsSteps: [
      'Find Bobble in the list and switch it on.',
      'macOS asks for your password or Touch ID, then offers Quit & Reopen. Choose Later: Bobble restarts itself when you are ready.',
    ],
    settingsUrl: `${PRIVACY}Privacy_ScreenCapture`,
    needsRestart: true,
    tccService: 'ScreenCapture',
  },
  microphone: {
    id: 'microphone',
    pane: 'Microphone',
    question: 'Let Bobble hear you?',
    lede: 'For dictation: you speak, Bobble writes it down on this Mac.',
    yes: [
      'Dictate into the chat and the quick panel, transcribed on this Mac',
      'Nothing you say is sent anywhere',
    ],
    no: ['Dictation is off. Typing works as always'],
    ask: 'allow-dialog',
    whatMacosShows: 'macOS will ask whether Bobble may use the microphone. Choose Allow.',
    settingsSteps: ['Find Bobble in the list and switch it on.'],
    settingsUrl: `${PRIVACY}Privacy_Microphone`,
    needsRestart: false,
    tccService: 'Microphone',
  },
  automation: {
    id: 'automation',
    pane: 'Automation',
    question: 'Let Bobble work with your Mac’s apps?',
    lede: 'macOS asks once for each app Bobble talks to (Notes, Reminders, Mail, Finder, your browser).',
    yes: [
      'Read and write notes, reminders and events in the apps you connected',
      'Read the page your browser is on, and the files you select in Finder, when you ask about them',
    ],
    no: ['Bobble cannot reach that app. The rest of Bobble keeps working'],
    ask: 'allow-dialog',
    whatMacosShows:
      'macOS will ask whether Bobble may control that app, once per app. Choose Allow.',
    settingsSteps: ['Find Bobble in the list, open it, and switch on the app you want it to use.'],
    settingsUrl: `${PRIVACY}Privacy_Automation`,
    needsRestart: false,
    tccService: 'AppleEvents',
  },
  'full-disk-access': {
    id: 'full-disk-access',
    pane: 'Full Disk Access',
    question: 'Let Bobble read your Messages history?',
    lede: 'macOS keeps Messages’ history behind Full Disk Access. Bobble reads only that database.',
    yes: ['Search and read your past messages when you ask about them'],
    no: ['Bobble can still send a message you approve, but cannot read past ones'],
    ask: 'settings-only',
    whatMacosShows:
      'macOS has no dialog for this one. System Settings opens at Full Disk Access; switch Bobble on there.',
    settingsSteps: [
      'Find Bobble in the list and switch it on.',
      'Not in the list? Click +, choose Bobble in Applications, and click Open.',
    ],
    settingsUrl: `${PRIVACY}Privacy_AllFiles`,
    needsRestart: true,
    tccService: 'SystemPolicyAllFiles',
  },
};

export const PERMISSION_IDS = Object.keys(PERMISSIONS) as readonly PermissionId[];

export function isPermissionId(v: unknown): v is PermissionId {
  return typeof v === 'string' && Object.hasOwn(PERMISSIONS, v);
}

/** The step the flow is on, for the sheet and the guide. */
export type FlowStep =
  /** Granted, and in effect. */
  | 'done'
  /** Granted in System Settings, waiting for Bobble to reopen. */
  | 'restart'
  /** macOS's own dialog is up. */
  | 'macos-dialog'
  /** System Settings is open at the pane; Bobble is watching the switch. */
  | 'settings'
  /** The person said not now. */
  | 'declined';

/**
 * What to do when the person says yes: raise macOS's dialog, or go straight to
 * System Settings. Screen Recording's dialog is spent after its first showing,
 * and macOS reports "never asked" as `denied`, so whether Bobble has raised it
 * before (`askedBefore`, kept by main) decides.
 */
export function firstMove(
  id: PermissionId,
  state: PermissionState,
  askedBefore: boolean,
): 'dialog' | 'settings' {
  const info = PERMISSIONS[id];
  if (info.ask === 'settings-only') return 'settings';
  if (info.ask === 'dialog-once') return askedBefore ? 'settings' : 'dialog';
  if (info.ask === 'allow-dialog') return state === 'not-asked' ? 'dialog' : 'settings';
  return 'dialog';
}
