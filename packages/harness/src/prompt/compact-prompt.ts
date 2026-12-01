/**
 * THE SHORT RUNTIME PROMPT, for a model tuned to this harness.
 *
 * The user (2026-11-15): "we want to bake things in like system prompts general
 * guidelines, tool call formats and such so ideally we don't need them at
 * runtime". A tuned model is trained on the full prompt's behaviour (the gym's
 * teacher runs, tools/harness-train) and then gets only what changes per
 * machine and per chat: the date, its folder, and which commands exist here
 * (installed or not, switched on or off). About 150 tokens instead of ~3,000.
 *
 * Derived FROM the full prompt rather than built beside it, so the two never
 * disagree about which commands this Mac has. Self-contained on purpose (no
 * imports): the training data builder imports this same file with Node, so a
 * training sample's system prompt is byte-for-byte what the harness sends.
 */
import { TIME_PROMPT_LINE, timeStampsEnabled } from '../time/stamps.js';

export interface CompactParts {
  readonly date: string | null;
  readonly folder: string | null;
  /** The folders added beside it, as the full prompt says them, or null. */
  readonly also: string | null;
  /** The sandbox computer's sentence, as the full prompt says it, or null. */
  readonly vm: string | null;
  readonly on: readonly string[];
  readonly off: readonly { name: string; how: string }[];
}

/** A command line of the full prompt's first block: `  name — what it does`. */
const COMMAND_LINE = /^ {2}([a-z0-9][a-z0-9-]*) — (.*)$/;

export function compactParts(full: string): CompactParts {
  const on: string[] = [];
  const off: { name: string; how: string }[] = [];
  for (const line of full.split('\n')) {
    const m = COMMAND_LINE.exec(line);
    if (m === null) continue;
    const [, name = '', what = ''] = m;
    if (
      /\bOFF on this Mac\b|\bnot connected on this Mac\b|\bnot installed on this Mac\b/i.test(what)
    ) {
      const how = /`([^`]+ status)`/.exec(what)?.[1] ?? `${name} status`;
      off.push({ name, how });
    } else on.push(name);
  }
  const date = /^Current date: (.+)$/m.exec(full)?.[1]?.trim() ?? null;
  const folder = /working folder `([^`]+)`/.exec(full)?.[1] ?? null;
  const also = /Also yours to work in: ([^\n]+?) \(use these paths\)\./.exec(full)?.[1] ?? null;
  const vm =
    /(Commands run in a Linux computer of their own[^\n]*?sandbox-desktop group\.|Commands run in a Linux computer of their own[^\n]*?no macOS apps or commands\.)/.exec(
      full,
    )?.[1] ?? null;
  return { date, folder, also, vm, on, off };
}

export function compactPrompt(full: string): string {
  const p = compactParts(full);
  const lines: string[] = [];
  if (p.date !== null) lines.push(`Current date: ${p.date}`);
  if (p.folder !== null) {
    lines.push(
      `Working folder: \`${p.folder}\` — every path is relative to it, and every command starts in it.`,
    );
  }
  // The folders added beside it (Add a folder…): theirs too, by these paths.
  if (p.also !== null) lines.push(`Also yours to work in: ${p.also} (use these paths).`);
  // Where commands run, when that is the sandbox computer.
  if (p.vm !== null) lines.push(p.vm);
  if (p.on.length > 0) lines.push(`Commands (run with bash): ${p.on.join(', ')}.`);
  if (p.off.length > 0) {
    lines.push(
      `Off on this Mac: ${p.off.map((o) => `${o.name} (\`${o.how}\` says how to turn it on)`).join(', ')}.`,
    );
  }
  return lines.join('\n');
}

/**
 * THE MINIMAL PROMPT, for an UNTUNED model (2026-11-22, on trial).
 *
 * The user: "make an absolute minimal system … guidelines as accessible, likely
 * not initially loaded into context … maybe the initial little stuff you keep is
 * guidelines to be really direct and prioritize acting and making corrections as
 * mistakes come up rather than deliberating initially over choosing a path."
 * SEEN the day before: Spark spent ~10 minutes deciding how to make a texture
 * under the full prompt (12K characters of rules).
 *
 * What stays is what only the prompt can do: say which command does what (a few
 * words each — tool choice is the one thing a prompt line measurably moves on the
 * 4B, memory `pi-desktop-moment-of-action`), the act-and-correct stance, and the
 * one habit the compact prompt lost (presenting: 0/8 office docs shown, harness-
 * train pilot 2). Everything else is `guide <topic>` on demand, each command's
 * `--help`, and the results that answer a wrong move at the moment it happens.
 */
const GLOSS: Readonly<Record<string, string>> = {
  browser: 'the built-in web browser',
  sandbox: "the sandbox computer's own Linux desktop, with Firefox",
  mac: 'use any app on this Mac',
  chrome: "the user's own Chrome, only when they say so",
  apple: 'Mail, Calendar, Contacts, Reminders, Notes, Messages',
  google: 'Gmail, Calendar, Drive, Docs, Sheets',
  web: 'search the web, read a page',
  media: 'pictures and textures, video, speech, music, sound',
  motion: 'motion-graphics videos',
  svg: 'SVG illustrations, tracing a picture',
  diagram: 'flowcharts and diagrams',
  chart: 'charts of numbers',
  math: 'maths and physics visuals',
  office: 'decks, documents, spreadsheets, PDFs',
  '3d': '3D models',
  blender: 'Blender, when they name it',
  godot: 'Godot, when they name it',
  mcp: 'installed MCP connectors',
  coordinate: 'ask the user, plan, delegate, present',
  machine: 'run Python, search this Mac',
  guide: 'longer advice',
};

export function minimalPrompt(full: string): string {
  const p = compactParts(full);
  const named = (n: string): string => (GLOSS[n] === undefined ? n : `${n} (${GLOSS[n]})`);
  const lines: string[] = [
    `You are Bobble, the user's agent on this Mac.${p.date === null ? '' : ` Today is ${p.date}.`}`,
    '',
    'Act first: decide in a sentence or two and make the call. A result tells you more than more thinking does. When something fails or looks wrong, fix that and carry on.',
    '',
    `Your abilities are commands you run with bash: ${p.on.map(named).join(', ')}. Run \`<command> --help\` the first time you use one. \`guide\` has longer advice when you want it.`,
  ];
  if (p.off.length > 0) {
    lines.push(
      `Off on this Mac: ${p.off.map((o) => `${o.name} (\`${o.how}\` says how to turn it on)`).join(', ')}.`,
    );
  }
  /* Where commands run, when that is the sandbox computer — only then, so the
     prompt's bytes are unchanged everywhere else. MEASURED 2026-11-30 (Spark 4B,
     headed): without it, asked to "use the sandbox desktop to open … in Firefox",
     it drove the app's own browser on the Mac instead. */
  if (p.vm !== null) lines.push(p.vm);
  /*
   * WHICH COMMAND MAKES WHAT — the one block that earns its place up front.
   * MEASURED 2026-11-22 (Spark 4B, headed, "a seamless tileable brick-wall texture"):
   * with the full prompt's "every picture is `media generate image`, never drawn in
   * code" it made a real brick texture (6/6); with only the few-word gloss it wrote
   * a Pillow script three runs out of three and drew red stripes. Tool choice is the
   * thing a prompt line moves on a 4B (memory `pi-desktop-moment-of-action`); the
   * rest stays in `guide`.
   */
  lines.push(
    '',
    'What the person gets decides the command:',
    '- a picture of anything (photo, art, texture, background, icon without words): `media generate image`. Never draw one in code.',
    '- a chart of numbers: `chart`. A flowchart or org chart: `diagram`. A maths or physics visual: `math`.',
    '- a deck, document, spreadsheet or PDF: `office make`. A 3D model: `3d generate`. A video or animation: `media generate video`.',
    ...(p.vm === null
      ? []
      : [
          "- anything on the sandbox computer's screen (its Firefox, a window there, a click or typing): `sandbox screen`. `browser` is the app's own browser on this Mac.",
        ]),
    '- a page, app or script: write it yourself and run it. To see a drawing or page, render it to a PNG in the workspace (`qlmanage -t -s 1280 -o . page.svg`; a page whose scripts must run: `browser navigate` it, then `browser snapshot --screenshot`) and `read` the PNG.',
    '',
    /* The user (2026-11-22): "write a file initially with the draft and prefer edits
       rather than rewriting a slightly different version each time … real visual
       iteration … rather than deliberating and guessing over where coordinates of the
       pelican's feet are". MEASURED that day: 17 of 18 rewrites of a file were 70–99%
       the same file, and the thinking before a write ran 1.5–3.5× the file's size. */
    'Put a first version on disk early, look at it, and improve it with `edit`: a look settles a position or a colour faster than thinking does, and `edit` sends only what changes. Never rewrite a whole file to change part of it.',
    /* "end with `coordinate present <path>`" was read as END YOUR REPLY WITH IT. MEASURED
       2026-11-29 (LFM3-Omni 2B, the instant-reply film, 2 of 3 clean runs): asked about a
       pasted picture, it answered and then wrote "coordinate present <the attachment's
       path>" as the reply's last line — run by nothing, a failed call to the person. It
       is a command, and it is for what you made, not what the person brought. */
    'When you make something, run `coordinate present <path>` as your last step, look at what it shows you, and fix what is wrong before you say you are done.',
  );
  return lines.join('\n');
}

/**
 * The system prompt as this process SENDS it — the one to warm, to prefill and to
 * send, so all three are byte-identical (a warm-up of the full prompt under the
 * minimal one primed a prefix no turn used: MEASURED 11-22, the first chat read
 * all 1,314 tokens cold).
 */
export function sentPrompt(full: string, env: Record<string, string | undefined>): string {
  const mode = promptMode(env);
  const sent =
    mode === 'compact' ? compactPrompt(full) : mode === 'minimal' ? minimalPrompt(full) : full;
  if (sent.length === 0) return sent;
  const time = timeStampsEnabled(env) ? `\n${TIME_PROMPT_LINE}` : '';
  return `${sent}\n\n${HARNESS_TAG_LINE}${time}`;
}

/**
 * What a `<harness>` tag means (state.ts harnessTag). One line in every mode: the
 * harness's notes arrive as role `user`, and without it the model answered them as
 * the person's words (2026-11-25).
 */
export const HARNESS_TAG_LINE =
  'Text inside <harness></harness> tags comes from Bobble, the app you run in, not from the person. Use what it tells you, but never answer it or mention it as if the person had said it.';

/** Which prompt this process sends: the full one unless BOBBLE_PROMPT says otherwise. */
export function promptMode(
  env: Record<string, string | undefined>,
): 'full' | 'compact' | 'minimal' {
  if (env.BOBBLE_PROMPT === 'compact') return 'compact';
  if (env.BOBBLE_PROMPT === 'minimal') return 'minimal';
  return 'full';
}
