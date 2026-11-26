/**
 * THE PERMISSION MODES, IN THE APP'S WORDS (the user, 2026-11-23: permission mode in
 * the bottom bar, like Claude's menu: Auto · Manual · Accept edits · Plan · Bypass,
 * numbered, one line each). One list, read by the bottom-bar menu, the overview's
 * Environment row and Settings → Agent, so the three never name a mode differently.
 * The harness's own names are on the left (packages/harness permissions/modes.ts).
 */
import type { PermissionMode } from '../../electron/settings/settings-contract';

export interface PermissionChoice {
  readonly mode: PermissionMode;
  /** The menu's name for it. */
  readonly name: string;
  /** What it does, in one line. */
  readonly line: string;
}

export const PERMISSION_CHOICES: readonly PermissionChoice[] = [
  { mode: 'reviewer', name: 'Auto', line: 'Asks before risky commands' },
  { mode: 'review-all', name: 'Manual', line: 'Asks before every action' },
  { mode: 'accept-edits', name: 'Accept edits', line: 'Edits files freely, asks before commands' },
  { mode: 'plan', name: 'Plan', line: 'Reads and plans, changes nothing' },
  { mode: 'bypass', name: 'Bypass', line: 'Runs everything without asking' },
];

export function permissionChoice(mode: PermissionMode): PermissionChoice {
  return (
    PERMISSION_CHOICES.find((c) => c.mode === mode) ?? (PERMISSION_CHOICES[0] as PermissionChoice)
  );
}
