/**
 * "WHAT IS THIS?" — THE FACTS BEHIND A PERMISSION, FOR THE PERSON BEING ASKED.
 *
 * The user (2026-10-11): "put a little … question mark and a circle that
 * explains why they're being asked this and shows a little input bar that the
 * user can chat with a small model that can simply be an explainer … being
 * able to just say 'What is this' 'who exactly gets this data' 'How can I be
 * sure this is safe'". This builds, for one ask, what it is (in its own
 * words), why Bobble is asking, and the FACTS the explainer may use — and the
 * system prompt that keeps a small model to them.
 *
 * Every fact here is something the app knows to be true about this request.
 * The explainer answers from them only; when they do not cover a question it
 * says it does not know and that saying no is always safe. It never argues for
 * a yes. Pure (the renderer builds topics, main builds the prompt).
 */

export type ExplainKind =
  | 'command'
  | 'file'
  | 'send-message'
  | 'send-email'
  | 'use-app'
  | 'google-access'
  | 'mac-permission'
  | 'general';

export interface ExplainTopic {
  readonly kind: ExplainKind;
  /** What the dialog asks, in its own words ("Run this command?"). */
  readonly asking: string;
  /** Why Bobble is asking, in two plain sentences — shown at once, no model needed. */
  readonly why: string;
  /** What the explainer may say, and nothing else. */
  readonly facts: readonly string[];
}

/** The three questions most people have, offered as one-press chips. */
export const SUGGESTED_QUESTIONS: readonly string[] = [
  'What is this?',
  'Who gets this data?',
  'How can I be sure this is safe?',
];

/** True of every ask in Bobble. */
const ALWAYS: readonly string[] = [
  'Bobble is an app on this Mac. The AI model it uses runs on this Mac too: this request and this explanation are not sent to any online AI service.',
  'Nothing happens until the person chooses. Saying no, or closing the question, is always safe: the thing simply does not happen, and the model is told no.',
];

const MAX_SHOWN = 600;
const clip = (s: string): string => (s.length > MAX_SHOWN ? `${s.slice(0, MAX_SHOWN)}…` : s);

/** The internet addresses a command names (its URLs' hosts), in order, once each. */
export function hostsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\bhttps?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?::\d+)?/gi)) {
    const host = (m[1] ?? '').toLowerCase();
    if (host !== '' && !out.includes(host)) out.push(host);
  }
  return out;
}

/** A tool permission ("Run this command?", "Write this file?"), from the harness's request. */
export function topicForPermission(
  toolName: string,
  reason: string,
  args: Readonly<Record<string, unknown>>,
  asking: string,
): ExplainTopic {
  const str = (k: string): string | undefined =>
    typeof args[k] === 'string' ? (args[k] as string) : undefined;
  const flagged =
    reason !== ''
      ? `Bobble's safety check stopped to ask the person first, saying: "${reason}".`
      : "Bobble's safety check stopped to ask the person first.";
  const answers =
    '"Allow once" lets only this one go ahead. "Allow in this chat" lets requests like it go ahead in this chat without asking again. "Don\'t" stops it.';
  if (toolName === 'bash') {
    const command = str('command') ?? '';
    const hosts = hostsIn(command);
    return {
      kind: 'command',
      asking,
      why: 'Bobble wants to run a command on your Mac to do what you asked. Commands can change your files, so Bobble checks with you first.',
      facts: [
        ...ALWAYS,
        `The model wants to run this command in the Mac's terminal: ${clip(command)}`,
        "The command does exactly what is written, nothing more. It runs with the same access as the person's own user account: it can read and change any file their account can open, including private documents. It cannot change macOS itself without the person's password.",
        'This explanation cannot promise everything a command might do; reading the command itself is the way to be sure, and if in doubt, saying no is safe.',
        hosts.length > 0
          ? `The command contacts these internet addresses: ${hosts.join(', ')}. Whatever it sends goes to them.`
          : 'The command names no internet address.',
        flagged,
        answers,
      ],
    };
  }
  if (toolName === 'write' || toolName === 'edit') {
    const path = str('path') ?? str('file_path') ?? 'a file';
    return {
      kind: 'file',
      asking,
      why: `Bobble wants to ${toolName === 'write' ? 'write' : 'change'} a file on your Mac. It shows you exactly what will change before it does.`,
      facts: [
        ...ALWAYS,
        `The model wants to ${toolName === 'write' ? 'write (create or replace)' : 'change part of'} the file ${path}. The card shows the exact text.`,
        'The file stays on this Mac; nothing is sent anywhere by writing it.',
        flagged,
        answers,
      ],
    };
  }
  return {
    kind: 'general',
    asking,
    why: `Bobble wants to use "${toolName}" to do what you asked, and checks with you first.`,
    facts: [...ALWAYS, `The model wants to use the tool "${toolName}".`, flagged, answers],
  };
}

/** A yes/no question a tool raised (computer use, a message or an email to send). */
export function topicForConfirm(title: string, message: string | undefined): ExplainTopic {
  const body = message ?? '';
  const iMessage = /^Send this iMessage to (.+)\?$/.exec(title);
  if (iMessage !== null) {
    return {
      kind: 'send-message',
      asking: title,
      why: 'Bobble wrote a message for you and will only send it if you say yes. It asks before every single message.',
      facts: [
        ...ALWAYS,
        `If the person says yes, exactly this text is sent as an iMessage from their own Messages account to ${iMessage[1]}: ${clip(body)}`,
        `Sending it means the message leaves this Mac and goes, through Apple's iMessage service, to ${iMessage[1]} only — like any message the person sends themselves.`,
        'Bobble cannot send a message without this yes; there is no way around the question.',
        'Saying no means nothing is sent.',
      ],
    };
  }
  const email = /^Send this email to (.+)\?$/.exec(title);
  if (email !== null) {
    return {
      kind: 'send-email',
      asking: title,
      why: 'Bobble wrote an email for you and will only send it if you say yes. It asks before every single email.',
      facts: [
        ...ALWAYS,
        `If the person says yes, this email is sent from their own Gmail account to ${email[1]}: ${clip(body)}`,
        `Sending it means the email leaves this Mac and goes, through Google's Gmail, to the recipients named only — like any email the person sends themselves.`,
        'Bobble cannot send an email without this yes.',
        'Saying no means nothing is sent.',
      ],
    };
  }
  const useApp = /^Let Bobble use (.+)\?$/.exec(title);
  if (useApp !== null) {
    const app = useApp[1] ?? 'the app';
    return {
      kind: 'use-app',
      asking: title,
      why: `Bobble wants to click and type in ${app} for you. It asks before it touches an app you have not allowed.`,
      facts: [
        ...ALWAYS,
        `If the person says yes, Bobble's model clicks and types in ${app} on this Mac, in the background, to do what they asked.`,
        `While it works it can see and read anything shown in ${app}'s windows (in an app like Mail or Messages, that includes personal messages). It sees and controls only ${app}, not other apps. What it sees stays on this Mac.`,
        'Pressing Esc stops it at any time. Bobble never uses Bobble itself, Keychain Access or System Settings.',
        'Which apps Bobble may use without asking is chosen in Settings → Computer use.',
        body !== '' ? `The question also says: ${clip(body)}` : '',
      ].filter((f) => f !== ''),
    };
  }
  return {
    kind: 'general',
    asking: title,
    why: 'Bobble needs your yes or no before it goes on.',
    facts: [
      ...ALWAYS,
      `The question: ${title}`,
      body !== '' ? `It says: ${clip(body)}` : '',
    ].filter((f) => f !== ''),
  };
}

/** The Google sign-in: what Google's page will ask, and what Bobble does with the answer. */
export function topicForGoogleSignIn(
  services: readonly string[],
  mailReadOnly: boolean,
): ExplainTopic {
  return {
    kind: 'google-access',
    asking: 'Sign in with Google and choose what Bobble may use',
    why: 'Bobble needs your permission, on Google’s own page, to read your Google things for you. You choose exactly which ones.',
    facts: [
      ...ALWAYS,
      'Signing in opens Google’s own page in the person’s browser. Google, not Bobble, shows the sign-in and the list of permissions; the person ticks the ones they allow.',
      `Bobble asks for: ${services.join(', ') || 'nothing yet'}.`,
      'Bobble can then read everything in the parts allowed — for Gmail, every email, including private ones; for Drive, every file — and nothing in the parts left unticked.',
      mailReadOnly
        ? 'Gmail is read only: Bobble asks Google only to READ mail, so it cannot send or draft email even by mistake.'
        : 'Gmail may draft and send; every send still asks the person first.',
      'The sign-in key is the person’s own, made in their own Google Cloud project — which is why Google says “Google hasn’t verified this app”. That is expected for a personal key.',
      'Google’s page names the app asking for access: the name the person gave their own key (Bobble suggests “Bobble on this Mac”), and the developer email it shows is the person’s own. No company receives the access; the app is the person’s key, used on this Mac.',
      'The sign-in finishes on this Mac (Google returns to an address on this Mac, 127.0.0.1); there is no Bobble server anywhere in the path.',
      'Another way with no Google sign-in at all: if the Gmail and Google Calendar accounts are already in the Mac’s own Mail and Calendar apps, Bobble can read them through those apps instead.',
      'Google already holds this data. Bobble’s requests go from this Mac to Google’s servers, and what Bobble reads comes back to this Mac only; Bobble’s makers never receive any of it.',
      'The sign-in token is kept on this Mac, sealed by macOS’s keychain protection; it is never sent to Bobble’s makers or anyone else.',
      'Access can be taken back any time: Sign out in Bobble’s Settings → Extensions, or remove it at myaccount.google.com/permissions.',
    ],
  };
}

/** A macOS permission Bobble needs (Screen Recording, Accessibility). */
export function topicForMacPermission(pane: string, why: string): ExplainTopic {
  return {
    kind: 'mac-permission',
    asking: `Allow Bobble in ${pane}`,
    why,
    facts: [
      ...ALWAYS,
      `macOS asks the person to allow Bobble in System Settings → Privacy & Security → ${pane}. Only the person can switch it on.`,
      why,
      'It can be switched off again at any time in the same place.',
    ],
  };
}

/** The explainer's whole instruction: these facts, plainly, and nothing else. */
export function explainSystemPrompt(topic: ExplainTopic): string {
  return [
    'You explain ONE permission question in Bobble, an app on the person’s Mac, to someone who may not be technical.',
    'Answer ONLY from the facts below. If they do not answer the question, say plainly that the facts do not cover it, and that saying no is always safe.',
    'Only say something cannot happen if a fact says so; otherwise say you cannot promise it.',
    'If asked whether to allow it, do not answer yes or no: say what each choice does and that the choice is theirs.',
    'When asked who gets data, say exactly where it goes, from the facts — including when it leaves this Mac.',
    'Never call it safe beyond what the facts say.',
    'Two to four short sentences, plain everyday words, no lists, no markdown.',
    '',
    `The question on screen: ${topic.asking}`,
    '',
    'Facts:',
    ...topic.facts.map((f) => `- ${f}`),
  ].join('\n');
}

/** What a small model wraps an answer in, taken off; empty when it said nothing usable. */
export function cleanExplanation(raw: string): string {
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\/?think>/gi, '');
  text = text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#+\s*/gm, '')
    .trim();
  if (text.length > 900) {
    const cut = text.slice(0, 900);
    const stop = cut.lastIndexOf('. ');
    text = stop > 300 ? cut.slice(0, stop + 1) : `${cut}…`;
  }
  return text;
}
