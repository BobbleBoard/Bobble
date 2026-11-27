/**
 * WHAT TO BOX IN SYSTEM SETTINGS, FROM WHAT IS THERE NOW.
 *
 * Pure: the helper's reading of System Settings (`settingsGuide`, pi-mac
 * SettingsGuide.swift) and whether Bobble has the permission in, boxes to draw
 * out. One step at a time, the next click only:
 *
 *   not on the pane   → its row in Privacy & Security, else the sidebar's
 *                       Privacy & Security, else the search field ("type …");
 *   on the pane       → Bobble's switch when off; ⓘ for Bobble on the Override
 *                       pane; + when Bobble is not listed; when Bobble's switch
 *                       is on and Bobble still does not have it, it is a grant
 *                       for another copy (older or a test build): −, then +.
 *
 * Nothing at all while anything modal is up (a sheet, a password prompt) or
 * System Settings is not in front: the person's own dialogs are never drawn on.
 */
import type { PermissionId } from './catalog';

/** The pane's names, newest first. macOS 27 moved Accessibility under "System & App Protection Override". */
export const SETTINGS_PANES: Readonly<Record<PermissionId, readonly string[]>> = {
  accessibility: ['System & App Protection Override', 'Accessibility'],
  'screen-recording': ['Screen & System Audio Recording', 'Screen Recording'],
  microphone: ['Microphone'],
  automation: ['Automation'],
  'full-disk-access': ['Full Disk Access'],
};

export interface Frame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SettingsTarget {
  readonly kind:
    | 'sidebar'
    | 'navigator'
    | 'details'
    | 'add'
    | 'remove'
    | 'toggle'
    | 'row'
    | 'search';
  readonly frame: Frame;
  readonly visible: boolean;
  readonly on?: boolean;
}

export interface SettingsReading {
  readonly ok: boolean;
  readonly reason?: string;
  readonly running?: boolean;
  readonly window?: boolean;
  readonly front?: boolean;
  readonly blocked?: boolean;
  readonly title?: string;
  readonly frame?: Frame;
  readonly onPane?: boolean;
  readonly targets?: readonly SettingsTarget[];
}

export interface GuideBox {
  /** Which element: the native overlay follows it every display frame (pi-mac GuideBoxes.swift). */
  readonly kind: SettingsTarget['kind'];
  readonly frame: Frame;
  readonly label: string;
  /** Points of room around the element. */
  readonly pad: number;
}

export interface GuidePlan {
  /** Boxes to draw now (empty: draw nothing). */
  readonly boxes: readonly GuideBox[];
  /** One line for the guide panel: what to do next, or why nothing is boxed. */
  readonly say: string;
  readonly done: boolean;
}

const pad = (f: Frame, by = 4): Frame => ({
  x: f.x - by,
  y: f.y - by,
  w: f.w + by * 2,
  h: f.h + by * 2,
});

export function planGuide(
  id: PermissionId,
  r: SettingsReading,
  granted: boolean,
  appName = 'Bobble',
): GuidePlan {
  const pane = SETTINGS_PANES[id][0] ?? '';
  if (!r.ok) {
    return {
      boxes: [],
      say:
        r.reason === 'no-accessibility'
          ? 'Bobble can point at the right place once it has Accessibility. Until then, follow the steps above.'
          : 'Bobble cannot read System Settings right now. Follow the steps above.',
      done: false,
    };
  }
  if (r.running !== true || r.window !== true) {
    return { boxes: [], say: 'Open System Settings to be guided.', done: false };
  }
  if (granted) {
    return { boxes: [], say: `${appName} is on. You can close System Settings.`, done: true };
  }
  if (r.blocked === true) {
    return {
      boxes: [],
      say: 'A macOS dialog is open. Read it and choose for yourself; Bobble does not point at macOS’s own dialogs.',
      done: false,
    };
  }
  if (r.front !== true) {
    return {
      boxes: [],
      say: 'Bring System Settings to the front to see where to click.',
      done: false,
    };
  }
  const t = r.targets ?? [];
  const find = (kind: SettingsTarget['kind']) => t.find((x) => x.kind === kind && x.visible);

  if (r.onPane !== true) {
    const nav = find('navigator');
    if (nav !== undefined)
      return {
        boxes: [{ kind: nav.kind, pad: 4, frame: pad(nav.frame), label: `Open ${pane}` }],
        say: `Click ${pane}.`,
        done: false,
      };
    const side = find('sidebar');
    if (side !== undefined) {
      return {
        boxes: [
          { kind: side.kind, pad: 4, frame: pad(side.frame), label: 'Open Privacy & Security' },
        ],
        say: `Click Privacy & Security, then ${pane}.`,
        done: false,
      };
    }
    const search = find('search');
    if (search !== undefined) {
      return {
        boxes: [{ kind: search.kind, pad: 4, frame: pad(search.frame), label: `Type “${pane}”` }],
        say: `Type “${pane}” in the search field, then pick it.`,
        done: false,
      };
    }
    return { boxes: [], say: `Find ${pane} under Privacy & Security.`, done: false };
  }

  const toggle = t.find((x) => x.kind === 'toggle');
  const details = find('details');
  const add = find('add');
  const remove = find('remove');
  const row = t.find((x) => x.kind === 'row');

  if (toggle !== undefined && toggle.on !== true) {
    if (!toggle.visible)
      return { boxes: [], say: `Scroll the list to ${appName}, then switch it on.`, done: false };
    return {
      boxes: [
        { kind: toggle.kind, pad: 4, frame: pad(toggle.frame), label: `Switch on ${appName}` },
      ],
      say: `Switch on ${appName}.`,
      done: false,
    };
  }
  if (toggle !== undefined && toggle.on === true) {
    // On in the list, yet Bobble does not have it: the switch is another copy's
    // (an older or test build listed under the same name).
    if (remove === undefined || add === undefined) {
      // A list with no − and + (Microphone, Camera): only macOS's own ask adds this copy.
      return {
        boxes:
          row?.visible === true
            ? [
                {
                  kind: row.kind,
                  pad: 4,
                  frame: pad(row.frame),
                  label: `Another copy of ${appName}`,
                },
              ]
            : [],
        say: `That switch is for another copy of ${appName}. Click “On, but still not working?” below and macOS will ask this one.`,
        done: false,
      };
    }
    const boxes: GuideBox[] = [];
    if (row?.visible === true)
      boxes.push({ kind: row.kind, pad: 4, frame: pad(row.frame), label: `1. Select ${appName}` });
    boxes.push({ kind: remove.kind, pad: 6, frame: pad(remove.frame, 6), label: '2. Click −' });
    boxes.push({
      kind: add.kind,
      pad: 6,
      frame: pad(add.frame, 6),
      label: `3. Click +, choose ${appName}`,
    });
    return {
      boxes,
      say: `This ${appName} is switched on for another copy (an older or test build). Select it, click −, then click + and choose ${appName} in Applications.`,
      done: false,
    };
  }
  if (details !== undefined) {
    return {
      boxes: [
        {
          kind: details.kind,
          pad: 6,
          frame: pad(details.frame, 6),
          label: `Open ${appName}’s details`,
        },
      ],
      say: `Click ⓘ beside ${appName}, then follow macOS’s own steps.`,
      done: false,
    };
  }
  if (add !== undefined) {
    return {
      boxes: [
        {
          kind: add.kind,
          pad: 6,
          frame: pad(add.frame, 6),
          label: `Click +, then choose ${appName}`,
        },
      ],
      say: `${appName} is not in the list. Click +, choose ${appName} in Applications, and click Open.`,
      done: false,
    };
  }
  return {
    boxes: [],
    say: `${appName} is not in this list yet. macOS adds it when Bobble asks; use “Ask again” in Bobble.`,
    done: false,
  };
}
