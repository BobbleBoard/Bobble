/**
 * "?" BESIDE A PERMISSION — why Bobble is asking, and a small chat about it.
 *
 * The user (2026-10-11): "a little question mark and a circle that explains
 * why they're being asked this and shows a little input bar that the user can
 * chat with a small model that can simply be an explainer … 'What is this'
 * 'who exactly gets this data' 'How can I be sure this is safe'".
 *
 * Closed, it is a quiet ? in the card's corner. Open, it says at once why
 * Bobble is asking (no model needed), offers the three questions most people
 * have, and takes any other; the local model answers from that permission's
 * facts only (electron/explain). With no model running it says so — the plain
 * explanation above still answers the first question.
 *
 * Keys stay inside it: Escape here closes the explainer, never answers the
 * card it sits in (whose Escape means "Don't").
 */
import { Glyph, IconArrowUp, IconButton, Spinner } from '@pi-desktop/ui';
import { type JSX, useState } from 'react';
import type { ExplainTurn } from '../../electron/explain/explain-contract';
import { type ExplainTopic, SUGGESTED_QUESTIONS } from '../../electron/explain/explain-topic';

const NO_MODEL =
  'No model is running on this Mac right now, so I cannot answer that. What is written above is what this asks; saying no is always safe.';
const FAILED = 'I could not answer that just now. Saying no is always safe.';

/** The ? button. Put it in the card's head; the panel goes where `PermissionHelpPanel` is placed. */
export function PermissionHelpToggle({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}): JSX.Element {
  const label = open ? 'Hide the explanation' : 'What is this? Ask about it';
  // A plain title, not the app's Tooltip: the card can stand where no tooltip
  // provider is mounted, and a ? must never be the thing that breaks a question.
  return (
    <IconButton
      aria-label={label}
      title={label}
      aria-expanded={open}
      size="sm"
      circle
      variant="ghostMuted"
      className="pd-explain-toggle"
      data-on={open ? 'true' : 'false'}
      data-testid="permission-help"
      onClick={onToggle}
    >
      <Glyph name="help" size={16} />
    </IconButton>
  );
}

export function PermissionHelpPanel({
  topic,
  onClose,
}: {
  topic: ExplainTopic;
  onClose: () => void;
}): JSX.Element {
  const [turns, setTurns] = useState<Array<ExplainTurn & { id: number }>>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const ask = async (question: string) => {
    const q = question.trim();
    if (q === '' || asking !== null) return;
    setDraft('');
    setAsking(q);
    try {
      const history = turns.map(({ question: hq, answer: ha }) => ({ question: hq, answer: ha }));
      const r = await window.piDesktop.invoke('explain:ask', { topic, question: q, history });
      const answer = r.ok ? r.answer : r.reason === 'no-model' ? NO_MODEL : FAILED;
      setTurns((t) => [...t, { id: t.length + 1, question: q, answer }]);
    } catch {
      setTurns((t) => [...t, { id: t.length + 1, question: q, answer: FAILED }]);
    } finally {
      setAsking(null);
    }
  };

  const unasked = SUGGESTED_QUESTIONS.filter((s) => !turns.some((t) => t.question === s));

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keeps Escape from answering the card around it
    <div
      className="pd-explain"
      data-testid="permission-help-panel"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <p className="pd-explain-why" data-testid="permission-help-why">
        {topic.why}
      </p>
      {turns.length > 0 || asking !== null ? (
        <div className="pd-explain-turns" aria-live="polite">
          {turns.map((t) => (
            <div key={t.id} className="pd-explain-turn">
              <p className="pd-explain-q">{t.question}</p>
              <p className="pd-explain-a" data-testid="permission-help-answer">
                {t.answer}
              </p>
            </div>
          ))}
          {asking !== null ? (
            <div className="pd-explain-turn">
              <p className="pd-explain-q">{asking}</p>
              <p className="pd-explain-a pd-explain-thinking">
                <Spinner size={12} /> Reading what this asks…
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
      {unasked.length > 0 ? (
        <div className="pd-explain-chips">
          {unasked.map((s) => (
            <button
              key={s}
              type="button"
              className="pd-explain-chip pd-focusable"
              disabled={asking !== null}
              onClick={() => void ask(s)}
              data-testid="permission-help-chip"
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}
      <form
        className="pd-explain-field"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(draft);
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask anything about this…"
          aria-label="Ask about this permission"
          data-testid="permission-help-input"
        />
        <IconButton
          type="submit"
          aria-label="Ask"
          size="sm"
          circle
          variant="primary"
          disabled={draft.trim() === '' || asking !== null}
        >
          <IconArrowUp size={13} />
        </IconButton>
      </form>
      <p className="pd-explain-note">
        Answered by the model on this Mac, from what this request really does. Saying no is always
        safe.
      </p>
    </div>
  );
}

/** Both halves for a card that has room for nothing fancier: the ? and, when open, the panel. */
export function usePermissionHelp(): { open: boolean; toggle: () => void; close: () => void } {
  const [open, setOpen] = useState(false);
  return { open, toggle: () => setOpen((o) => !o), close: () => setOpen(false) };
}
