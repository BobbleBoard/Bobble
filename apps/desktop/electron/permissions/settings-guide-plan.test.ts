import { describe, expect, it } from 'vitest';
import { planGuide, type SettingsReading, type SettingsTarget } from './settings-guide-plan';

/* Frames from System Settings on macOS 27, read with the helper (2026-11-26). */
const F = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const at = (kind: SettingsTarget['kind'], frame = F(0, 0, 10, 10), extra = {}): SettingsTarget => ({
  kind,
  frame,
  visible: true,
  ...extra,
});
const reading = (over: Partial<SettingsReading>): SettingsReading => ({
  ok: true,
  running: true,
  window: true,
  front: true,
  blocked: false,
  frame: F(418, 103, 757, 625),
  onPane: false,
  targets: [],
  ...over,
});

describe('what to box in System Settings', () => {
  it('boxes nothing while a macOS dialog or sheet is up', () => {
    const p = planGuide(
      'full-disk-access',
      reading({ blocked: true, targets: [at('add')] }),
      false,
    );
    expect(p.boxes).toEqual([]);
    expect(p.say).toMatch(/does not point at macOS’s own dialogs/);
  });

  it('boxes nothing while System Settings is behind other windows', () => {
    expect(
      planGuide('full-disk-access', reading({ front: false, targets: [at('add')] }), false).boxes,
    ).toEqual([]);
  });

  it('on the Privacy & Security list, boxes the pane’s row', () => {
    const p = planGuide(
      'full-disk-access',
      reading({ title: 'Privacy & Security', targets: [at('navigator', F(687, 198, 468, 42))] }),
      false,
    );
    expect(p.boxes[0]?.label).toBe('Open Full Disk Access');
  });

  it('anywhere else (a link that landed on Network), boxes the search field', () => {
    const p = planGuide(
      'full-disk-access',
      reading({ title: 'Network', targets: [at('search')] }),
      false,
    );
    expect(p.boxes[0]?.label).toBe('Type “Full Disk Access”');
  });

  it('on the pane with Bobble off, boxes Bobble’s switch', () => {
    const p = planGuide(
      'screen-recording',
      reading({
        onPane: true,
        targets: [at('row'), at('toggle', F(1109, 316, 36, 16), { on: false }), at('add')],
      }),
      false,
    );
    expect(p.boxes).toHaveLength(1);
    expect(p.boxes[0]?.label).toBe('Switch on Bobble');
  });

  it('on the pane without Bobble, boxes +', () => {
    const p = planGuide(
      'full-disk-access',
      reading({ onPane: true, targets: [at('add'), at('remove')] }),
      false,
    );
    expect(p.boxes[0]?.label).toBe('Click +, then choose Bobble');
  });

  it('a switch that is on while Bobble lacks the grant is another copy’s: select, −, +', () => {
    const p = planGuide(
      'microphone',
      reading({
        onPane: true,
        targets: [at('row'), at('toggle', undefined, { on: true }), at('remove'), at('add')],
      }),
      false,
    );
    expect(p.boxes.map((b) => b.label)).toEqual([
      '1. Select Bobble',
      '2. Click −',
      '3. Click +, choose Bobble',
    ]);
  });

  it('in a list with no − or + (Microphone), sends the person to macOS’s own ask', () => {
    const p = planGuide(
      'microphone',
      reading({ onPane: true, targets: [at('row'), at('toggle', undefined, { on: true })] }),
      false,
    );
    expect(p.boxes.map((b) => b.label)).toEqual(['Another copy of Bobble']);
    expect(p.say).toMatch(/macOS will ask this one/);
  });

  it('the Override pane (macOS 27 Accessibility) boxes Bobble’s ⓘ', () => {
    const p = planGuide(
      'accessibility',
      reading({ onPane: true, targets: [at('details'), at('add')] }),
      false,
    );
    expect(p.boxes[0]?.label).toBe('Open Bobble’s details');
  });

  it('says done and points at nothing once Bobble has it, wherever Settings is', () => {
    const p = planGuide(
      'full-disk-access',
      reading({ title: 'Privacy & Security', targets: [at('navigator')] }),
      true,
    );
    expect(p.done).toBe(true);
    expect(p.boxes).toEqual([]);
  });

  it('says it is done once Bobble has it', () => {
    const p = planGuide(
      'full-disk-access',
      reading({ onPane: true, targets: [at('toggle', undefined, { on: true })] }),
      true,
    );
    expect(p.done).toBe(true);
  });

  it('without Accessibility it says so instead of guessing where to point', () => {
    const p = planGuide('accessibility', { ok: false, reason: 'no-accessibility' }, false);
    expect(p.boxes).toEqual([]);
    expect(p.say).toMatch(/once it has Accessibility/);
  });
});
