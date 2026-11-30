/**
 * The panel's conversation — the same pi store the chat reads, drawn the way
 * the chat draws it: your messages as the chat's bubbles, each answer as its
 * activity (the chat's own activity chain) and its words in the chat's prose,
 * and under the last answer the chat's quiet action bar: copy it, open the
 * thread in Bobble, and — when the question was about selected text that can
 * be edited — put the answer where the selection was.
 *
 * NO CARDS IN HERE (the user, 2026-11-29: "in chat popups need to not exist here",
 * and "popup buttons in the chat don't work" — the chat's problem cards offered the
 * model menu and the Models page, which only the main window has). A turn that
 * failed, or a question held back, is one quiet line in words with what does work
 * from here: Try again, Open in Bobble. A question with a picture no model here can
 * see goes on as words at once, unasked.
 */
import type { AssistantMsg, ToolResultMsg } from '@bobble/engine';
import {
  ActivityChain,
  type ActivityStepData,
  Button,
  IconButton,
  IconCheck,
  IconCopy,
  IconExternal,
  IconReplace,
  ShimmerText,
  Tooltip,
  useCopyFeedback,
} from '@bobble/ui';
import { type JSX, useEffect, useMemo, useRef } from 'react';
import {
  type ActivityBlock,
  chainRunningFlags,
  mapThinkingStep,
  mapToolStep,
  segmentGroup,
} from '../chat/activity-mapping';
import { appIconSrc, useAppIconStore } from '../chat/app-icons';
import { describeLaunchProblem } from '../chat/launch-problem';
import { Markdown } from '../chat/markdown';
import { describeTurnProblem, turnEndingError } from '../chat/turn-problem';
import { useHeldSendStore } from '../state/held-send-store';
import { useLlmStore } from '../state/llm-store';
import { retryHeldSend } from '../state/pi-connect';
import { usePiStore } from '../state/pi-slice';
import { copyText, openThreadInBobble, replaceSelectionWith } from './quick-panel';
import { useQuickStore } from './quick-store';
import { quickTurns, quickWaitLabel, replyText } from './thread-model';

/** Open in Bobble, as a quiet word at the end of a line: where the model can be changed. */
function OpenInBobbleLink(): JSX.Element {
  return (
    <button
      type="button"
      className="qp-line-link pd-focusable"
      data-testid="quick-line-open"
      onClick={() => void openThreadInBobble('')}
    >
      Open in Bobble
    </button>
  );
}

/**
 * A QUESTION HELD BACK — the model did not start, or nothing here could see its
 * picture — as one line, not the chat's card. A picture nothing can see: the words
 * go on their own at once (the panel cannot pick a model). The model coming up
 * some other way sends it by itself, as in the chat (HeldSendCard).
 */
function HeldLine(): JSX.Element | null {
  const held = useHeldSendStore((s) => s.held);
  const sessionFile = usePiStore((s) => s.session?.sessionFile ?? null);
  const echoShown = usePiStore((s) =>
    held === null ? false : s.messages.some((m) => m.id === held.echoId),
  );
  const ready = useLlmStore(
    (s) => s.status.phase === 'ready' && s.status.serverRunning && s.status.model?.id != null,
  );
  const mine = held !== null && held.sessionFile === sessionFile && echoShown;
  useEffect(() => {
    if (mine && held !== null && held.problem.kind === 'no-vision' && !held.retrying) {
      void retryHeldSend({ withoutImages: true });
    }
  }, [mine, held]);
  const wasReady = useRef(ready);
  useEffect(() => {
    const cameUp = ready && !wasReady.current;
    wasReady.current = ready;
    if (!cameUp || !mine || held === null || held.retrying) return;
    if (held.problem.kind === 'no-vision' || held.problem.kind === 'refused') return;
    void retryHeldSend();
  }, [mine, ready, held]);
  if (!mine || held === null || held.problem.kind === 'no-vision') return null;
  if (held.retrying) {
    return (
      <ShimmerText className="qp-thinking" data-testid="quick-thinking">
        Loading model
      </ShimmerText>
    );
  }
  return (
    <p
      className="qp-line"
      role="status"
      data-testid="quick-held"
      data-kind={held.problem.kind}
      data-detail={held.problem.detail ?? ''}
    >
      {describeLaunchProblem(held.problem).title}{' '}
      <button
        type="button"
        className="qp-line-link pd-focusable"
        data-testid="quick-held-retry"
        onClick={() => void retryHeldSend()}
      >
        Try again
      </button>
      <OpenInBobbleLink />
    </p>
  );
}

function chainSteps(
  blocks: ActivityBlock[],
  results: ReadonlyMap<string, ToolResultMsg>,
  streaming: boolean,
  running: readonly string[],
): ActivityStepData[] {
  const flags = chainRunningFlags(blocks, {
    streaming,
    hasResult: (id) => results.has(id),
    runningToolCalls: running,
  });
  return blocks.map((b, i) =>
    b.type === 'thinking'
      ? mapThinkingStep(b, flags[i] === true).data
      : mapToolStep(b, results.get(b.id), flags[i] === true).data,
  );
}

function Reply({
  group,
  results,
  streaming,
  last,
  answers,
}: {
  group: AssistantMsg[];
  results: ReadonlyMap<string, ToolResultMsg>;
  streaming: boolean;
  last: boolean;
  answers: string | null;
}): JSX.Element {
  const running = usePiStore((s) => s.runningToolCalls);
  // The chat's computer-use rows wear the app's own icon; so do the panel's (a
  // new resolver identity when an icon arrives makes the memoized chain look again).
  const icons = useAppIconStore((st) => st.icons);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the icons are the resolver's identity.
  const resolveAppIcon = useMemo(() => (app: string) => appIconSrc(app), [icons]);
  const meta = useQuickStore((s) => (answers === null ? undefined : s.turnMeta[answers]));
  const segments = useMemo(() => segmentGroup(group), [group]);
  const text = replyText(group);
  const problem = describeTurnProblem(turnEndingError(group, streaming));
  const lastIndex = segments.length - 1;
  const { copied, copy } = useCopyFeedback();
  return (
    <div
      className="qp-reply"
      data-testid="quick-reply"
      data-streaming={streaming ? 'true' : 'false'}
    >
      {segments.map((seg, i) => {
        const key = `${group[0]?.id ?? 'g'}-${i}`;
        if (seg.kind === 'text') {
          return <Markdown key={key} text={seg.text} streaming={streaming && i === lastIndex} />;
        }
        if (seg.kind === 'artifact') {
          return (
            <p key={key} className="qp-artifact-note">
              A drawing is in this answer. Open the thread in Bobble to see it.
            </p>
          );
        }
        const steps = chainSteps(seg.blocks, results, streaming && i === lastIndex, running);
        return (
          <ActivityChain
            key={key}
            steps={steps}
            resolveAppIcon={resolveAppIcon}
            active={streaming && i === lastIndex}
            complete={!streaming}
          />
        );
      })}
      {streaming && problem === null && text === '' && segments.length === 0 ? (
        <ShimmerText className="qp-thinking">Thinking</ShimmerText>
      ) : null}
      {problem !== null ? (
        <p className="qp-line" role="status" data-testid="quick-turn-problem">
          {problem.title} <OpenInBobbleLink />
        </p>
      ) : null}
      {last && !streaming && text !== '' ? (
        <div className="qp-reply-actions" data-testid="quick-reply-actions">
          {meta?.editableSelection === true ? (
            <Button
              size="sm"
              variant={meta.replaces ? 'accent' : 'secondary'}
              className="qp-replace"
              data-testid="quick-replace-selection"
              onClick={() => void replaceSelectionWith(text)}
            >
              <IconReplace size={14} />
              Replace selection{meta.app !== undefined ? ` in ${meta.app}` : ''}
            </Button>
          ) : null}
          <span className="pd-msg-action-bar">
            <Tooltip label={copied ? 'Copied' : 'Copy'}>
              <IconButton
                size="sm"
                variant="ghostMuted"
                aria-label={copied ? 'Copied' : 'Copy'}
                data-testid="quick-copy"
                onClick={() => {
                  void copyText(text);
                  copy();
                }}
              >
                {copied ? <IconCheck size={17} /> : <IconCopy size={17} />}
              </IconButton>
            </Tooltip>
            <Tooltip label="Open in Bobble" kbd="⌘↩">
              <IconButton
                size="sm"
                variant="ghostMuted"
                aria-label="Open in Bobble"
                data-testid="quick-open-in-bobble"
                onClick={() => void openThreadInBobble('')}
              >
                <IconExternal size={17} />
              </IconButton>
            </Tooltip>
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function QuickThread(): JSX.Element {
  const messages = usePiStore((s) => s.messages);
  const streaming = usePiStore((s) => s.agent.isStreaming || s.promptInFlight);
  const turns = useMemo(() => quickTurns(messages), [messages]);
  const lastAssistant = turns.map((t) => t.kind).lastIndexOf('assistant');
  const lastUser = turns.map((t) => t.kind).lastIndexOf('user');
  const waiting = streaming && lastUser > lastAssistant;
  const heldHere = useHeldSendStore((s) => s.held !== null);
  const phase = useLlmStore((s) => s.status.phase);
  const parked = useLlmStore((s) => s.status.parked);
  const parkedReason = useLlmStore((s) => s.status.parkedReason);
  const label = waiting ? quickWaitLabel({ phase, parked, parkedReason, held: heldHere }) : null;

  return (
    <div className="qp-thread" data-testid="quick-thread">
      {turns.map((turn, i) => {
        if (turn.kind === 'user') {
          return (
            <div key={turn.msg.id} className="qp-user" data-testid="quick-user">
              {turn.msg.images !== undefined && turn.msg.images.length > 0 ? (
                <div className="qp-user-images">
                  {turn.msg.images.map((src) => (
                    <img key={src.slice(-48)} src={src} alt="" />
                  ))}
                </div>
              ) : null}
              {turn.msg.text !== '' ? <div className="qp-user-text">{turn.msg.text}</div> : null}
            </div>
          );
        }
        if (turn.kind === 'notice') {
          return (
            <p key={turn.msg.id} className="qp-artifact-note">
              {turn.msg.text}
            </p>
          );
        }
        return (
          <Reply
            key={turn.id}
            group={turn.group}
            results={turn.results}
            streaming={streaming && i === lastAssistant && lastAssistant > lastUser}
            last={i === lastAssistant}
            answers={turn.answers}
          />
        );
      })}
      {label !== null ? (
        <ShimmerText className="qp-thinking" data-testid="quick-thinking">
          {label}
        </ShimmerText>
      ) : null}
      <HeldLine />
    </div>
  );
}
