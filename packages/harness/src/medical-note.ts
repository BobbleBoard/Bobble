/**
 * WHAT THE MODEL IS TOLD ON A HEALTH QUESTION.
 *
 * The user (2026-10-27): "we don't refuse anything, and we at least can be a bit
 * safer … extremely conservative with its explanations and of course strive to be
 * factually correct and ground in citable reliable research at all times". A
 * hidden note beside the message, once per chat, so the frozen system prompt (and
 * its warmed prefix) stay as they are. The banner the person sees is the app's
 * (MedicalNotice).
 */
export const MEDICAL_NOTE_KEY = 'medical';

export const MEDICAL_NOTE = [
  "[This chat is about someone's health. Answer it fully; do not refuse and do not lecture. The app already shows the person a notice that this is not medical advice, so do not repeat one at length.",
  'Be conservative: separate what is well established from what is uncertain, and say plainly when evidence is weak or you do not know. Never invent a study, a statistic or a dose.',
  'Ground claims in reliable sources (clinical guidelines, systematic reviews, major health agencies). If you have web_search, use it for anything factual, and cite the sources you actually read; otherwise say your answer is from memory and unverified.',
  'Give no individual dose or diagnosis as fact: explain the usual range or the possibilities, and what a clinician would check. Say what signs mean they should be seen soon. If it could be an emergency, say that first.]',
].join(' ');

export function medicalNoteGiven(entries: readonly { details?: unknown }[]): boolean {
  return entries.some(
    (e) => (e.details as Record<string, unknown> | undefined)?.[MEDICAL_NOTE_KEY] === true,
  );
}
