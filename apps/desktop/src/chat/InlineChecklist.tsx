/**
 * THE CHECKLIST, IN THE THREAD (the user, 2026-11-23): "pin it just above the latest
 * working block with no big header". It used to sit pinned above the whole
 * transcript under a "Plan" title, far from the work it tracks. Now it stands
 * right over the working block it is about, as a plain list with a close button;
 * closed, it moves to the overview ("Step N of M" at its top right, the list in
 * a card there — OverviewStepsCard).
 */
import { IconClose, TaskChecklist, type TaskChecklistItem, type TaskState } from '@bobble/ui';
import { usePiStore } from '../state/pi-slice';
import { planProgress, useChecklistPlace } from './checklist-state';
import { type PlanItem, useHarnessStatus } from './harness-status';

/** A plan item's status (+ roadmap flag) as a checklist state. */
export function planTaskState(item: PlanItem): TaskState {
  if (item.roadmap === true && item.status !== 'done') return 'roadmap';
  if (item.status === 'in_progress') return 'in-progress';
  if (item.status === 'done') return 'done';
  return 'pending';
}

export function planChecklistItems(plan: readonly PlanItem[]): TaskChecklistItem[] {
  return plan.map((p) => ({ label: p.text, state: planTaskState(p) }));
}

/** The live chat's plan, and whether its inline checklist was closed. */
export function useChatPlan(): {
  plan: readonly PlanItem[] | null;
  closed: boolean;
  chat: string;
} {
  const plan = useHarnessStatus()?.plan ?? null;
  const chat = usePiStore((s) => s.session?.sessionFile ?? '');
  const closed = useChecklistPlace((s) => s.closed[chat] === true);
  return { plan: plan !== null && plan.length > 0 ? plan : null, closed, chat };
}

export function InlineChecklist() {
  const { plan, closed, chat } = useChatPlan();
  const close = useChecklistPlace((s) => s.close);
  if (plan === null || closed) return null;
  const progress = planProgress(plan);
  return (
    <div className="pd-inline-checklist" data-testid="inline-checklist">
      <TaskChecklist items={planChecklistItems(plan)} />
      <button
        type="button"
        className="pd-inline-checklist-close pd-focusable"
        aria-label="Move the checklist to the overview"
        title={
          progress !== null ? `${progress.words} · move to the overview` : 'Move to the overview'
        }
        data-testid="inline-checklist-close"
        onClick={() => close(chat)}
      >
        <IconClose size={12} />
      </button>
    </div>
  );
}
