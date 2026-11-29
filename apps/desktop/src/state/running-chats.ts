/**
 * "Running chats" — the live view the queue explainer (and, later, a
 * multi-session sidebar) reads to show what is currently occupying the one local
 * llama-server. TODAY the app runs ONE pi child, so there is at most one running
 * chat: the active conversation while its turn is in flight. This module is
 * deliberately shaped as an ARRAY so that when true background continuation lands
 * (multiple pi children) the same surface just returns more rows — nothing
 * downstream (the modal, the row renderer) assumes a single entry.
 *
 * The pure {@link buildActiveRunningChat} is unit-tested; the {@link useRunningChats}
 * hook wires it to the live pi + llm stores.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import {
  PREFILL_STATUS_KEY,
  PREFIX_WARM_STATUS,
  parsePrefillPercent,
  showLoadingModel,
} from '../chat/harness-status';
import { useLlmStore } from './llm-store';
import { usePiStore } from './pi-slice';
import {
  assessSendFeasibility,
  feasibilityToReason,
  type QueueReason,
  resolveTargetModel,
  type SendFeasibility,
} from './send-feasibility';
import { useSettingsStore } from './settings-store';

export interface RunningChat {
  /** Session file (null for a projectless chat not yet written to disk). */
  readonly sessionFile: string | null;
  /** Chat title (window title), or a friendly fallback. */
  readonly title: string;
  readonly modelId: string | null;
  readonly modelName: string | null;
  /** Coarse live phase: ingesting the prompt vs producing tokens. */
  readonly status: 'prefilling' | 'generating';
  /** Prefill percent (0..99) while `status==='prefilling'`, else null. */
  readonly prefillPct: number | null;
  /** True when this is the conversation the user is currently viewing. */
  readonly isActive: boolean;
}

const EMPTY: readonly RunningChat[] = Object.freeze([]);

/** Pure: the active conversation as a {@link RunningChat}, or null when idle. */
export function buildActiveRunningChat(inp: {
  isStreaming: boolean;
  promptInFlight: boolean;
  /** Has the CURRENT turn produced any content yet (past the initial prefill)? */
  turnHasContent: boolean;
  sessionFile: string | null;
  title: string | null;
  agentModel: { id: string; name: string } | null;
  loadedModel: { id: string; displayName: string } | null;
  prefillPct: number | null;
}): RunningChat | null {
  if (!inp.isStreaming && !inp.promptInFlight) return null;
  // Prefill = the dispatch gap OR a started turn that hasn't emitted content yet.
  const prefilling = inp.promptInFlight || !inp.turnHasContent;
  return {
    sessionFile: inp.sessionFile,
    title: inp.title !== null && inp.title.trim().length > 0 ? inp.title : 'New chat',
    modelId: inp.agentModel?.id ?? inp.loadedModel?.id ?? null,
    modelName: inp.agentModel?.name ?? inp.loadedModel?.displayName ?? null,
    status: prefilling ? 'prefilling' : 'generating',
    prefillPct: prefilling ? inp.prefillPct : null,
    isActive: true,
  };
}

/** Live list of chats currently occupying the server (≤ 1 today; array for N). */
export function useRunningChats(): readonly RunningChat[] {
  const isStreaming = usePiStore((s) => s.agent.isStreaming);
  const promptInFlight = usePiStore((s) => s.promptInFlight);
  const messages = usePiStore((s) => s.messages);
  const sessionFile = usePiStore((s) => s.session?.sessionFile ?? null);
  const title = usePiStore((s) => s.windowTitle);
  const agentModel = usePiStore((s) => s.agent.model);
  const prefillRaw = usePiStore((s) => s.extensionStatus[PREFILL_STATUS_KEY]);
  const bgRun = usePiStore((s) => s.bgRun);
  const loadedModel = useLlmStore((s) => s.status.model);

  // Has the current turn produced content since the last user message? (Same walk
  // ThreadStatusIndicator uses — any assistant content past the user turn means
  // we're past the initial prefill.)
  const turnHasContent = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m === undefined) continue;
      if (m.kind === 'user') break;
      if (
        m.kind === 'assistant' &&
        m.blocks.some((b) =>
          b.type === 'text'
            ? b.text.length > 0
            : b.type === 'thinking'
              ? b.thinking.length > 0
              : true,
        )
      ) {
        return true;
      }
    }
    return false;
  }, [messages]);

  // While a chat streams in the BACKGROUND, IT is the running chat — not the viewed
  // one (which is idle). So the viewed chat only counts as running when there is no
  // background run in play.
  const bgStreaming = bgRun?.streaming === true;
  const chat = buildActiveRunningChat({
    isStreaming: isStreaming && !bgStreaming,
    promptInFlight: promptInFlight && !bgStreaming,
    turnHasContent,
    sessionFile,
    title,
    agentModel,
    loadedModel:
      loadedModel === null ? null : { id: loadedModel.id, displayName: loadedModel.displayName },
    prefillPct: parsePrefillPercent(prefillRaw),
  });

  const bgChat: RunningChat | null = bgRun?.streaming
    ? {
        sessionFile: bgRun.sessionFile,
        title: bgRun.title !== null && bgRun.title.length > 0 ? bgRun.title : 'Chat',
        modelId: agentModel?.id ?? loadedModel?.id ?? null,
        modelName: agentModel?.name ?? loadedModel?.displayName ?? null,
        status: 'generating',
        prefillPct: null,
        isActive: false,
      }
    : null;

  /*
   * Stable identity so consumers don't re-render on every store tick — and it
   * has to be keyed on the CONTENT, not on the objects.
   *
   * `chat` and `bgChat` are built fresh in the body above, so a memo keyed on
   * them never held: while anything was running, this returned a brand-new
   * array on every render, which is the referential churn a React #185 loop is
   * built from. The signature below is what actually changed.
   */
  const signature = JSON.stringify([chat, bgChat]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `signature` IS the identity of chat/bgChat
  return useMemo(() => {
    const list = [chat, bgChat].filter((c): c is RunningChat => c !== null);
    return list.length === 0 ? EMPTY : list;
  }, [signature]);
}

/**
 * Is the conversation ON SCREEN still reading its prompt?
 *
 * The one question two surfaces now ask — the thread's processing ring and the
 * spinner on a just-sent message's attachment chips (chat/sent-prefill.ts) — and
 * it is answered from the row {@link buildActiveRunningChat} already builds
 * rather than by re-deriving the phase a second time. A background run is
 * deliberately not it: those rows are not `isActive`, and their prompt is not
 * the one the viewer is waiting on.
 */
export function activeTurnPrefilling(running: readonly RunningChat[]): boolean {
  return running.some((chat) => chat.isActive && chat.status === 'prefilling');
}

/** Live {@link activeTurnPrefilling} for the viewed conversation. */
export function useTurnPrefilling(): boolean {
  return activeTurnPrefilling(useRunningChats());
}

/**
 * Open/close state for the "Why isn't my message sending?" modal. A tiny separate
 * store because the trigger (a queued row in ChatThread) and the modal (mounted in
 * ChatApp) are far apart in the tree — passing a prop down would thread through
 * half the chat surface.
 */
export const useQueueExplainer = create<{ open: boolean; setOpen: (open: boolean) => void }>(
  (set) => ({ open: false, setOpen: (open) => set({ open }) }),
);

/**
 * WHETHER A SEND ABOUT TO HAPPEN WAITS, and why — the composer's rule, here so
 * every way into the chat keeps it (the viewer's "Ask for a change" too).
 *
 * Queue ONLY in the pre-first-token window — the dispatch→agent_start gap
 * (`promptInFlight`) or the current turn's assistant existing but still EMPTY:
 * that is the only place a second send reorders ahead of the reply. Once the
 * turn has produced content (or paused on a question), the send goes through,
 * so it can never get stuck behind a turn that never goes idle. A different
 * chat streaming in the background (pi is busy elsewhere) and a model still
 * loading queue too. Null: send now.
 */
export function queueReasonForSend(): QueueReason | null {
  const piState = usePiStore.getState();
  const streamingAssistant = piState.messages.find(
    (m) => m.kind === 'assistant' && m.isStreaming === true,
  );
  const streamEmpty =
    streamingAssistant !== undefined &&
    streamingAssistant.kind === 'assistant' &&
    !streamingAssistant.blocks.some((b) =>
      b.type === 'text' ? b.text.length > 0 : b.type === 'thinking' ? b.thinking.length > 0 : true,
    );
  const bgBusy = piState.bgRun?.streaming === true;
  /* A reply still coming: the message waits below it as Queued — with
     Interrupt to send it now and ✕ to take it back — rather than going into
     the running turn beside the reply (the user, 2026-11-29: the working ring
     "appears in tandem with a reply instead of showing below queued messages
     Queued, for the time and a Interrupt and X button to retract it"). */
  const replying = piState.agent.isStreaming && !bgBusy;
  const modelLoading = assessCurrentSend(piState.promptInFlight).reason.kind === 'model-loading';
  if (!(piState.promptInFlight || streamEmpty || replying || bgBusy || modelLoading)) return null;
  // Snapshot WHY it waits (same-model wait vs a model swap vs a model that won't
  // fit), for the faded queued line and the "Why isn't my message sending?" modal.
  return assessCurrentSend(piState.promptInFlight || streamEmpty || replying || bgBusy).reason;
}

/**
 * Classify the send about to happen, reading the live model selection, the loaded
 * model, and this machine's RAM. Imperative (`getState`) so the composer can call
 * it inside its submit handler. `turnInFlight` says whether a reply is already
 * streaming (the usual reason a send queues).
 */
export function assessCurrentSend(turnInFlight: boolean): {
  feasibility: SendFeasibility;
  reason: QueueReason;
} {
  const llm = useLlmStore.getState();
  const selection = useSettingsStore.getState().settings.modelSelection;
  const loaded = llm.status.model;
  const target = resolveTargetModel({
    selection,
    tierModels: llm.recommendation?.tierModels,
    catalog: llm.catalog,
    loaded:
      loaded === null
        ? null
        : { id: loaded.id, displayName: loaded.displayName, quant: loaded.quant },
  });
  const feasibility = assessSendFeasibility({
    totalRamGB: llm.hardware?.totalRamGB ?? 0,
    target,
    loadedModelId: loaded?.id ?? null,
    loadedModelName: loaded?.displayName ?? null,
    turnInFlight,
    /* The same wait the top bar is showing. The user: "while a model is loading now
       (not prefill) ... messages [should] appear as queued" — so the two say the
       same thing off the same state rather than disagreeing on screen. */
    modelLoading: showLoadingModel(
      llm.status.phase,
      usePiStore.getState().extensionStatus[PREFIX_WARM_STATUS],
    ),
  });
  return { feasibility, reason: feasibilityToReason(feasibility) };
}
