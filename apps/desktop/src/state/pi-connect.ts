/**
 * Connects the pi event stream to the renderer store: IPC events →
 * event router → StoreSink (pi-slice). Also installs the `window.__pi_store`
 * test hook and exposes the thin invoke wrappers the chat UI calls.
 */
import type { CanvasState } from '@bobble/canvas';
import {
  type AssistantMsg,
  type ChatMsg,
  createEventRouter,
  type ImageContent,
  rehydrateSessionJsonl,
} from '@bobble/engine';
import { createResumeSplitter, type ResumeEvent } from '@bobble/provider-llamacpp/resume';
import { conversationNameFrom } from '../../electron/workspace/project-dir';
import { instructionsPreamble, splitAttachedFiles } from '../chat/attached-files';
import {
  chatServerReady,
  ensureChatServerReady,
  lastServerProblem,
  maybeRouteAuto,
} from '../chat/auto-router';
import { ATTACHMENTS_FOLDER, attachmentSource } from '../chat/composer/agent-message';
import { describeTurnProblem } from '../chat/turn-problem';
import { ADVANCED_GROUNDTRUTH_KEY } from './advanced-store';
import { resetCanvasForNewSession, restoreCanvas, snapshotCanvas } from './canvas-store';
import { ownerOfJob } from './chat-jobs';
import { deleteChat, renameChat } from './chat-org';
import { isChatDeleted, useDeletedChats } from './deleted-chats';
import { type HeldSend, useHeldSendStore } from './held-send-store';
import { ensureVisionMode } from './local-model';
import {
  type BgRun,
  createPiSink,
  createQueueDrain,
  type PausedChat,
  type QueuedSend,
  usePiStore,
} from './pi-slice';
import { UNSAVED_CHAT, usePresentStore } from './present-store';
import { useProjectStore } from './project-store';
import { forkEntryFor, rewoundBranches } from './rewind';
import {
  AUTO_RESUME_DELAYS_MS,
  isResumePrompt,
  RESUME_PROMPT,
  stoppedReason,
  unfinishedTurn,
} from './session-stopped';
import { useSettingsStore } from './settings-store';
import { appendOrMergeBlock, mutateAssistant } from './transcript-fold';

/** A resume continuation's raw partial-block shape (matches the IPC contract +
 * the adapter's `PartialBlock`), mapped from the frozen reply's ChatMsg blocks. */
type ResumePartialBlock = { type: 'text'; text: string } | { type: 'thinking'; thinking: string };

/** An outgoing message's vision-relevant shape (pure helper input). */
export interface OutgoingMessage {
  /** `data:<mime>;base64,…` image attachments the composer produced. */
  readonly imageDataUris?: readonly string[];
}

/**
 * Pure: does this outgoing message carry an image attachment? An image can only
 * be seen by a vision-capable model launched in multimodal mode, so a `true`
 * here is the on-demand-vision trigger (see {@link ensureVisionMode}).
 */
export function messageNeedsVision(msg: OutgoingMessage): boolean {
  return (msg.imageDataUris?.length ?? 0) > 0;
}

/**
 * True when a turn is IN FLIGHT — either the agent is actively streaming or a
 * follow-up is queued behind it. While in flight the running model is LOCKED for
 * the task: neither the Auto router nor the on-demand vision relaunch may
 * hard-restart llama (a restart would kill the in-progress generation). The switch
 * waits for the next clean idle boundary; only an EXPLICIT user model change is
 * allowed to restart mid-task. Read live off the pi-slice so any send path
 * (composer, edit-fork, programmatic resend) observes the same lock.
 */
export function agentInFlight(): boolean {
  const agent = usePiStore.getState().agent;
  return agent.isStreaming || agent.pendingMessageCount > 0;
}

/**
 * Invalidate any PRE-DISPATCH send parked mid-await (promptInFlight, not yet
 * streaming). `sendPrompt` snapshots `sessionEpoch` before its awaits and drops
 * the dispatch if the epoch moved; bumping it the instant the user switches /
 * starts a chat guarantees a parked send can never land in the session we're
 * about to point pi at — the "the message I sent showed up in the chat I flipped
 * to" bug. Cheap and safe: the epoch also bumps in `setMessagesExternal`, so a
 * double-bump here is a no-op beyond dropping the stale send.
 */
function invalidateInFlightSend(): void {
  /*
   * Clear the in-flight MARKER too, not just the epoch.
   *
   * The user: "on the startup of the application I click anywhere and it shows me as
   * if I sent a blank message ... stays there indefinitely." `promptInFlight` is
   * what draws the processing ring, and it is normally cleared by
   * agent_start/agent_end. A send that never becomes a turn — refused by pi,
   * dropped on a session switch — leaves it set with nothing left to clear it.
   * `showProcessing` then HIDES the ring only while the thread has no user
   * message, so the moment any chat with history is opened, a stale flag from a
   * different chat surfaces as an endless "processing · 287.0s".
   *
   * Bumping the epoch already says "no parked send may land"; the marker for
   * that send has to go with it. Belt and braces alongside the refusal path,
   * which now reports and clears (see reportRejectedSend) — this catches the
   * flag whatever left it set.
   */
  usePiStore.setState((s) => ({ sessionEpoch: s.sessionEpoch + 1, promptInFlight: false }));
}

let disconnect: (() => void) | null = null;

/**
 * Custom-instructions seam. The frozen harness/pi exposes no system-prompt-suffix
 * channel (before_agent_start only classifies; the RPC `prompt` command has no
 * system field), so the cleanest available seam is to PREPEND the user's saved
 * custom instructions to the FIRST prompt of each fresh session, wrapped in a
 * clearly-labeled block. It is armed on a new/fresh session start (startPi /
 * restartPi with no sessionPath) and consumed by the first sendPrompt; switching
 * into an existing session disarms it (those turns already carry their history).
 * The user's chat bubble echo is unaffected — only pi's copy gets the preamble.
 */
let instructionsArmed = false;

/** A "New chat" opened while another chat was still streaming: pi stays pinned to
 * the streaming chat (backgrounded), and the fresh pi session is DEFERRED — created
 * lazily on this new chat's first send (once the running chat finishes), because
 * `pi:new-session` would otherwise dispose the running turn. See newSession +
 * ensurePiOnViewedSession. */
let pendingNewSession = false;
/**
 * The `pi:new-session` call a New chat has already started but not finished.
 *
 * The UI does not wait for it (see {@link newSession}); a SEND does, because a
 * prompt dispatched before pi has moved would land in the previous chat.
 */
let pendingNewSessionRpc: Promise<unknown> | null = null;

/**
 * The newest message `sendPrompt` echoed — the one ⌘Z can take back — and how
 * far it has got. See {@link unsendLastSend}.
 */
interface LastSend {
  /** The echo's id in the thread. */
  readonly echoId: string;
  /** What pi was sent, once it has been; null while the send is still parked. */
  body: string | null;
  /** Settles once pi has answered the `pi:prompt` for it. */
  acked: Promise<unknown> | null;
  /** Taken back before it was dispatched: the dispatch drops it at its guard. */
  cancelled: boolean;
}
let lastSend: LastSend | null = null;
/** The rewind of a taken-back message, while it runs; a new send waits for it. */
let unsending: Promise<void> | null = null;

function armSessionInstructions(): void {
  instructionsArmed = true;
}

/**
 * The custom-instructions preamble the NEXT send will open with, read without
 * consuming it — '' when none is pending.
 *
 * The composer's prime has to open with the same bytes (attachment-prefill.ts
 * primes the start of the message being written). It did not: the first
 * message of every chat of someone with saved instructions began with this
 * block while the prime began with the attachment, so the two parted company
 * at the first character of the message and Enter re-read the whole paste.
 * MEASURED (attachment-prefill-probe INSTRUCTIONS=1, llama.cpp): 5,050 of
 * 7,782 prompt tokens computed on Enter, 4.1 s to the first token, where the
 * same paste without instructions computes 133.
 */
export function pendingInstructionsPreamble(): string {
  if (!instructionsArmed) return '';
  const instructions = useSettingsStore.getState().settings.customInstructions.trim();
  return instructions.length === 0 ? '' : instructionsPreamble(instructions);
}

/** Consume the armed flag, returning `message` with the custom-instructions
 * preamble prepended when one is pending and configured. */
function withPendingInstructions(message: string): string {
  const preamble = pendingInstructionsPreamble();
  instructionsArmed = false;
  return `${preamble}${message}`;
}

/**
 * The next frame for streamed deltas (pi-slice `batchDeltas`), or 50 ms when no frame
 * comes: a hidden or occluded window gets no animation frames, and its chat must still
 * keep up (a background notification, the sidebar's spinner, a probe reading the store).
 */
function nextFrame(flush: () => void): () => void {
  let done = false;
  const run = (): void => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    flush();
  };
  const raf = requestAnimationFrame(run);
  const timer = setTimeout(run, 50);
  return () => {
    done = true;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  };
}

export function connectPi(): () => void {
  if (disconnect !== null) return disconnect;
  const router = createEventRouter(createPiSink(usePiStore, { refuseUiRequest, frame: nextFrame }));
  // Subscribing at module-init time (pre-mount) — the preload event hub
  // buffers anything main pushed before this point and flushes it here.
  const unsubscribe = window.piDesktop.onEvent('pi:event', (event) => router.handleEvent(event));

  // Drain queued sends whenever the pipe is IDLE. A message typed while a turn was
  // in-flight (or while another chat streams in the background) is held in the
  // store (ChatComposer) and dispatched here as its OWN sequential turn the moment
  // there's capacity. The idle predicate + the FIFO/latch/restore semantics live
  // in pi-slice (`createQueueDrain`) where they are unit-testable; this only binds
  // the dispatcher.
  const unsubscribeQueue = usePiStore.subscribe(
    createQueueDrain((head) => sendPrompt(head.text, head.images, head.agentMessage)),
  );

  // Report the chat pi is working for to main so a model-spawned subagent
  // (spawn_subagent → app bridge) nests under it in the sidebar dropdown. That
  // is the chat running in the background while one runs, not the one on
  // screen: nested under the viewed chat, a background chat's subagent was
  // killed with the wrong chat and outlived its own (chat-jobs has the rule).
  let lastReportedSession = '';
  const unsubscribeSession = usePiStore.subscribe((state) => {
    const file =
      ownerOfJob({
        agent: undefined,
        childParent: undefined,
        bgRun: state.bgRun,
        viewed: state.session?.sessionFile ?? null,
      }) ?? '';
    if (file === lastReportedSession) return;
    lastReportedSession = file;
    void window.piDesktop.invoke('pi:report-active-session', { sessionFile: file });
  });

  const unsubscribeStopped = watchStoppedTurns();
  const unsubscribeQuit = window.piDesktop.onEvent('app:pause-for-quit', () => {
    void pauseForQuit();
  });

  disconnect = () => {
    unsubscribe();
    unsubscribeQueue();
    unsubscribeSession();
    unsubscribeStopped();
    unsubscribeQuit();
    disconnect = null;
  };
  return disconnect;
}

/**
 * Stable id for THIS conversation surface (Wave D). When no project/working
 * folder is selected, main roots the pi child at this conversation's own
 * `~/.bobble/sandbox/<id>/` sandbox (see electron/sandbox.ts + pi-main) so
 * a bare "make me a file" lands in a dedicated folder rather than the user's
 * HOME. Persisted in sessionStorage so a window reload keeps the same sandbox;
 * a new window is a new conversation and mints a fresh id. (Note: a projectless
 * "New chat" reuses the same sandbox — pi's cwd is fixed at spawn and
 * new_session deliberately never respawns.)
 */
const CONVERSATION_ID_KEY = 'pi-desktop:conversationId';
let conversationIdCache: string | null = null;

function mintConversationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through to the non-crypto fallback */
  }
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function conversationId(): string {
  if (conversationIdCache !== null) return conversationIdCache;
  let store: Storage | null = null;
  try {
    store = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    store = null; // storage can throw under strict privacy settings
  }
  const existing = store?.getItem(CONVERSATION_ID_KEY) ?? null;
  const id = existing ?? mintConversationId();
  if (existing === null) {
    try {
      store?.setItem(CONVERSATION_ID_KEY, id);
    } catch {
      /* unavailable — the in-memory cache still keeps it stable this session */
    }
  }
  conversationIdCache = id;
  return id;
}

export async function startPi(opts: { cwd?: string; sessionPath?: string } = {}) {
  // A fresh session (no explicit sessionPath) should adopt the saved custom
  // instructions on its first prompt.
  if (opts.sessionPath === undefined) armSessionInstructions();
  // Always carry the conversation id so main can root a projectless session at
  // its dedicated sandbox; an explicit `cwd` in `opts` still wins downstream.
  return window.piDesktop.invoke('pi:start', { conversationId: conversationId(), ...opts });
}

/** Force a fresh pi child (dispose → whenExited → respawn) — the recovery path
 * for a wedged bridge (pi:start returns the live-but-stuck one) and the
 * model-switch seam (afm/local-model respawn to re-read models.json). NOT the
 * New-chat path anymore — that uses newSession(), which never respawns. */
export async function restartPi(
  opts: { cwd?: string; sessionPath?: string } | undefined = undefined,
) {
  // A new-chat restart (no sessionPath) re-arms custom instructions; a restart
  // that re-opens a specific session (e.g. to apply search keys) does not.
  if (opts?.sessionPath === undefined) armSessionInstructions();
  // Mark the dispose+respawn as DELIBERATE so the pi-exit it triggers is not
  // surfaced as a crash toast (model switch, search-key apply, recovery
  // restart). The pi-slice consumes this flag on the paired bridge-exit; the
  // finally clears it for the already-dead-bridge case (recovery restart after
  // a real crash), where no fresh exit event fires to consume it.
  usePiStore.setState({ intentionalRestart: true });
  try {
    // Same conversation id as the initial spawn: a projectless respawn (project
    // cleared, model switch with no session to resume) lands back in this
    // conversation's sandbox rather than HOME.
    const res = await window.piDesktop.invoke('pi:restart', {
      conversationId: conversationId(),
      ...(opts ?? {}),
    });
    /*
     * THE FOLDER SURVIVES THE RESPAWN. A fresh pi knows only the cwd it was
     * spawned with; this chat's working folder — decided at its first message
     * and handed over with `/harness workspace` — lives in the harness's
     * runtime, which the respawn threw away. MEASURED 2026-09-15: the guardian
     * shed a picture under memory pressure, the app relaunched the chat model
     * gently and respawned pi, and the model's next `--save_to=cow-moon.png`
     * landed in ~/Bobble instead of ~/Bobble/image-of-a-cow while the prompt
     * still said the folder was the working directory.
     */
    if (currentWorkspace !== null) await applyWorkspace(currentWorkspace);
    return res;
  } finally {
    // NOT synchronously. The bridge-exit event is delivered over IPC and can land
    // a tick or two AFTER `pi:restart` resolves — clearing the flag here raced it,
    // and the deliberate restart then surfaced as a crash notice. Hold the flag
    // briefly so the paired exit can consume it; the timer is the backstop for the
    // already-dead-bridge case (recovery after a real crash), where no fresh exit
    // event ever arrives to consume it.
    setTimeout(() => usePiStore.setState({ intentionalRestart: false }), 3000);
  }
}

/**
 * New chat: start a fresh session INSIDE the running pi (`new_session` RPC).
 * Unlike restartPi this does NOT dispose/respawn the child — pi keeps the same
 * pid, no "pi exited" crash toast fires, and nothing new appears in the dock. It
 * resets the rendered thread + transient run state, re-arms the saved custom
 * instructions for the fresh session's first prompt (round-4 armed this on the
 * old restart path), and points the store at pi's new session.
 */
/**
 * Compact the conversation: summarise the history so the window frees up.
 *
 * THE IDLE GATE LIVES HERE because this is the side that knows. pi's
 * `compact()` calls `abort()` first, so firing it mid-turn silently kills the
 * reply the user is reading — and the user pressing "compact" while a model is
 * mid-sentence has not asked for that.
 *
 * The call is UNTIMED in main (see `pi:compact`): compaction is a generation,
 * and a small model summarising a full window takes longer than the 30 s every
 * other mutate is capped at.
 *
 * `isCompacting` is set by the router from pi's own `compaction_start` /
 * `compaction_end`, so the UI has a real state to show for the 30–120 s this
 * takes rather than looking frozen.
 */
export async function compactSession(): Promise<{ ok: boolean; error?: string }> {
  const store = usePiStore.getState();
  if (store.agent.isStreaming || store.promptInFlight) {
    return { ok: false, error: 'wait for the reply to finish, then compact' };
  }
  if (store.agent.isCompacting) return { ok: false, error: 'already compacting' };
  const res = await window.piDesktop
    .invoke('pi:compact', undefined)
    .catch((e: unknown) => ({ success: false, error: String(e) }));
  return res.success ? { ok: true } : { ok: false, error: res.error ?? 'compaction failed' };
}

export async function newSession(): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> {
  const store = usePiStore.getState();
  const bg = store.bgRun;
  const viewed = store.session?.sessionFile ?? null;
  const activeStreaming = store.agent.isStreaming || store.promptInFlight;

  // A chat is streaming — the viewed one, OR one already in the background. Open a
  // DEFERRED new chat WITHOUT touching pi: `pi:new-session` would dispose the
  // running turn (killing the reply + popping a false "finished"). Keep pi pinned
  // to the running chat; the fresh pi session is created lazily on this chat's
  // first send (ensurePiOnViewedSession), which queues until that chat finishes.
  if (activeStreaming || bg?.streaming === true) {
    captureCurrentSession();
    if (activeStreaming && bg === null && viewed !== null) {
      usePiStore.setState({
        bgRun: {
          sessionFile: viewed,
          messages: usePiStore.getState().messages,
          streaming: true,
          title: store.windowTitle,
        },
      });
    }
    pendingNewSession = true;
    usePiStore.getState().setMessagesExternal([]);
    resetCanvasForNewSession();
    armSessionInstructions();
    // No pi session yet — a null pointer so nothing dispatches into the bg chat.
    usePiStore.setState((s) => ({
      session: { ...(s.session ?? {}), sessionFile: undefined, sessionId: undefined },
    }));
    return { ok: true };
  }

  // Preserve the chat we're leaving (its messages + canvas) so it restores on
  // return, and halt any in-flight turn so it can't leak into the new chat.
  captureCurrentSession();
  // Drop any parked pre-dispatch send so it can't fire into the fresh session.
  invalidateInFlightSend();
  if (agentInFlight()) await abortPi();
  pendingNewSession = false;

  /*
   * PAINT THE EMPTY CHAT, THEN TELL PI. The user: "clicking new chat still takes a
   * few seconds."
   *
   * This used to `await pi:new-session` and `await get_state` before clearing a
   * single pixel, so pressing New chat left you in the old conversation for as
   * long as the pi child took to answer — which on a busy machine is the couple
   * of seconds he is describing. Nothing in the reset needs pi's answer: an
   * empty thread, a fresh canvas and a cleared pointer are all local facts.
   *
   * The RPC still starts immediately (NOT lazily at first send — a new chat's
   * first message is exactly where latency is most expensive), and the promise
   * is parked where a send can wait on it. Same shape as a chat switch, which
   * paints first for the same reason: see `pendingPiSwitch`.
   */
  usePiStore.getState().setMessagesExternal([]);
  // Session isolation (backlog #2): a new conversation gets its OWN clean canvas
  // — drop the previous chat's accumulated tabs + close the rail so canvases
  // don't pile up across "separate" chats.
  resetCanvasForNewSession();
  // A fresh session adopts the saved custom instructions on its first prompt.
  armSessionInstructions();
  // Nothing may dispatch into the chat we just left while the RPC is in flight.
  usePiStore.setState((s) => ({
    session: { ...(s.session ?? {}), sessionFile: undefined, sessionId: undefined },
  }));

  /*
   * ONE promise covering the whole hand-off, so awaiting it leaves the store
   * fully repointed. Waiting on the create alone would let a send dispatched a
   * moment later run with no session pointer at all.
   */
  const rpc = (async () => {
    const res = await window.piDesktop.invoke('pi:new-session', undefined);
    if (!res.success) return { ok: false, error: res.error };
    if (res.cancelled === true) return { ok: true, cancelled: true };
    // Sync the store's session id/file to pi's new session so the sidebar refresh
    // trigger + selected-row highlight track it (pi emits no session event here).
    const state = await getPiState();
    if (state.success && state.state !== undefined) {
      usePiStore.setState((s) => ({
        session: {
          ...s.session,
          sessionFile: state.state?.sessionFile,
          sessionId: state.state?.sessionId,
        },
      }));
    }
    return { ok: true };
  })();
  pendingNewSessionRpc = rpc;
  const settled = await rpc;
  if (pendingNewSessionRpc === rpc) pendingNewSessionRpc = null;
  return settled;
}

/** Answer one of pi's dialogs "no answer" — what dismissing it does. */
function refuseUiRequest(id: string): void {
  void window.piDesktop
    .invoke('pi:respond-ui', { id, answer: { cancelled: true } })
    .catch(() => undefined);
}

/** How long a delete waits for pi to acknowledge an abort. */
const ABORT_ANSWER_MS = 3_000;

/**
 * Abort pi's turn and wait for the acknowledgement — but not forever. pi sends
 * it only once the turn has ended, and a turn inside a tool that ignores the
 * abort (the CEO's `talk_to_manager`, a generation waiting on its job) ends
 * when that tool does, which can be the better part of an hour. True when pi
 * answered in time.
 */
async function abortTurn(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answered = await Promise.race([
    window.piDesktop.invoke('pi:abort', undefined).then(
      () => true,
      () => true,
    ),
    new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), ABORT_ANSWER_MS);
    }),
  ]);
  clearTimeout(timer);
  return answered;
}

/**
 * LEAVE A CHAT THAT IS BEING DELETED — at once — and stop its turn.
 *
 * The user (2026-09-23): "clicking delete on a chat should instantly terminate any
 * generation of any kind happening and immediately remove it from the user
 * interface". A chat can be alive here in two places:
 *
 *  - ON SCREEN. The view moves to a fresh chat first — `newSession` paints
 *    before it asks pi anything, and parks a running turn in `bgRun` so what
 *    the dying turn still streams never lands in the new, empty chat — and
 *    only then is the turn stopped.
 *  - RUNNING BEHIND ANOTHER CHAT (`bgRun`). Its turn is stopped where it is;
 *    the chat on screen does not move.
 *
 * Then pi is moved OFF the deleted file, to the chat on screen, as soon as the
 * turn has ended rather than at the next send: while pi sits on a file,
 * anything it writes — the aborted reply, a model change — writes the deleted
 * chat back into existence. (Main sweeps such a file away again; this keeps
 * the window short.) Subagents, teams and generations are the caller's; this
 * is only about the one pi.
 */
export async function abandonChats(files: readonly string[]): Promise<void> {
  const gone = (f: string | null | undefined): boolean =>
    typeof f === 'string' && files.includes(f);
  const store = usePiStore.getState();
  /*
   * A question the deleted chat asked, and its unread dot, go with it — and
   * the question is ANSWERED ("no answer"), not just hidden. pi acknowledges
   * an abort only once its turn has ended, and a turn inside `ask_user` or a
   * permission prompt ends only when that dialog is answered. Hidden, it could
   * never be, and the abort below never came back: every later message in
   * every chat queued behind a chat that no longer existed.
   */
  const asked = store.uiRequests.filter((r) => gone(r.sessionFile));
  usePiStore.setState((s) => ({ uiRequests: s.uiRequests.filter((r) => !gone(r.sessionFile)) }));
  for (const r of asked) refuseUiRequest(r.id);
  for (const f of files) store.clearUnread(f);

  // Did pi acknowledge the abort? One it did not is a turn that will not end.
  let answered = true;
  if (gone(store.session?.sessionFile)) {
    const running = store.agent.isStreaming || store.promptInFlight;
    if (store.resuming) {
      await window.piDesktop.invoke('pi:resume-abort', undefined).catch(() => undefined);
    }
    const opened = newSession();
    for (const f of files) sessionSnapshots.delete(f);
    if (running) answered = await abortTurn();
    await opened;
  } else if (store.bgRun !== null && gone(store.bgRun.sessionFile) && store.bgRun.streaming) {
    answered = await abortTurn();
  }
  for (const f of files) sessionSnapshots.delete(f);

  if (!gone(usePiStore.getState().bgRun?.sessionFile)) return;
  /*
   * WAIT FOR THE TURN TO END — and stop it again if it has not. A prompt that
   * reached pi a moment before the abort starts its turn AFTER it, and would
   * run to the end on a chat that no longer exists.
   */
  const stopped = (): boolean => {
    const bg = usePiStore.getState().bgRun;
    return bg === null || !gone(bg.sessionFile) || !bg.streaming;
  };
  for (let attempt = 0; answered && attempt < 3 && !stopped(); attempt++) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        off();
        resolve();
      }, 1_500);
      const off = usePiStore.subscribe(() => {
        if (!stopped()) return;
        clearTimeout(timer);
        off();
        resolve();
      });
    });
    if (!stopped()) answered = await abortTurn();
  }
  /* A turn that will not end is let go: moving pi disposes it. */
  if (!stopped()) {
    usePiStore.setState((s) =>
      s.bgRun === null ? {} : { bgRun: { ...s.bgRun, streaming: false } },
    );
  }
  await ensurePiOnViewedSession();
}

/** `data:<mime>;base64,<data>` → pi ImageContent. */
function dataUriToImage(uri: string): ImageContent | null {
  const match = uri.match(/^data:([^;]+);base64,(.*)$/s);
  if (match === null) return null;
  return { type: 'image', mimeType: match[1] ?? 'image/png', data: match[2] ?? '' };
}

/**
 * WHERE A SEND'S TIME GOES, for the TTFT probes: wall-clock marks (Date.now, so
 * they line up with main's and pi's logs) on a small ring at
 * `window.__send_marks`. The user's bar is a first token "exactly 0 or
 * incredibly negligible" after Enter, and every await between the echo and the
 * request leaving pi is ours, not the model's: these say which one it was.
 */
export function sendMark(what: string): void {
  const w = window as Window & { __send_marks?: { what: string; at: number }[] };
  if (w.__send_marks === undefined) w.__send_marks = [];
  w.__send_marks.push({ what, at: Date.now() });
  if (w.__send_marks.length > 60) w.__send_marks.shift();
}

/**
 * PUT WHAT A MESSAGE BROUGHT IN THE CHAT'S WORKSPACE, AS `attachments/<name>`.
 *
 * The message names its attachments inside the model's own folder (agent-message.ts
 * modelPaths — the user, 2026-11-29: no `/var/folders/…/attachments/…` anywhere, "it's
 * just cd attachments"). Main copies or links each one there (attachments:place). A
 * name that already held something else comes back changed, and the body says the
 * new one: rare, and it costs only that turn's primed draft.
 */
async function placeAttachments(body: string): Promise<string> {
  const root = currentWorkspace;
  if (root === null || root === '') return body;
  const split = splitAttachedFiles(body);
  const named = [
    ...split.images.map((r) => r.path),
    ...split.refs.map((r) => r.path),
    ...split.files.flatMap((f) => (f.path !== undefined ? [f.path] : [])),
  ];
  const items = named
    .filter((p) => p.startsWith(`${ATTACHMENTS_FOLDER}/`))
    .flatMap((p) => {
      const from = attachmentSource(p);
      return from !== undefined ? [{ as: p, from }] : [];
    });
  if (items.length === 0) return body;
  const res = await window.piDesktop.invoke('attachments:place', { root, items }).catch(() => null);
  let out = body;
  for (const r of res?.placed ?? []) {
    if (r.to === r.as) continue;
    out = out
      .split('\n')
      .map((line) =>
        line.startsWith(`Attached image: ${r.as} (`) ||
        line.startsWith(`Attached file: ${r.as} (`) ||
        line === `Attached folder: ${r.as}` ||
        line === `Attached file \`${r.as}\`:`
          ? line.replace(r.as, r.to)
          : line,
      )
      .join('\n');
  }
  return out;
}

/**
 * Sends a prompt with a local user-message echo (the RPC has no user event).
 * `agentMessage` decouples what pi receives from what the bubble shows — the
 * composer uses it to fold attached text-file contents into pi's copy without
 * bloating the visible bubble. The custom-instructions preamble (if armed) is
 * applied to pi's copy only.
 */
export async function sendPrompt(
  message: string,
  imageDataUris: string[] = [],
  agentMessage?: string,
) {
  // A chat is still streaming in the BACKGROUND ⇒ pi is busy on another session.
  // Queue this send for the viewed chat rather than dispatch it into the background
  // one (the composer normally queues first; this is the safety net for the drain /
  // programmatic callers). No echo here — it shows as a queued bubble.
  const bgNow = usePiStore.getState().bgRun;
  if (bgNow?.streaming === true) {
    usePiStore.getState().enqueueSend({
      text: message,
      images: imageDataUris,
      ...(agentMessage !== undefined ? { agentMessage } : {}),
    });
    return;
  }
  // Echo the user's message IMMEDIATELY (before any awaits) — a fresh send inits
  // the chat + shows the bubble at once, never "delete the text, wait 60s, then
  // show it" (the user). Safe because a server-load restart (restartPi) preserves the
  // local thread and does NOT bump the session epoch, so the echo survives the
  // ensureChatServerReady wait below.
  /* A new message moves the chat on: a paused or stopped turn is no longer the thing
     to resume (Resume itself cleared it before sending its own). */
  if (!isResumePrompt(message) && usePiStore.getState().pausedChat !== null) {
    cancelAutoResume();
    usePiStore.setState({ pausedChat: null });
  }
  usePiStore.getState().appendUser(message, imageDataUris, agentMessage);
  sendMark('echo');
  // What ⌘Z would take back, and how far it has got (see unsendLastSend).
  const mine: LastSend = {
    echoId: usePiStore.getState().messages.at(-1)?.id ?? '',
    body: null,
    acked: null,
    cancelled: false,
  };
  lastSend = mine;
  // The chat's folder is created HERE, on the first send — not when the chat was
  // opened. See ensureChatWorkspace.
  await ensureChatWorkspace(message);
  sendMark('workspace');
  // What the message brought goes where it says it is: `attachments/<name>` in the
  // chat's workspace (placeAttachments).
  if (agentMessage !== undefined) {
    const placed = await placeAttachments(agentMessage);
    if (placed !== agentMessage) {
      agentMessage = placed;
      usePiStore.setState((s) => ({
        messages: s.messages.map((m) =>
          m.id === mine.echoId && m.kind === 'user' ? { ...m, agentText: placed } : m,
        ),
      }));
    }
    sendMark('placed');
  }
  // Mark in-flight the instant we accept the send (before the awaits below, which
  // can be a multi-second vision relaunch). This bridges the dispatch→agent_start
  // gap so a 2nd message sent during it STEERS instead of racing in as a fresh
  // send (which reorders the echoes ahead of the first assistant turn). Cleared by
  // agent_start / agent_end, and on every early return below.
  usePiStore.setState({ promptInFlight: true });
  /*
   * A THROW MUST NOT LEAVE THE CHAT IN-FLIGHT FOREVER.
   *
   * The user: "sending a message to steer mid-chat, or pause-then-send … often ends
   * in a never-sending message." This is how. Everything between here and the
   * dispatch can throw — moving pi onto the viewed session, a vision relaunch,
   * the Auto router, waiting for the server, and the `pi:prompt` invoke itself —
   * and `promptInFlight` is otherwise only lowered by `agent_start`/`agent_end`,
   * neither of which is coming for a turn that never started.
   *
   * A store stuck in-flight silently swallows everything after it: the composer
   * queues each new message (it sees a turn in flight) and the drain refuses to
   * dispatch (it sees the same), so a message sits as a faded bubble that never
   * sends — and the queue can never recover on its own. `pausePi` already
   * documents this exact failure; it just had no equivalent on the error path.
   *
   * The flag is lowered only when something WENT WRONG. On the happy path it
   * stays raised for the turn, which is what it is for.
   */
  try {
    await dispatchPrompt();
    return;
  } catch (error) {
    usePiStore.setState({ promptInFlight: false });
    throw error;
  }

  async function dispatchPrompt(): Promise<unknown> {
    // A message taken back a moment ago is still being rewound out of pi's
    // session; this one goes into the session AFTER that, not the one before.
    if (unsending !== null) await unsending;
    // pi may be parked on a chat that finished streaming in the background — move it
    // onto the viewed chat (saving the finished bg thread) before we dispatch.
    await ensurePiOnViewedSession();
    // Capture the session boundary: the awaits below can hard-restart llama (a vision
    // relaunch or an Auto tier switch), and if the user switches / starts a new chat
    // during that window, this prompt must NOT land in the new chat (BUG: sent message
    // appeared in a freshly-started chat).
    const epochAtSend = usePiStore.getState().sessionEpoch;

    // Did the on-demand vision relaunch fail to give us a model that can SEE? (Only
    // relevant on an image turn.) If so, we must not dispatch the image — a text-only
    // llama-server just drops the request → a bare "fetch failed".
    let visionUnavailable = false;
    let visionReason: string | undefined;
    if (messageNeedsVision({ imageDataUris })) {
      // Round-12 on-demand VISION (ask #3): an image needs a multimodal model. Relaunch
      // the current model (or a vision-capable pick) BEFORE dispatch — sticky, restart-
      // based. Gated by the in-flight lock (a vision relaunch is a hard restart, so
      // an in-flight send is steered into the running turn instead). The result is now
      // CHECKED (previously ignored, which is why images 'fetch failed' on a text model):
      // ok:false covers both "no vision model" and "the mmproj download/relaunch failed".
      if (!agentInFlight()) {
        const vision = await ensureVisionMode();
        visionUnavailable = !vision.ok;
        visionReason = vision.reason;
      }
      // …and a server to send it to. With Vision OFF (or a server that can
      // already see) nothing relaunches, so this is the only thing that brings
      // a crashed or stopped chat server back — as the text branch below does.
      if (!visionUnavailable) await ensureChatServerReady();
    } else {
      // Round-12 Auto router (W3): when the selection is Auto, classify this prompt and
      // switch the running model to the routed tier BEFORE dispatch. Awaited; no-op
      // unless mode==='auto'; never throws.
      await maybeRouteAuto(agentMessage ?? message, { hasImages: false });
      // Guarantee the selected model's server is up + the model is loaded before we
      // POST — otherwise pi fetches a dead/loading endpoint → "fetch failed" / 503.
      // WAITS for a loading server (never restarts it); starts one only if none is
      // coming up. The echo is already on screen, so this wait is visible as the
      // model-loading indicator, not a blank pause.
      await ensureChatServerReady();
    }

    // ONE guard after all the awaits: a session switch raced us → drop this send (the
    // echo was appended to the now-cleared old session; do NOT dispatch into the new one).
    // …and so did ⌘Z, if the user took the message back while it was still parked
    // here (a model loading, a vision relaunch): it never reaches pi at all.
    if (usePiStore.getState().sessionEpoch !== epochAtSend || mine.cancelled) {
      if (!mine.cancelled) usePiStore.setState({ promptInFlight: false });
      return;
    }
    sendMark('ready');

    /*
     * THE MODEL DID NOT START: HOLD THE MESSAGE. The wait above can end with
     * no server — a launch that failed, nothing downloaded, a load past five
     * minutes. Dispatching anyway sent the message to nobody and it came back
     * as a red "fetch failed" (the user, 2026-10-08). It is held instead, exactly
     * as pi would get it, and the card under the bubble says why and sends it
     * on Try again (HeldSendCard → retryHeldSend). `lastServerProblem` is set
     * only when the wait ran and gave up, so a run with no local server at all
     * (`?piNoServer`, a remote endpoint) dispatches as before.
     */
    const problem = lastServerProblem();
    if (problem !== null && !visionUnavailable && !chatServerReady()) {
      usePiStore.setState({ promptInFlight: false });
      useHeldSendStore.getState().hold({
        sessionFile: usePiStore.getState().session?.sessionFile ?? null,
        echoId: mine.echoId,
        message: withPendingInstructions(agentMessage ?? message),
        images: imageDataUris
          .map(dataUriToImage)
          .filter((img): img is ImageContent => img !== null),
        problem,
        retrying: false,
      });
      return;
    }
    /*
     * A message already held for this chat goes first: the model is up now, and
     * leaving it unanswered above this one would be a question skipped.
     */
    const carried = useHeldSendStore.getState().held;
    if (
      carried !== null &&
      carried.echoId !== mine.echoId &&
      carried.sessionFile === (usePiStore.getState().session?.sessionFile ?? null)
    ) {
      useHeldSendStore.getState().clear();
      await window.piDesktop.invoke('pi:prompt', {
        message: carried.message,
        ...(carried.images.length > 0 ? { images: [...carried.images] } : {}),
      });
    }

    if (visionUnavailable) {
      // A picture and no model that can see it: held, with the fixes — a model
      // that can see, or the words on their own (HeldSendCard). Not a line of
      // reply carrying the relaunch's raw reason.
      usePiStore.setState({ promptInFlight: false });
      useHeldSendStore.getState().hold({
        sessionFile: usePiStore.getState().session?.sessionFile ?? null,
        echoId: mine.echoId,
        message: withPendingInstructions(agentMessage ?? message),
        images: imageDataUris
          .map(dataUriToImage)
          .filter((img): img is ImageContent => img !== null),
        problem: { kind: 'no-vision', detail: visionReason ?? '' },
        retrying: false,
      });
      return;
    }

    const images = imageDataUris
      .map(dataUriToImage)
      .filter((img): img is ImageContent => img !== null);
    const body = {
      message: withPendingInstructions(agentMessage ?? message),
      ...(images.length > 0 ? { images } : {}),
    };
    // Re-check RIGHT HERE, not just at the composer's gate: everything above can
    // await for seconds (a vision relaunch, an Auto tier switch, waiting for the
    // server), so a turn may have started since this send was accepted. Dispatching
    // a bare prompt into a busy pi is REJECTED ("Agent is already processing…"),
    // which stranded the echo as a user bubble with no reply and raised a red toast
    // (The user's blank-gap repro). See {@link deliveryForSend} for which queue it lands
    // in and why.
    const delivery = deliveryForSend(agentInFlight());
    mine.body = body.message;
    sendMark('invoke');
    const acking = window.piDesktop.invoke('pi:prompt', { ...body, ...delivery.body });
    mine.acked = acking.catch(() => undefined);
    const ack = await acking;
    sendMark('ack');
    // The dispatch, not a turn, has to lower the in-flight bridge for a steer: it
    // joins a run that ALREADY started, so `agent_start` will not fire again.
    if (delivery.clearsInFlight) usePiStore.setState({ promptInFlight: false });
    // Belt and braces for any race the check above still loses (pi's view of busy
    // is authoritative, ours is a mirror): retry once into the steering queue
    // instead of surfacing the rejection.
    if (ack?.success === false && /already processing/i.test(ack.error ?? '')) {
      const retry = await window.piDesktop.invoke('pi:prompt', {
        ...body,
        streamingBehavior: 'steer',
      });
      usePiStore.setState({ promptInFlight: false });
      return reportRejectedSend(retry, heldFor());
    }
    return reportRejectedSend(ack, heldFor());

    /** This send, as a held message (a refusal holds it under its bubble). */
    function heldFor(): Pick<HeldSend, 'sessionFile' | 'echoId' | 'message' | 'images'> {
      return {
        sessionFile: usePiStore.getState().session?.sessionFile ?? null,
        echoId: mine.echoId,
        message: body.message,
        images: images,
      };
    }
  }
}

/**
 * WHICH QUEUE A MID-RUN MESSAGE LANDS IN — and who lowers the in-flight bridge.
 *
 * The user, after a mid-run message disappeared: "I attempted to ask a follow up /
 * steering prompt in the middle of the action which I assumed would be properly
 * queued greyed out sent, and then at the next tool result, my prompt would be
 * passed along and the following thinking block would address my prompt as it
 * would be in context then. however that was wrong."
 *
 * What the user described is pi's STEERING queue, precisely. In pi-agent-core's
 * `agent-loop.js` the loop re-reads it immediately after every turn:
 *
 *     await emit({ type: "turn_end", message, toolResults });
 *     pendingMessages = (await config.getSteeringMessages?.()) || [];
 *
 * and the inner loop re-enters while `pendingMessages.length > 0`, injecting them
 * as real user messages BEFORE the next assistant response. A steer therefore
 * arrives at the next tool round even if the model had stopped calling tools.
 *
 * A FOLLOW-UP is read only after that inner loop exits — after the whole run.
 * That is not just slower, it is the difference between arriving and never
 * arriving: the run this was reported from was ABORTED by the loop detector after
 * five failing tool calls, and an aborted run drops its follow-up queue unread.
 * Audited against the session transcript: the user's text appears nowhere in it — the
 * only second user message in the whole file is the loop detector's own steer.
 *
 * The second half of the bug is the spinner. `promptInFlight` bridges the
 * dispatch→`agent_start` gap of a NEW run; a steer joins a run that has already
 * started, so `agent_start` never fires again and only `agent_end` — ten minutes
 * later, or never — would have cleared it. That is the "processing spinner that
 * never clears". The dispatch clears it itself.
 */
export function deliveryForSend(inFlight: boolean): {
  body: { streamingBehavior?: 'steer' };
  clearsInFlight: boolean;
} {
  return inFlight
    ? { body: { streamingBehavior: 'steer' }, clearsInFlight: true }
    : { body: {}, clearsInFlight: false };
}

/**
 * A SEND THAT WAS REFUSED HAS TO SAY SO.
 *
 * The user, with a screenshot of a thread that stayed like this indefinitely: "it
 * looked like this by the way that whole time, blank screen" — their message on
 * screen, nothing under it, no reply, no error, no processing ring, and no Stop
 * button in the composer. The app looked idle and willing. It had simply
 * swallowed the rejection.
 *
 * `pi:prompt` returns an ack. The already-processing case is retried as a
 * follow-up just above; EVERY other failure was returned to a caller that never
 * looked at it, so the echo stranded and the turn never existed. Measured cause
 * in the run that produced that screenshot: the machine had run out of room for
 * the model server, so the dispatch was refused — a condition the user can
 * actually act on, reported as silence.
 *
 * The vision-unavailable path two blocks up already does exactly this. This is
 * the same courtesy for the other way a send can die.
 */
export function reportRejectedSend<T extends { success?: boolean; error?: string } | undefined>(
  ack: T,
  /**
   * The message as pi would have got it. With it, the refusal holds the
   * message under its bubble (HeldSendCard: what happened, Try again) instead
   * of a line of reply text carrying the bridge's raw words.
   */
  held?: Pick<HeldSend, 'sessionFile' | 'echoId' | 'message' | 'images'>,
): T {
  if (ack?.success !== false) return ack;
  // The turn never started, so nothing downstream will ever clear this.
  usePiStore.setState({ promptInFlight: false });
  if (held !== undefined) {
    useHeldSendStore.getState().hold({
      ...held,
      problem: { kind: 'refused', detail: ack.error ?? '' },
      retrying: false,
    });
    return ack;
  }
  usePiStore
    .getState()
    .appendAssistantText(
      "That message wasn't sent. Nothing has been lost; send it again. If this keeps happening, choose the model again from the model menu.",
    );
  return ack;
}

/**
 * TRY AGAIN, FOR A HELD MESSAGE: start the model again (or wait for the one
 * coming up), then send the message exactly as it was held. If the model still
 * does not start, the message stays held with the new reason.
 */
export async function retryHeldSend(
  opts: {
    /** "Send without the picture": the words alone. */
    readonly withoutImages?: boolean;
  } = {},
): Promise<void> {
  const stored = useHeldSendStore.getState().held;
  if (stored === null || stored.retrying) return;
  const held = opts.withoutImages === true ? { ...stored, images: [] } : stored;
  useHeldSendStore.getState().setRetrying(true);
  usePiStore.setState({ promptInFlight: true });
  try {
    await ensurePiOnViewedSession();
    if (held.images.length > 0) {
      // A picture needs a model that can see it — the same relaunch a send makes.
      const vision = await ensureVisionMode();
      if (!vision.ok) {
        useHeldSendStore.getState().hold({
          ...held,
          problem: { kind: 'no-vision', detail: vision.reason ?? '' },
          retrying: false,
        });
        usePiStore.setState({ promptInFlight: false });
        return;
      }
    }
    await ensureChatServerReady();
    const problem = lastServerProblem();
    if (problem !== null && !chatServerReady()) {
      useHeldSendStore.getState().hold({ ...held, problem, retrying: false });
      usePiStore.setState({ promptInFlight: false });
      return;
    }
    useHeldSendStore.getState().clear();
    const delivery = deliveryForSend(agentInFlight());
    const ack = await window.piDesktop.invoke('pi:prompt', {
      message: held.message,
      ...(held.images.length > 0 ? { images: [...held.images] } : {}),
      ...delivery.body,
    });
    if (delivery.clearsInFlight) usePiStore.setState({ promptInFlight: false });
    reportRejectedSend(ack, held);
  } catch (error) {
    usePiStore.setState({ promptInFlight: false });
    useHeldSendStore.getState().hold({
      ...held,
      problem: { kind: 'failed', detail: error instanceof Error ? error.message : String(error) },
      retrying: false,
    });
  }
}

/**
 * ✕ on a queued message: take it back. Its words go back into the composer
 * (after anything already typed there) so nothing the user wrote is lost.
 */
export function retractQueued(index: number): void {
  const s = usePiStore.getState();
  const item = s.queuedSends[index];
  if (item === undefined) return;
  usePiStore.setState({
    queuedSends: s.queuedSends.filter((_, i) => i !== index),
    ...(item.text.trim() === '' ? {} : { composerRetract: item.text }),
  });
}

/**
 * Interrupt on a queued message: stop the reply that is coming and send this
 * one now. It moves to the head of the queue and the turn is stopped WITHOUT
 * clearing the queue (abortPi drops it — Stop means stop everything); the drain
 * sends it the moment the turn has ended.
 */
export async function interruptWithQueued(index: number): Promise<void> {
  const s = usePiStore.getState();
  const item = s.queuedSends[index];
  if (item === undefined) return;
  usePiStore.setState({
    queuedSends: [item, ...s.queuedSends.filter((_, i) => i !== index)],
  });
  if (s.agent.isStreaming || s.promptInFlight) {
    await window.piDesktop.invoke('pi:abort', undefined);
  }
}

export async function abortPi() {
  // Stopping interrupts the current turn AND drops anything queued behind it —
  // the user asked to halt, so pending messages must not fire after the abort.
  const resuming = usePiStore.getState().resuming;
  // `promptInFlight: false` for the same reason as {@link pausePi}: a stop during
  // the dispatch→agent_start gap has no turn for pi to end, so nothing else ever
  // lowers the flag and the composer stays stuck showing Stop.
  usePiStore.setState({ queuedSends: [], pausedChat: null, promptInFlight: false });
  // Stop pressed DURING a token-exact resume: there's no pi turn to abort — cancel
  // the direct `/completion` continuation instead. Discards resumability (Stop).
  if (resuming) {
    usePiStore.setState({ resuming: false });
    return window.piDesktop.invoke('pi:resume-abort', undefined);
  }
  return window.piDesktop.invoke('pi:abort', undefined);
}

/**
 * Halt the CURRENT turn but KEEP the queue — the "Why isn't my message sending?"
 * modal's Stop. Stopping the running chat there is meant to FREE the slot so the
 * user's queued message goes through, so (unlike {@link abortPi}) it must not drop
 * the queue. A background run ends → the drain switches pi over + sends the queued
 * message; the same-chat case simply ends the current reply and the queue drains.
 */
export async function stopRunningForQueue(): Promise<void> {
  // Lower the dispatch bridge (see {@link pausePi}) — this path exists PURELY to
  // let the queue through, and a stuck `promptInFlight` is exactly what stops the
  // drain from running.
  cancelAutoResume();
  usePiStore.setState({ pausedChat: null, promptInFlight: false });
  await window.piDesktop.invoke('pi:abort', undefined);
}

/**
 * PAUSE the current turn (distinct from Stop): halt generation to free the local
 * model, but — unlike {@link abortPi} — KEEP any queued sends so they can now go
 * through, and record the chat as paused (with its last user prompt) so a Resume
 * affordance can continue it. The frozen partial reply is left in the thread. This
 * is the "free the model for another message, but I may come back to this reply"
 * control the user asked for, sitting left of Stop in the composer + the queue modal.
 *
 * The pause aborts the generation but the slot's KV (system+history+user+partial)
 * stays resident, which is what lets {@link resumePausedChat} continue the reply
 * TOKEN-EXACT rather than regenerate it.
 */
export async function pausePi(reason: PausedChat['reason'] = 'user'): Promise<void> {
  const store = usePiStore.getState();
  cancelAutoResume();
  usePiStore.setState({
    pausedChat: {
      sessionFile: store.session?.sessionFile ?? null,
      userText: lastUserText(store.messages),
      reason,
      why: stoppedReason(null, reason),
    },
    /*
     * RELEASE THE DISPATCH BRIDGE, ALWAYS.
     *
     * `promptInFlight` is normally cleared by `agent_start` / `agent_end`. Pause
     * can land BEFORE either exists: the composer flips to Stop/Pause the instant
     * Enter is pressed, and a send can sit for seconds in `ensureChatServerReady`
     * before it ever reaches pi. Aborting there is a no-op inside pi (there is no
     * turn), so no `agent_end` is coming — and the flag stays raised forever.
     * A store stuck in-flight is a chat that silently swallows everything after
     * it: the composer queues each new message (it sees a turn in flight) and the
     * drain refuses to dispatch (it sees the same), so the message just sits as a
     * faded bubble that never sends. Clearing it here is safe for the normal case
     * too — the turn we just aborted is over by definition.
     */
    promptInFlight: false,
  });
  // Pausing DURING a token-exact resume: cancel the direct `/completion`
  // continuation (not a pi turn) but stay resumable (pausedChat set above).
  if (store.resuming) {
    usePiStore.setState({ resuming: false });
    await window.piDesktop.invoke('pi:resume-abort', undefined);
    return;
  }
  await window.piDesktop.invoke('pi:abort', undefined);
}

/** The frozen partial assistant reply to continue: the last assistant row that
 * isn't still streaming. Null if the thread has no such row (nothing to continue). */
function frozenPartialAssistant(messages: ChatMsg[]): AssistantMsg | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m === undefined) continue;
    if (m.kind === 'assistant') return m.isStreaming === true ? null : m;
    if (m.kind === 'user') return null; // hit the prompt without an assistant row
  }
  return null;
}

/** Map a frozen reply's blocks to the resume payload (text/thinking only; a
 * tool-call block is not continued through the `/completion` path). */
function partialBlocksOf(assistant: AssistantMsg): ResumePartialBlock[] {
  const out: ResumePartialBlock[] = [];
  for (const b of assistant.blocks) {
    if (b.type === 'text') out.push({ type: 'text', text: b.text });
    else if (b.type === 'thinking') out.push({ type: 'thinking', thinking: b.thinking });
  }
  return out;
}

/** The EXACT `[system, ...history, user]` the paused turn was sent, from the
 * captured ground truth (the provider's `before_provider_request` snapshot —
 * includes the real system prompt, so the render is token-exact + KV-resident).
 * Null when unavailable → the caller reconstructs from the thread. */
function groundTruthMessages(): Array<Record<string, unknown>> | 'pictures-left-out' | null {
  const raw = usePiStore.getState().extensionStatus[ADVANCED_GROUNDTRUTH_KEY];
  if (raw === undefined || raw.length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as { messages?: unknown };
    if (!Array.isArray(parsed.messages)) return null;
    /* The copy carries no pictures (provider-llamacpp withoutPictureData: they were
       78 MB a request through main). Rebuilt from it, the prompt would differ from
       the one sent — the agent, which has them, continues instead. */
    if (raw.includes('"left_out_bytes"')) return 'pictures-left-out';
    return parsed.messages as Array<Record<string, unknown>>;
  } catch {
    return null;
  }
}

/** Fallback: reconstruct `[...history, user]` (no system prompt) from the thread,
 * up to but excluding the partial reply. Used only when the ground-truth capture
 * is unavailable — the continuation is still correct (the server re-prefills),
 * just not byte-identical to the never-paused one-shot. */
function reconstructMessages(
  messages: ChatMsg[],
  partialId: string,
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const m of messages) {
    if (m.kind === 'assistant' && m.id === partialId) break;
    if (m.kind === 'user') {
      out.push({ role: 'user', content: m.text });
    } else if (m.kind === 'assistant') {
      const text = m.blocks
        .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
        .map((b) => b.text)
        .join('');
      out.push({ role: 'assistant', content: text });
    }
  }
  return out;
}

let resumeCounter = 0;

/** The text of the chat's last message from the person ('' when there is none). */
function lastUserText(messages: readonly ChatMsg[]): string {
  const lastUser = [...messages]
    .reverse()
    .find((m) => m.kind === 'user' && !isResumePrompt(m.text));
  return lastUser !== undefined && lastUser.kind === 'user' ? lastUser.text : '';
}

/**
 * Whether the frozen reply is a plain answer: the first and only step after the
 * person's message, with no tool call in it. Only such a reply can be continued
 * token-exact — the raw `/completion` path has no agent loop to run a tool in.
 */
function isPlainReply(messages: readonly ChatMsg[], partial: AssistantMsg): boolean {
  if (partial.blocks.some((b) => b.type === 'toolCall')) return false;
  const at = messages.findIndex((m) => m.kind === 'assistant' && m.id === partial.id);
  for (let i = at - 1; i >= 0; i--) {
    const m = messages[i];
    if (m === undefined || m.kind === 'notice' || m.kind === 'bashExec') continue;
    return m.kind === 'user';
  }
  return false;
}

/**
 * Carry a stopped turn on through the agent: one short message ({@link RESUME_PROMPT}),
 * drawn as a quiet "Resumed" line. pi leaves the aborted or failed step out of what the
 * model reads, so the model goes on from the last step it finished — tools and all, on
 * this Mac or on another computer.
 */
async function continueThroughAgent(): Promise<void> {
  await sendPrompt(RESUME_PROMPT);
}

/**
 * Resume a paused or stopped chat.
 *
 * A plain reply paused mid-answer on this Mac's own server is CONTINUED token-exact:
 * the pause left its KV resident on the llama-server slot, so the exact
 * `[system, ...history, user]` prompt plus the frozen partial goes over the raw
 * `/completion` endpoint and the tokens stream into the SAME assistant message — the
 * reply picks up where it stopped, no echo, no regeneration.
 *
 * Everything else goes on through the agent ({@link continueThroughAgent}): a turn
 * with tool steps, a model on another computer, a reply that failed, a chat the app
 * closed mid-turn — and a token-exact continuation that could not run or that asked
 * for a tool. MEASURED (2026-11-22, Flash-Next on the Linux box): the token-exact
 * path answered "no local model server is running", Resume was offered again, and
 * pressing it did the same thing forever.
 */
export async function resumePausedChat(): Promise<void> {
  const paused = usePiStore.getState().pausedChat;
  if (paused === null) return;
  cancelAutoResume();
  usePiStore.setState({ pausedChat: null });

  /*
   * LET THE PAUSE LAND FIRST. The user: "I just pressed the pause button then
   * immediately pressed again to resume and it stayed stopped and wasn't at all
   * instant or seamless because it didn't start again."
   *
   * `pausePi` records the pause and shows Resume SYNCHRONOUSLY, but the abort it
   * fires settles a moment later — and until it does, the assistant row is still
   * `isStreaming`, which `frozenPartialAssistant` (correctly) refuses to
   * continue. So wait for the row to actually freeze before deciding. Bounded,
   * and it exits the instant the partial settles, so a normal resume stays
   * immediate.
   */
  let partial = frozenPartialAssistant(usePiStore.getState().messages);
  for (let i = 0; i < 40 && partial === null; i++) {
    const msgs = usePiStore.getState().messages;
    const tail = [...msgs].reverse().find((m) => m.kind === 'assistant' || m.kind === 'user');
    // No partial reply exists at all (paused before the model said anything).
    if (tail === undefined || tail.kind === 'user') break;
    await new Promise((r) => setTimeout(r, 25));
    partial = frozenPartialAssistant(usePiStore.getState().messages);
  }
  /* Only this Mac's own server holds the paused reply's KV, and only the chat's own
     model may continue it: a reply from a model on another computer is never handed to
     whatever local server happens to be up. */
  const chatBase = (usePiStore.getState().agent.model as { baseUrl?: string } | null | undefined)
    ?.baseUrl;
  const onThisMac = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])[:/]/.test(chatBase ?? '');
  const plain =
    onThisMac &&
    partial !== null &&
    partial.stopReason !== 'error' &&
    partial.blocks.length > 0 &&
    isPlainReply(usePiStore.getState().messages, partial);
  if (partial !== null && plain) {
    const outcome = await continueTokenExact(partial);
    if (outcome === 'done' || outcome === 'aborted' || outcome === 'moved') return;
  }
  await continueThroughAgent();
}

/**
 * The token-exact continuation of a frozen plain reply. `failed` (no server on this
 * Mac, or it went away) and `tool` (the reply asked for a tool the raw path cannot
 * run) hand over to the agent; `aborted` is a pause or Stop during it, which already
 * set the right state; `moved` is a chat switch during it.
 */
async function continueTokenExact(
  partial: AssistantMsg,
): Promise<'done' | 'aborted' | 'failed' | 'tool' | 'moved'> {
  const store = usePiStore.getState();
  const truth = groundTruthMessages();
  if (truth === 'pictures-left-out') return 'failed';
  const messages = truth ?? reconstructMessages(store.messages, partial.id);
  const partialBlocks = partialBlocksOf(partial);
  const enableThinking =
    partial.blocks.some((b) => b.type === 'thinking') || store.agent.thinkingLevel !== 'off';
  const temperature = useSettingsStore.getState().settings.advanced.sampling.temperature;
  const resumeId = `resume-${Date.now()}-${++resumeCounter}`;
  const partialId = partial.id;

  // Re-mark the frozen reply as streaming + flag the resume so the composer shows
  // the Pause/Stop affordance (this is not a pi turn, so agent.isStreaming stays
  // false — `resuming` drives the busy state).
  usePiStore.setState((s) => ({
    resuming: true,
    messages: mutateAssistant(s.messages, partialId, (m) => ({ ...m, isStreaming: true })),
  }));

  /*
   * Stream each continuation token onto the SAME assistant message, through the
   * splitter that tells the reply's channels apart.
   *
   * The resume runs over llama.cpp's RAW `/completion` endpoint, so — unlike a
   * normal turn — nothing upstream has separated reasoning from the answer or
   * lifted tool calls out of their template envelope. The splitter is seeded from
   * the frozen partial the same way the partial itself is re-serialized for the
   * server: a trailing thinking block means the reply was still inside `<think>`
   * when it was paused.
   */
  const splitter = createResumeSplitter({
    thinkingOpen: partial.blocks[partial.blocks.length - 1]?.type === 'thinking',
  });
  let resumeToolSeq = 0;
  const applyResumeEvents = (events: readonly ResumeEvent[]): void => {
    for (const ev of events) {
      if (ev.type === 'delta') {
        usePiStore.setState((s) => ({
          messages: appendOrMergeBlock(s.messages, partialId, ev.channel, ev.delta),
        }));
        continue;
      }
      // A tool call in a continuation is shown as the CALL it is, then the turn
      // goes on through the agent, which can run it (this path talks to
      // llama-server directly, outside pi, with no agent loop to run a tool in).
      const id = `resume-tc-${resumeId}-${++resumeToolSeq}`;
      usePiStore.setState((s) => ({
        messages: mutateAssistant(s.messages, partialId, (m) => ({
          ...m,
          blocks: [
            ...m.blocks,
            { type: 'toolCall' as const, id, name: ev.name, arguments: ev.arguments },
          ],
        })),
      }));
    }
  };
  const off = window.piDesktop.onEvent('pi:resume-delta', (e) => {
    if (e.resumeId !== resumeId) return;
    applyResumeEvents(splitter.push(e.token));
  });

  const epoch = store.sessionEpoch;
  let outcome: 'done' | 'aborted' | 'failed' | 'tool' | 'moved' = 'done';
  try {
    const res = await window.piDesktop.invoke('pi:resume-continue', {
      resumeId,
      messages,
      partial: partialBlocks,
      enableThinking,
      temperature,
    });
    if (usePiStore.getState().sessionEpoch !== epoch) outcome = 'moved';
    else if (res.success === false) outcome = 'failed';
    else if ((res as { aborted?: boolean }).aborted === true) outcome = 'aborted';
  } catch {
    outcome = usePiStore.getState().sessionEpoch === epoch ? 'failed' : 'moved';
  } finally {
    off();
    // Release anything the splitter was holding back waiting for a marker the
    // stream never delivered (an abort mid-`</thi`), so no token is swallowed.
    if (usePiStore.getState().sessionEpoch === epoch) applyResumeEvents(splitter.flush());
    // Only touch THIS session's state (a switch during the resume moved on).
    if (usePiStore.getState().sessionEpoch === epoch) {
      usePiStore.setState((s) => ({
        resuming: false,
        messages: mutateAssistant(s.messages, partialId, (m) => ({ ...m, isStreaming: false })),
      }));
    }
  }
  if (outcome === 'done' && resumeToolSeq > 0) outcome = 'tool';
  return outcome;
}

/*
 * ── Session stopped: noticing it, and carrying on by itself ──────────────────
 *
 * A reply that FAILED (the model server died, the remote box dropped, a fetch failed
 * after pi's own retries) is recorded as an interrupted stop the moment the chat
 * settles: the card says "Session stopped" with Resume, and with auto-resume on
 * (Settings, on by default) it carries on by itself after a short wait. The tries
 * are capped per chat until a turn finishes cleanly, so a failure that keeps coming
 * back waits for the person instead of looping.
 *
 * A chat OPENED with an unfinished last turn (the app closed mid-turn, or it failed
 * while nobody was looking) shows the same card, and waits: the person left in the
 * middle, so it is theirs to resume.
 */
let autoResumeTimer: ReturnType<typeof setTimeout> | null = null;
const autoTriesBySession = new Map<string, number>();

/** Stop a pending auto-resume (the card's Cancel, a pause, a send, a switch). */
export function cancelAutoResume(): void {
  if (autoResumeTimer !== null) clearTimeout(autoResumeTimer);
  autoResumeTimer = null;
  const p = usePiStore.getState().pausedChat;
  if (p !== null && p.autoAt !== undefined) {
    const { autoAt: _drop, ...rest } = p;
    usePiStore.setState({ pausedChat: rest });
  }
}

/** Arm the auto-resume for the viewed chat's interrupted stop, when allowed. */
function scheduleAutoResume(): void {
  const p = usePiStore.getState().pausedChat;
  if (p === null || p.reason !== 'interrupted' || p.sessionFile === null) return;
  if (useSettingsStore.getState().settings.autoResume === false) return;
  const tries = autoTriesBySession.get(p.sessionFile) ?? 0;
  const delay = AUTO_RESUME_DELAYS_MS[tries];
  if (delay === undefined) return;
  if (autoResumeTimer !== null) clearTimeout(autoResumeTimer);
  autoTriesBySession.set(p.sessionFile, tries + 1);
  const armed: PausedChat = { ...p, autoAt: Date.now() + delay };
  usePiStore.setState({ pausedChat: armed });
  autoResumeTimer = setTimeout(() => {
    autoResumeTimer = null;
    const s = usePiStore.getState();
    // The same stop, still on screen (a switch or a send replaced or cleared it).
    if (s.pausedChat !== armed) return;
    if (s.agent.isStreaming || s.promptInFlight || s.resuming) return;
    void resumePausedChat();
  }, delay);
}

/**
 * After an app-made interruption (a model switch, a relaunch, a calibration) is
 * over: carry the paused reply on when auto-resume is on. A no-op for a pause the
 * person made.
 */
export function resumeAfterInterruption(): void {
  scheduleAutoResume();
}

/**
 * Whether going on again is the fix. The user (2026-11-23), on "The model engine was
 * not running when this was sent": "it should just auto retry on its own and start the
 * selected model or the default" — Resume sends through the normal path, which starts
 * the chat's model when it is not running. Running out of memory or out of context is
 * not fixed by that: those keep their own card (turn-problem.ts) and its fix.
 */
function resumeFixes(turn: { kind: string; error?: string }): boolean {
  if (turn.kind !== 'error') return true;
  const kind = describeTurnProblem(turn.error)?.kind;
  return kind !== 'memory' && kind !== 'memory-held' && kind !== 'too-long';
}

/** Record the viewed chat's settled turn as stopped when it did not finish. */
function noteSettledTurn(file: string): void {
  const s = usePiStore.getState();
  if (s.session?.sessionFile !== file || s.pausedChat !== null) return;
  if (s.agent.isStreaming || s.promptInFlight || s.resuming || s.agent.retry != null) return;
  if (s.bgRun !== null) return;
  const turn = unfinishedTurn(s.messages);
  if (turn === null) {
    autoTriesBySession.delete(file);
    return;
  }
  // A Stop or a pause is the person's (a pause already recorded itself); a send that
  // never became a turn has its own handling (rejected-send, held-send).
  if (turn.kind !== 'error') return;
  // Memory and a too-long chat are not fixed by going again: their card has the fix.
  if (!resumeFixes(turn)) return;
  usePiStore.setState({
    pausedChat: {
      sessionFile: file,
      userText: lastUserText(s.messages),
      reason: 'interrupted',
      why: stoppedReason(turn, 'interrupted'),
    },
  });
  scheduleAutoResume();
}

/*
 * ── Quitting mid-reply (D22, the user 2026-11-26) ────────────────────────────
 *
 * "Closing an app mid session should gracefully pause it and then resume (same
 * functionality as the pause/resume button we have) automatically." Main holds the
 * quit and asks (quit-pause.ts); the reply running here — on screen or in the
 * background — is paused the way the button pauses it, so what it wrote so far is
 * kept in the chat, and the chat is named back to main. The next launch opens that
 * chat with the "Session stopped" card, and it carries on by itself after the usual
 * short wait unless auto-resume is off (Settings → Agent, or the card's own switch).
 */

/** How long the quit waits for the stopped reply to land in the chat file. */
const QUIT_SETTLE_MS = 1500;

function settledWithin(done: () => boolean, ms: number): Promise<void> {
  if (done()) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      off();
      resolve();
    };
    const timer = setTimeout(finish, ms);
    const off = usePiStore.subscribe(() => {
      if (done()) finish();
    });
  });
}

async function pauseForQuit(): Promise<void> {
  const s = usePiStore.getState();
  const bg = s.bgRun?.streaming === true ? s.bgRun : null;
  const viewedRunning = s.agent.isStreaming || s.promptInFlight || s.resuming;
  const file =
    bg !== null ? bg.sessionFile : viewedRunning ? (s.session?.sessionFile ?? null) : null;
  if (file !== null && file !== '') {
    try {
      // A reply on screen pauses as the button does; a background one is stopped
      // in pi the same way (pausePi records the pause for the chat on screen).
      if (bg === null) await pausePi('user');
      else await window.piDesktop.invoke('pi:abort', undefined);
    } catch {
      /* the quit goes on regardless */
    }
    await settledWithin(() => {
      const t = usePiStore.getState();
      return !t.agent.isStreaming && t.bgRun?.streaming !== true && !t.resuming;
    }, QUIT_SETTLE_MS);
  }
  await window.piDesktop
    .invoke('app:quit-paused', { sessionFile: file === '' ? null : file })
    .catch(() => undefined);
}

/** The chat the last quit paused, opened again: the stopped card, and on by itself. */
export function noteQuitPaused(file: string): void {
  const s = usePiStore.getState();
  if (s.session?.sessionFile !== file) return;
  if (s.agent.isStreaming || s.promptInFlight || s.resuming) return;
  usePiStore.setState({
    pausedChat: {
      sessionFile: file,
      userText: lastUserText(s.messages),
      reason: 'interrupted',
      why: 'Bobble was closed during this reply.',
    },
  });
  scheduleAutoResume();
}

/** At launch: open the chat the last quit paused (once), and carry it on. */
export async function reopenQuitPausedChat(): Promise<void> {
  const rec = await window.piDesktop.invoke('app:take-quit-paused', undefined).catch(() => null);
  if (rec === null || rec === undefined) return;
  const opened = await switchSession(rec.sessionFile);
  if (!opened.ok) return;
  noteQuitPaused(rec.sessionFile);
}

/** A chat just opened: an unfinished last turn shows the card (and waits). */
function noteOpenedChat(file: string): void {
  const s = usePiStore.getState();
  if (s.session?.sessionFile !== file || s.pausedChat !== null) return;
  if (s.agent.isStreaming || s.promptInFlight || s.resuming) return;
  if (s.bgRun?.sessionFile === file) return;
  const turn = unfinishedTurn(s.messages);
  if (turn === null || turn.kind === 'aborted' || !resumeFixes(turn)) return;
  usePiStore.setState({
    pausedChat: {
      sessionFile: file,
      userText: lastUserText(s.messages),
      reason: 'interrupted',
      why: stoppedReason(turn, 'interrupted'),
    },
  });
}

/** Watch the viewed chat settle (run ended, retries over) — see noteSettledTurn. */
function watchStoppedTurns(): () => void {
  let busyFile: string | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  return usePiStore.subscribe((s) => {
    const file = s.session?.sessionFile ?? null;
    const busy = s.agent.isStreaming || s.promptInFlight || s.resuming || s.agent.retry != null;
    if (busy) {
      busyFile = file;
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = null;
      return;
    }
    if (busyFile === null || busyFile !== file) {
      busyFile = null;
      return;
    }
    const settled = busyFile;
    busyFile = null;
    /* pi says agent_end BEFORE it decides to retry a failed reply (its auto_retry_start
       comes a moment later), so the decision waits for that to have been said. */
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      noteSettledTurn(settled);
    }, 1500);
  });
}

export async function setModel(provider: string, modelId: string) {
  return window.piDesktop.invoke('pi:set-model', { provider, modelId });
}

/**
 * Rename the active pi session (top-bar inline rename → `set_session_name` RPC).
 * Optimistically pushes the new name to `windowTitle` so the title reflects the
 * edit immediately (pi doesn't reliably echo a title event for a rename), then
 * persists it to the session. Best-effort: a no-pi session keeps the local echo.
 *
 * A user rename LOCKS the title (`titleLocked`) so the harness's auto-generated
 * title can no longer overwrite it — the lock resets on the next session change.
 */
export async function setSessionName(name: string) {
  const trimmed = name.trim();
  if (trimmed.length === 0) return { success: false, error: 'empty name' };
  usePiStore.setState({ windowTitle: trimmed, titleLocked: true });
  return window.piDesktop.invoke('pi:set-session-name', { name: trimmed });
}

/**
 * Apply the harness's auto-generated conversation title to the active session
 * (sidebar + top-bar). Unlike {@link setSessionName} this does NOT lock the
 * title — a subsequent user rename still wins. Gated by `useHarnessTitleSync`
 * (which checks the user-rename lock), so it never clobbers a user-chosen name.
 *
 * The SIDEBAR row is the point (the user: auto-naming "doesn't get renamed or named
 * at all in the left sidebar"). A row's label is `chatOrg.titles[file] ??` the
 * main-process-derived first-user-message (see chat-org displayTitle), so the
 * title has to land in that SAME per-file map the manual rename box writes —
 * `windowTitle` only drives the header, and the `pi:set-session-name` RPC is
 * forwarded to the pi child and never read back by the session list. So we write
 * all three: the header state, the persisted per-file title the sidebar actually
 * reads (which also survives a restart), and the RPC for pi's own bookkeeping.
 */
export async function applyHarnessTitle(name: string): Promise<void> {
  const trimmed = name.trim();
  if (trimmed.length === 0) return;
  usePiStore.setState({ windowTitle: trimmed });
  const sessionFile = usePiStore.getState().session?.sessionFile ?? null;
  if (sessionFile !== null && sessionFile.length > 0) {
    await renameChat(sessionFile, trimmed).catch(() => {});
  }
  await window.piDesktop.invoke('pi:set-session-name', { name: trimmed }).catch(() => {});
}

/**
 * Push permission-mode / effort into the running harness. The frozen harness
 * only takes runtime config through its `/harness` slash commands, so we send
 * them as command messages (no local user echo — the RPC has no user event, so
 * nothing appears as a chat bubble). Best-effort: a session without the harness
 * loaded simply ignores them. Called on settings change and on session start so
 * a fresh pi adopts the saved config.
 */
export async function applyHarnessConfig(opts: {
  permissionMode?: 'bypass' | 'reviewer' | 'review-all' | 'accept-edits' | 'plan';
  effort?: 'low' | 'medium' | 'high' | 'max';
  /** The running model's own effort setting (catalog `nativeEffort`), set per level. */
  nativeEffort?: { param: string; levels: Record<'low' | 'medium' | 'high' | 'max', string> };
  /** Name each step for the timeline (settings chainView 'steps'); off for 'calls'. */
  stepNames?: boolean;
}): Promise<void> {
  const messages: string[] = [];
  if (opts.permissionMode !== undefined) messages.push(`/harness set-mode ${opts.permissionMode}`);
  if (opts.stepNames !== undefined)
    messages.push(`/harness steps ${opts.stepNames ? 'on' : 'off'}`);
  if (opts.effort !== undefined) messages.push(`/harness effort ${opts.effort}`);
  if (opts.nativeEffort !== undefined) {
    messages.push(`/harness native-effort ${JSON.stringify(opts.nativeEffort)}`);
  }
  for (const message of messages) {
    await window.piDesktop.invoke('pi:prompt', { message }).catch(() => {});
  }
}

/**
 * Push the classifier preset into the running harness (`/harness preset <x>`).
 * `auto` restores the tier-1 classifier; any task class pins that preset. Same
 * best-effort slash-command transport as {@link applyHarnessConfig} (no user
 * echo; a no-harness session ignores it). The harness republishes its status so
 * the UI's active-class reflects the change.
 */
/**
 * Tell the harness where the work happens — live, no respawn.
 *
 * ONE decision per chat, applied to everything: the chat model's own writes and
 * shell, plus every corp role and subagent. There is deliberately no
 * "corp workspace" separate from a "chat workspace"; a chat's effort can change
 * at any time, so a workspace that depended on which path ran would move under
 * the user's feet.
 *
 * pi's cwd is fixed at spawn, but nothing here needs pi's cwd: our file tools
 * override pi's by name and resolve their root per call, and pi's bash takes a
 * spawnHook that rewrites cwd per command. The user: "it's not like functionally
 * anything should need a restart just because we're essentially typing into a
 * terminal session cd '<changed working directory path>'."
 */
export async function applyWorkspace(dir: string): Promise<void> {
  if (dir.trim() === '') return;
  await window.piDesktop
    .invoke('pi:prompt', { message: `/harness workspace ${dir}` })
    .catch(() => {});
}

/**
 * Decide THE workspace for this chat and push it to the harness.
 *
 * Called when a chat opens and whenever the folder dropdown changes — the only
 * two moments the answer can differ. Main resolves and creates the directory
 * (it owns the filesystem); the harness is then told, and every tool picks it up
 * on its next call.
 */
/**
 * The workspace this chat resolved to, remembered so NOBODY re-resolves it.
 *
 * The corp used to call resolveProjectDir itself with `windowTitle ?? 'new chat'`
 * — and the title does not exist yet — so it landed in `~/Bobble/new-chat` while
 * the chat, naming from the first message, landed in
 * `~/Bobble/ask-the-manager-to-research-how`. TWO folders for one chat, with the
 * work split between them. One resolution, one answer, shared.
 */
let currentWorkspace: string | null = null;
/**
 * The chat (session file) `currentWorkspace` was resolved for. MEASURED 2026-11-29
 * (instant-reply-film r4): the second new chat's first send found the FIRST chat's
 * folder still here, so `ensureChatWorkspace` did nothing and the turn began there;
 * ChatApp's settle timer moved it to the right folder 273 ms after Enter, mid-turn.
 */
let currentWorkspaceChat: string | null = null;
export function resolvedWorkspace(): string | null {
  return currentWorkspace;
}

/**
 * The viewed chat's own workspace, or null while it has none yet (a new chat before
 * its first send) — never the folder of the chat viewed before it. The composer names
 * a file already inside it by its place there (agent-message.ts modelPaths).
 */
export function viewedChatWorkspace(): string | null {
  const chat = usePiStore.getState().session?.sessionFile ?? '';
  return currentWorkspace !== null && chat !== '' && currentWorkspaceChat === chat
    ? currentWorkspace
    : null;
}

/**
 * Make this chat's working folder AT THE MOMENT there is work to put in it.
 *
 * The user reported "a bunch of project clutter even though there are literally no
 * projects" and "many duplicate chats … named the same thing". Both came from
 * the same place: the workspace was resolved (and `mkdir`'d) when a chat OPENED,
 * so every chat anyone ever clicked into left a folder behind — measured, 199 of
 * them named `~/Bobble/new-chat-2 … new-chat-199` — and each of those folders is
 * its own cwd, hence its own sessions directory, hence another "New chat" row.
 *
 * Deferring to the first send costs nothing and fixes both: a chat you open and
 * abandon leaves NOTHING, and a chat you use gets exactly one folder, named from
 * the message you actually sent. Until then the conversation runs in the sandbox
 * it already had, which neither the folder picker nor the sidebar treats as a
 * project.
 *
 * A no-op when a project is selected (ChatApp's effect owns that case) or when
 * this conversation already has a workspace.
 */
export async function ensureChatWorkspace(firstMessage: string): Promise<void> {
  const chat = usePiStore.getState().session?.sessionFile ?? '';
  if (currentWorkspace !== null && (chat === '' || currentWorkspaceChat === chat)) return;
  const active = useProjectStore.getState();
  if (!active.loaded) return;
  if (active.activePath !== null && active.activePath !== '') return;
  // A reopened chat is named by ITS first message (main finds its folder by the
  // session file anyway); a new one's first message is the one being sent.
  const msgs = usePiStore.getState().messages;
  const first = msgs.find((m) => m.kind === 'user')?.text ?? firstMessage;
  await syncWorkspace({
    selected: null,
    conversationName: conversationNameFrom(first.trim() !== '' ? first : firstMessage),
    resumed: msgs.some((m) => m.kind === 'assistant'),
  });
}

export async function syncWorkspace(opts: {
  selected: string | null;
  conversationName: string;
  /** The chat already has a reply: it is being reopened, not started. */
  resumed?: boolean;
}): Promise<string | null> {
  /* The chat's own name for itself across launches — main maps it to its
     folder (project-dir.ts `chatWorkspacesPath`); the window's id is not. */
  const sessionFile = usePiStore.getState().session?.sessionFile ?? '';
  const res = await window.piDesktop
    .invoke('project:resolve-workspace', {
      ...(opts.selected !== null && opts.selected !== '' ? { selected: opts.selected } : {}),
      conversationName: opts.conversationName,
      ...(sessionFile !== '' ? { sessionFile, resumed: opts.resumed === true } : {}),
      /*
       * ALWAYS the conversation id. Without it main takes the anonymous branch —
       * no claim file, so no de-duplication between same-titled chats and no
       * rename when the real title arrives. Measured: the first clean run left a
       * bare `~/Bobble/new-chat` for exactly this reason.
       */
      conversationId: conversationId(),
    })
    .catch(() => null);
  const dir = res?.path ?? null;
  if (dir !== null) {
    currentWorkspace = dir;
    currentWorkspaceChat = sessionFile;
    await applyWorkspace(dir);
  }
  return dir;
}

export async function getModels() {
  return window.piDesktop.invoke('pi:get-models', undefined);
}

export async function getPiState() {
  return window.piDesktop.invoke('pi:get-state', undefined);
}

/** entryId of the user message at `ordinal` on pi's active branch, or null.
 * get_fork_messages returns user messages in session order, matching the order
 * of user bubbles in the thread — so the ordinal indexes straight in. */
async function forkEntryIdForOrdinal(ordinal: number): Promise<string | null> {
  const res = await window.piDesktop.invoke('pi:get-fork-messages', undefined);
  if (!res.success) return null;
  return res.messages[ordinal]?.entryId ?? null;
}

/**
 * Edit → fork: fork a fresh pi branch at the edited user message, trim the
 * thread back to that point, and stream the edited turn into the new branch —
 * which becomes the active alternate (BranchSwitcher shows the new total).
 * Falls back to a plain edit-and-continue resend whenever forking isn't
 * available (entry can't be resolved, an extension vetoes the fork, or pi is
 * gone), so Save always does *something* useful.
 */
/**
 * Re-send an edited user turn on a new branch.
 *
 * `agentMessage` is what pi RECEIVES — the edited text with its attachments
 * folded back in — while `editedText` is what the bubble shows. They differ
 * whenever a message carries files, which is why editing one used to drop them:
 * the fold lives in pi's copy, and only the visible text was ever re-sent, so
 * fixing a typo silently deleted every attachment on the message.
 */
export async function forkAndReprompt(
  messageId: string,
  editedText: string,
  agentMessage?: string,
): Promise<void> {
  const trimmed = editedText.trim();
  const body = (agentMessage ?? trimmed).trim();
  if (trimmed.length === 0 && body.length === 0) return;
  const messages = usePiStore.getState().messages;
  const messageIndex = messages.findIndex((m) => m.id === messageId);
  if (messageIndex < 0) {
    await sendPrompt(trimmed, [], body === trimmed ? undefined : body);
    return;
  }
  // Ordinal of this user message among all user messages in the thread.
  let ordinal = -1;
  for (let i = 0; i <= messageIndex; i++) if (messages[i]?.kind === 'user') ordinal++;

  const entryId = await forkEntryIdForOrdinal(ordinal);
  if (entryId === null) {
    await sendPrompt(trimmed, [], body === trimmed ? undefined : body);
    return;
  }

  const before = await getPiState();
  const baseFile = before.success ? (before.state?.sessionFile ?? null) : null;

  const forked = await window.piDesktop.invoke('pi:fork', { entryId });
  if (!forked.success || forked.cancelled === true) {
    await sendPrompt(trimmed, [], body === trimmed ? undefined : body);
    return;
  }

  const after = await getPiState();
  const newFile = after.success ? (after.state?.sessionFile ?? null) : null;

  usePiStore.getState().commitFork(ordinal, {
    messageIndex,
    newFile,
    baseFile,
    editedText: trimmed,
    ...(body !== trimmed ? { agentText: body } : {}),
  });
  // pi is now on the forked branch; this prompt appends the edited turn there,
  // with its attachments folded back in (see `agentMessage`).
  await window.piDesktop.invoke('pi:prompt', { message: body });
}

/**
 * ⌘Z JUST AFTER SENDING TAKES THE MESSAGE BACK.
 *
 * The user (2026-09-24): "pressing cmd z within 3 seconds of sending a message and
 * before any text has been typed into the input box should unsend+rewind the
 * chat". The composer owns the gesture (the window, the empty box, what goes
 * back into it); this owns what "unsend" means for the conversation:
 *
 *  - QUEUED behind a running turn: it never left. It comes off the queue and
 *    nothing else is touched — above all, the turn it was waiting behind is
 *    not stopped.
 *  - SENT: its turn is stopped, and the message and everything the turn drew
 *    after it leave the thread at once. pi's session is rewound to before it
 *    with the mechanism editing a message already uses — `pi:fork` at the
 *    message, which puts pi on a branch of the chat that ends just before it —
 *    so the model's context no longer holds the message and the next send
 *    continues from the turn before. Nothing is written into the session to
 *    say "ignore that": the branch simply does not contain it.
 *  - Still PARKED before dispatch (a model loading, a vision relaunch): it is
 *    dropped at the dispatch's own guard and never reaches pi.
 *
 * Why not a branch of the ‹ 1 / 2 › kind, as an edit makes: an edit keeps both
 * versions because both were answered; a message taken back was never meant to
 * exist, so there is nothing to switch back to.
 *
 * WHAT IT COSTS THE NEXT MESSAGE — nothing, once the harness keeps a fork's
 * frozen prompt (packages/harness ForkCarry). The branch holds the conversation
 * up to the message byte for byte, so the next request is the one the engine
 * already holds up to where the taken-back message began. MEASURED 2026-09-24
 * on qwen3.5-4b / rapid-mlx (unsend-prefill-probe.mjs, both freeze orders): the
 * message after an unsend re-read 13 tokens of ~3.5k, an ordinary follow-up
 * ~40, with the system prompt and tools identical; before that fix the branch
 * rebuilt the prompt without the folder's name and the next message re-read all
 * of it.
 *
 * Returns whether there was something to take back; `expect` is what the
 * composer sent, so a message that is not the one it just sent is never touched.
 */
export function unsendLastSend(expect: { text: string; images: readonly string[] }): boolean {
  const state = usePiStore.getState();
  const sameImages = (a: readonly string[]): boolean =>
    a.length === expect.images.length && a.every((src, i) => src === expect.images[i]);

  const queued = state.queuedSends.at(-1);
  if (queued !== undefined && queued.text === expect.text && sameImages(queued.images)) {
    usePiStore.setState({ queuedSends: state.queuedSends.slice(0, -1) });
    return true;
  }

  const mine = lastSend;
  if (mine === null) return false;
  const at = state.messages.findIndex((m) => m.id === mine.echoId);
  const echo = state.messages[at];
  if (echo === undefined || echo.kind !== 'user' || echo.text !== expect.text) return false;
  // Only the NEWEST message can be taken back — never one with a later turn.
  if (state.messages.slice(at + 1).some((m) => m.kind === 'user')) return false;

  mine.cancelled = true;
  lastSend = null;
  const kept = state.messages.slice(0, at);
  const keptIds = new Set(kept.map((m) => m.id));
  // Nothing the user said before it — see rewindPiPast for why that matters.
  const firstOfChat = !kept.some((m) => m.kind === 'user');
  usePiStore.setState({
    messages: kept,
    promptInFlight: false,
    runningToolCalls: [],
    toolOutputPartials: {},
  });
  const prior = unsending;
  const run: Promise<void> = (async () => {
    if (prior !== null) await prior;
    await rewindPiPast(mine, keptIds, firstOfChat);
  })()
    .catch((error) => {
      console.error('[unsend] rewind failed', error);
    })
    .finally(() => {
      if (unsending === run) unsending = null;
    });
  unsending = run;
  return true;
}

/** Settles once any take-back in progress has finished rewinding pi. */
export function unsendSettled(): Promise<void> {
  return unsending ?? Promise.resolve();
}

/** Resolves when no turn is streaming (or after `timeoutMs`, whichever first). */
function turnEnded(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    if (!usePiStore.getState().agent.isStreaming) {
      resolve();
      return;
    }
    const stop = (): void => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(stop, timeoutMs);
    const unsubscribe = usePiStore.subscribe((s) => {
      if (!s.agent.isStreaming) stop();
    });
  });
}

/**
 * The newest user message in pi's session file, by entry id — when it has no
 * text. That is the one kind pi's fork list cannot name, and the only one
 * asked for here: a newest message WITH words is not the picture being taken
 * back (pi never recorded it), so the answer is null. `others` counts the user
 * messages before it. Null too when the file cannot be read.
 */
async function newestTextlessUserEntry(
  file: string | null,
): Promise<{ entryId: string; others: number } | null> {
  if (file === null) return null;
  const read = await window.piDesktop.invoke('fs:read-session', { file }).catch(() => null);
  if (read === null || read.text === null) return null;
  const users: { id: string; text: string }[] = [];
  for (const line of read.text.split('\n')) {
    if (line.trim() === '') continue;
    let entry: { type?: unknown; id?: unknown; message?: { role?: unknown; content?: unknown } };
    try {
      entry = JSON.parse(line) as typeof entry;
    } catch {
      continue;
    }
    if (entry.type !== 'message' || entry.message?.role !== 'user') continue;
    if (typeof entry.id !== 'string') continue;
    const content = entry.message.content;
    const text =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content
              .map((part: { type?: unknown; text?: unknown }) =>
                part?.type === 'text' && typeof part.text === 'string' ? part.text : '',
              )
              .join('')
          : '';
    users.push({ id: entry.id, text });
  }
  const newest = users.at(-1);
  if (newest === undefined || newest.text.trim() !== '') return null;
  return { entryId: newest.id, others: users.length - 1 };
}

/**
 * Stop the taken-back message's turn and fork pi's session to before it.
 * `keptIds` is the thread as it stood before the message; `firstOfChat` says
 * the user had said nothing before it.
 */
async function rewindPiPast(
  mine: LastSend,
  keptIds: ReadonlySet<string>,
  firstOfChat: boolean,
): Promise<void> {
  /* What the stopped turn still draws on its way out (the aborted reply, a tool
     row) arrives after the thread was cut; it goes too. A NEW message the user
     sent in the meantime is theirs and stays — and waits for this to finish
     before it is dispatched (sendPrompt). */
  const recut = (): void =>
    usePiStore.setState((s) => ({
      messages: s.messages.filter((m) => keptIds.has(m.id) || m.kind === 'user'),
    }));
  // Parked before dispatch: `cancelled` drops it at the guard; pi never saw it.
  if (mine.body === null) return;
  const body = mine.body;
  // pi answers `pi:prompt` just before its agent starts, so an abort sent after
  // the answer lands in the turn instead of racing ahead of it.
  await mine.acked;
  // pi's `abort` answers once the agent is idle, so the aborted turn's own
  // events are ahead of that answer on the same stream; waiting for the turn's
  // end as well costs nothing then, and holds when they are not (a stand-in pi).
  await window.piDesktop.invoke('pi:abort', undefined).catch(() => undefined);
  await turnEnded(4000);
  recut();

  const listed = await window.piDesktop.invoke('pi:get-fork-messages', undefined);
  if (!listed.success) return;
  const before = usePiStore.getState().session?.sessionFile ?? null;
  /* The message is the NEWEST user message pi recorded, or it never recorded
     it (an abort that beat the agent to it): anything else is not ours to
     rewind. `includes`, because pi's copy can carry what the harness added to
     the text (the first message's instructions preamble is in `body` itself).
     A message with NO text — a picture sent alone that had no file to name —
     is the one kind pi's list cannot name: it lists user messages by their text
     and skips one without. pi kept it, and the reply it had started, in the
     model's context (MEASURED, unsend-real-pi-probe C4b), so it is found in
     pi's session file by its entry instead. */
  let target: { readonly entryId: string; readonly others: number } | null = null;
  if (body.trim() === '') {
    target = await newestTextlessUserEntry(before);
  } else {
    const newest = listed.messages.at(-1);
    if (newest?.text.includes(body.trim()) === true) {
      target = { entryId: newest.entryId, others: listed.messages.length - 1 };
    }
  }
  if (target === null) return;

  const forked = await window.piDesktop.invoke('pi:fork', { entryId: target.entryId });
  if (!forked.success || forked.cancelled === true) return;
  const after = await getPiState();
  const branch = after.success ? (after.state?.sessionFile ?? null) : null;
  if (branch !== null) {
    // Set here as well as by the router's copy of the same answer, so the
    // pointer is on the branch the moment this returns.
    usePiStore.setState((s) => ({ session: { ...s.session, sessionFile: branch } }));
    usePresentStore
      .getState()
      .carry(before ?? UNSAVED_CHAT, branch, (anchor) => anchor === null || keptIds.has(anchor));
    /*
     * A CHAT THAT WAS NOTHING BUT THIS MESSAGE IS NOT A CHAT ANY MORE.
     *
     * pi writes the branch of a chat's FIRST message as a new session with no
     * link back to the old one (no `parentSession`; nothing before the message
     * to branch from), so the sidebar's one-row-per-chain rule cannot fold them
     * together. SEEN on the real app (2026-09-24): after ⌘Z on a first message
     * the sidebar listed "New chat" AND a chat holding only the taken-back
     * message — and it stayed there after the next message, a conversation the
     * user had unsent. That file is retired through the app's own delete path
     * (hidden at once, tombstoned in main, removed), and only when BOTH sides
     * agree it held nothing else: pi had recorded no other user message, and
     * nor had the thread (pi's list skips a message with no text, the thread
     * does not).
     */
    if (firstOfChat && target.others === 0 && before !== null && before !== branch) {
      const old = before;
      useDeletedChats.getState().hide([old]);
      void deleteChat(old)
        .then((res) => {
          if (!res.ok) useDeletedChats.getState().restore([old]);
        })
        .catch(() => useDeletedChats.getState().restore([old]));
    }
  }
  recut();
  // The first message of a chat carried the saved instructions; the branch
  // does not have it any more, so the next message carries them instead.
  if (body.startsWith('<user-instructions>')) armSessionInstructions();
}

/** How a rewind went: done, or why not, in words the dialog shows as they are. */
export type RewindOutcome = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * REWIND: THE CHAT GOES BACK TO BEFORE ONE OF YOUR MESSAGES.
 *
 * The user (2026-11-26): "instead of the current 'retry' button make it a 'rewind'
 * button that moves the latest user message back into the composer and removes up
 * until there from context, literally rewinding, this requires a confirm from a
 * popup". The thread asks (ChatThread's dialog) and puts the message back in the
 * composer; this does the rewinding, and says why when it cannot.
 *
 * It is ⌘Z's take-back (unsendLastSend) for any message, not only the newest:
 * a reply still running stops; pi forks its session at the message, which puts
 * it on a branch of the chat that ends just before it, so the model's context
 * holds nothing from the message on; and the thread drops the message and every
 * turn after it. Unlike an edit, nothing is kept to switch back to (no ‹ 1 / 2 ›):
 * the user asked for the turns to go.
 *
 * The thread is cut only once pi is on the branch. A rewind that failed must not
 * show a chat the model still remembers in full.
 */
export async function rewindToMessage(messageId: string): Promise<RewindOutcome> {
  const prior = unsending;
  let release = (): void => undefined;
  const run = new Promise<void>((resolve) => {
    release = resolve;
  });
  // A send made meanwhile goes into the branch, after this (sendPrompt waits on it).
  unsending = run;
  try {
    if (prior !== null) await prior.catch(() => undefined);
    return await rewindNow(messageId);
  } catch (error) {
    console.error('[rewind] failed', error);
    return { ok: false, reason: 'Something went wrong while rewinding, so nothing was removed.' };
  } finally {
    release();
    if (unsending === run) unsending = null;
  }
}

async function rewindNow(messageId: string): Promise<RewindOutcome> {
  const indexOf = (): number =>
    usePiStore.getState().messages.findIndex((m) => m.id === messageId && m.kind === 'user');
  if (indexOf() < 0) return { ok: false, reason: 'That message is no longer in this chat.' };

  // A reply still running stops first. What it draws on its way out is cut below.
  const busy = usePiStore.getState();
  if (busy.agent.isStreaming || busy.promptInFlight) {
    await window.piDesktop.invoke('pi:abort', undefined).catch(() => undefined);
    await turnEnded(4000);
  }
  // pi has to be on THIS chat; one that finished in the background is moved here.
  await ensurePiOnViewedSession();
  const viewed = usePiStore.getState().session?.sessionFile ?? null;
  const state = await getPiState().catch(() => null);
  const piFile = state?.success === true ? (state.state?.sessionFile ?? null) : null;
  if (piFile === null) {
    return { ok: false, reason: 'The chat engine is not running. Try again in a moment.' };
  }
  if (viewed !== piFile) {
    return {
      ok: false,
      reason: 'Another chat is still working. Rewind this one once that chat has finished.',
    };
  }

  const at = indexOf();
  if (at < 0) return { ok: false, reason: 'That message is no longer in this chat.' };
  const thread = usePiStore.getState().messages;
  const target = thread[at];
  if (target === undefined || target.kind !== 'user') {
    return { ok: false, reason: 'That message is no longer in this chat.' };
  }
  const newest = !thread.slice(at + 1).some((m) => m.kind === 'user');
  const listed = await window.piDesktop.invoke('pi:get-fork-messages', undefined);
  if (!listed.success) {
    return { ok: false, reason: 'The chat engine did not answer. Try again in a moment.' };
  }
  let entryId = forkEntryFor(listed.messages, thread, at);
  // A picture sent alone with no file to name: pi's list cannot name it, its file can.
  if (entryId === null && newest && (target.agentText ?? target.text).trim() === '') {
    entryId = (await newestTextlessUserEntry(piFile))?.entryId ?? null;
  }
  // pi never recorded it (a send that never reached it): only the newest message
  // can be that, and then the model has nothing of it to forget.
  if (entryId === null && !newest) {
    return {
      ok: false,
      reason: "This message is not in the chat's saved history, so nothing was removed.",
    };
  }

  let branch: string | null = piFile;
  if (entryId !== null) {
    const forked = await window.piDesktop.invoke('pi:fork', { entryId });
    if (!forked.success || forked.cancelled === true) {
      return {
        ok: false,
        reason: 'The chat engine could not rewind this chat. Nothing was removed.',
      };
    }
    const after = await getPiState().catch(() => null);
    branch = after?.success === true ? (after.state?.sessionFile ?? null) : null;
  }

  // The thread, cut where pi now ends.
  const now = usePiStore.getState().messages;
  const cutAt = now.findIndex((m) => m.id === messageId);
  const kept = cutAt < 0 ? now : now.slice(0, cutAt);
  const keptIds = new Set(kept.map((m) => m.id));
  const goneIds = new Set((cutAt < 0 ? [] : now.slice(cutAt)).map((m) => m.id));
  const ordinal = kept.filter((m) => m.kind === 'user').length;
  /* What the stopped reply still draws arrives after the cut and goes too; a NEW
     message sent meanwhile is the user's and stays (it waited for this). */
  const recut = (): void =>
    usePiStore.setState((s) => ({
      messages: s.messages.filter(
        (m) => keptIds.has(m.id) || (m.kind === 'user' && !goneIds.has(m.id)),
      ),
    }));
  if (lastSend !== null && goneIds.has(lastSend.echoId)) lastSend = null;
  if (usePiStore.getState().pausedChat !== null) {
    cancelAutoResume();
    usePiStore.setState({ pausedChat: null });
  }
  usePiStore.setState((s) => ({
    branches: rewoundBranches(s.branches, ordinal, branch !== piFile ? branch : null),
    promptInFlight: false,
    runningToolCalls: [],
    toolOutputPartials: {},
    ...(branch !== null && branch !== piFile
      ? { session: { ...s.session, sessionFile: branch } }
      : {}),
  }));
  recut();
  if (branch !== null && branch !== piFile) {
    usePresentStore
      .getState()
      .carry(piFile, branch, (anchor) => anchor === null || keptIds.has(anchor));
    /* Back to before the FIRST message: pi writes that branch as a new chat with no
       link to the old one, so the sidebar would list the old chat beside it, the
       rewind undone in all but name. The old file goes through the app's delete
       path, as ⌘Z's take-back of a first message does (rewindPiPast). */
    if (ordinal === 0) {
      useDeletedChats.getState().hide([piFile]);
      void deleteChat(piFile)
        .then((res) => {
          if (!res.ok) useDeletedChats.getState().restore([piFile]);
        })
        .catch(() => useDeletedChats.getState().restore([piFile]));
    }
  }
  // The first message carried the saved instructions; the next one carries them now.
  if (ordinal === 0) armSessionInstructions();
  // A late event from the stopped reply, one frame on.
  setTimeout(recut, 0);
  return { ok: true };
}

/** Switch the visible transcript to another fork branch and keep pi's active
 *  session pointed at it (best-effort — the transcript swap is snapshot-driven,
 *  so it works even if switch_session fails or is a no-op). */
export async function switchBranch(ordinal: number, targetIndex: number): Promise<void> {
  const group = usePiStore.getState().branches[ordinal];
  if (group === undefined) return;
  const file = group.files[targetIndex];
  if (typeof file === 'string' && file.length > 0) {
    await window.piDesktop.invoke('pi:switch-session', { sessionPath: file }).catch(() => {});
  }
  usePiStore.getState().switchBranch(ordinal, targetIndex);
}

export async function getCommands() {
  return window.piDesktop.invoke('pi:get-commands', undefined);
}

/** Composer `!` bash mode: runs one command outside the agent turn, echoing a
 * bashExec row into the thread. */
export async function runBash(command: string) {
  const res = await window.piDesktop.invoke('pi:bash', { command });
  if (res.success && res.result !== undefined) {
    usePiStore.getState().appendBashExec(command, res.result.output, res.result.exitCode ?? -1);
  }
  return res;
}

export async function respondUi(id: string, answer: import('@bobble/engine').ExtensionUiAnswer) {
  usePiStore.getState().resolveUiRequest(id);
  return window.piDesktop.invoke('pi:respond-ui', { id, answer });
}

export async function listFiles(cwd: string, query: string, limit = 20) {
  return window.piDesktop.invoke('fs:list-files', { cwd, query, limit });
}

export async function listSessions(cwd?: string, query?: string) {
  const req: { cwd?: string; query?: string } = {};
  if (cwd !== undefined) req.cwd = cwd;
  if (query !== undefined && query.trim() !== '') req.query = query;
  return window.piDesktop.invoke('fs:list-sessions', Object.keys(req).length > 0 ? req : undefined);
}

/**
 * Per-chat state snapshots, keyed by session file. Switching away SAVES the chat
 * we're leaving (its messages — including a frozen in-flight partial — and its
 * canvas tabs) so returning RESTORES it instead of a blank thread + a leaked
 * canvas. In-memory only, bounded by the chats visited this app-run.
 */
interface SessionSnapshot {
  messages: ChatMsg[];
  canvas: CanvasState | null;
  /** The chat's pending queue (the user: each conversation holds its own queued
   * messages) — captured before the switch-abort drops it, restored on return. */
  queuedSends: QueuedSend[];
  /** A paused turn, so returning to the chat still offers Resume. */
  pausedChat: PausedChat | null;
}
const sessionSnapshots = new Map<string, SessionSnapshot>();

/** Canvas tab kinds that are EPHEMERAL/live and can't be reconstructed from a tab
 * spec — excluded from a per-chat snapshot so restoring a chat re-inits nothing
 * and can never strand a PTY or a live-derived surface. Everything else preserves:
 * document/media tabs (file/image/pdf/model/doc/markdown/code/…) carry their own
 * data, the `filetree` carries its tree nodes, and a `browser` tab carries its URL
 * (re-navigated on restore — see native-surfaces `#onMount`). Kept ephemeral:
 * `terminal` (a live PTY), `subagent`/`situation` (re-derived from live corp state). */
const EPHEMERAL_CANVAS_KINDS = new Set(['terminal', 'subagent', 'situation']);

/** The snapshot-safe canvas state: drop live tabs, and re-anchor the active tab
 * to a surviving one so the restored canvas is always well-formed. */
function preservableCanvas(): CanvasState | null {
  const raw = snapshotCanvas();
  if (raw === null) return null;
  const tabs = raw.tabs.filter((t) => !EPHEMERAL_CANVAS_KINDS.has(t.kind));
  const activeTabId = tabs.some((t) => t.id === raw.activeTabId)
    ? raw.activeTabId
    : (tabs[0]?.id ?? null);
  return { ...raw, tabs, activeTabId };
}

/** Snapshot the CURRENTLY-active chat before we leave it. A still-streaming
 * assistant turn is FROZEN (isStreaming cleared) — the single pi child can't keep
 * generating it once we switch, so the restored view must not look "live". */
function captureCurrentSession(): void {
  const store = usePiStore.getState();
  const file = store.session?.sessionFile;
  if (file === undefined || file === null) return;
  const messages = store.messages.map((m) =>
    m.kind === 'assistant' && m.isStreaming === true ? { ...m, isStreaming: false } : m,
  );
  sessionSnapshots.set(file, {
    messages,
    canvas: preservableCanvas(),
    queuedSends: store.queuedSends,
    pausedChat: store.pausedChat,
  });
  // (cancelAutoResume ran first, so a stored pause never carries a stale countdown.)
}

/** Point the store at the session we just switched to. `sessionFile` is set to
 * the EXACT path the sidebar row carries so the row highlights + its spinner
 * attach (switchSession otherwise never syncs the pointer — pi emits no session
 * event on switch, so it stays stale). We deliberately do NOT call getPiState()
 * here: its response is applied by the event router as a `sessionChanged`, which
 * would race in AFTER this and clobber the clicked path with pi's own path
 * format. The streaming flag is cleared — the target isn't generating in this
 * child (any old turn was halted above). */
function syncSessionPointer(sessionPath: string): void {
  usePiStore.setState((s) => ({
    session: { ...(s.session ?? {}), sessionFile: sessionPath },
    agent: { ...s.agent, isStreaming: false },
  }));
}

/** Load a session's thread + canvas into the VIEW (messages, canvas, queue, paused)
 * WITHOUT touching which session pi is bound to. Shared by a normal switch (after
 * pi has moved) and by merely VIEWING a chat while another runs pinned in the
 * background. Does NOT set the view pointer or `agent.isStreaming` — the caller owns
 * those. Returns whether the rehydrated history was truncated. */
async function loadViewedThread(sessionPath: string): Promise<{ truncated: boolean }> {
  const snap = sessionSnapshots.get(sessionPath);
  if (snap !== undefined) {
    usePiStore.getState().setMessagesExternal(snap.messages);
    if (snap.canvas !== null) restoreCanvas(snap.canvas);
    else resetCanvasForNewSession();
    usePiStore.setState({ queuedSends: snap.queuedSends, pausedChat: snap.pausedChat });
    return { truncated: false };
  }
  resetCanvasForNewSession();
  const read = await window.piDesktop.invoke('fs:read-session', { file: sessionPath });
  if (read.text === null) {
    usePiStore.getState().setMessagesExternal([]);
    return { truncated: false };
  }
  const r = rehydrateSessionJsonl(read.text);
  usePiStore.getState().setMessagesExternal(r.messages);
  return { truncated: r.truncated };
}

/** Persist a finished background run's thread into the per-chat snapshot (freezing
 * any still-streaming marker) so returning to that chat later shows the completed
 * reply. Preserves its canvas/queue/paused if already snapshotted. */
function stashBgRun(bg: BgRun): void {
  // A deleted chat has nothing to come back to.
  if (isChatDeleted(bg.sessionFile)) return;
  const existing = sessionSnapshots.get(bg.sessionFile);
  sessionSnapshots.set(bg.sessionFile, {
    messages: bg.messages.map((m) =>
      m.kind === 'assistant' && m.isStreaming === true ? { ...m, isStreaming: false } : m,
    ),
    canvas: existing?.canvas ?? null,
    queuedSends: existing?.queuedSends ?? [],
    pausedChat: existing?.pausedChat ?? null,
  });
}

/** Set the VIEW pointer to `sessionPath`, optionally forcing the streaming flag
 * (a background chat you return to may still be live). */
function setViewPointer(sessionPath: string, isStreaming?: boolean): void {
  usePiStore.setState((s) => ({
    session: { ...(s.session ?? {}), sessionFile: sessionPath },
    ...(isStreaming !== undefined ? { agent: { ...s.agent, isStreaming } } : {}),
  }));
}

/**
 * Switch which chat the user is looking at. The ONE pi child runs ONE turn on ONE
 * session (pi's switch_session DISPOSES a running turn), so the rules are:
 *
 *  - Case B — RETURN to the chat running in the background: pi is already on it;
 *    swap its live/finished buffer back into the view and clear the bg run.
 *  - Case A — LEAVE a chat whose turn is STREAMING: DON'T abort it. Pin pi to it,
 *    mirror its events into `bgRun` (see the sink's threadSet), and just view the
 *    target. The chat keeps generating off-screen with a sidebar spinner.
 *  - Case C — a bg run is already going and you switch to yet ANOTHER chat: just
 *    change the view; pi stays pinned to the bg session.
 *  - Case D — the plain switch (nothing streaming, no bg run): move pi over.
 */
export async function switchSession(
  sessionPath: string,
): Promise<{ ok: boolean; truncated: boolean; cancelled?: boolean; error?: string }> {
  /*
   * A DELETED CHAT CANNOT BE OPENED. A notification about it outlives it in
   * Notification Center, and clicking that lands here: pi would open its file
   * — pi creates a fresh session at a missing path — and everything written
   * there would be swept away by the tombstones, its row never appearing. A
   * parked background run of it would come back on screen instead.
   */
  if (isChatDeleted(sessionPath)) {
    return { ok: false, truncated: false, error: 'that chat was deleted' };
  }
  const store = usePiStore.getState();
  const viewed = store.session?.sessionFile ?? null;
  if (sessionPath === viewed) return { ok: true, truncated: false };

  const bg = store.bgRun;
  const activeStreaming = store.agent.isStreaming || store.promptInFlight;
  // An armed auto-resume belongs to the chat on screen; leaving it disarms it.
  cancelAutoResume();
  instructionsArmed = false;
  // Switching to a real chat abandons any deferred (unsent) new chat.
  pendingNewSession = false;
  // Opening a chat clears its "unread" dot (you've now looked at it).
  usePiStore.getState().clearUnread(sessionPath);

  // ── Case B: returning to the background chat. pi is already on it.
  if (bg !== null && sessionPath === bg.sessionFile) {
    captureCurrentSession(); // snapshot the chat we're leaving (the viewed one)
    invalidateInFlightSend();
    usePiStore.getState().setMessagesExternal(bg.messages);
    const snap = sessionSnapshots.get(sessionPath);
    if (snap?.canvas != null) restoreCanvas(snap.canvas);
    else resetCanvasForNewSession();
    usePiStore.setState({ bgRun: null });
    setViewPointer(sessionPath, bg.streaming);
    return { ok: true, truncated: false };
  }

  // ── Case A: leaving a STREAMING chat → background it (keep pi on it).
  if (activeStreaming && bg === null && viewed !== null) {
    captureCurrentSession(); // canvas/queue/paused for the backgrounded chat
    usePiStore.setState({
      bgRun: {
        sessionFile: viewed,
        messages: usePiStore.getState().messages,
        streaming: true,
        title: store.windowTitle,
      },
    });
    const { truncated } = await loadViewedThread(sessionPath);
    // The viewed chat isn't the one streaming; drop its streaming flag for this view
    // (the bg run drives the sidebar spinner instead).
    setViewPointer(sessionPath, false);
    noteOpenedChat(sessionPath);
    return { ok: true, truncated };
  }

  // ── Case C: a bg run is going; view another chat without moving pi.
  if (bg !== null) {
    captureCurrentSession();
    invalidateInFlightSend();
    const { truncated } = await loadViewedThread(sessionPath);
    setViewPointer(sessionPath, false);
    noteOpenedChat(sessionPath);
    return { ok: true, truncated };
  }

  /*
   * ── Case D: the plain switch — PAINT FIRST, move pi behind it.
   *
   * The user: "clicking onto a different chat has a ~2 second delay when it should
   * be totally instant."
   *
   * It was structural, not slow code. This awaited `pi:switch-session` — an RPC
   * into the pi child, which has its own session bookkeeping to settle — and
   * only THEN read the thread. But `loadViewedThread` does not need pi at all:
   * it reads the per-chat snapshot we already hold, or the session JSONL off
   * disk. The UI was waiting on a round trip it had no use for.
   *
   * So the thread goes up immediately and pi catches up in the background. The
   * correctness that the await was buying is kept where it belongs: a SEND
   * cannot dispatch into a chat pi is not on, and `ensurePiOnViewedSession`
   * (called on every send) now awaits this promise before it does anything else.
   *
   * MEASURED with a real pi and a real model, 400-turn chats: the click paints
   * in ~40ms instead of ~280ms, and the pi round trip stops being on the path
   * to seeing your own conversation at all.
   */
  captureCurrentSession();
  invalidateInFlightSend();
  const { truncated } = await loadViewedThread(sessionPath);
  setViewPointer(sessionPath);
  noteOpenedChat(sessionPath);

  /*
   * The LAST switch wins. Clicking three chats quickly starts three of these,
   * and a stale one landing afterwards would point pi at a chat nobody is
   * looking at. Each records its own target; only the newest acts on the result.
   */
  const target = sessionPath;
  pendingPiSwitch = (async () => {
    if (agentInFlight()) await abortPi();
    const switched = await window.piDesktop.invoke('pi:switch-session', { sessionPath: target });
    if (viewedSession() !== target) return;
    if (!switched.success || switched.cancelled === true) {
      /* pi refused (or a confirm was dismissed). Say so rather than leaving the
       * view and pi silently disagreeing about which chat is open. */
      usePiStore.setState((st) => ({
        notifications: [
          ...st.notifications.slice(-3),
          {
            id: `switch-${Date.now()}`,
            level: 'error' as const,
            message: 'Could not open that chat.',
            timestamp: Date.now(),
            action: { label: 'Try again', run: () => void switchSession(target) },
          },
        ],
      }));
      return;
    }
    syncSessionPointer(target);
  })();
  void pendingPiSwitch.catch(() => undefined);
  return { ok: true, truncated };
}

/** The chat the user is looking at, by session file. */
function viewedSession(): string | null {
  return usePiStore.getState().session?.sessionFile ?? null;
}

/**
 * The in-flight background `pi:switch-session`, if any.
 *
 * A chat switch paints immediately and moves pi afterwards (see Case D), so
 * anything that needs pi to actually BE on the viewed chat — every send —
 * awaits this first. Never rejects: the switch's own catch owns the failure.
 */
let pendingPiSwitch: Promise<void> | null = null;

/**
 * Before dispatching a send into the VIEWED chat, make pi actually be on it. pi may
 * be parked on a chat that finished streaming in the background while the user moved
 * on; in that case save the finished bg thread, switch pi to the viewed chat, and
 * clear the run. A STILL-streaming bg run is not switched here — such a send is
 * queued upstream (the composer) rather than dispatched.
 */
let ensureChain: Promise<void> = Promise.resolve();
function ensurePiOnViewedSession(): Promise<void> {
  /*
   * ONE AT A TIME. Two callers can reach this in the same moment — the queue
   * drain firing as a background run ends, and a deleted chat's cleanup moving
   * pi off it (abandonChats). Both would see the same finished run and both
   * would switch pi; the second switch lands after the drained message was
   * dispatched and disposes its turn. Serialized, the second caller finds the
   * run already cleared and does nothing.
   */
  const run = ensureChain.then(ensurePiOnViewedSessionNow);
  ensureChain = run.catch(() => undefined);
  return run;
}

async function ensurePiOnViewedSessionNow(): Promise<void> {
  // A chat switch paints before pi has moved (Case D). A send must not dispatch
  // into a chat pi is not on, so this is where that debt is settled.
  if (pendingPiSwitch !== null) {
    await pendingPiSwitch;
    pendingPiSwitch = null;
  }
  // ...and so does a New chat, which paints its empty thread the same way.
  if (pendingNewSessionRpc !== null) {
    await pendingNewSessionRpc.catch(() => undefined);
    pendingNewSessionRpc = null;
  }
  const store = usePiStore.getState();
  const bg = store.bgRun;
  // A DEFERRED new chat (opened while another was streaming): now create its fresh
  // pi session. Save the finished bg thread first, then repoint the store at pi's
  // new session so the sidebar row + dispatch target the new chat, not the bg one.
  if (pendingNewSession) {
    pendingNewSession = false;
    if (bg !== null) stashBgRun(bg);
    await window.piDesktop.invoke('pi:new-session', undefined);
    const state = await getPiState();
    usePiStore.setState((s) => ({
      bgRun: null,
      session:
        state.success && state.state !== undefined
          ? {
              ...(s.session ?? {}),
              sessionFile: state.state.sessionFile,
              sessionId: state.state.sessionId,
            }
          : (s.session ?? null),
    }));
    return;
  }
  if (bg === null || bg.streaming) return;
  const viewed = store.session?.sessionFile ?? null;
  if (viewed === null || viewed === bg.sessionFile) {
    usePiStore.setState({ bgRun: null });
    return;
  }
  stashBgRun(bg);
  await window.piDesktop.invoke('pi:switch-session', { sessionPath: viewed });
  usePiStore.setState({ bgRun: null });
}

// E2E hook (load-bearing for W3 + the pi probe): expose the store accessor on
// window, but only when the probe opted in — main.ts appends ?piE2E=1 to the
// load when PI_E2E=1 (see window-policy.ts; pi-probe.mjs sets the env var).
// Same-context code can reach the store anyway, so this is not a privilege
// boundary; gating just keeps production builds from shipping a stable
// read/tamper handle to the whole chat state.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  window.__pi_store = () => usePiStore;
  /*
   * Stop, for probes. A benchmark that gives a task a time limit has to be able
   * to END the turn when the limit is reached — otherwise the next task types
   * into a composer that is still busy and its send is silently dropped, which
   * reads as a task the model never attempted.
   */
  window.__pi_abort = () => {
    void abortPi();
  };
  /*
   * The SINK, for probes — the same object the event router drives.
   *
   * `notify` lives on the sink, not on the store, so a probe checking that a
   * harness warning becomes a visible row has no other way to raise one without
   * a live model that happens to trip a warning.
   */
  window.__pi_sink = () => createPiSink();
  /* The deliberate respawn, for probes — the path that must re-apply the
     chat's working folder (see restartPi). */
  window.__pi_restart = (opts?: { cwd?: string; sessionPath?: string }) => restartPi(opts);
  // The chat's working folder, once the first send has made one — a probe
  // reads it to find what a task wrote.
  window.__pi_workspace = () => resolvedWorkspace();
  // Open a chat by its session file — the sidebar click, for probes that
  // check what a chat looks like when you come back to it.
  window.__pi_switch_session = (sessionPath: string) => switchSession(sessionPath);
  // Send with images attached — the composer's own path, for probes that check
  // what the model can SEE (typing cannot attach a picture).
  window.__pi_send = (text: string, images: string[] = []) => sendPrompt(text, images);
}
