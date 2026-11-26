/**
 * STEPS — the checklist, once its inline copy in the thread was closed (the user,
 * 2026-11-23: closed, it shows "Step N of M" at the top right of the overview and
 * the checklist in that panel). First in the panel, so its readout is the panel's
 * top right; "Show in chat" puts it back above the working block.
 */
import { TaskChecklist } from '@bobble/ui';
import { planProgress, useChecklistPlace } from '../checklist-state';
import { planChecklistItems, useChatPlan } from '../InlineChecklist';
import { OverviewCard } from './OverviewCard';

export function StepsCard() {
  const { plan, closed, chat } = useChatPlan();
  const reopen = useChecklistPlace((s) => s.reopen);
  if (plan === null || !closed) return null;
  const progress = planProgress(plan);
  return (
    <OverviewCard
      title="Steps"
      testid="overview-steps"
      {...(progress !== null ? { meta: progress.words } : {})}
    >
      <TaskChecklist className="pd-overview-steps-list" items={planChecklistItems(plan)} />
      <button
        type="button"
        className="pd-overview-steps-back pd-focusable"
        data-testid="overview-steps-back"
        onClick={() => reopen(chat)}
      >
        Show in chat
      </button>
    </OverviewCard>
  );
}

/** The top bar's "Step N of M", beside the overview toggle, while the checklist is in the overview. */
export function useStepsReadout(): string | null {
  const { plan, closed } = useChatPlan();
  if (plan === null || !closed) return null;
  return planProgress(plan)?.words ?? null;
}
