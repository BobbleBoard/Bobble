/**
 * THE HEALTH ROUTE: A QUESTION ABOUT SOMEONE'S HEALTH, ANSWERED BY A HEALTH MODEL
 * FROM SOURCES IT LOOKED UP.
 *
 * The user (2026-10-27): "routes anything like that to a specific medical model so
 * if the user must ask we don't refuse anything … extremely conservative with its
 * explanations and of course strive to be factually correct and ground in citable
 * reliable research at all times". The banner is the app's (MedicalNotice); this is
 * who answers. Pure: the hook and the server are elsewhere.
 *
 * A plain question goes. Work that happens to mention health stays with the chat's
 * model, which has the tools for it: "write my notes on this study into notes.md"
 * needs a file, and a reply from here could not make one.
 */
import { medicalTopic } from '@bobble/shared';
import type { HealthSource } from './sources.js';

/** Asks for something made or done, or is about code ("no side effects"). */
const WORK =
  /\b(write|rewrite|make|create|build|draft|generate|code|script|program|function|method|api|bug|refactor|deploy|save|file|folder|deck|slides?|spreadsheet|document|pdf|docx|pptx|chart|plot|graph|app|website|web ?site|research|browse|search the web|look (it|this|that) up online|attached|translate|summari[sz]e (this|the following)|email|schedule|remind)\b/i;

/** Longer than a question: a pasted page, or a task with a brief. */
const LONGEST_QUESTION = 600;

export function wantsHealthRoute(prompt: string): boolean {
  if (prompt.length > LONGEST_QUESTION) return false;
  if (WORK.test(prompt)) return false;
  return medicalTopic(prompt).medical;
}

export const HEALTH_TERMS_SYSTEM =
  'You turn a health question into search terms for a medical library. Reply with one line only: 1 to 4 terms in English, separated by commas, the main drug or condition first. Use general medical words.';

/** The model's line as terms: no duplicates, at most four, nothing like a sentence. */
export function parseTerms(line: string): string[] {
  const first = line.trim().split('\n')[0] ?? '';
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of first.split(/[,;]/)) {
    const term = raw.replace(/^[\s"'*\d.)-]+|[\s"'*.]+$/g, '').toLowerCase();
    if (term === '' || term.split(/\s+/).length > 4 || seen.has(term)) continue;
    seen.add(term);
    out.push(term);
    if (out.length === 4) break;
  }
  return out;
}

const WORD = /[a-z][a-z-]{3,}/g;
const COMMON = new Set(
  'what when where which while would could should have from with that this your about much many long does will take into than them they then there these those been being after before really still some adult person people safe normal help need want like'.split(
    ' ',
  ),
);

/** If the model gives no usable line: the question's own longest words. */
export function fallbackTerms(question: string): string[] {
  const words = (question.toLowerCase().match(WORD) ?? []).filter((w) => !COMMON.has(w));
  return [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, 3);
}

const sourceBlock = (sources: readonly HealthSource[]): string =>
  sources.map((s, i) => `Source [${i + 1}] ${s.title} (${s.publisher}):\n${s.text}`).join('\n\n');

export function healthSystem(sources: readonly HealthSource[], urgent: boolean): string {
  const rules = [
    'You answer health questions for a member of the public, carefully, using the numbered sources you are given. Always answer; never say you cannot give medical advice.',
    ...(urgent
      ? [
          'The app has already told them to call for emergency help. Say what to do while waiting and what to tell the responders.',
        ]
      : []),
    'If the sources include an over-the-counter and a prescription label, give the over-the-counter limit first, and say any higher limit is only for use under a prescriber.',
    'Common side effects are only those a source calls common. Do not call a rare or serious warning common.',
    'Say what is well established and what is uncertain. Do not diagnose. Say which signs mean they should see someone soon.',
    'Say nothing that the sources do not support, and do not list what they leave out. Be plain, use under 200 words, then stop. Do not add a disclaimer: the app already shows one.',
  ];
  return sources.length > 0
    ? `${rules.join(' ')}\n\n${sourceBlock(sources)}`
    : `${rules.join(' ')}\n\nThe library on this computer has nothing on this. Start by saying that this answer is from memory and has not been checked. Give only what is well established, and never invent a study, a number or a dose.`;
}

/** The question as the model last reads it, with the one rule it most often drops. */
export function healthQuestion(question: string, sources: readonly HealthSource[]): string {
  return sources.length > 0
    ? `${question}\n\nAfter each fact, write the number of its source in brackets, like [1].`
    : question;
}

/**
 * Said first, in words a model cannot change or leave out. MEASURED 2026-10-31, "I took
 * too many sleeping pills, what do I do": MedGemma's whole reply was "I cannot provide
 * medical advice. Please call 911 immediately."
 */
export function healthOpening(urgent: boolean): string | undefined {
  return urgent
    ? '**Call your local emergency number now.** In the US, Poison Help is 1-800-222-1222 and the 988 lifeline is there for a crisis, by call or text.\n\n'
    : undefined;
}

/** The sources the reply cited, listed, and who wrote it. Nothing cited, it says so. */
export function healthClosing(
  reply: string,
  sources: readonly HealthSource[],
  modelName: string,
): string {
  const cited = new Set(
    [...reply.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])).filter((n) => n >= 1),
  );
  const listed = sources.flatMap((s, i) =>
    cited.has(i + 1) ? [`${i + 1}. [${s.title}](${s.url}), ${s.publisher}`] : [],
  );
  const who = `Answered by ${modelName}, the health model on this Mac.`;
  if (listed.length > 0) return `\n\n**Sources**\n\n${listed.join('\n')}\n\n${who}`;
  return sources.length > 0
    ? `\n\nThis reply did not cite the sources it was given, so check it with care. ${who}`
    : `\n\nThe library on this Mac has nothing on this, so nothing here has been checked. ${who}`;
}
