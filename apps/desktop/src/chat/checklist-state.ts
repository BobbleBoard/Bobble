/**
 * THE CHECKLIST'S PLACE (the user, 2026-11-23): pinned just above the latest working
 * block, with no big header; closed (its X), it says "Step N of M" at the top right
 * of the overview and lives in that panel instead.
 *
 * Whether it was closed is per chat and remembered across launches (a small map in
 * localStorage, keyed by the chat's session file); the words "Step N of M" come
 * from the plan the model keeps (`update_plan`).
 */
import { create } from 'zustand';
import type { PlanItem } from './harness-status';

const KEY = 'pd-checklist-closed-v1';
const MAX_CHATS = 200;

function load(): Record<string, true> {
  try {
    const raw = window.localStorage?.getItem(KEY);
    const v = raw === null || raw === undefined ? {} : (JSON.parse(raw) as unknown);
    return typeof v === 'object' && v !== null ? (v as Record<string, true>) : {};
  } catch {
    return {};
  }
}

function save(map: Record<string, true>): void {
  try {
    const keys = Object.keys(map);
    const kept = keys.length > MAX_CHATS ? keys.slice(-MAX_CHATS) : keys;
    window.localStorage?.setItem(
      KEY,
      JSON.stringify(Object.fromEntries(kept.map((k) => [k, true]))),
    );
  } catch {
    /* a full or missing store only forgets the choice */
  }
}

interface ChecklistPlaceState {
  /** Chats whose inline checklist the person closed (session file → true). */
  closed: Record<string, true>;
  close: (chat: string) => void;
  reopen: (chat: string) => void;
}

export const useChecklistPlace = create<ChecklistPlaceState>((set, get) => ({
  closed: typeof window === 'undefined' ? {} : load(),
  close: (chat) => {
    if (chat === '') return;
    const closed = { ...get().closed, [chat]: true as const };
    save(closed);
    set({ closed });
  },
  reopen: (chat) => {
    const { [chat]: _gone, ...rest } = get().closed;
    save(rest);
    set({ closed: rest });
  },
}));

/** Where the plan stands: which step is current, of how many, in words. */
export interface PlanProgress {
  /** 1-based: the step in progress, else the first not yet done, else the last. */
  readonly step: number;
  readonly total: number;
  readonly done: number;
  /** "Step 2 of 5", or "5 of 5 done" once every step is. */
  readonly words: string;
}

export function planProgress(plan: readonly PlanItem[] | null | undefined): PlanProgress | null {
  if (plan === null || plan === undefined || plan.length === 0) return null;
  const steps = plan.filter((p) => p.roadmap !== true);
  const list = steps.length > 0 ? steps : plan;
  const total = list.length;
  const done = list.filter((p) => p.status === 'done').length;
  if (done === total) return { step: total, total, done, words: `${total} of ${total} done` };
  const running = list.findIndex((p) => p.status === 'in_progress');
  const next = running !== -1 ? running : list.findIndex((p) => p.status !== 'done');
  const step = (next === -1 ? total - 1 : next) + 1;
  return { step, total, done, words: `Step ${step} of ${total}` };
}
