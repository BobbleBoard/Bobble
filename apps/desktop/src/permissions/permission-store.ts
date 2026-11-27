/**
 * The permission sheet's state: which permission it is asking about, why, and
 * how far the flow has got. Opened two ways:
 *   - by main, when something the person asked for needs a permission
 *     (`permissions:ask`, answered with `permissions:answer`);
 *   - by the renderer, from any Grant or Fix button (`askForPermission`).
 */
import { create } from 'zustand';
import type { FlowStep, PermissionId, PermissionState } from '../../electron/permissions/catalog';
import type { PermissionStatus } from '../../electron/permissions/permissions-contract';

export type SheetPhase =
  /** The question, with yes and no. */
  | 'ask'
  /** macOS's own dialog is up (or about to be). */
  | 'macos'
  /** System Settings is open at the pane; the guide is beside it. */
  | 'settings'
  /** On, and counts after a restart. */
  | 'restart'
  /** On. */
  | 'done';

export interface SheetRequest {
  readonly id: PermissionId;
  readonly context?: string;
  readonly app?: string;
  /** Set when main asked: it is waiting for the answer. */
  readonly requestId?: string;
}

/** The sheet as shown: every ask from main that it answers. */
type OpenSheet = Omit<SheetRequest, 'requestId'> & {
  readonly requestIds: readonly string[];
  readonly phase: SheetPhase;
};

interface PermissionStore {
  readonly sheet: OpenSheet | null;
  readonly states: Partial<Record<PermissionId, PermissionStatus>>;
  /** Each pane's name on this Mac. */
  readonly panes: Partial<Record<PermissionId, string>>;
  open(req: SheetRequest): void;
  setPhase(phase: SheetPhase): void;
  close(): void;
  refresh(): Promise<void>;
  applyChange(id: PermissionId, state: PermissionState, step: FlowStep): void;
}

const bridge = (): Window['piDesktop'] | undefined =>
  typeof window === 'undefined' ? undefined : window.piDesktop;

function phaseFor(step: FlowStep): SheetPhase {
  if (step === 'done') return 'done';
  if (step === 'restart') return 'restart';
  if (step === 'settings') return 'settings';
  return 'macos';
}

function answerAll(ids: readonly string[], answer: 'yes' | 'no'): void {
  for (const requestId of ids) {
    void bridge()
      ?.invoke('permissions:answer', { requestId, answer })
      .catch(() => undefined);
  }
}

export const usePermissionStore = create<PermissionStore>((set, get) => ({
  sheet: null,
  states: {},
  panes: {},
  open(req) {
    const cur = get().sheet;
    const { requestId, ...rest } = req;
    // Another ask for the permission already on screen joins that sheet.
    if (cur !== null && cur.id === req.id) {
      if (requestId !== undefined)
        set({ sheet: { ...cur, requestIds: [...cur.requestIds, requestId] } });
      return;
    }
    // A different permission: the open one's unanswered asks are a "not now".
    if (cur !== null && cur.phase === 'ask') answerAll(cur.requestIds, 'no');
    set({
      sheet: { ...rest, requestIds: requestId !== undefined ? [requestId] : [], phase: 'ask' },
    });
    void get().refresh();
  },
  setPhase(phase) {
    const cur = get().sheet;
    if (cur !== null) set({ sheet: { ...cur, phase } });
  },
  close() {
    const cur = get().sheet;
    // Closing an unanswered question from main is a "not now".
    if (cur !== null && cur.phase === 'ask') answerAll(cur.requestIds, 'no');
    set({ sheet: null });
  },
  async refresh() {
    const b = bridge();
    if (b === undefined) return;
    try {
      const r = await b.invoke('permissions:status', undefined);
      set({ states: r.states, panes: r.panes });
    } catch {
      /* the sheet still works from what it has */
    }
  },
  applyChange(id, state, step) {
    set((s) => ({
      states: { ...s.states, [id]: { state, restartPending: step === 'restart' } },
      sheet:
        s.sheet !== null && s.sheet.id === id && s.sheet.phase !== 'ask'
          ? { ...s.sheet, phase: phaseFor(step) }
          : s.sheet,
    }));
  },
}));

/** Any Grant / Turn on / Fix button: put the sheet up for this permission. */
export function askForPermission(
  id: PermissionId,
  opts: { context?: string; app?: string } = {},
): void {
  usePermissionStore.getState().open({ id, ...opts });
}

/**
 * "On, but not working": System Settings at the pane with the guide, and the
 * sheet at the step that offers to forget a grant made for an older copy.
 */
export function fixPermission(id: PermissionId): void {
  usePermissionStore.setState({ sheet: { id, requestIds: [], phase: 'settings' } });
  void bridge()
    ?.invoke('permissions:open-settings', { id })
    .catch(() => undefined);
}

/** I'm stuck: boxes over System Settings on the next click. */
export function guideMe(id: PermissionId): void {
  void bridge()
    ?.invoke('permissions:guide', { id, on: true })
    .catch(() => undefined);
}

/** The person said yes: tell main, then follow the flow it reports. */
export async function startGrant(): Promise<void> {
  const st = usePermissionStore.getState();
  const sheet = st.sheet;
  const b = bridge();
  if (sheet === null || b === undefined) return;
  answerAll(sheet.requestIds, 'yes');
  st.setPhase('macos');
  try {
    const r = await b.invoke('permissions:start', {
      id: sheet.id,
      ...(sheet.app !== undefined ? { app: sheet.app } : {}),
    });
    usePermissionStore.getState().setPhase(phaseFor(r.step));
  } catch {
    usePermissionStore.getState().setPhase('settings');
  }
}

let wired = false;
/** Listen for main's asks and changes. Called once from the sheet. */
export function wirePermissionEvents(): void {
  const b = bridge();
  if (wired || b === undefined) return;
  wired = true;
  b.onEvent('permissions:ask', (p) => {
    usePermissionStore.getState().open({
      id: p.id,
      requestId: p.requestId,
      ...(p.context !== undefined ? { context: p.context } : {}),
      ...(p.app !== undefined ? { app: p.app } : {}),
    });
  });
  b.onEvent('permissions:changed', (p) => {
    usePermissionStore.getState().applyChange(p.id, p.state, p.step);
  });
}

// E2E hook (the ?piE2E=1 opt-in every store hook uses): put the sheet up and read it.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  window.__perm_store = () => usePermissionStore;
}
