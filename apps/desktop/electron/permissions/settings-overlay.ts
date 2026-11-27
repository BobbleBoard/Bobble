/**
 * "GUIDE ME": BOXES OVER SYSTEM SETTINGS, WHERE TO CLICK NEXT.
 *
 * Only when the person asks (Guide me / I'm stuck in the guide panel or the
 * sheet). Two halves:
 *
 *   - here, every 320 ms: read System Settings (pi-mac `settingsGuide`) and let
 *     settings-guide-plan.ts decide WHICH element to box and what to say;
 *   - in the native overlay process (pi-mac GuideBoxes.swift): the box itself,
 *     re-read from its live element and moved on every display refresh
 *     (120 Hz here), with no animation. The user (2026-11-26): "can the box
 *     track the button in realtime (~120 fps) so there's no visible lag? it
 *     currently has a lot of jitter" — the first cut drew the box in a web page
 *     refreshed every 320 ms with a CSS transition.
 *
 * What it never does, by design and as the user asked:
 *   - draw while a sheet, a second window or the password prompt is up: macOS's
 *     own permission dialogs are the person's to read, unmarked;
 *   - click, press or change anything in System Settings: it only reads;
 *   - take a click: the panel ignores the mouse.
 */
import { macHelperRequest } from '../mac/mac-agent';
import { macOverlay } from '../mac/overlay-controller';
import type { PermissionId } from './catalog';
import {
  type GuidePlan,
  planGuide,
  SETTINGS_PANES,
  type SettingsReading,
} from './settings-guide-plan';

const TICK_MS = 320;
const GIVE_UP_MS = 10 * 60_000;

interface Run {
  readonly id: PermissionId;
  readonly timer: NodeJS.Timeout;
  readonly until: number;
  /** The boxes the overlay holds now, as a key: pushed only when they change. */
  shown: string;
  busy: boolean;
}

let run: Run | null = null;

export function isGuiding(id?: PermissionId): boolean {
  return run !== null && (id === undefined || run.id === id);
}

export function stopGuiding(): void {
  if (run === null) return;
  clearInterval(run.timer);
  run = null;
  void macOverlay.guideBoxes({ boxes: [], panes: [], app: 'Bobble' });
}

/**
 * Start pointing. `onPlan` hears every step (the panel shows its words and sits
 * beside System Settings' window).
 */
export function startGuiding(
  id: PermissionId,
  granted: () => boolean,
  onPlan: (plan: GuidePlan, settingsFrame: SettingsReading['frame']) => void,
): void {
  stopGuiding();
  const timer = setInterval(() => void tick(), TICK_MS);
  timer.unref?.();
  run = { id, timer, until: Date.now() + GIVE_UP_MS, shown: '', busy: false };
  const panes = SETTINGS_PANES[id];

  async function tick(): Promise<void> {
    const r = run;
    if (r === null || r.busy) return;
    if (Date.now() > r.until) {
      stopGuiding();
      return;
    }
    r.busy = true;
    try {
      let reading: SettingsReading;
      try {
        reading = await macHelperRequest<SettingsReading>('settingsGuide', {
          panes,
          app: 'Bobble',
        });
      } catch {
        reading = { ok: false, reason: 'helper' };
      }
      if (run !== r) return;
      const plan = planGuide(id, reading, granted());
      // The overlay follows the elements itself; tell it only when WHICH ones change.
      const boxes = plan.boxes.map((b) => ({ kind: b.kind, label: b.label, pad: b.pad }));
      const key = JSON.stringify(boxes);
      if (key !== r.shown) {
        r.shown = key;
        await macOverlay.guideBoxes({ boxes, panes, app: 'Bobble' });
      }
      onPlan(plan, reading.frame);
      if (plan.done) setTimeout(() => run === r && stopGuiding(), 2500);
    } finally {
      r.busy = false;
    }
  }
  void tick();
}
