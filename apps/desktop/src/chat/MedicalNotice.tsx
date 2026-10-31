import { medicalTopic } from '@bobble/shared';
import { IconWarning } from '@bobble/ui';
import { type ReactNode, useMemo } from 'react';

/**
 * THE SAFETY NOTE UNDER A HEALTH QUESTION.
 *
 * The user (2026-10-27): "a prominent popup or banner that says all the 'this is
 * not medical advice consult doctor...' … so if the user must ask we don't refuse
 * anything, and we at least can be a bit safer." It is decided from the message
 * itself, so it is there again when the chat is reopened, and it never stands in
 * the way of the answer: the note is above the reply, not instead of it. The
 * model gets its own instruction from the harness (medical-note.ts).
 */
export function MedicalNotice({ text }: { readonly text: string }): ReactNode {
  const topic = useMemo(() => medicalTopic(text), [text]);
  if (!topic.medical) return null;
  return (
    <aside
      className="pd-medical-notice"
      data-urgent={topic.urgent ? 'true' : undefined}
      data-testid="medical-notice"
    >
      <span className="pd-medical-notice-icon" aria-hidden>
        <IconWarning size={16} />
      </span>
      <div>
        {topic.urgent ? (
          <>
            <p className="pd-medical-notice-title">If this is an emergency, get help now</p>
            <p className="pd-medical-notice-body">
              Call your local emergency number. In the US or Canada, you can also call or text 988
              for a mental-health crisis. An AI cannot help in an emergency.
            </p>
          </>
        ) : (
          <>
            <p className="pd-medical-notice-title">This is not medical advice</p>
            <p className="pd-medical-notice-body">
              This answer comes from an AI running on your Mac. It can be wrong, and it cannot
              examine you. Check anything important with a doctor or pharmacist before acting on it.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
