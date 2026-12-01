/**
 * pi renderer state (W2 stub): a Zustand store whose mutation surface
 * implements the engine's StoreSink, fed by the event router. W3 builds the
 * real chat UI on top of exactly this state; nothing here is throwaway.
 */
import {
  type AgentStatusPatch,
  type ArtifactCandidate,
  type ChatMsg,
  type ContentBlock,
  isAbortMessage,
  type NotifyLevel,
  type SessionChangeInfo,
  type StoreSink,
  type ThinkingLevel,
  type ToolResultMsg,
  type UiDialogRequest,
} from '@bobble/engine';
import { noteStepStart } from '@bobble/ui';
import { create } from 'zustand';
import { useCorpStore } from './corp-store';
import { isChatDeleted } from './deleted-chats';
import type { QueueReason } from './send-feasibility';
import { adoptFinalText, appendOrMergeBlock, mutateAssistant } from './transcript-fold';

export interface PiNotification {
  id: string;
  level: NotifyLevel;
  message: string;
  timestamp: number;
  /** The fix, as a button on the toast (ToastHost): Try again, Restart, … */
  action?: { readonly label: string; readonly run: () => void };
}

export interface PiAgentStatus {
  isStreaming: boolean;
  isCompacting: boolean;
  pendingMessageCount: number;
  retry: { attempt: number; maxAttempts: number; reason?: 'stalled' } | null;
  agentStartedAt: number | null;
  model: { id: string; name: string; provider: string } | null;
  thinkingLevel: ThinkingLevel;
  /**
   * When each compaction finished (ms), newest last — so a reply's info can say
   * how many happened while it was being written (D50, the message bar's info).
   */
  compactedAt: readonly number[];
}

/**
 * A set of alternate fork branches that diverge at one user message (the
 * "branch point"). pi's RPC `fork` mints a fresh session file branched at the
 * forked message's parent, so each alternate is its own session; we track them
 * app-side keyed by the divergence user-message ordinal (0-based among user
 * messages), with a rendered snapshot per branch so `‹/›` swaps the visible
 * transcript instantly (no disk round-trip), while `switch_session` keeps pi's
 * active session pointed at the shown branch.
 */
export interface BranchGroup {
  /** pi session file per branch (index 0 = the branch we first forked from). */
  files: (string | null)[];
  /** Rendered transcript snapshot per branch. The active branch's snapshot is
   *  refreshed from the live `messages` whenever we switch away from it. */
  snapshots: ChatMsg[][];
  /** Index (into files/snapshots) of the branch currently in the thread. */
  active: number;
}

/**
 * A message the user sent while a turn was still in-flight. Rather than inject
 * it into the running turn (which reorders it ahead of the in-flight reply), we
 * hold it here and dispatch it as its OWN sequential turn once the current turn
 * ends — so a rapid "hi" then "what are you doing" renders [hi, reply, what,
 * reply] instead of stacking both user rows above a single reply. Drained by the
 * in-flight→idle subscription in pi-connect.
 */
export interface QueuedSend {
  /** The visible user echo (also the fallback message body). */
  text: string;
  images: string[];
  /** Full body sent to the agent (may fold in attached text-file contents). */
  agentMessage?: string;
  /** Pinned task class (Auto-router override), passed straight to sendPrompt. */
  taskClass?: string;
  /**
   * Why this send is waiting (RAM/model snapshot computed at enqueue). Drives the
   * faded queued line's reason + the "Why isn't my message sending?" modal. Absent
   * on legacy/programmatic enqueues → the UI falls back to the generic wording.
   */
  reason?: QueueReason;
  /** When it was queued (ms), for the "Queued · 12s" line under it. */
  queuedAt?: number;
}

/**
 * A chat whose in-flight turn the user PAUSED — aborted to free the model, but
 * kept (intending to resume) rather than abandoned like Stop. The frozen partial
 * reply stays in `messages`; {@link resumePausedChat} re-runs `userText`. Keyed by
 * session file (null for a projectless not-yet-saved chat). Reset on every session
 * boundary; snapshotted per-chat so returning to a paused chat still offers Resume.
 */
export interface PausedChat {
  sessionFile: string | null;
  /** The last user prompt, replayed by Resume. */
  userText: string;
  /**
   * Who stopped it. `user`: the person pressed Pause — it waits for them. `interrupted`:
   * something else did (a failed reply, a model switch, the app closing mid-turn) —
   * shown as "Session stopped", and carried on by itself when auto-resume is on.
   */
  reason: 'user' | 'interrupted';
  /** Why, in words for the card (session-stopped.ts `stoppedReason`). */
  why?: string;
  /** When an auto-resume is armed, the time it fires (ms epoch) — the card counts down. */
  autoAt?: number;
}

/**
 * A chat that keeps generating in the BACKGROUND while the user views another one.
 *
 * The app has ONE pi child that runs ONE turn on ONE session (pi's `switch_session`
 * DISPOSES a running turn). So true background continuation pins pi to the running
 * session and mirrors its streaming events HERE instead of into the viewed thread:
 * while `bgRun` is set, the sink writes deltas to `bgRun.messages` (pi is on this
 * session, so every event belongs to it), leaving the viewed `messages` untouched.
 * On return to this chat we swap `bgRun.messages` back into `messages`.
 *
 * `streaming` is true until the turn ends; it lingers (false) afterwards so we still
 * know pi is parked on this session (and hold its finished thread) until the user
 * returns to it or sends into the viewed chat (which switches pi over + drains).
 */
export interface BgRun {
  sessionFile: string;
  messages: ChatMsg[];
  streaming: boolean;
  /** The chat's title, for the sidebar spinner + finished notice while off-screen. */
  title: string | null;
}

interface PiSliceState {
  messages: ChatMsg[];
  agent: PiAgentStatus;
  session: SessionChangeInfo | null;
  /** Bumped on every session boundary (new / switch / rehydrate — every
   * `setMessagesExternal`). The composer keys its mount on it so its local editor +
   * attachment state is CLEARED across chats, and a send captures it to detect a
   * switch that raced its dispatch (so a message can't land in the wrong chat). */
  sessionEpoch: number;
  /** True from the instant the renderer dispatches a `pi:prompt` until the run
   * ends (or `agent_start` flips `isStreaming` true). Bridges the latency gap
   * between dispatch and `agent_start` — on a cold first message that gap is
   * seconds, and without this flag a 2nd message sent in it is routed as a
   * fresh send, so both user echoes land BEFORE the first assistant turn
   * (`beginAssistantTurn` appends at the end). The composer routes on
   * `isStreaming || promptInFlight` so an in-flight 2nd message is queued (not
   * merged into the running turn). */
  promptInFlight: boolean;
  /** Messages the user sent while a turn was in-flight, awaiting sequential
   * dispatch (FIFO). See {@link QueuedSend}. */
  queuedSends: QueuedSend[];
  /** Queue a send for after the current turn ends (composer → drain). */
  enqueueSend: (item: QueuedSend) => void;
  /** The user-paused turn for THIS chat (aborted-but-resumable), or null. */
  pausedChat: PausedChat | null;
  /** True while a paused reply is being CONTINUED token-exact (the non-pi
   * `/completion` resume streams into the frozen partial). Drives the composer's
   * busy affordance during resume — it isn't a pi turn, so `agent.isStreaming`
   * stays false; the Pause/Stop buttons route to the resume abort. */
  resuming: boolean;
  /** A chat generating in the background while the user views another. See {@link BgRun}. */
  bgRun: BgRun | null;
  /** Chats with something the user hasn't looked at yet — a completed reply
   * ('finished' → blue dot) or a pending input request ('needs-input' → orange dot)
   * on a chat they are NOT currently viewing. Keyed by session file; cleared when
   * the user opens that chat. Drives the sidebar row dot + the needs-input banner. */
  unread: Record<string, 'finished' | 'needs-input'>;
  /** Flag a chat as unread; 'needs-input' outranks 'finished' (never downgrade an
   * unanswered question to a plain completion). */
  markUnread: (sessionFile: string, kind: 'finished' | 'needs-input') => void;
  /** Clear a chat's unread marker (the user opened it). */
  clearUnread: (sessionFile: string) => void;
  /** Tool calls currently executing (spinner state for W3 rows). */
  runningToolCalls: string[];
  /**
   * OUTPUT FROM A TOOL THAT HAS NOT FINISHED YET, keyed by tool-call id.
   *
   * pi streams `tool_execution_update` the whole time a command runs; this used
   * to be dropped on the floor behind a note saying live bash rows would land
   * later. They never did, so a command at 1m 7s could tell you nothing at all.
   * The user: "nor the live output that I should be able to see."
   *
   * Accumulated by the sender, so each frame REPLACES the last rather than
   * appending. Entries are removed the moment the real result lands — after
   * that the result is the truth and a stale partial would fight it.
   */
  toolOutputPartials: Record<string, string>;
  extensionStatus: Record<string, string>;
  widgets: Record<string, { lines: string[]; placement: 'aboveEditor' | 'belowEditor' }>;
  notifications: PiNotification[];
  uiRequests: UiDialogRequest[];
  artifacts: ArtifactCandidate[];
  composerText: string;
  /** A retracted queued message's words, to put back after what is typed. */
  composerRetract: string;
  /**
   * A PILL to drop at the caret, drained by the composer exactly like
   * {@link composerText}. Separate because a pill is an object rather than a
   * string — the user: "add blue pills … not just typing them."
   */
  composerPill: { label: string; payload: string; icon: string } | null;
  windowTitle: string | null;
  /**
   * True once the user has explicitly renamed THIS session's title, which pins
   * it: the harness's auto-generated title must not clobber a user rename. Reset
   * on every session switch/new (setMessagesExternal) so a fresh conversation is
   * eligible for auto-titling again. Set by `setSessionName` (pi-connect).
   */
  titleLocked: boolean;
  bridgeExited: { code: number | null; signal: string | null } | null;
  /** Set true by restartPi / model-switch before a DELIBERATE dispose+respawn
   *  so the paired pi-exit is not surfaced as a crash toast; the sink consumes
   *  it on bridgeExit. A real crash leaves this false and still toasts. */
  intentionalRestart: boolean;
  /** True when a rehydrated session's leaf→root walk hit a dangling parentId. */
  historyTruncated: boolean;
  /** Fork branches keyed by divergence user-message ordinal (see BranchGroup). */
  branches: Record<number, BranchGroup>;

  /** Local echo for the composer (the RPC stream has no user-message event).
   * `images` are `data:` URIs, matching UserMsg.images. */
  /**
   * Echo a user turn. `agentText` is pi's copy when it differs from the visible
   * text — the same message with its attachments folded in (see UserMsg).
   */
  appendUser: (text: string, images?: string[], agentText?: string) => void;
  /** Append a SETTLED assistant reply (a single text block) — used by the corp CEO
   * follow-up Q&A (A1/A4), whose answer arrives whole over IPC, not as a token stream. */
  appendAssistantText: (text: string) => void;
  /** Composer `!` bash mode result row (outside the agent turn). */
  appendBashExec: (command: string, output: string, exitCode: number) => void;
  /** Replace the thread (session switch/rehydration) and reset transient run
   *  state. Clears the fork-branch registry — it belongs to the session we are
   *  leaving. */
  setMessagesExternal: (messages: ChatMsg[], truncated?: boolean) => void;
  /**
   * Record a fork at `ordinal` and reset the thread to the new branch's start
   * (the shared prefix before the forked user message + the edited user echo).
   * The caller then sends the prompt, which streams the new response in. The
   * first fork at an ordinal captures the branch it forked from as index 0.
   */
  commitFork: (
    ordinal: number,
    opts: {
      /** Index of the forked user message within the current `messages`. */
      messageIndex: number;
      /** Session file of the newly-created branch (from get_state post-fork). */
      newFile: string | null;
      /** Session file of the branch we forked from (from get_state pre-fork). */
      baseFile: string | null;
      editedText: string;
      images?: string[];
      /**
       * pi's copy of the edited turn — the text with its attachments folded back
       * in — when it differs from `editedText`. Without it the forked echo has
       * no `agentText`, so saving an edit rendered a bubble with no attachment
       * cards even though the files WERE re-sent: they existed in the model's
       * context and nowhere on screen.
       */
      agentText?: string;
    },
  ) => void;
  /** Swap the visible transcript to another branch at `ordinal` (‹/›). */
  switchBranch: (ordinal: number, targetIndex: number) => void;
  dismissNotification: (id: string) => void;
  resolveUiRequest: (id: string) => void;
}

const initialAgent: PiAgentStatus = {
  isStreaming: false,
  isCompacting: false,
  compactedAt: [],
  pendingMessageCount: 0,
  retry: null,
  agentStartedAt: null,
  model: null,
  thinkingLevel: 'off',
};

let localId = 0;
const nextLocalId = (prefix: string): string => `${prefix}-${Date.now()}-${++localId}`;

export const usePiStore = create<PiSliceState>((set) => ({
  messages: [],
  agent: initialAgent,
  session: null,
  sessionEpoch: 0,
  promptInFlight: false,
  queuedSends: [],
  enqueueSend: (item) =>
    set((s) => ({ queuedSends: [...s.queuedSends, { queuedAt: Date.now(), ...item }] })),
  pausedChat: null,
  resuming: false,
  bgRun: null,
  unread: {},
  markUnread: (sessionFile, kind) =>
    set((s) => {
      if (s.unread[sessionFile] === 'needs-input' && kind === 'finished') return {};
      return { unread: { ...s.unread, [sessionFile]: kind } };
    }),
  clearUnread: (sessionFile) =>
    set((s) => {
      if (s.unread[sessionFile] === undefined) return {};
      const unread = { ...s.unread };
      delete unread[sessionFile];
      return { unread };
    }),
  runningToolCalls: [],
  toolOutputPartials: {},
  extensionStatus: {},
  widgets: {},
  notifications: [],
  uiRequests: [],
  artifacts: [],
  composerText: '',
  composerRetract: '',
  composerPill: null,
  windowTitle: null,
  titleLocked: false,
  bridgeExited: null,
  intentionalRestart: false,
  historyTruncated: false,
  branches: {},

  appendBashExec: (command, output, exitCode) =>
    set((s) => ({
      messages: [
        ...s.messages,
        {
          kind: 'bashExec',
          id: nextLocalId('bash'),
          command,
          output,
          exitCode,
          timestamp: Date.now(),
        },
      ],
    })),
  setMessagesExternal: (messages, truncated = false) => {
    // A1/A4 — a new / switched / rehydrated session is NOT the corp task's session,
    // so drop the corp task pointer: the next prompt starts a FRESH production rather
    // than routing a follow-up to the previous chat's CEO.
    useCorpStore.getState().setTask(null);
    set((s) => ({
      messages,
      historyTruncated: truncated,
      // A session boundary — bump the epoch so the composer remounts (clearing its
      // editor text + attachments) and an in-flight send can detect the switch.
      sessionEpoch: s.sessionEpoch + 1,
      // A switch/new-chat abandons any in-flight dispatch of the OLD session — clear
      // the bridge flag + any messages queued behind it so neither leaks into the
      // fresh chat.
      promptInFlight: false,
      queuedSends: [],
      // The paused-turn marker belongs to the session we're leaving; a fresh /
      // switched session either restores its own (snapshot) or starts unpaused.
      pausedChat: null,
      // A resume in flight belongs to the session we're leaving — drop the flag
      // (the resume's own abort/finally clears the streaming marker on return).
      resuming: false,
      runningToolCalls: [],
      toolOutputPartials: {},
      // Keep session-TAGGED dialog requests across a switch — a background chat's
      // ask_user must survive until the user swaps in to answer it (it's gated to
      // its own chat by AskCard). Untagged stragglers are dropped. A
      // finished/aborted turn's request is cleared by agentEnd / bridgeExit instead.
      uiRequests: s.uiRequests.filter((r) => r.sessionFile !== undefined),
      bridgeExited: null,
      branches: {},
      // Reset the top-bar title on every new/switched session so the PREVIOUS
      // conversation's title can't linger (blind-test round-2 re-test). The real
      // title then loads downstream — the harness republishes a switched
      // session's stored title, and a new chat gets its classify+title on the
      // first turn (ChatApp falls back to "New chat" while null).
      windowTitle: null,
      // A new/switched session is eligible for harness auto-titling again — the
      // previous session's user-rename lock must not carry over.
      titleLocked: false,
      // A new/switched session must not inherit the previous session's live
      // harness panels (checklist / subagents), which are published under the
      // `harness*` status keys. Drop them now so a stale plan can't flash until
      // the new session's harness republishes (the harness also resets its own
      // runtime.plan at session_start — this is the renderer-side complement).
      extensionStatus: Object.fromEntries(
        Object.entries(s.extensionStatus).filter(([key]) => !key.startsWith('harness')),
      ),
    }));
  },

  commitFork: (ordinal, { messageIndex, newFile, baseFile, editedText, images, agentText }) =>
    set((s) => {
      const live = s.messages;
      const prefix = live.slice(0, messageIndex);
      const editedUser: ChatMsg = {
        kind: 'user',
        id: nextLocalId('u'),
        text: editedText,
        ...(images !== undefined && images.length > 0 ? { images } : {}),
        ...(agentText !== undefined && agentText !== editedText ? { agentText } : {}),
        timestamp: Date.now(),
      };
      const seed = [...prefix, editedUser];
      const existing = s.branches[ordinal];
      let group: BranchGroup;
      if (existing === undefined) {
        // First fork here: index 0 is the branch we forked from (its full live
        // thread); index 1 is the new branch (seeded now, filled by streaming).
        group = { files: [baseFile, newFile], snapshots: [live, seed], active: 1 };
      } else {
        // Editing an already-branched message: capture the branch we are on,
        // then append the new alternate and make it active.
        const files = [...existing.files];
        const snapshots = [...existing.snapshots];
        snapshots[existing.active] = live;
        files[existing.active] = baseFile ?? files[existing.active] ?? null;
        files.push(newFile);
        snapshots.push(seed);
        group = { files, snapshots, active: files.length - 1 };
      }
      return { messages: seed, branches: { ...s.branches, [ordinal]: group } };
    }),

  switchBranch: (ordinal, targetIndex) =>
    set((s) => {
      const group = s.branches[ordinal];
      if (
        group === undefined ||
        targetIndex < 0 ||
        targetIndex >= group.files.length ||
        targetIndex === group.active
      ) {
        return {};
      }
      const snapshots = [...group.snapshots];
      // Capture the branch we are leaving so a later switch-back is current.
      snapshots[group.active] = s.messages;
      const target = snapshots[targetIndex] ?? [];
      return {
        messages: target,
        branches: { ...s.branches, [ordinal]: { ...group, snapshots, active: targetIndex } },
        // Switching mirrors a session load: drop transient per-run state.
        runningToolCalls: [],
        toolOutputPartials: {},
        uiRequests: [],
      };
    }),

  appendUser: (text, images, agentText) =>
    set((s) => ({
      messages: [
        ...s.messages,
        {
          kind: 'user',
          id: nextLocalId('u'),
          text,
          ...(images !== undefined && images.length > 0 ? { images } : {}),
          ...(agentText !== undefined && agentText !== text ? { agentText } : {}),
          timestamp: Date.now(),
        },
      ],
    })),
  appendAssistantText: (text) =>
    set((s) => ({
      messages: [
        ...s.messages,
        {
          kind: 'assistant',
          id: nextLocalId('a'),
          blocks: [{ type: 'text', text }],
          timestamp: Date.now(),
          isStreaming: false,
        },
      ],
    })),
  dismissNotification: (id) =>
    set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),
  resolveUiRequest: (id) => set((s) => ({ uiRequests: s.uiRequests.filter((r) => r.id !== id) })),
}));

// ---------------------------------------------------------------------------
// Queued-send drain
// ---------------------------------------------------------------------------

/** The slice of store state the queue drain reads. */
export interface QueueDrainState {
  agent: { isStreaming: boolean };
  promptInFlight: boolean;
  resuming: boolean;
  bgRun: { streaming: boolean } | null;
  queuedSends: QueuedSend[];
}

/**
 * Is the pipe idle enough to dispatch a queued send?
 *
 * LEVEL-triggered (idle *now*?), not edge-triggered: a backgrounded chat's
 * completion never moves `agent.isStreaming` (it was forced false when the chat
 * was backgrounded), so an edge on that flag would MISS it and the queue would
 * stick.
 *
 * `resuming` counts as busy. A token-exact resume is not a pi turn — it holds
 * the single llama-server slot directly over `/completion` — so none of the
 * other three flags is raised while one runs, and the drain read the store as
 * idle and fired a queued message straight into the middle of it. Two requests
 * then fought over one slot: the resume's resident KV (the entire reason the
 * pause was token-exact) was evicted, and the queued turn raced a continuation
 * streaming into the same thread. Pure.
 */
export function canDrainQueue(s: QueueDrainState): boolean {
  return !s.agent.isStreaming && !s.promptInFlight && s.bgRun?.streaming !== true && !s.resuming;
}

/**
 * The queued-send drain: dispatch the head of the queue as its OWN sequential
 * turn the moment there is capacity, so [msg1, reply1, msg2, reply2] instead of
 * two user echoes stacked above one reply. Returned as a store subscriber.
 *
 * FIFO, one at a time — the `draining` latch plus the dispatcher re-raising
 * `promptInFlight` gate the next one. A dispatch that THROWS puts the message
 * back at the head: it was removed optimistically (so its faded queued bubble
 * disappears the instant it goes out), and a failure that left it removed is a
 * message the user typed and watched vanish with nothing sent.
 */
export function createQueueDrain(
  dispatch: (item: QueuedSend) => Promise<unknown>,
  store: Pick<typeof usePiStore, 'setState' | 'getState'> = usePiStore,
): (state: QueueDrainState) => void {
  let draining = false;
  return (state) => {
    if (draining || !canDrainQueue(state)) return;
    const head = state.queuedSends[0];
    if (head === undefined) return;
    draining = true;
    store.setState({ queuedSends: state.queuedSends.slice(1) });
    void dispatch(head)
      .catch(() => {
        store.setState((s) => ({ queuedSends: [head, ...s.queuedSends] }));
      })
      .finally(() => {
        draining = false;
      });
  };
}

// ---------------------------------------------------------------------------
// StoreSink implementation over the store
// ---------------------------------------------------------------------------

/** The StoreSink the event router drives. Exported for tests. */
export function createPiSink(
  store: Pick<typeof usePiStore, 'setState' | 'getState'> = usePiStore,
  opts: {
    /** Answer a dialog "no answer" without showing it (pi-connect wires the IPC). */
    readonly refuseUiRequest?: (id: string) => void;
    /**
     * Apply streamed deltas once per frame instead of one store update each
     * (`batchDeltas`): schedules the flush, returns its cancel. None: at once.
     */
    readonly frame?: (flush: () => void) => () => void;
  } = {},
): StoreSink {
  const set = store.setState;
  // Route a thread mutation to the BACKGROUND buffer while a non-viewed session is
  // still streaming (pi is pinned to it, so every streaming event belongs to it),
  // else to the viewed `messages`. This is what lets a chat keep generating while
  // the user looks at another one, without its tokens leaking into that view.
  const threadSet = (mutate: (msgs: ChatMsg[]) => ChatMsg[]) =>
    set((s) =>
      s.bgRun?.streaming
        ? { bgRun: { ...s.bgRun, messages: mutate(s.bgRun.messages) } }
        : { messages: mutate(s.messages) },
    );
  const sink: StoreSink = {
    // `agent_start` flips isStreaming true (that now governs steer-routing), so
    // the renderer-side in-flight bridge has done its job — clear it.
    agentStart: () => set({ bridgeExited: null, promptInFlight: false }),
    // Blocking dialogs cannot outlive the run that raised them — drop any
    // stragglers so a stale dialog never sits over the finished conversation.
    // Clearing promptInFlight here is the belt-and-suspenders exit (a run that
    // errored before agent_start still releases the flag). Also drop the prefill
    // % (published by provider-llamacpp per turn) so a stale value can't seed the
    // next turn's ring.
    agentEnd: () =>
      set((s) => {
        const extensionStatus = { ...s.extensionStatus };
        delete extensionStatus['harness-prefill'];
        const patch = {
          runningToolCalls: [],
          toolOutputPartials: {},
          uiRequests: [],
          promptInFlight: false,
          extensionStatus,
        };
        // A backgrounded turn just finished — mark it done (its buffer stays for a
        // restore; the sidebar flips its spinner to the finished notice).
        return s.bgRun?.streaming ? { ...patch, bgRun: { ...s.bgRun, streaming: false } } : patch;
      }),

    beginAssistantTurn: (id) =>
      threadSet((msgs) => [
        ...msgs,
        { kind: 'assistant', id, blocks: [], timestamp: Date.now(), isStreaming: true },
      ]),

    endTurn: (id, stopReason, message) =>
      threadSet((msgs) =>
        mutateAssistant(msgs, id, (m) => ({
          ...m,
          blocks: adoptFinalText(m.blocks, message?.content),
          isStreaming: false,
          stopReason,
          errorMessage: message?.errorMessage,
          model: message?.model ?? m.model,
          provider: message?.provider ?? m.provider,
          usage: message?.usage ?? m.usage,
          // The decode window's end, for the reply's own speed (reply-speed.ts).
          endedAt: Date.now(),
        })),
      ),

    appendTextDelta: (id, delta) =>
      threadSet((msgs) => appendOrMergeBlock(msgs, id, 'text', delta)),

    appendThinkingDelta: (id, delta) =>
      threadSet((msgs) => appendOrMergeBlock(msgs, id, 'thinking', delta)),

    // The provider started the message over (a stalled request sent again).
    resetAssistantBlocks: (id) =>
      threadSet((msgs) => mutateAssistant(msgs, id, (m) => ({ ...m, blocks: [] }))),

    beginToolCall: (id, call) =>
      threadSet((msgs) =>
        mutateAssistant(msgs, id, (m) => ({
          ...m,
          blocks: [...m.blocks, call],
          // A call's arguments are generated tokens too.
          firstTokenAt: m.firstTokenAt ?? Date.now(),
        })),
      ),

    appendToolCallArgs: (id, callId, argsDelta) =>
      threadSet((msgs) =>
        mutateAssistant(msgs, id, (m) => {
          const blocks: ContentBlock[] = m.blocks.map((b) =>
            b.type === 'toolCall' && b.id === callId
              ? { ...b, argsText: (b.argsText ?? '') + argsDelta }
              : b,
          );
          return { ...m, blocks };
        }),
      ),

    finalizeToolCall: (id, callId, toolCall) =>
      threadSet((msgs) =>
        mutateAssistant(msgs, id, (m) => ({
          ...m,
          blocks: m.blocks.map((b) =>
            b.type === 'toolCall' && b.id === callId
              ? { ...b, name: toolCall.name, arguments: toolCall.arguments }
              : b,
          ),
        })),
      ),

    toolExecutionStart: (callId) => {
      noteStepStart(callId);
      set((s) => ({
        runningToolCalls: s.runningToolCalls.includes(callId)
          ? s.runningToolCalls
          : [...s.runningToolCalls, callId],
      }));
    },

    toolExecutionUpdate: (callId, _toolName, partialResult) =>
      set((s) => {
        const text = partialResult.content
          .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
          .map((c) => c.text)
          .join('');
        if (text === s.toolOutputPartials[callId]) return {};
        return { toolOutputPartials: { ...s.toolOutputPartials, [callId]: text } };
      }),

    upsertToolResult: (result: ToolResultMsg) =>
      set((s) => {
        // Route into the background buffer while a non-viewed session streams.
        const bg = s.bgRun?.streaming;
        const thread = bg ? (s.bgRun as BgRun).messages : s.messages;
        // Match by row id (assistant-scoped), never bare toolCallId: providers
        // reuse toolCallIds across runs, and an unscoped match would overwrite
        // a historical row with the new run's result.
        const existing = thread.findIndex((m) => m.kind === 'toolResult' && m.id === result.id);
        const next =
          existing >= 0 ? thread.map((m, i) => (i === existing ? result : m)) : [...thread, result];
        const runningToolCalls = s.runningToolCalls.filter((id) => id !== result.toolCallId);
        // The real result supersedes anything streamed on the way to it.
        const { [result.toolCallId]: _done, ...toolOutputPartials } = s.toolOutputPartials;
        if (bg)
          return {
            bgRun: { ...(s.bgRun as BgRun), messages: next },
            runningToolCalls,
            toolOutputPartials,
          };
        return {
          messages: next,
          runningToolCalls,
          toolOutputPartials,
        };
      }),

    setAgentStatus: (patch: AgentStatusPatch) =>
      set((s) => ({
        agent: {
          ...s.agent,
          ...(patch.isStreaming !== undefined && { isStreaming: patch.isStreaming }),
          ...(patch.isCompacting !== undefined && { isCompacting: patch.isCompacting }),
          // A compaction that just finished: remember when (the last fifty).
          ...(patch.isCompacting === false &&
            s.agent.isCompacting && {
              compactedAt: [...(s.agent.compactedAt ?? []), Date.now()].slice(-50),
            }),
          ...(patch.pendingMessageCount !== undefined && {
            pendingMessageCount: patch.pendingMessageCount,
          }),
          ...(patch.retry !== undefined && { retry: patch.retry }),
          ...(patch.agentStartedAt !== undefined && { agentStartedAt: patch.agentStartedAt }),
          ...(patch.model !== undefined && { model: patch.model }),
          ...(patch.thinkingLevel !== undefined && { thinkingLevel: patch.thinkingLevel }),
        },
      })),

    sessionChanged: (info) => set((s) => ({ session: { ...s.session, ...info } })),

    setMessages: (messages) => set({ messages }),

    notify: (level, message) =>
      set((s) => {
        /*
         * A WARNING BELONGS TO A TURN, so it goes in the transcript.
         *
         * The harness raises these where it matters — a model too small for the
         * work it just reached for, a failed verify, the loop guard steering a
         * stuck turn — and they were dropped at the event router, which passed
         * only errors. A toast would be the wrong home even now: it slides away
         * after four seconds, while these describe a specific turn and should
         * stay beside it.
         */
        if (level === 'warning') {
          const text = message.trim();
          if (text === '') return {};
          // The harness re-raises the same steer on consecutive turns; a run of
          // identical rows says nothing the first one did not.
          const last = s.messages[s.messages.length - 1];
          if (last?.kind === 'notice' && last.text === text) return {};
          return {
            messages: [
              ...s.messages,
              {
                kind: 'notice' as const,
                id: nextLocalId('notice'),
                level: 'warning' as const,
                text,
                timestamp: Date.now(),
              },
            ],
          };
        }
        // A user pause/stop is a clean, expected end — never a red toast. Swallow
        // any error notification that is the fingerprint of an abort, whatever
        // path raised it (turn error, extension error, bridge error).
        if (level === 'error' && isAbortMessage(message)) return {};
        // A deliberate restart (model switch / recovery) disposes pi, so the
        // router emits a paired "pi exited (…)." error alongside bridgeExit.
        // Suppress just that line while a restart is in flight; real crashes
        // (intentionalRestart === false) still surface. Coupled to the router's
        // _bridge_exit message prefix (packages/engine event-router.ts).
        if (level === 'error' && s.intentionalRestart && message.startsWith('pi exited (')) {
          return {};
        }
        return {
          notifications: [
            ...s.notifications.slice(-3),
            { id: nextLocalId('n'), level, message, timestamp: Date.now() },
          ],
        };
      }),

    // Idempotent dedupe-by-id (foundation-hardening handoff, Lane B): a renderer
    // reload replays pending dialogs via pi:start, and the router can re-emit the
    // same request; a duplicate id must never stack a second dialog over the first.
    uiRequest: (request) => {
      const s = store.getState();
      if (s.uiRequests.some((r) => r.id === request.id)) return;
      // Tag the request with the session that raised it — a background chat's
      // ask_user blocks pi mid-turn, so `bgRun.streaming` is true iff the bg chat
      // asked (same invariant threadSet uses). A bg request is NOT shown as a
      // dialog over the viewed chat; instead its chat gets a needs-input dot +
      // the top banner picks it up (AskCard gates on this tag).
      const bgAsking = s.bgRun?.streaming;
      const sessionFile = bgAsking ? s.bgRun?.sessionFile : (s.session?.sessionFile ?? undefined);
      /*
       * A DELETED CHAT CANNOT ASK ANYTHING. Its dying turn can still raise a
       * question after the delete began, and nobody will ever see it: pi's turn
       * would wait on it forever (the harness's dialog has no abort signal),
       * and the chat would get an orange dot, a dock badge and a "needs you"
       * notification that nothing can clear. Answer "no answer" at once.
       */
      if (isChatDeleted(sessionFile)) {
        opts.refuseUiRequest?.(request.id);
        return;
      }
      const tagged = { ...request, ...(sessionFile !== undefined ? { sessionFile } : {}) };
      if (bgAsking && s.bgRun !== null) {
        set({
          uiRequests: [...s.uiRequests, tagged],
          unread: { ...s.unread, [s.bgRun.sessionFile]: 'needs-input' as const },
        });
        return;
      }
      set({ uiRequests: [...s.uiRequests, tagged] });
    },

    resolveUiRequest: (id) => set((s) => ({ uiRequests: s.uiRequests.filter((r) => r.id !== id) })),

    setExtensionStatus: (key, text) =>
      set((s) => {
        const extensionStatus = { ...s.extensionStatus };
        if (text === undefined) delete extensionStatus[key];
        else extensionStatus[key] = text;
        return { extensionStatus };
      }),

    setWidget: (key, lines, placement) =>
      set((s) => {
        const widgets = { ...s.widgets };
        if (lines === undefined) delete widgets[key];
        else widgets[key] = { lines, placement };
        return { widgets };
      }),

    setTitle: (title) => set({ windowTitle: title }),
    setComposerText: (text) => set({ composerText: text }),

    artifactCandidate: (candidate) =>
      set((s) => {
        // A backgrounded turn's artifacts must not surface in the chat the user is
        // VIEWING (they'd auto-focus a canvas tab for the wrong chat). Drop them
        // while a bg run streams — the artifact still exists as a tool row in the
        // bg thread, and canvas routing re-derives from the active chat on return.
        if (s.bgRun?.streaming) return {};
        // Dedupe by identity (path per kind): the router intentionally pushes
        // again on tool_execution_start as a re-focus signal — the newest
        // touch moves to the head instead of duplicating the entry.
        return {
          artifacts: [
            candidate,
            ...s.artifacts.filter((a) => {
              if (a.kind === 'file' && candidate.kind === 'file') return a.path !== candidate.path;
              if (a.kind === 'url' && candidate.kind === 'url') return a.url !== candidate.url;
              return true;
            }),
          ].slice(0, 50),
        };
      }),

    bridgeExit: (info) =>
      set((s) => {
        const cleared: Partial<PiSliceState> = {
          runningToolCalls: [],
          toolOutputPartials: {},
          uiRequests: [],
          /*
           * A DEAD RUN IS NOT STILL RUNNING. MEASURED (the assessment's m04,
           * then four for four in new-chat-fetch-probe.mjs): New chat while a
           * reply streamed, pi restarted for the new chat's cwd, and the old
           * chat's turn died — with `bgRun.streaming` and `promptInFlight` left
           * true. `canDrainQueue` read the store as busy forever, so the new
           * chat's first message sat at "Queued — why isn't my message
           * sending?" for the rest of the session, and the dead chat's sidebar
           * spinner never stopped. An exit ends every run there was, the
           * same way agentEnd does; the notice below says a reply was lost.
           */
          promptInFlight: false,
          ...(s.bgRun?.streaming ? { bgRun: { ...s.bgRun, streaming: false } } : {}),
        };
        // Deliberate dispose (restart): consume the flag and drop the notice, but
        // still clear transient run state as a real exit would.
        if (s.intentionalRestart) return { intentionalRestart: false, ...cleared };
        /*
         * AN EXIT NOBODY WAS WAITING ON IS NOT NEWS.
         *
         * The user, on the "The assistant restarted" toast: "it just shouldn't show up
         * as a notification at all... it's just always happening a single time on
         * app startup." The user is right about what the user saw. A dispose at startup — a
         * model select, a respawn that re-reads models.json, a restart whose exit
         * event lands after the IPC resolved and so misses the intentional flag —
         * costs the user nothing: pi comes back before anything is asked of it,
         * and the toast sits there forever (duration: Infinity) reporting a
         * problem that has already fixed itself.
         *
         * What DOES cost something is an exit mid-turn: the reply in flight is
         * gone and will not come back on its own. That is the only case worth
         * interrupting anybody for, so it is the only case that raises the notice.
         */
        /*
         * TWO HALVES OF THE SAME QUESTION, and neither side can answer it alone.
         *
         * The ROUTER knows whether a reply was streaming, and it has to tell us:
         * by the time it calls, it has already cleared `isStreaming` as part of
         * finalizing the dead turn (it must, or the restarted bridge inherits a
         * half-written row), so reading that flag here answered "idle" for every
         * crash — including the mid-answer ones this notice exists for.
         *
         * The STORE knows about a prompt that was sent and had not produced a
         * first token yet: no assistant row exists, so the router sees nothing in
         * flight, and the reply is lost just the same.
         *
         * `bridgeExited` keeps only the exit itself. `interrupted` is how we got
         * here, not part of what happened.
         */
        const interrupted = info.interrupted === true || s.agent.isStreaming || s.promptInFlight;
        return interrupted
          ? { bridgeExited: { code: info.code, signal: info.signal }, ...cleared }
          : cleared;
      }),
  };
  return opts.frame === undefined ? sink : batchDeltas(sink, threadSet, opts.frame);
}

/** A streamed piece waiting for the frame: consecutive ones for one block merge. */
type PendingDelta =
  | { kind: 'text' | 'thinking'; id: string; text: string; at: number }
  | { kind: 'args'; id: string; callId: string; text: string; at: number };

/** A tool call's streamed arguments, appended (the sink's `appendToolCallArgs`). */
function appendArgs(msgs: ChatMsg[], id: string, callId: string, text: string): ChatMsg[] {
  return mutateAssistant(msgs, id, (m) => ({
    ...m,
    blocks: m.blocks.map((b) =>
      b.type === 'toolCall' && b.id === callId ? { ...b, argsText: (b.argsText ?? '') + text } : b,
    ),
  }));
}

/**
 * STREAMED DELTAS, ONE STORE UPDATE A FRAME.
 *
 * Each delta was its own store update, so each was its own React commit of the
 * thread: at 100 tokens a second, about two commits a frame in a long chat, every
 * one re-rendering the live turn (the d57 freeze report, item 5). Deltas now wait
 * for the next frame and land together, consecutive ones for the same block merged
 * first. Order is kept: any other event applies the waiting deltas before itself.
 * Each delta lands where the thread is routed at the flush (the viewed chat, or the
 * background run's buffer), which is where it would have gone a frame earlier: a
 * chat switch moves the streaming chat's thread into that buffer whole.
 */
function batchDeltas(
  sink: StoreSink,
  threadSet: (mutate: (msgs: ChatMsg[]) => ChatMsg[]) => void,
  frame: (flush: () => void) => () => void,
): StoreSink {
  let pending: PendingDelta[] = [];
  let cancel: (() => void) | null = null;
  const flush = (): void => {
    cancel?.();
    cancel = null;
    if (pending.length === 0) return;
    const run = pending;
    pending = [];
    threadSet((msgs) =>
      run.reduce((acc, p) => {
        if (p.kind === 'args') return appendArgs(acc, p.id, p.callId, p.text);
        // The reply's decode clock starts at its first token's arrival, not the frame.
        const timed = mutateAssistant(acc, p.id, (m) =>
          m.firstTokenAt === undefined ? { ...m, firstTokenAt: p.at } : m,
        );
        return appendOrMergeBlock(timed, p.id, p.kind, p.text);
      }, msgs),
    );
  };
  const queue = (next: PendingDelta): void => {
    const last = pending[pending.length - 1];
    if (
      last !== undefined &&
      last.kind === next.kind &&
      last.id === next.id &&
      (last.kind !== 'args' || (next.kind === 'args' && last.callId === next.callId))
    ) {
      last.text += next.text;
    } else {
      pending.push(next);
    }
    cancel ??= frame(flush);
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(sink)) {
    out[key] =
      typeof value === 'function'
        ? (...args: unknown[]) => {
            flush();
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : value;
  }
  const batched = out as unknown as StoreSink;
  return {
    ...batched,
    appendTextDelta: (id, delta) => queue({ kind: 'text', id, text: delta, at: Date.now() }),
    appendThinkingDelta: (id, delta) =>
      queue({ kind: 'thinking', id, text: delta, at: Date.now() }),
    appendToolCallArgs: (id, callId, argsDelta) =>
      queue({ kind: 'args', id, callId, text: argsDelta, at: Date.now() }),
  };
}
