/**
 * Child-agent transcripts (MP2). Each app-owned child pi instance (a subagent or
 * role — see electron/pi/child-agents.ts) streams its events to the renderer over
 * `pi:child-event`, tagged with childId. We fold each child's events through the
 * SAME event router + fold primitives the main chat uses, into a per-child
 * `ChatMsg[]` — so a child renders through the identical ChatThread, not a copy.
 *
 * One router per childId (the router is stateful — it tracks the live turn), and
 * one entry per child in this store. A viewer (the nested sidebar dropdown, MP3)
 * reads `children[childId].messages` and renders it exactly like a chat.
 */
import {
  type ChatMsg,
  type ContentBlock,
  createEventRouter,
  type EventRouter,
  type StoreSink,
} from '@bobble/engine';
import { noteStepStart } from '@bobble/ui';
import { create } from 'zustand';
import {
  adoptFinalText,
  appendOrMergeBlock,
  mutateAssistant,
  upsertToolResultMsg,
} from './transcript-fold';

/** Whether to expose the E2E store hook (probes read the folded transcript). */
const IS_E2E =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E');

export interface ChildAgentEntry {
  childId: string;
  parentId: string;
  title: string;
  /** The child's transcript, folded from its event stream — a real ChatMsg[]. */
  messages: ChatMsg[];
  /** True between the child's agent_start and agent_end (drives the spinner). */
  running: boolean;
  /**
   * The calls executing right now. Without it every call with no result yet
   * read as written-but-not-started — "Queued", no spinner, no clock — so a
   * subagent's or a corp role's running command sat still (the user,
   * 2026-10-25: "timer must actually go and be correct").
   */
  runningToolCalls?: readonly string[];
  /**
   * The one-word lifecycle the situation room shows for this agent — "queued",
   * "working", "waiting", "done", "blocked", "stopped".
   *
   * The user: "that small text that shows 'queued' 'working', 'waiting' or 'error'
   * should show as such in the left sidebar aswell." The sidebar and the
   * situation room were describing the same agents with different vocabularies
   * (one had a dot, the other had a word), so the two panes could disagree about
   * whether anything was happening. Absent for a plain subagent, which has no
   * org-chart state of its own — the spinner still speaks for it.
   */
  statusLabel?: string;
}

interface ChildAgentState {
  children: Record<string, ChildAgentEntry>;
  /** The child whose transcript is being VIEWED (the nested dropdown selection),
   * or null when the main chat is shown. Cleared on a main-chat switch. */
  viewedChildId: string | null;
  /** Child ids that FINISHED while not being viewed — a blue "done" dot sits on
   * their sidebar row until the user opens them (mirrors the main-chat unread). */
  unread: Record<string, true>;
  setViewedChild(childId: string | null): void;
  /** Create the entry if absent (idempotent — never clobbers an existing title).
   * When `goal` is given, seed the child's opening USER bubble with it (the app
   * drives the goal via bridge.prompt, so it never arrives as a folded event). */
  ensureChild(childId: string, parentId: string, title: string, goal?: string): void;
  removeChild(childId: string): void;
  updateMessages(childId: string, mutate: (m: ChatMsg[]) => ChatMsg[]): void;
  replaceMessages(childId: string, messages: ChatMsg[]): void;
  setRunning(childId: string, running: boolean): void;
  /** The calls executing now (see ChildAgentEntry.runningToolCalls). */
  setRunningToolCalls(childId: string, ids: readonly string[]): void;
  /** Mirror the org-chart lifecycle word onto the sidebar row. No-ops when
   * unchanged, so the corp bridge can call it on every store tick. */
  setStatusLabel(childId: string, statusLabel: string | undefined): void;
}

export const useChildAgentStore = create<ChildAgentState>()((set) => ({
  children: {},
  viewedChildId: null,
  unread: {},
  // Selecting a child both views it AND clears its finished dot.
  setViewedChild: (childId) =>
    set((s) => {
      if (childId === null) return { viewedChildId: null };
      if (s.unread[childId] === undefined) return { viewedChildId: childId };
      const unread = { ...s.unread };
      delete unread[childId];
      return { viewedChildId: childId, unread };
    }),
  ensureChild: (childId, parentId, title, goal) =>
    set((s) =>
      s.children[childId] !== undefined
        ? {}
        : {
            children: {
              ...s.children,
              [childId]: {
                childId,
                parentId,
                title,
                // Seed the goal as the opening user turn so a viewed child reads
                // like a real chat (prompt bubble → thinking → tools → answer).
                messages:
                  goal !== undefined && goal.trim().length > 0
                    ? [{ kind: 'user', id: `${childId}:goal`, text: goal, timestamp: Date.now() }]
                    : [],
                running: true,
              },
            },
          },
    ),
  removeChild: (childId) =>
    set((s) => {
      if (s.children[childId] === undefined) return {};
      const next = { ...s.children };
      delete next[childId];
      const unread = { ...s.unread };
      delete unread[childId];
      return { children: next, unread };
    }),
  updateMessages: (childId, mutate) =>
    set((s) => {
      const c = s.children[childId];
      if (c === undefined) return {};
      return { children: { ...s.children, [childId]: { ...c, messages: mutate(c.messages) } } };
    }),
  replaceMessages: (childId, messages) =>
    set((s) => {
      const c = s.children[childId];
      if (c === undefined) return {};
      return { children: { ...s.children, [childId]: { ...c, messages } } };
    }),
  setRunning: (childId, running) =>
    set((s) => {
      const c = s.children[childId];
      if (c === undefined) return {};
      const children = { ...s.children, [childId]: { ...c, running } };
      // Finished while the user was looking elsewhere → leave a blue "done" dot.
      if (!running && c.running && s.viewedChildId !== childId) {
        return { children, unread: { ...s.unread, [childId]: true } };
      }
      return { children };
    }),
  setRunningToolCalls: (childId, ids) =>
    set((s) => {
      const c = s.children[childId];
      if (c === undefined) return {};
      const was = c.runningToolCalls ?? [];
      if (was.length === ids.length && was.every((id, i) => id === ids[i])) return {};
      return { children: { ...s.children, [childId]: { ...c, runningToolCalls: ids } } };
    }),
  setStatusLabel: (childId, statusLabel) =>
    set((s) => {
      const c = s.children[childId];
      if (c === undefined || c.statusLabel === statusLabel) return {};
      return { children: { ...s.children, [childId]: { ...c, statusLabel } } };
    }),
}));

/** Child agents grouped by their parent chat id (sidebar dropdown source). */
export function childrenOf(parentId: string): ChildAgentEntry[] {
  const all = useChildAgentStore.getState().children;
  return Object.values(all).filter((c) => c.parentId === parentId);
}

/** Reactive: child agents grouped by parent chat id (the nested-dropdown source). */
export function useChildrenByParent(): Map<string, ChildAgentEntry[]> {
  const children = useChildAgentStore((s) => s.children);
  const byParent = new Map<string, ChildAgentEntry[]>();
  for (const c of Object.values(children)) {
    const arr = byParent.get(c.parentId);
    if (arr === undefined) byParent.set(c.parentId, [c]);
    else arr.push(c);
  }
  return byParent;
}

/**
 * A StoreSink for ONE child that folds the router's callbacks into that child's
 * transcript. The transcript callbacks mirror pi-slice's createPiSink exactly
 * (shared fold primitives); the rest (status/ui/widgets/artifacts) are no-ops —
 * a viewed child renders its thread; those concerns belong to the main chat.
 */
export function makeChildSink(childId: string): StoreSink {
  const store = useChildAgentStore;
  const upd = (mutate: (m: ChatMsg[]) => ChatMsg[]) =>
    store.getState().updateMessages(childId, mutate);
  const noop = (): void => {};
  return {
    agentStart: () => store.getState().setRunning(childId, true),
    agentEnd: () => {
      store.getState().setRunning(childId, false);
      // An ended turn has nothing executing, whatever never reported back.
      store.getState().setRunningToolCalls(childId, []);
    },
    beginAssistantTurn: (id) =>
      upd((msgs) => [
        ...msgs,
        { kind: 'assistant', id, blocks: [], timestamp: Date.now(), isStreaming: true },
      ]),
    endTurn: (id, stopReason, message) =>
      upd((msgs) =>
        mutateAssistant(msgs, id, (m) => ({
          ...m,
          blocks: adoptFinalText(m.blocks, message?.content),
          isStreaming: false,
          stopReason,
          errorMessage: message?.errorMessage,
          model: message?.model ?? m.model,
          provider: message?.provider ?? m.provider,
          usage: message?.usage ?? m.usage,
        })),
      ),
    appendTextDelta: (id, delta) => upd((msgs) => appendOrMergeBlock(msgs, id, 'text', delta)),
    appendThinkingDelta: (id, delta) =>
      upd((msgs) => appendOrMergeBlock(msgs, id, 'thinking', delta)),
    // The provider started the message over (a stalled request sent again).
    resetAssistantBlocks: (id) =>
      upd((msgs) => mutateAssistant(msgs, id, (m) => ({ ...m, blocks: [] }))),
    beginToolCall: (id, call) =>
      upd((msgs) => mutateAssistant(msgs, id, (m) => ({ ...m, blocks: [...m.blocks, call] }))),
    appendToolCallArgs: (id, callId, argsDelta) =>
      upd((msgs) =>
        mutateAssistant(msgs, id, (m) => ({
          ...m,
          blocks: m.blocks.map((b: ContentBlock) =>
            b.type === 'toolCall' && b.id === callId
              ? { ...b, argsText: (b.argsText ?? '') + argsDelta }
              : b,
          ),
        })),
      ),
    finalizeToolCall: (id, callId, toolCall) =>
      upd((msgs) =>
        mutateAssistant(msgs, id, (m) => ({
          ...m,
          blocks: m.blocks.map((b: ContentBlock) =>
            b.type === 'toolCall' && b.id === callId
              ? { ...b, name: toolCall.name, arguments: toolCall.arguments }
              : b,
          ),
        })),
      ),
    upsertToolResult: (result) => {
      upd((msgs) => upsertToolResultMsg(msgs, result));
      const running = store.getState().children[childId]?.runningToolCalls ?? [];
      store.getState().setRunningToolCalls(
        childId,
        running.filter((id) => id !== result.toolCallId),
      );
    },
    // A full snapshot replaces the transcript; but a fresh child's snapshot may
    // omit the app-driven goal prompt, so keep the seeded opening user bubble if
    // the incoming set has no user turn of its own.
    setMessages: (messages) => {
      const seed = store.getState().children[childId]?.messages[0];
      const next =
        seed?.kind === 'user' && !messages.some((m) => m.kind === 'user')
          ? [seed, ...messages]
          : messages;
      store.getState().replaceMessages(childId, next);
    },
    // When a call starts, so its row's clock is the call's even in a chat
    // opened later (activity-chain noteStepStart).
    toolExecutionStart: (callId) => {
      noteStepStart(callId);
      const running = store.getState().children[childId]?.runningToolCalls ?? [];
      if (!running.includes(callId)) {
        store.getState().setRunningToolCalls(childId, [...running, callId]);
      }
    },
    // Not modelled for a viewed child (its thread is what matters):
    toolExecutionUpdate: noop,
    setAgentStatus: noop,
    sessionChanged: noop,
    notify: noop,
    uiRequest: noop,
    resolveUiRequest: noop,
    setExtensionStatus: noop,
    setWidget: noop,
    setTitle: noop,
    setComposerText: noop,
    artifactCandidate: noop,
  };
}

/**
 * Subscribe to the child-event wire and fold each child's stream into its own
 * transcript. One EventRouter per childId (the router is stateful). Call once at
 * app init (beside connectPi); returns an unsubscribe.
 */
export function connectChildAgents(): () => void {
  const routers = new Map<string, EventRouter>();
  if (IS_E2E && typeof window !== 'undefined') {
    (window as unknown as { __child_store?: typeof useChildAgentStore }).__child_store =
      useChildAgentStore;
  }
  const unsub = window.piDesktop.onEvent(
    'pi:child-event',
    ({ childId, parentId, title, goal, event }) => {
      let router = routers.get(childId);
      if (router === undefined) {
        useChildAgentStore.getState().ensureChild(childId, parentId, title, goal);
        router = createEventRouter(makeChildSink(childId));
        routers.set(childId, router);
      }
      router.handleEvent(event);
    },
  );
  return () => {
    unsub();
    routers.clear();
  };
}

/** Spawn an app-owned child pi instance for a subagent/role and seed its store
 * entry (so the sidebar shows it immediately, before the first event). */
export async function spawnChildAgent(req: {
  childId: string;
  parentId: string;
  title: string;
  goal: string;
  cwd?: string;
}): Promise<{ success: boolean; error?: string }> {
  useChildAgentStore.getState().ensureChild(req.childId, req.parentId, req.title, req.goal);
  const res = await window.piDesktop.invoke('pi:child-spawn', req);
  if (!res.success) useChildAgentStore.getState().removeChild(req.childId);
  return res;
}
