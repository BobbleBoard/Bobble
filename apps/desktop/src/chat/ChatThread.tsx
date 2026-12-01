/**
 * Streamed conversation view: renders pi-slice `messages` through the design
 * system. Consecutive assistant messages with NO user turn between them (pi
 * models each agentic iteration as its own message) are merged into ONE
 * response unit so their tool/thinking runs collapse into a single Activity
 * CHAIN (THEME 3). User bubbles, assistant text (markdown), standalone
 * thoughts, inline generated images (round-5 #7), the response speed shown as a
 * message-action-bar item (Wave B #2 — the pinned tok/s footnote was removed;
 * the raw model-id footnote earlier, #11), the ONE consolidated live status
 * indicator ({@link ThreadStatusIndicator}, the user blind-test #1) while streaming,
 * inline artifact widgets (THEME 2), and auto-scroll.
 */

import { useCanvasTabs } from '@bobble/canvas';
import type {
  AssistantMsg,
  BashExecMsg,
  ChatMsg,
  ContentBlock,
  NoticeMsg,
  ToolResultMsg,
  UserMsg,
} from '@bobble/engine';
import {
  ActivityRow,
  BranchSwitcher,
  EditableMessage,
  IconTerminal,
  LiveWorkRow,
  MessageActions,
  MessageRow,
  ScrollArea,
  Thread,
  writeClipboardText,
} from '@bobble/ui';
import {
  type ClipboardEvent,
  Fragment,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { IconWarning } from '../settings/icons';
import { useCanvasStore } from '../state/canvas-store';
import { useCorpStore } from '../state/corp-store';
import { useLlmStore } from '../state/llm-store';
import { forkAndReprompt, rewindToMessage, switchBranch } from '../state/pi-connect';
import { usePiStore } from '../state/pi-slice';
import {
  isInlinePresented,
  type PresentedRecord,
  presentedFor,
  showPresented,
  UNSAVED_CHAT,
  usePresentStore,
} from '../state/present-store';
import { useTurnPrefilling } from '../state/running-chats';
import { isResumePrompt } from '../state/session-stopped';
import { AssistantGroup } from './AssistantGroup';
import { AttachedFileCard } from './AttachedFileCard';
import { baseName, splitAttachedFiles } from './attached-files';
import { backgroundCallCommand } from './background-job';
import { ClampedText } from './ClampedText';
import { reportOpen } from './canvas/open-outcome';
import { AttachmentCard } from './composer/AttachmentCard';
import { attachmentLine, buildAgentMessage } from './composer/agent-message';
import { useDropStore } from './composer/drop-store';
import { draftAttachmentsOf } from './composer/drop-to-draft';
import { isImageFile } from './composer/incoming-files';
import { PASTE_AS_FILE_MIN_CHARS, pastedFiles } from './composer/paste-files';
import { QuoteCard } from './composer/QuoteCard';
import { useRefillStore } from './composer/refill-store';
import { corpChatView, corpWorkingLabel } from './corp/corp-thread-view';
import { ThreadStatusIndicator } from './HarnessStatus';
import { HeldSendCard } from './HeldSendCard';
import { HistoryPole } from './HistoryPole';
import { useHarnessStatus } from './harness-status';
import { effectiveToolName } from './long-job';
import { MedicalNotice } from './MedicalNotice';
import { MessageErrorBoundary } from './MessageErrorBoundary';
import { ArrivingPresentCard, PresentedInline } from './PresentedInline';
import { QueuedMeta } from './QueuedMeta';
import { type RewindAsk, RewindDialog } from './RewindDialog';
import { canReadAloud, stopReading, toggleReadAloud, useReadAloud } from './read-aloud';
import { replyStatRows, replyStats, replyTokensPerSecond } from './reply-speed';
import { refillFrom } from './rewind-refill';
import { awaitingReplyAfterLatestTurn, sentAttachmentsPrefilling } from './sent-prefill';
import { ThreadMedia } from './ThreadMedia';
import { followToLatest, useThreadFollow } from './thread-follow';
import { mediaItemForPath } from './thread-media';
import { useThreadSlots } from './thread-slots';
import { attributeRecords, type CallResultFacts } from './turn-cards';
import { BlindImageNote, UserImage } from './UserImage';

/**
 * An attachment on a message being edited: a folded text file, or a file or
 * folder named by its path (composer/agent-message.ts writes both back).
 */
type EditAttachment =
  | {
      /** A passage the message refers to (Reference, D21). */
      readonly id: string;
      readonly kind: 'quote';
      readonly name: string;
      readonly text: string;
    }
  | {
      readonly id: string;
      readonly kind: 'text';
      readonly name: string;
      readonly text: string;
      readonly path?: string;
      /** A block of pasted text, drawn as the composer draws a paste. */
      readonly pasted?: boolean;
    }
  | {
      readonly id: string;
      readonly kind: 'file' | 'folder';
      readonly name: string;
      readonly path: string;
      /** What its line said it is, kept word for word from the message. */
      readonly detail?: string;
      readonly bytes?: number;
    };

/** What an edit card says a file is — the line's own words when it has them. */
function editDetail(a: Extract<EditAttachment, { kind: 'file' | 'folder' }>): string | undefined {
  if (a.detail !== undefined) return a.detail;
  // A file dropped into the edit: the same words its line will carry.
  return /\(([^()]*)\)$/.exec(attachmentLine(a) ?? '')?.[1];
}

/** Concatenated visible text of an assistant response group (for copy). */
function groupPlainText(group: AssistantMsg[]): string {
  return (
    group
      .flatMap((m) => m.blocks)
      .filter((b): b is Extract<ContentBlock, { type: 'text' }> => b.type === 'text')
      // Only what IS text: the reply that failed to draw may have failed on a
      // block whose text is not a string, and "[object Object]" is not it.
      .map((b) => (typeof b.text === 'string' ? b.text : ''))
      .join('')
  );
}

/** When a reply was written: its last step's time (a long turn ends well after it starts). */
/** When the person's message before item `index` was sent — where a reply's clock starts. */
function precedingUserAt(items: readonly RenderItem[], index: number): number | undefined {
  for (let i = index - 1; i >= 0; i--) {
    const it = items[i];
    if (it?.kind === 'user') return it.message.timestamp > 0 ? it.message.timestamp : undefined;
    if (it?.kind === 'assistant') return undefined;
  }
  return undefined;
}

function replyTime(group: AssistantMsg[]): number {
  return group.at(-1)?.timestamp ?? group[0]?.timestamp ?? 0;
}

/** One rendered row in the thread. */
type RenderItem =
  | { kind: 'user'; message: UserMsg }
  | { kind: 'bash'; message: BashExecMsg }
  | { kind: 'orphanTool'; message: ToolResultMsg }
  | { kind: 'notice'; message: NoticeMsg }
  | { kind: 'assistant'; group: AssistantMsg[] };

/**
 * The id a presented card anchors to for this row: the LAST message it draws,
 * so a card handed over at the end of an assistant group lands under the whole
 * group rather than splitting it.
 */
function threadItemId(item: RenderItem): string {
  return item.kind === 'assistant'
    ? (item.group[item.group.length - 1]?.id ?? '')
    : item.message.id;
}

/** Coalesce consecutive assistant messages (no user turn between) into groups. */
function toRenderItems(messages: ChatMsg[], claimed: Set<string>, live: boolean): RenderItem[] {
  const items: RenderItem[] = [];
  let group: AssistantMsg[] = [];
  const flush = () => {
    if (group.length > 0) items.push({ kind: 'assistant', group });
    group = [];
  };
  for (const m of messages) {
    if (m.kind === 'assistant') {
      group.push(m);
      continue;
    }
    // A claimed tool result belongs to the in-flight response (pi interleaves
    // result rows between the agent-iteration messages) — it must NOT split the
    // group, or each iteration's tool would render as its own chain.
    if (m.kind === 'toolResult' && claimed.has(m.toolCallId)) continue;
    /* A result whose call this view does not have, while the turn is running, is not
       news to anyone: the turn goes on and the model is reading it. MEASURED 2026-10-31:
       the office tool's report ("Made a 4-slide deck (midnight): /private/var/…") split
       the turn in two and floated above the input as raw text. */
    if (m.kind === 'toolResult' && live) continue;
    flush();
    if (m.kind === 'user') items.push({ kind: 'user', message: m });
    else if (m.kind === 'bashExec') items.push({ kind: 'bash', message: m });
    else if (m.kind === 'toolResult') items.push({ kind: 'orphanTool', message: m });
    else if (m.kind === 'notice') items.push({ kind: 'notice', message: m });
  }
  flush();
  return items;
}

/**
 * A generation rate we are willing to print.
 *
 * The user, on a footer reading "~13888 tok/s": "suspiciously incorrect". It is — no
 * local model decodes at five figures. That number is a PROMPT-processing rate,
 * which llama.cpp reports in the same timing block and in the same units, so a
 * stray parse or a prefill-only request surfaces it as though it were throughput.
 *
 * Rather than print a figure that is certainly wrong, print nothing. The reading
 * is a nicety; a wrong one actively misleads, and it is exactly the kind of number
 * a person would go on to make a decision with. The ceiling is deliberately loose
 * — far above any real local decode rate on this hardware, so a genuinely fast
 * model is never censored.
 */
const MAX_PLAUSIBLE_TPS = 1000;

function plausibleTps(tps: number | undefined): number | undefined {
  if (tps === undefined || !Number.isFinite(tps)) return undefined;
  if (tps <= 0 || tps > MAX_PLAUSIBLE_TPS) return undefined;
  return tps;
}

/*
 * WHERE THE READER WAS IN EACH CHAT — a scroll position, or `null` for
 * "following the foot". Keyed by the chat's first message id, which changes in
 * the same store write as the messages themselves (a session file can arrive a
 * beat before or after them, and a position saved under the wrong chat is
 * worse than none). For the life of the window; a chat never visited reads
 * undefined and opens at its foot.
 */
const readerPlaces = new Map<string, number | null>();

/** Identity tokens for the row signatures: the same object, the same number. */
const tokens = new WeakMap<object, number>();
let nextToken = 1;
function token(o: object | null | undefined): number {
  if (o === null || o === undefined) return 0;
  let t = tokens.get(o);
  if (t === undefined) {
    t = nextToken++;
    tokens.set(o, t);
  }
  return t;
}

/**
 * A ROW THAT CANNOT CHANGE IS NOT DRAWN AGAIN.
 *
 * MEASURED 2026-11-29 (stream-render-probe, the b14-l chat: 630 messages): a reply
 * streaming 400 deltas kept the renderer's main thread 98% busy and pushed frames to
 * 25 ms at p95; the same stream with two messages of history, 38% and 10 ms. Every
 * delta is a new messages array, the thread re-ran this loop for every row, and each
 * past reply recomputed its stats, its plain text and its Markdown (freeze report
 * d57 item 5). A row before the latest exchange is drawn from `build` only when its
 * `sig` — its own messages, the results of its calls, its cards, its edit and branch
 * state, and the few thread-wide inputs every row reads — has changed.
 */
const FrozenRow = memo(
  function FrozenRow({ build }: { sig: string; build: () => ReactNode }): ReactNode {
    return build();
  },
  (a, b) => a.sig === b.sig,
);

export function ChatThread() {
  const messages = usePiStore((s) => s.messages);
  const queuedSends = usePiStore((s) => s.queuedSends);
  const runningToolCalls = usePiStore((s) => s.runningToolCalls);
  const historyTruncated = usePiStore((s) => s.historyTruncated);
  const branches = usePiStore((s) => s.branches);
  /*
   * IS THIS CHAT'S TURN STILL GOING — asked of the agent, not of a message.
   *
   * AssistantGroup used to work it out from `isStreaming` on its messages, and
   * pi ends one assistant message per step: between a tool's result and the
   * next step's first token no message streams. MEASURED (chat-oddities turn
   * probe): in that gap the turn read as over, the chain printed "Done" under
   * a model that was still working, and the fold-on-done shut the thought
   * block the user had just opened. The user: "expanded thought blocks are
   * sometimes just closed randomly or show 'done' early".
   *
   * A background chat's turn is pi's too, but not this thread's.
   */
  const turnLive = usePiStore(
    (s) =>
      (s.agent.isStreaming ||
        s.promptInFlight ||
        // The harness has another run coming (an agent_end steer): the gap
        // before it starts is not the end of the turn.
        s.extensionStatus['harness-continuing'] === '1') &&
      s.bgRun?.streaming !== true,
  );
  const tps = useLlmStore((s) => s.status.metrics?.avgTps ?? s.status.metrics?.lastTps);

  // EXPERIMENTAL production harness: while a corp run is live, the model's output
  // streams INLINE after the user's prompt. The prompt bubble stays; the chat is
  // never blanked or taken over. `corpChatView` (pure) decides what to render: a
  // PINNED subagent's stream, else — once the team forms (promoted) — the CEO
  // "Waiting for N subagents to finish" indicator (the DEFAULT promoted view, NOT
  // an auto-followed leaf), else the pre-promotion solo CEO/root stream.
  const corpTaskId = useCorpStore((s) => s.taskId);
  const corpSituation = useCorpStore((s) => s.situation);
  const corpLiveNode = useCorpStore((s) => s.liveNode);
  const corpPinnedNode = useCorpStore((s) => s.pinnedNode);
  const corpView = corpChatView({
    taskId: corpTaskId,
    situation: corpSituation,
    liveNode: corpLiveNode,
    pinnedNode: corpPinnedNode,
  });
  /* Only when nothing else in the thread is live: in the ordinary path the
     chat's own turn is open inside talk_to_manager, and its chain head already
     carries the mark and the clock — a second live row under it would be the
     "something below the working block" the user ruled out. */
  const corpLabel = turnLive ? null : corpWorkingLabel(corpView, corpSituation);
  /* The run's clock starts when the user asked: their latest message. */
  const corpSince =
    corpLabel === null ? undefined : messages.findLast((m) => m.kind === 'user')?.timestamp;
  const { controller: canvasController } = useCanvasTabs();
  /* The corp row's chevron: back to the team, in the Subagents tab. */
  const openSituation = useCallback(() => {
    const tab = canvasController
      .getState()
      .tabs.find((t) => t.key === `situation:${corpTaskId ?? ''}`);
    if (tab === undefined) return;
    canvasController.focusTab(tab.id);
    useCanvasStore.getState().setCanvasOpen(true);
  }, [canvasController, corpTaskId]);
  const chatKey = usePiStore((s) => s.session?.sessionFile ?? UNSAVED_CHAT);
  const presented = usePresentStore((st) => presentedFor(st, chatKey));
  /* The chat's workspace: a message names what it brought inside it
     (`attachments/fox.png`), and the cards open the file there. */
  const sessionCwd = usePiStore((s) => s.session?.cwd ?? null);
  const workspace = useHarnessStatus()?.workspaceRoot ?? sessionCwd;

  const [editingId, setEditingId] = useState<string | null>(null);
  /*
   * THE FILES ON THE MESSAGE YOU ARE EDITING.
   *
   * Editing used to re-send the visible TEXT alone. A message's attachments live
   * in pi's copy (folded in as fenced blocks), so correcting a typo silently
   * deleted every file on the turn — and there was no way to add one either,
   * short of abandoning the edit and typing the whole message again.
   *
   * Seeded from the message when the edit opens, mutated by the ✕ on each card
   * and by "Add files", and folded back into pi's copy on save.
   */
  const [editFiles, setEditFiles] = useState<readonly EditAttachment[]>([]);
  const editFileInput = useRef<HTMLInputElement>(null);

  /**
   * Open the editor on a message, seeded with its current attachments — the
   * folded text files AND everything it named by path, so correcting a typo
   * does not quietly drop the folder the question was about.
   *
   * A picture comes along as its FILE. An edit re-sends text only (it forks the
   * chat and prompts again — pi-connect forkAndReprompt), so its pixels do not
   * go; naming it as a file at least keeps it within the model's reach, and the
   * card says so rather than the picture vanishing without a word.
   */
  const beginEdit = (message: { id: string; text: string; agentText?: string }): void => {
    const split = splitAttachedFiles(message.agentText ?? message.text, workspace);
    setEditFiles([
      ...split.refs.map(
        (r): EditAttachment => ({
          id: r.id,
          kind: r.kind === 'folder' ? 'folder' : 'file',
          name: r.name,
          path: r.path,
          ...(r.detail !== undefined ? { detail: r.detail } : {}),
        }),
      ),
      ...split.images.map(
        (r): EditAttachment => ({
          id: r.id,
          kind: 'file',
          name: r.name,
          path: r.path,
          ...(r.detail !== undefined ? { detail: r.detail } : {}),
        }),
      ),
      ...split.files.map(
        (f): EditAttachment => ({
          id: f.id,
          kind: 'text',
          name: f.name,
          text: f.text,
          ...(f.path !== undefined ? { path: f.path } : {}),
          // The composer names a paste this (ChatComposer's paste handler).
          ...(f.path === undefined && f.name === 'pasted content' ? { pasted: true } : {}),
        }),
      ),
      ...split.quotes.map(
        (q, i): EditAttachment => ({ id: `quote:${i}`, kind: 'quote', name: 'Reference', text: q }),
      ),
    ]);
    setEditingId(message.id);
  };

  /**
   * Files dropped, pasted or picked while editing: the composer's rules
   * (composer/incoming-files.ts, read the way a draft keeps them — drop-to-draft),
   * minus pixels — an edit re-sends text only, so a picture joins as its file,
   * by path (pasted pixels are saved to one first, D33).
   */
  const addEditFiles = async (files: readonly File[]): Promise<void> => {
    const made = await draftAttachmentsOf(files);
    const kept: EditAttachment[] = [];
    for (const a of made) {
      if (a.kind === 'text' && a.text !== undefined) {
        // A NUL byte is the same binary test the read channel uses; a binary
        // pasted into a prompt is noise, not content.
        if (a.text.includes('\u0000')) continue;
        kept.push({
          id: a.id,
          kind: 'text',
          name: a.name,
          text: a.text,
          ...(a.path !== undefined ? { path: a.path } : {}),
        });
      } else if (a.kind !== 'quote' && a.kind !== 'text' && a.path !== undefined) {
        kept.push({
          id: a.id,
          kind: a.kind === 'folder' ? 'folder' : 'file',
          name: a.name,
          path: a.path,
          ...(a.bytes !== undefined ? { bytes: a.bytes } : {}),
        });
      }
    }
    if (kept.length > 0) setEditFiles((prev) => [...prev, ...kept]);
  };

  /*
   * A PASTE INTO THE EDIT IS A PASTE INTO THE COMPOSER (D33). Files and pictures
   * from the clipboard join as cards, and a large block of text as a "pasted
   * content" card, by the composer's own rules (paste-files.ts); a short paste
   * lands in the text like anywhere else.
   */
  const onEditPaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const data = event.clipboardData;
    const text = data.getData('text/plain');
    const files = pastedFiles(Array.from(data.files), text, data.getData('text/html'));
    if (files.length > 0) {
      event.preventDefault();
      void addEditFiles([...files]);
      return;
    }
    if (text.length >= PASTE_AS_FILE_MIN_CHARS) {
      event.preventDefault();
      setEditFiles((prev) => [
        ...prev,
        { id: crypto.randomUUID(), kind: 'text', name: 'pasted content', text, pasted: true },
      ]);
    }
  };

  /*
   * A DROP LANDS IN THE MESSAGE YOU ARE EDITING. The user: "drag and drop needs to
   * be able to go into messages being edited."
   *
   * The window-level overlay accepts a drop anywhere and hands the files to
   * whoever is composing. That was always the composer; while an edit is open,
   * the thing you are composing is this turn. The claim is released when the
   * edit closes, so the composer gets its drops back with nothing to remember.
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: addEditFiles only calls setState; re-claiming on every render would churn the store
  useEffect(() => {
    if (editingId === null) return;
    return useDropStore.getState().claimDrops((files) => void addEditFiles(files));
  }, [editingId]);

  /*
   * WHICH CALL HANDED EACH CARD OVER. A presented card belongs with the call
   * that made it — the chart call, the drawing, the `present` — and the turn
   * places it the way it places the media it generated: filed in the chain
   * while the work goes on, beneath it once it is an answer (AssistantGroup,
   * turn-cards.ts). They used to render after the whole reply, which during a
   * turn is the foot of the conversation — the user (2026-09-24): "generations/
   * inline cards of any kind always seem to get pinned to the bottom of the
   * chat for quite some time, including during working/iteration".
   *
   * The charts still being MADE went with them: a pending chart is a
   * generating card like any other, and stands beneath the chain making it.
   */
  const attributeTurn = (
    group: readonly AssistantMsg[],
    records: readonly PresentedRecord[],
  ): ReturnType<typeof attributeRecords<PresentedRecord>> => {
    const calls: CallResultFacts[] = [];
    for (const m of group) {
      for (const b of m.blocks) {
        if (b.type !== 'toolCall') continue;
        const result = resultByCallId.get(`${m.id}:${b.id}`) ?? resultByCallId.get(b.id);
        calls.push({
          id: b.id,
          tool: effectiveToolName(b.name, b.arguments),
          text: result?.text,
          isError: result?.isError ?? false,
        });
      }
    }
    return attributeRecords(calls, records);
  };

  /* One card, wherever it is drawn — after its turn when no call in the turn
     accounts for it, or at the foot when its turn is not in this thread. */
  const renderPresented = (records: readonly PresentedRecord[]): ReactNode => (
    <div className="flex flex-col gap-2 pt-2" data-testid="presented">
      {records.map((record) => renderRecord(record))}
    </div>
  );
  /* A chart, or a small SVG, IS shown here — the card is the thing, not a
   * row pointing at the canvas (PresentedInline). So is a picture, a clip, a
   * sound or a model the model presented: the user (2026-09-24) wants what is
   * handed over "shown in the full big card" — the media card with its
   * controls — while the same thing un-presented sits small in the work
   * (turn-cards.ts). */
  const renderRecord = (item: PresentedRecord): ReactNode => {
    const media = isInlinePresented(item) ? null : mediaItemForPath(item.path);
    if (media !== null) return <ThreadMedia key={item.path} items={[media]} />;
    return isInlinePresented(item) ? (
      <PresentedInline key={item.path} item={item} />
    ) : (
      <ArrivingPresentCard
        key={item.path}
        item={item}
        /* Body AND the blue Open → the canvas (the user: "by default it opens
         * in the canvas or it should") — opened onto the screen, not just
         * focused behind a closed rail (showPresented). The dropdown is "Open
         * with": every application, the OS default among them. Each hand-off
         * reads main's answer and says why when it could not (open-outcome). */
        onActivate={() => void showPresented(canvasController, item)}
        onOpen={() => void showPresented(canvasController, item)}
        onOpenWith={(_it, appId) => {
          const app = [item.defaultApp, ...(item.openApps ?? [])].find((a) => a?.id === appId);
          void reportOpen(
            () => window.piDesktop.invoke('canvas:open-with', { path: item.path, appId }),
            {
              verb: 'open',
              path: item.path,
              ...(app !== undefined ? { appName: app.name } : {}),
              retryAt: (p) => window.piDesktop.invoke('canvas:open-with', { path: p, appId }),
            },
          );
        }}
        onReveal={() => {
          void reportOpen(() => window.piDesktop.invoke('canvas:reveal', { path: item.path }), {
            verb: 'reveal',
            path: item.path,
            retryAt: (p) => window.piDesktop.invoke('canvas:reveal', { path: p }),
          });
        }}
      />
    );
  };

  const copyText = (text: string) => {
    void writeClipboardText(text);
  };
  // Retry: re-run the user turn that preceded this assistant response as a NEW BRANCH
  // — exactly like editing + resending that turn (forkAndReprompt), so the response
  // becomes an alternate the BranchSwitcher surfaces. (Previously it called sendPrompt,
  // which appended a DUPLICATE user message instead of branching.)
  /* "Run in background" under a running command: pi runs an extension command at
     once, even mid-turn, so the call comes back as a job and the turn goes on. */
  const backgroundCall = useCallback((callId: string) => {
    void window.piDesktop
      ?.invoke('pi:prompt', { message: backgroundCallCommand(callId) })
      .catch(() => undefined);
  }, []);

  const retryFrom = (firstAssistantId: string) => {
    const idx = messages.findIndex((m) => m.id === firstAssistantId);
    for (let i = idx - 1; i >= 0; i--) {
      const m = messages[i];
      if (m?.kind === 'user') {
        void forkAndReprompt(m.id, m.text);
        return;
      }
    }
  };
  /*
   * REWIND (the user, 2026-11-26), in place of Retry on the bar under a reply: the
   * chat goes back to before the message this reply answered, and the message goes
   * back into the composer. Asked first (RewindDialog); pi-connect rewindToMessage
   * does the rewinding and the thread is cut only once it has.
   */
  const [rewindAsk, setRewindAsk] = useState<RewindAsk | null>(null);
  const [rewinding, setRewinding] = useState(false);
  const [rewindProblem, setRewindProblem] = useState<string | null>(null);
  const askRewind = (firstAssistantId: string) => {
    const idx = messages.findIndex((m) => m.id === firstAssistantId);
    for (let i = idx - 1; i >= 0; i--) {
      const m = messages[i];
      if (m?.kind !== 'user') continue;
      const refill = refillFrom(m, workspace);
      const live = usePiStore.getState();
      setRewindProblem(null);
      setRewindAsk({
        userId: m.id,
        preview:
          refill.text.trim() !== ''
            ? refill.text
            : refill.attachments.map((a) => a.name).join(', '),
        later: messages.slice(i + 1).filter((x) => x.kind === 'user').length,
        busy: live.agent.isStreaming || live.promptInFlight,
      });
      return;
    }
  };
  const confirmRewind = async () => {
    const ask = rewindAsk;
    if (ask === null || rewinding) return;
    const message = messages.find((m): m is UserMsg => m.id === ask.userId && m.kind === 'user');
    if (message === undefined) {
      setRewindAsk(null);
      return;
    }
    // Read before the cut: the message leaves the thread with the rewind.
    const refill = refillFrom(message, workspace);
    setRewinding(true);
    const out = await rewindToMessage(message.id);
    setRewinding(false);
    if (!out.ok) {
      setRewindProblem(out.reason);
      return;
    }
    setRewindAsk(null);
    useRefillStore.getState().put(refill);
  };

  // Read aloud: one reply at a time; leaving the chat stops it.
  const readingId = useReadAloud((s) => s.reading);
  const viewedFile = usePiStore((s) => s.session?.sessionFile ?? null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the chat changing is the trigger.
  useEffect(() => () => stopReading(), [viewedFile]);

  // Inline edit (round-3 #A9): clicking Edit flips THAT user bubble into an
  // editable textarea (EditableMessage). Saving FORKS a new pi branch at that
  // message (pi:fork/pi:get-fork-messages) and streams the edited turn into it,
  // so the message now carries alternates surfaced by the BranchSwitcher below.
  const saveEdit = (text: string) => {
    const id = editingId;
    const files = editFiles;
    setEditingId(null);
    setEditFiles([]);
    if (id === null) return;
    // The bubble shows the typed text; pi receives it with the (possibly
    // edited) attachments folded back in — see forkAndReprompt's `agentMessage`.
    const body = buildAgentMessage(text, files, [], workspace);
    // Saving an edit sends it: follow the new reply like any other send.
    followToLatest();
    void forkAndReprompt(id, text, body === text ? undefined : body);
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  // Autoscroll "stick": true only while the user is parked at the bottom. It is
  // released the instant the user scrolls UP (free-scroll during generation,
  // round-8) and re-armed only when they return to the bottom — so a burst of
  // streaming re-renders can never yank the view back down while they read above.
  const pinnedRef = useRef(true);
  /*
   * WHICH WAY THE USER LAST MEANT TO GO. The user (2026-09-12): "the slightest bit
   * of user scrolling up manually, I need to be freed from the auto scroll …
   * if they tap the bottom at all, then activate the auto scroll, but if they
   * ever go up, even the tiniest bit (manually) the auto scroll doesn't snap
   * you down."
   *
   * The wheel handler below did release on the first upward tick — and the
   * scroll event that followed it re-armed the stick, because "within 16px of
   * the bottom" was the re-arm test and a tiny scroll-up leaves you within
   * 16px of the bottom. The next streamed line snapped the view down. So the
   * re-arm now needs BOTH the bottom itself (2px, not 16) and a downward
   * gesture since the last upward one: a scroll-up of any size stays released
   * until the user comes back down to the bottom.
   */
  const intentRef = useRef<'up' | 'down'>('down');
  /*
   * WHERE WE LAST PUT THE THREAD OURSELVES. The user (2026-09-20), after a chat
   * with the media tools: "new stuff seems to go above old stuff in the chat
   * rather than going below the old stuff" — the thread had stopped following,
   * so every later turn landed under the composer, out of sight, while the
   * view stayed on the older turns.
   *
   * MEASURED (chat-order-probe DIAG): the follow below set scrollTop to the
   * foot (1138); by the time the browser dispatched that scroll's event — a
   * frame later — the chart card had grown the thread by 50px, so the event
   * read as "50px above the foot", the stick was released as if the user had
   * scrolled up, and nothing re-armed it. Our own scroll must never count as
   * the user leaving: a scroll event that finds the view exactly where we put
   * it is ours, whatever the gap has become since; only a position we did not
   * set — a scrollbar drag, a wheel — is theirs.
   */
  const placedRef = useRef(-1);
  const follow = useCallback(() => {
    const el = scrollRef.current;
    if (el === null) return;
    el.scrollTop = el.scrollHeight;
    // What the browser clamps the request to — the position the event reports.
    placedRef.current = el.scrollTop;
  }, []);

  /*
   * A CHAT YOU COME BACK TO OPENS WHERE YOU LEFT IT — never at its top.
   *
   * The user (2026-10-20): "scrolling sometimes I get snapped back to the
   * top". MEASURED (chat-oddities scroll probe): read a long chat from the
   * middle, open a short one, come back — scrollTop 0, the very top. The
   * scroller is the same element across chats; the short chat clamped its
   * scrollTop to 0, and the long one came back under it with the follow
   * released (the reader had scrolled up), so nothing moved it again.
   *
   * So each chat keeps where its reader was (`readerPlaces`), and arriving at
   * one puts them back: at the foot, following, if that is where they were or
   * the chat is new to this window; otherwise at their place — re-applied
   * while the arriving thread is still laying out (pictures, code), until it
   * is tall enough to hold it or the reader moves.
   */
  const readerKey = messages[0]?.id ?? '';
  const readerKeyRef = useRef(readerKey);
  const restoreRef = useRef<{ top: number; until: number } | null>(null);
  const applyRestore = useCallback((): boolean => {
    const r = restoreRef.current;
    const el = scrollRef.current;
    if (r === null || el === null) return false;
    if (performance.now() > r.until) {
      restoreRef.current = null;
      return false;
    }
    if (Math.abs(el.scrollTop - r.top) > 1) el.scrollTop = r.top;
    placedRef.current = el.scrollTop;
    if (el.scrollHeight - el.clientHeight >= r.top - 1) restoreRef.current = null;
    return true;
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the chat's identity is the trigger; the effect reads the layout it produced.
  useLayoutEffect(() => {
    readerKeyRef.current = readerKey;
    if (readerKey === '') return;
    const place = readerPlaces.get(readerKey);
    if (place === undefined || place === null) {
      restoreRef.current = null;
      pinnedRef.current = true;
      intentRef.current = 'down';
      follow();
      return;
    }
    pinnedRef.current = false;
    intentRef.current = 'up';
    restoreRef.current = { top: place, until: performance.now() + 1500 };
    applyRestore();
  }, [readerKey]);

  /*
   * A CLICK THAT OPENS OR SHUTS A BLOCK NEVER MOVES THE PAGE (the user,
   * 2026-10-17): "clicking to expand a tool block should never scroll the user
   * down even if they were already at the bottom, it should keep their cursor
   * still straight over the tool expand they clicked" — so a second click,
   * without moving the mouse, shuts the block it just opened. Opening one at
   * the foot used to grow the thread under a pinned view, and the follow
   * carried the header up and away from the pointer. A click on any toggle in
   * the thread (anything with aria-expanded) releases the follow and, for a
   * moment while the block animates, holds that toggle at the height it was
   * clicked at.
   */
  const holdRef = useRef<{ el: HTMLElement; top: number; until: number } | null>(null);
  const holdAnchor = useCallback((): boolean => {
    const h = holdRef.current;
    const el = scrollRef.current;
    if (h === null || el === null) return false;
    if (performance.now() > h.until || !h.el.isConnected) {
      holdRef.current = null;
      return false;
    }
    const delta = h.el.getBoundingClientRect().top - h.top;
    if (Math.abs(delta) >= 0.5) {
      el.scrollTop += delta;
      placedRef.current = el.scrollTop;
    }
    return true;
  }, []);
  const onClickCapture = (e: React.MouseEvent) => {
    const toggle = (e.target as Element | null)?.closest?.('[aria-expanded]');
    if (!(toggle instanceof HTMLElement) || scrollRef.current?.contains(toggle) !== true) return;
    pinnedRef.current = false;
    intentRef.current = 'up';
    /* A toggle can name what stays put instead of itself: a folded message's Show
       more sits at its foot, and holding THAT made the text grow upward, off the
       top of the screen (the user, 2026-11-26, D40: "keep the top of the screen
       visible at the top of the screen and push things down"). Opening holds the
       message's top; shutting holds the button, under the pointer. */
    const anchor = toggle.closest<HTMLElement>('[data-expand-anchor]') ?? toggle;
    holdRef.current = {
      el: anchor,
      top: anchor.getBoundingClientRect().top,
      until: performance.now() + 800,
    };
    const tick = () => {
      if (holdAnchor()) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (el === null) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Remember this chat's place — after the decision below, so it is the
    // reader's state as of this scroll. A restore still settling is not a place.
    const remember = () => {
      const key = readerKeyRef.current;
      if (key !== '' && restoreRef.current === null) {
        readerPlaces.set(key, pinnedRef.current ? null : el.scrollTop);
      }
    };
    if (Math.abs(el.scrollTop - placedRef.current) <= 1) {
      // Our own follow arriving. Content grew under it? Follow again.
      if (pinnedRef.current && gap > 2) follow();
      remember();
      return;
    }
    /*
     * A POSITION WE DID NOT SET IS THE READER'S — and it ends anything still
     * holding the thread in place. A scrollbar drag sends no wheel or key, so
     * the handlers below never saw it: the hold after a click (800 ms) and the
     * restore after a chat switch (1.5 s) went on writing their own scrollTop
     * every frame, pulling the view back while the reader moved it (the user,
     * 2026-10-25: "scrolling down gets pushed back up with some jitter").
     */
    holdRef.current = null;
    restoreRef.current = null;
    if (gap > 2) pinnedRef.current = false;
    else if (intentRef.current === 'down') pinnedRef.current = true;
    remember();
  };

  // Release the stick on any explicit upward intent BEFORE the next streaming
  // render can re-pin. Wheel/touch/keys fire ahead of the scroll event — which
  // is exactly where the old snap-back race lived — so releasing here lets the
  // user scroll up freely and STAY there mid-generation.
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null) return;
    // The reader moving ends any restore still settling, and any hold left by
    // a click: their hand wins. The hold kept pulling a just-clicked header back
    // to where it was clicked for 800 ms, against the wheel.
    const releaseUp = () => {
      pinnedRef.current = false;
      intentRef.current = 'up';
      restoreRef.current = null;
      holdRef.current = null;
    };
    const meanDown = () => {
      intentRef.current = 'down';
      restoreRef.current = null;
      holdRef.current = null;
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) releaseUp();
      else if (e.deltaY > 0) meanDown();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Home') releaseUp();
      else if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'End' || e.key === ' ') {
        meanDown();
      }
    };
    let lastY = 0;
    const onTouchStart = (e: TouchEvent) => {
      lastY = e.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY ?? 0;
      if (y > lastY + 1)
        releaseUp(); // finger drags down → content moves up
      else if (y < lastY - 1) meanDown();
      lastY = y;
    };
    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('keydown', onKey);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  /*
   * NO WAY-BACK-DOWN BUTTON. There was one — a chevron that appeared when the
   * view was 120px or more above the bottom — and the user had it removed
   * (2026-09-13: "remove … the go to bottom button"). The stick re-arms the
   * way it always did: scroll to the bottom with a downward intent and the
   * thread follows again (see the handlers above). Dropping it also drops the
   * per-render layout read that used to feed it.
   */

  /*
   * Keep the newest content in view ONLY while pinned (never fights a scroll-up).
   *
   * ONCE A FRAME, not once a render. `follow` reads scrollHeight, which lays the
   * whole thread out on the spot; run after every commit, a long chat streaming at
   * 100 tokens a second paid that layout per token, on top of the frame's own (the
   * hottest function in stream-render-probe, d57 item 5). In requestAnimationFrame
   * it runs before the frame is painted, on the layout the frame needs anyway, so
   * the reader sees no lag. Content that grows without a render is the
   * ResizeObserver's below.
   */
  const followFrame = useRef(0);
  useEffect(() => {
    if (followFrame.current !== 0) return;
    followFrame.current = requestAnimationFrame(() => {
      followFrame.current = 0;
      if (applyRestore()) return;
      if (pinnedRef.current) follow();
    });
  });
  useEffect(() => () => cancelAnimationFrame(followFrame.current), []);
  // A toggle just clicked stays put through the render its click caused.
  useLayoutEffect(() => {
    holdAnchor();
  });
  /*
   * …AND A SEND RE-PINS IT. The user (2026-09-24): "pressing enter on a chat should
   * take you to the bottom". The same re-arm scrolling back down to the foot
   * gives — pinned, meaning down — so the reply is followed from here, and the
   * next wheel tick up releases it exactly as before (see thread-follow.ts).
   * Deliberately not on every new message: a queued message draining, or a
   * reply arriving, must never pull a reader back down from what they are
   * reading. Only the reader's own send does.
   */
  const followRequests = useThreadFollow((s) => s.requests);
  /* Only a send made while this thread is on screen. The count is global, so a
     thread mounting (back from an empty chat or another page) saw every earlier
     send as new and pulled the reader to the foot of a chat they had left
     mid-way. A chat that is new here follows by itself (the arrival above). */
  const followSeen = useRef(followRequests);
  useEffect(() => {
    if (followRequests === followSeen.current) return;
    followSeen.current = followRequests;
    if (followRequests === 0) return;
    pinnedRef.current = true;
    intentRef.current = 'down';
    follow();
  }, [followRequests, follow]);
  /*
   * …and when the content grows WITHOUT a render: a card revealing, a picture
   * decoding, a chart building itself. Those used to leave the foot a card's
   * height out of view until the next token happened to re-render the thread.
   */
  useEffect(() => {
    const el = scrollRef.current;
    const content = el?.firstElementChild;
    if (el === null || !(content instanceof HTMLElement)) return;
    const ro = new ResizeObserver(() => {
      if (holdAnchor()) return;
      if (applyRestore()) return;
      if (pinnedRef.current) follow();
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, [follow, holdAnchor, applyRestore]);

  // Index tool results by both the assistant-scoped id and the bare callId so a
  // tool call finds its result whether streamed live or rehydrated.
  const resultByCallId = new Map<string, ToolResultMsg>();
  const claimed = new Set<string>();
  for (const m of messages) {
    if (m.kind === 'assistant') {
      for (const b of m.blocks) if (b.type === 'toolCall') claimed.add(b.id);
    }
  }
  for (const m of messages) {
    if (m.kind === 'toolResult') {
      resultByCallId.set(m.toolCallId, m);
      if (m.assistantId !== undefined) resultByCallId.set(`${m.assistantId}:${m.toolCallId}`, m);
    }
  }

  // User-message ordinal (0-based among user messages) — the key the fork
  // registry uses to attach a BranchSwitcher to the right bubble.
  const userOrdinalById = new Map<string, number>();
  {
    let n = -1;
    for (const m of messages) if (m.kind === 'user') userOrdinalById.set(m.id, ++n);
  }

  /*
   * THE ATTACHMENT SPINNER SURVIVES SEND.
   *
   * The user: "they stop loading maybe even after sent, the loading spinner can
   * still be on them, it disapears when they are prefilled." The chips leave the
   * composer with the message and used to arrive here with no prefill state at
   * all, so the spinner vanished at the exact moment the wait became real.
   *
   * The phase is NOT re-derived: `useTurnPrefilling` reads the same
   * `RunningChat.status === 'prefilling'` the thread's processing ring is built
   * from, so the ring and these chips can never disagree. See sent-prefill.ts
   * for the rest of the rule, and for why an unanswered-turn check is what stops
   * a reopened chat from spinning forever about a question answered days ago.
   */
  const turnPrefilling = useTurnPrefilling();
  const latestUserId = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m?.kind === 'user') return m.id;
    }
    return null;
  })();
  const awaitingReply = awaitingReplyAfterLatestTurn(messages);

  /* Cards a feature hangs under a turn (./thread-slots.ts) — none until one
     registers, and then the row renders exactly as below plus the slot. */
  const threadSlotDefs = useThreadSlots();
  const items = toRenderItems(messages, claimed, turnLive);
  /* The row the live turn is writing into: the last one, when it is the
     assistant's (a user row after it means the reply has not begun). */
  const liveItemIndex = turnLive && items.at(-1)?.kind === 'assistant' ? items.length - 1 : -1;
  /* The row holding the thread's latest working block: the plan's checklist stands
     just above that block (InlineChecklist). */
  const checklistItemIndex = items.reduce(
    (at, item, i) =>
      item.kind === 'assistant' &&
      item.group.some((m) => m.blocks.some((b) => b.type === 'toolCall'))
        ? i
        : at,
    -1,
  );
  /*
   * Presented artefacts, bucketed by the row they were handed over after. A
   * record whose anchor is not in this thread (presented before the first
   * message, or its turn edited away) has nowhere to sit and falls to the foot.
   */
  /*
   * EVERY message of a row claims the row, not only its last one. The user
   * (2026-09-12): "file cards pin themselves to the bottom of a chat rather
   * than the bottom of the message they were called in." The anchor is the
   * LAST message at the moment of the hand-over — mid-turn that is the
   * assistant message (or tool result) the `present` call sits in, and the
   * turn goes on after it. The row was keyed by its last message only, so any
   * card presented before the turn's final message matched nothing, fell to
   * the foot, and sank under every later user message. A row now owns every
   * message id it draws — each assistant message in the group and the tool
   * results claimed by them — and a card lands under the row that owns its
   * anchor, whatever the turn did afterwards.
   */
  const rowOfMessage = new Map<string, string>();
  for (const item of items) {
    const key = threadItemId(item);
    if (item.kind === 'assistant') {
      for (const m of item.group) rowOfMessage.set(m.id, key);
    } else {
      rowOfMessage.set(item.message.id, key);
    }
  }
  for (const m of messages) {
    if (m.kind !== 'toolResult' || rowOfMessage.has(m.id)) continue;
    const owner = m.assistantId !== undefined ? rowOfMessage.get(m.assistantId) : undefined;
    if (owner !== undefined) rowOfMessage.set(m.id, owner);
  }
  /*
   * THE CALL FIRST. A card knows the tool call that handed it over, and a call
   * keeps its id when the chat is read back from disk — the message ids do not
   * (present-store.ts `callId`). So the row that holds the call is where the
   * card goes, and the message anchor is the fallback for a card from before.
   */
  const rowOfCall = new Map<string, string>();
  for (const m of messages) {
    if (m.kind !== 'assistant') continue;
    const row = rowOfMessage.get(m.id);
    if (row === undefined) continue;
    for (const b of m.blocks) if (b.type === 'toolCall') rowOfCall.set(b.id, row);
  }
  const presentedByAnchor = new Map<string, PresentedRecord[]>();
  const orphanPresented: PresentedRecord[] = [];
  for (const record of presented) {
    const row =
      (record.callId === undefined ? undefined : rowOfCall.get(record.callId)) ??
      (record.afterMessageId === null ? undefined : rowOfMessage.get(record.afterMessageId));
    if (row === undefined) {
      orphanPresented.push(record);
      continue;
    }
    const bucket = presentedByAnchor.get(row);
    if (bucket === undefined) presentedByAnchor.set(row, [record]);
    else {
      // The same file presented twice within one row (two iterations of one
      // turn) is one card, the later one; across rows they are two cards.
      const dup = bucket.findIndex((r) => r.path === record.path);
      if (dup === -1) bucket.push(record);
      else bucket[dup] = record;
    }
  }

  /* Handlers a frozen row keeps from the render that drew it: through these, a click
     on an old row still acts on the thread as it is NOW (askRewind counts the messages
     after it; retryFrom finds the question before it). */
  const handlers = useRef({ askRewind, retryFrom, beginEdit });
  handlers.current = { askRewind, retryFrom, beginEdit };
  const stable = useMemo(
    () => ({
      askRewind: (id: string) => handlers.current.askRewind(id),
      retryFrom: (id: string) => handlers.current.retryFrom(id),
      beginEdit: (m: Parameters<typeof beginEdit>[0]) => handlers.current.beginEdit(m),
    }),
    [],
  );
  /* Rows from the latest question on, and the live one, are drawn every render. */
  const renderEpoch = useRef(0);
  renderEpoch.current += 1;
  const latestUserIndex = items.findLastIndex((i) => i.kind === 'user');
  const freezeBelow = Math.min(
    items.length - 2,
    latestUserIndex === -1 ? items.length : latestUserIndex,
  );
  const threadWide = [
    Math.round(tps ?? 0),
    usePiStore.getState().agent.compactedAt ?? '',
    readingId ?? '',
    workspace ?? '',
    token(threadSlotDefs),
    token(runningToolCalls),
    token(canvasController),
    editingId ?? '',
    token(editFiles),
    checklistItemIndex,
  ].join('|');
  const rowSig = (item: (typeof items)[number], itemIndex: number): string => {
    if (itemIndex >= freezeBelow || itemIndex === liveItemIndex) {
      return `live:${renderEpoch.current}`;
    }
    const id = threadItemId(item);
    const cards = (presentedByAnchor.get(id) ?? []).map(token).join('.');
    let own: string;
    if (item.kind === 'assistant') {
      own = item.group
        .map((m) => {
          const results = m.blocks
            .filter((b) => b.type === 'toolCall')
            .map((b) => token(resultByCallId.get(`${m.id}:${b.id}`) ?? resultByCallId.get(b.id)))
            .join(',');
          return `${token(m)}[${results}]`;
        })
        .join(';');
    } else if (item.kind === 'user') {
      const g = branches[userOrdinalById.get(item.message.id) ?? -1];
      own = `${token(item.message)}/${g?.active ?? ''}-${g?.files.length ?? ''}`;
    } else {
      own = String(token(item.message));
    }
    return `${id}|${own}|${cards}|${itemIndex === checklistItemIndex ? 'c' : ''}|${threadWide}`;
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* The plan's checklist is not pinned up here any more: it stands just above
          the latest working block (InlineChecklist, via AssistantGroup), or in the
          overview once closed (the user, 2026-11-23). */}
      {/* The file picker "Add files" opens while editing a message. Hidden and
          always mounted, so the click that opens it stays a user gesture. */}
      <RewindDialog
        ask={rewindAsk}
        working={rewinding}
        problem={rewindProblem}
        onCancel={() => setRewindAsk(null)}
        onConfirm={() => void confirmRewind()}
      />
      <input
        ref={editFileInput}
        type="file"
        multiple
        hidden
        data-testid="edit-file-input"
        onChange={(e) => {
          void addEditFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {/* The jump-to line down the right edge of a LONG thread. It draws
          nothing at all until the conversation is long enough to get lost in —
          see history-pole.ts for what "long enough" means and why. */}
      <HistoryPole scrollRef={scrollRef} revision={messages.length} />
      <ScrollArea
        ref={scrollRef}
        onScroll={onScroll}
        onClickCapture={onClickCapture}
        className="pd-elastic-scroll min-h-0 flex-1"
        data-testid="chat-scroll"
      >
        <Thread>
          {historyTruncated ? (
            <div className="pb-2 text-center text-footnote text-text-muted">
              Earlier messages were truncated when this session was restored.
            </div>
          ) : null}

          {items.map((item, itemIndex) => {
            const build = (): ReactNode => {
              /*
               * A PRESENTED ARTEFACT STAYS WHERE IT WAS HANDED OVER.
               *
               * The user: "file presentation cards seem pinned to the bottom of the
               * chat for some time instead of staying at the position they were
               * created at." Every card ever presented used to render as one block
               * after the last message, so the picture from your first question was
               * still hovering over the composer three questions later. Each record
               * carries the message it followed (present-store's `afterMessageId`),
               * and the card is drawn there; anything whose anchor is not in this
               * thread still falls to the foot, which is where it used to live.
               */
              const anchored = presentedByAnchor.get(threadItemId(item));
              const turn =
                item.kind === 'assistant' && anchored !== undefined
                  ? attributeTurn(item.group, anchored)
                  : null;
              // Only what no call in the turn accounts for still hangs after it.
              const cards = turn !== null ? turn.loose : anchored;
              const node = ((): ReactNode => {
                if (item.kind === 'notice') {
                  /* The harness saying something the user needs — a model too small
                 for the work it just reached for, a failed verify, a loop-guard
                 steer. It sits with the turn it describes rather than sliding
                 past as a toast. */
                  return (
                    <div key={item.message.id} className="pd-notice" data-testid="chat-notice">
                      <IconWarning size={14} className="pd-notice-icon" />
                      <span>{item.message.text}</span>
                    </div>
                  );
                }
                if (item.kind === 'user') {
                  const message = item.message;
                  /* Resume's own message is not something the person said: a quiet
                   line where the turn picked up again (state/session-stopped.ts). */
                  if (isResumePrompt(message.text)) {
                    return (
                      <div
                        key={message.id}
                        className="pd-resumed-line"
                        data-user-turn={message.id}
                        data-testid="resumed-line"
                      >
                        <span>Resumed</span>
                      </div>
                    );
                  }
                  const ordinal = userOrdinalById.get(message.id) ?? -1;
                  const group = branches[ordinal];
                  // A message with alternates shows a persistent ‹ n / m › switcher
                  // beneath its bubble (kept out of the hover-only action bar so the
                  // alternates are always discoverable).
                  const switcher =
                    group !== undefined && group.files.length > 1 ? (
                      <div className="flex justify-end">
                        <BranchSwitcher
                          data-testid="branch-switcher"
                          index={group.active}
                          total={group.files.length}
                          onPrev={() => void switchBranch(ordinal, group.active - 1)}
                          onNext={() => void switchBranch(ordinal, group.active + 1)}
                        />
                      </div>
                    ) : null;

                  // Inline edit mode: the bubble becomes an editable textarea (#A9).
                  if (editingId === message.id) {
                    return (
                      <div
                        key={message.id}
                        className="flex flex-col gap-1"
                        data-user-turn={message.id}
                      >
                        <EditableMessage
                          data-testid="editing-message"
                          // The TYPED text, without the folded attachments — those
                          // are cards above the field, not prose to edit around.
                          value={splitAttachedFiles(message.agentText ?? message.text).text}
                          editing
                          onSave={saveEdit}
                          onCancel={() => {
                            setEditingId(null);
                            setEditFiles([]);
                          }}
                          onAddFiles={() => editFileInput.current?.click()}
                          onPaste={onEditPaste}
                          attachments={
                            editFiles.length > 0
                              ? editFiles.map((f) => {
                                  const remove = () =>
                                    setEditFiles((prev) => prev.filter((x) => x.id !== f.id));
                                  /* The composer's own cards (D33: "pastes, files and
                                   such appear all the same as the regular composer
                                   in there"): a paste as its paste card, a text
                                   file, a file, a folder and a picture as the
                                   composer's chips. */
                                  return f.kind === 'quote' ? (
                                    <QuoteCard key={f.id} text={f.text} onRemove={remove} />
                                  ) : f.kind === 'text' && f.pasted === true ? (
                                    <AttachedFileCard
                                      key={f.id}
                                      name={f.name}
                                      text={f.text}
                                      onRemove={remove}
                                    />
                                  ) : f.kind === 'text' ? (
                                    <AttachmentCard
                                      key={f.id}
                                      name={f.name}
                                      kind="text"
                                      text={f.text}
                                      {...(f.path !== undefined ? { path: f.path } : {})}
                                      onRemove={remove}
                                    />
                                  ) : (
                                    <AttachmentCard
                                      key={f.id}
                                      name={f.name}
                                      kind={
                                        f.kind === 'folder'
                                          ? 'folder'
                                          : isImageFile({ name: f.name, type: '', size: 0 })
                                            ? 'image'
                                            : 'file'
                                      }
                                      path={f.path}
                                      {...(f.bytes !== undefined
                                        ? { bytes: f.bytes }
                                        : { detail: editDetail(f) })}
                                      onRemove={remove}
                                    />
                                  );
                                })
                              : undefined
                          }
                        />
                        {switcher}
                      </div>
                    );
                  }
                  /*
                   * THE PASTE CARD SURVIVES THE ROUND TRIP.
                   *
                   * The user: "pasted content shows literally as 'pasted content' rather
                   * than the already-designed paste card." Live, the bubble echoes
                   * only what was typed — but pi's copy of the message carries the
                   * attachments folded in as fenced blocks, and a chat REOPENED from
                   * its session file rebuilds its bubbles from that. So the card was
                   * right until you came back to the chat, and then it was a wall of
                   * "Attached file `pasted content`: ```". Unfolding here puts the
                   * cards back wherever the bubble came from.
                   */
                  // pi's copy carries the fold; the visible text does not. Reading
                  // `agentText` first makes a live bubble and a reloaded one show
                  // the same cards (see UserMsg.agentText).
                  const attached = splitAttachedFiles(message.agentText ?? message.text, workspace);
                  /*
                   * WHICH FILE EACH PICTURE IS. The message names its pictures in
                   * the order it sent their pixels, so the n-th line is the n-th
                   * picture — trusted only when the two counts agree (a picture
                   * whose pixels could not be saved has no line). Unpaired, a
                   * click still opens it: its pixels are saved then.
                   */
                  const pixels = message.images ?? [];
                  const picturePaths =
                    attached.images.length === pixels.length
                      ? attached.images.map((r) => r.path)
                      : [];
                  return (
                    /* `data-user-turn` marks the thread's landmarks for the
                     history pole — the one place that knows where each question
                     is on the page. See history-pole.ts. */
                    <div
                      key={message.id}
                      className="flex flex-col gap-1"
                      data-user-turn={message.id}
                    >
                      {/*
                      WHAT YOU BROUGHT IS NOT WHAT YOU SAID.
                      A pasted block, a dropped file and a pinned image sit
                      BESIDE the message, not inside its bubble. The user:
                      "pastes/images/files … should not be contained in the grey
                      box." They are already boxes in their own right — a card
                      inside a bubble is two containers saying the same thing,
                      and it made a one-line question look like a wall. An `@`
                      mention is the exception and always was: it is part of the
                      sentence, so it stays in the sentence.
                    */}
                      {message.images !== undefined && message.images.length > 0 ? (
                        <div className="flex flex-col items-end gap-2">
                          <div className="flex flex-wrap justify-end gap-2">
                            {pixels.map((src, i) => {
                              const at = picturePaths[i];
                              return at !== undefined ? (
                                <UserImage key={src} src={src} path={at} name={baseName(at)} />
                              ) : (
                                <UserImage key={src} src={src} />
                              );
                            })}
                          </div>
                          {/*
                          WORDS, NOT ONLY A COLOURED MARK. The tester: "a
                          coloured mark whose meaning I have to be taught is
                          the 'No project' chip all over again — right
                          instinct, and you're one sentence from it being
                          right." The badge on the picture catches the eye;
                          this says what it means, permanently, under the
                          message it belongs to.
                        */}
                          <BlindImageNote />
                        </div>
                      ) : null}
                      {attached.files.length + attached.refs.length + attached.quotes.length > 0 ? (
                        <div
                          className="pd-attach-row flex flex-wrap justify-end gap-2"
                          data-testid="user-attachments"
                        >
                          {attached.quotes.map((q, i) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's quotes never change
                            <QuoteCard key={`quote:${i}`} text={q} />
                          ))}
                          {attached.refs.map((r) => (
                            <AttachmentCard
                              key={r.id}
                              kind={r.kind}
                              name={r.name}
                              path={r.path}
                              {...(r.detail !== undefined ? { detail: r.detail } : {})}
                            />
                          ))}
                          {(() => {
                            const stillReading = sentAttachmentsPrefilling({
                              files: attached.files,
                              isLatestTurn: message.id === latestUserId,
                              awaitingReply,
                              turnPrefilling,
                            });
                            return attached.files.map((f) => (
                              <AttachedFileCard
                                key={f.id}
                                name={f.name}
                                text={f.text}
                                prefilling={stillReading.has(f.id)}
                              />
                            ));
                          })()}
                        </div>
                      ) : null}
                      {/*
                      An attachment sent with nothing typed still needs its copy
                      and edit controls, so the row is rendered either way — but
                      with no bubble drawn around an empty string.
                    */}
                      <MessageRow
                        kind={attached.text.length > 0 ? 'user' : 'assistant'}
                        actions={
                          <MessageActions
                            onCopy={() => copyText(message.text)}
                            onEdit={() => stable.beginEdit(message)}
                            {...(message.timestamp > 0 ? { timestamp: message.timestamp } : {})}
                            timePlacement="start"
                          />
                        }
                        className={attached.text.length > 0 ? undefined : 'items-end'}
                      >
                        {attached.text.length > 0 ? <ClampedText text={attached.text} /> : null}
                      </MessageRow>
                      {switcher}
                      <MedicalNotice text={message.text} />
                    </div>
                  );
                }

                if (item.kind === 'assistant') {
                  const group = item.group;
                  const first = group[0];
                  if (first === undefined) return null;
                  const _totalTokens = [...group].reverse().find((m) => m.usage !== undefined)
                    ?.usage?.totalTokens;
                  const streaming = group.some((m) => m.isStreaming === true);
                  // Pre-first-token: an EMPTY streaming assistant would render a bare row
                  // with the copy/retry (+tps) action bar next to the processing ring
                  // (The user: no copy/tps bar by the ring). Skip it — the ProcessingRing IS
                  // this phase; the real row appears the moment a token lands.
                  const groupHasContent = group.some(
                    (m) =>
                      m.kind === 'assistant' &&
                      m.blocks.some((b) =>
                        b.type === 'text'
                          ? b.text.length > 0
                          : b.type === 'thinking'
                            ? b.thinking.length > 0
                            : true,
                      ),
                  );
                  if (!groupHasContent && streaming) return null;
                  return (
                    <MessageRow
                      key={first.id}
                      kind="assistant"
                      actions={
                        <MessageActions
                          onCopy={() => copyText(groupPlainText(group))}
                          /* Read aloud and the time once the reply is written. */
                          {...(!streaming && canReadAloud()
                            ? {
                                onReadAloud: () => toggleReadAloud(first.id, groupPlainText(group)),
                                reading: readingId === first.id,
                              }
                            : {})}
                          onRewind={() => stable.askRewind(first.id)}
                          {...(!streaming && replyTime(group) > 0
                            ? { timestamp: replyTime(group) }
                            : {})}
                          /* No context chip. The user: "remove the context used one, just
                         keep the copy reload and toks/s". It was also the least
                         trustworthy number on the row — a whole-conversation
                         total rendered under every individual message. */
                          /* WHAT THIS REPLY COST, behind an info button (D50, the user
                           2026-11-27: "remove tok/s in favor of an info button that
                           shows on hover some info"): prefill and decode speed, time
                           per step and in all, tokens, compactions — measured from
                           this reply's own steps (reply-speed.ts). */
                          {...(streaming
                            ? {}
                            : {
                                stats: replyStatRows({
                                  ...replyStats(group, {
                                    startAt: precedingUserAt(items, itemIndex),
                                    resultAt: (id) => resultByCallId.get(id)?.timestamp,
                                    compactedAt: usePiStore.getState().agent.compactedAt,
                                  }),
                                  // The decode figure keeps its sanity bound.
                                  decodeTps: plausibleTps(replyTokensPerSecond(group)),
                                }),
                              })}
                        />
                      }
                    >
                      <MessageErrorBoundary fallbackText={groupPlainText(group)}>
                        <AssistantGroup
                          group={group}
                          resultByCallId={resultByCallId}
                          runningToolCalls={runningToolCalls}
                          tps={streaming ? undefined : tps}
                          {...(itemIndex === liveItemIndex ? { live: true } : {})}
                          {...(itemIndex === checklistItemIndex ? { checklist: true } : {})}
                          {...(turn !== null && turn.byCall.size > 0
                            ? { recordsByCall: turn.byCall }
                            : {})}
                          renderRecord={renderRecord}
                          onRetry={() => stable.retryFrom(first.id)}
                          onBackgroundCall={backgroundCall}
                          /* Its loose cards stand in its own foot (nothing below
                           the live chain — AssistantGroup). */
                          {...(cards !== undefined && cards.length > 0
                            ? { loose: renderPresented(cards) }
                            : {})}
                        />
                      </MessageErrorBoundary>
                    </MessageRow>
                  );
                }

                if (item.kind === 'bash') {
                  const message = item.message;
                  return (
                    <ActivityRow
                      key={message.id}
                      icon={<IconTerminal size={14} />}
                      label={`! ${message.command}`}
                    >
                      <pre className="whitespace-pre-wrap pt-1 text-code text-text-secondary">
                        {message.output || '(no output)'}
                      </pre>
                    </ActivityRow>
                  );
                }

                // Orphan tool result (rehydrated with no matching assistant block).
                const message = item.message;
                return (
                  <ActivityRow
                    key={message.id}
                    icon={<IconTerminal size={14} />}
                    label={message.toolName}
                  >
                    <pre className="whitespace-pre-wrap break-words pt-1 text-code text-text-secondary">
                      {message.text || '(no output)'}
                    </pre>
                  </ActivityRow>
                );
              })();
              // An assistant turn draws its own (AssistantGroup `loose`).
              const hasPresented =
                item.kind !== 'assistant' && cards !== undefined && cards.length > 0;
              // Every registered feature slot, told which row it is under.
              const featureSlots =
                threadSlotDefs.length === 0
                  ? null
                  : threadSlotDefs.map((slot) => (
                      <slot.Component
                        key={`slot-${slot.id}`}
                        kind={item.kind}
                        anchorId={threadItemId(item)}
                        messageIds={
                          item.kind === 'assistant'
                            ? item.group.map((m) => m.id)
                            : [item.message.id]
                        }
                        isLast={itemIndex === items.length - 1}
                      />
                    ));
              if (!hasPresented && featureSlots === null) return node;
              return (
                <Fragment key={`anchored-${threadItemId(item)}`}>
                  {node}
                  {hasPresented ? renderPresented(cards) : null}
                  {featureSlots}
                </Fragment>
              );
            };
            return (
              <FrozenRow
                key={`row-${threadItemId(item)}`}
                sig={rowSig(item, itemIndex)}
                build={build}
              />
            );
          })}

          {/* The corp run's live model output, as the assistant's answer:
              rendered AFTER the user's prompt bubble, inside the scroll flow, so it
              reads as Pi replying — never a takeover pane. A pinned subagent streams
              its feed; a promoted-but-unpinned run shows the CEO's "Waiting for N…"
              indicator (clickable → the situation-room canvas); pre-promotion streams
              the solo CEO/root. The subagent NAVIGATOR + checklist live in the
              situation-room canvas tab, which opens when the model builds a team. */}
          {/*
           * NO ROLE'S CHAT RENDERS HERE. EVER. The user, after three attempts at
           * this: "the embedded ceo-manager chat (not just the message bubble
           * the entire ceo-manager chat is shown there) just needs to be
           * removed. just remove that, not a complicated idea."
           *
           * A pinned role used to STREAM INTO THIS THREAD, which is how the
           * CEO-manager conversation ended up beneath the user's own messages —
           * they scroll to the bottom of their chat and find the manager saying
           * it is done. Every previous fix trimmed one route in and left this
           * one, because it only fires while something is pinned.
           *
           * A role is read in ITS OWN chat, opened from the sidebar or the
           * situation room — which is exactly what the user asked for the first
           * time: "ceo-manager is shown when clicked on the manager subchat
           * just as manager-subagent chat is shown when any subagent is
           * clicked on." This thread stays the user's conversation with Bobble
           * and nothing else.
           */}
          {/*
           * NOT THE BAR. The user: "this forming a plan bar just needs to go in
           * it's entirety aswell."
           *
           * The inline corp turn lived here — a status bar reading "Forming a
           * plan" / "Waiting for N of M tasks", with the team listed under it.
           * It is a third place to read the same state: the sidebar already
           * shows every role with its own status, and the situation room shows
           * the team and the plan. Three views of one thing is what made this
           * confusing, and this was the one nobody asked for — it sat at the
           * bottom of the user's OWN conversation, which is where they look
           * for their answer, not for machinery.
           */}
          {corpTaskId !== null && corpLabel !== null ? (
            /*
             * …BUT NEVER NOTHING. One working row, the same one a chat's own turn
             * shows (LiveWorkRow): the mark, "Orchestrating", the run's clock and
             * a chevron to the Subagents tab. Before the team forms it bridges
             * the spin-up as "Getting started", under its old test id.
             */
            <LiveWorkRow
              label={corpLabel}
              clockKey={`corp:${corpTaskId}`}
              {...(corpSince !== undefined ? { since: corpSince } : {})}
              {...(corpView.kind !== 'starting' ? { onOpen: openSituation } : {})}
              className="pd-corpchat-working"
              data-testid={
                corpView.kind === 'starting' ? 'corp-chat-starting' : 'corp-chat-working'
              }
            />
          ) : null}

          {/* The ONE live status indicator (the user blind-test #1): a single
                thread-rendered element that reads "Thinking" while the model
                reasons and "Working" while it acts, with the harness stage folded
                in subtly. No duplicate label, no footer status, no stray spinner. */}
          <ThreadStatusIndicator />

          {/* A message waiting for a model that did not start: why, and the
              way on (HeldSendCard) — in place of a red "fetch failed". */}
          <HeldSendCard />

          {/* Messages the user sent while this turn was still in-flight — held
              and shown as dimmed pending bubbles BELOW the live reply, so they
              read as "these send next" rather than reordering ahead of the reply
              (the message-ordering fix). They convert to real bubbles as the
              queue drains, one turn at a time. */}
          {queuedSends.map((q, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: queued sends have no stable id; FIFO order is the identity
            <Fragment key={`queued-${i}`}>
              <MessageRow
                kind="user"
                data-testid="queued-message"
                className="pd-msg--queued"
                /* "Queued · 12s", Interrupt, ✕ — in the bubble's own row, right under it
                   (the user, 2026-11-29: "make the bar way closer"), not faded with it. */
                actions={
                  <QueuedMeta
                    index={i}
                    {...(q.queuedAt !== undefined ? { queuedAt: q.queuedAt } : {})}
                    {...(q.reason !== undefined ? { reason: q.reason } : {})}
                  />
                }
              >
                <div className="flex flex-col gap-2 opacity-55">
                  {q.images.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {q.images.map((src) => (
                        // biome-ignore lint/a11y/useAltText: user attachment thumbnail
                        <img key={src} src={src} className="max-h-32 rounded-md" />
                      ))}
                    </div>
                  ) : null}
                  {q.text.length > 0 ? <span className="whitespace-pre-wrap">{q.text}</span> : null}
                </div>
              </MessageRow>
            </Fragment>
          ))}
          {/*
           * Anything whose anchor is NOT in this thread — a card presented
           * before the first message, or one whose turn was edited away. The
           * foot is where these used to live, and it is still the right place
           * for an artefact with nowhere else to be.
           */}
          {orphanPresented.length > 0 ? renderPresented(orphanPresented) : null}
          {/* Breathing room so the last message/thought is never jammed against
              the composer. The user (2026-09-12): "reduce buffer space between
              stream and input bar" — it was 112px on top of the message's own
              action row, ~170px of nothing under a streaming reply. */}
          <div className="h-6 shrink-0" aria-hidden data-testid="thread-tail-space" />
        </Thread>
      </ScrollArea>
    </div>
  );
}
