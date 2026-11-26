/**
 * NAMED STEPS ON A CHAIN: the harness's step names (packages/harness
 * steps/step-labels.ts, published on `harness-steps`) laid over one chain's rows.
 *
 * The harness names runs of tool CALLS. A chain is calls and thoughts, so a
 * thought joins the step of the call it led to (the call after it); a thought
 * with no call after it stays with the step before. Calls the harness has not
 * named yet (its ask is still out, usually under a second) stay with the step
 * before them rather than flashing up as loose rows; calls before any named
 * step are loose rows, exactly as the chain drew them before.
 */
import type { ActivityGroup } from '@bobble/ui';
import { useMemo } from 'react';
import { usePiStore } from '../state/pi-slice';
import type { ActivityBlock } from './activity-mapping';

/** The status key the harness publishes the steps on. */
export const STEPS_STATUS_KEY = 'harness-steps';

/** One step as the harness publishes it. */
export interface HarnessStep {
  readonly id: string;
  readonly doing: string;
  readonly done: string;
  readonly calls: readonly string[];
}

/** Parse the published steps, tolerating absence and garbage. */
export function parseHarnessSteps(raw: string | undefined): HarnessStep[] {
  if (raw === undefined || raw.length === 0) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter(
      (s): s is HarnessStep =>
        typeof s === 'object' &&
        s !== null &&
        typeof (s as HarnessStep).id === 'string' &&
        typeof (s as HarnessStep).doing === 'string' &&
        typeof (s as HarnessStep).done === 'string' &&
        Array.isArray((s as HarnessStep).calls),
    );
  } catch {
    return [];
  }
}

/** The live chat's named steps. */
export function useHarnessSteps(): HarnessStep[] {
  const raw = usePiStore((s) => s.extensionStatus[STEPS_STATUS_KEY]);
  return useMemo(() => parseHarnessSteps(raw), [raw]);
}

/**
 * The named steps over one chain's blocks, as indices into those blocks; undefined
 * when no call in the chain belongs to a step (the chain draws its flat list).
 */
export function chainGroups(
  blocks: readonly ActivityBlock[],
  steps: readonly HarnessStep[],
): ActivityGroup[] | undefined {
  if (steps.length === 0) return undefined;
  const stepOf = new Map<string, HarnessStep>();
  for (const s of steps) for (const c of s.calls) stepOf.set(c, s);

  // Each block's step: a call its own (or the one before it, when unnamed yet);
  // a thought the step of the next call.
  const owner: (HarnessStep | undefined)[] = new Array(blocks.length).fill(undefined);
  let before: HarnessStep | undefined;
  blocks.forEach((b, i) => {
    if (b.type !== 'toolCall') return;
    const s = stepOf.get(b.id) ?? before;
    owner[i] = s;
    if (s !== undefined) before = s;
  });
  if (!owner.some((o) => o !== undefined)) return undefined;
  let next: HarnessStep | undefined;
  let nextSeen = false;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (b?.type === 'toolCall') {
      next = owner[i];
      nextSeen = true;
    } else if (nextSeen) {
      owner[i] = next;
    }
  }
  // Thoughts after the last call: the step before them.
  let last: HarnessStep | undefined;
  for (let i = 0; i < blocks.length; i++) {
    if (owner[i] !== undefined) last = owner[i];
    else if (blocks[i]?.type === 'thinking' && last !== undefined) {
      const later = blocks.slice(i).some((b) => b.type === 'toolCall');
      if (!later) owner[i] = last;
    }
  }

  // Runs of the same step, in order. A step that shows up again later in the
  // chain (it cannot, from the harness's reducer, but a name can repeat) is a
  // new run with its own id.
  const groups: ActivityGroup[] = [];
  const from: HarnessStep[] = [];
  owner.forEach((s, i) => {
    if (s === undefined) return;
    const cur = groups.at(-1);
    if (cur !== undefined && from.at(-1) === s && cur.indices.at(-1) === i - 1) {
      (cur.indices as number[]).push(i);
      return;
    }
    const seen = from.filter((f) => f === s).length;
    groups.push({
      id: seen === 0 ? s.id : `${s.id}#${seen}`,
      doing: s.doing,
      done: s.done,
      indices: [i],
    });
    from.push(s);
  });
  return groups.length === 0 ? undefined : groups;
}
