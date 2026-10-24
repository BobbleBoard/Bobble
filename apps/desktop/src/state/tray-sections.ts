/**
 * THE BELL'S SECTIONS — what goes under which head, in what order, and which
 * heads can fold. Pure, so the grouping is tested without a window; TaskTray
 * only draws it.
 *
 * The user (2026-10-23): "the bell button in the top left should contain
 * sections w/ arrows, eg. a grey bar that says Downloads, in slightly bigger
 * text, and then a down arrow> (if there's too much) that collapses/expands
 * downloads and then maybe alerts or needs input etc."
 *
 * What needs you comes first: a question waiting, then a task that went wrong
 * (Alerts), then the tasks still going or done, then downloads and loads.
 */
import type { TrayNotice } from './download-tray';
import type { TrayTask } from './task-tray';
import type { TransferRow } from './tray-transfers';

export type TraySectionId = 'needs-input' | 'alerts' | 'tasks' | 'downloads' | 'loading';

const TITLE: Record<TraySectionId, string> = {
  'needs-input': 'Needs your input',
  alerts: 'Alerts',
  tasks: 'Tasks',
  downloads: 'Downloads',
  loading: 'Loading',
};

/** More rows than this and the head gets the arrow that folds the section. */
export const FOLD_AFTER = 3;

export interface TraySection {
  readonly id: TraySectionId;
  readonly title: string;
  readonly tasks: readonly TrayTask[];
  readonly transfers: readonly TransferRow[];
  readonly notices: readonly TrayNotice[];
  /** Every row under the head. */
  readonly count: number;
  readonly foldable: boolean;
}

/** The sections with something in them, in the order they are shown. */
export function traySections(input: {
  rows: readonly TrayTask[];
  transfers: readonly TransferRow[];
  notices: readonly TrayNotice[];
}): TraySection[] {
  const { rows, transfers, notices } = input;
  const groups: [TraySectionId, TrayTask[], TransferRow[], TrayNotice[]][] = [
    ['needs-input', rows.filter((r) => r.state === 'needs-input'), [], []],
    ['alerts', rows.filter((r) => r.state === 'failed'), [], []],
    ['tasks', rows.filter((r) => r.state === 'running' || r.state === 'done'), [], []],
    // A refused download stays with the downloads: "Not downloaded · Qwen3.5
    // 27B" says what it is about there, beside the ones still going.
    ['downloads', [], transfers.filter((t) => t.section === 'downloads'), [...notices]],
    ['loading', [], transfers.filter((t) => t.section === 'loading'), []],
  ];
  return groups
    .map(([id, tasks, rowsOfTransfers, sectionNotices]) => {
      const count = tasks.length + rowsOfTransfers.length + sectionNotices.length;
      return {
        id,
        title: TITLE[id],
        tasks,
        transfers: rowsOfTransfers,
        notices: sectionNotices,
        count,
        foldable: count > FOLD_AFTER,
      };
    })
    .filter((s) => s.count > 0);
}
