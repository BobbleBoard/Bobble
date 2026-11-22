/**
 * `guide` — THE ADVICE THAT USED TO RIDE EVERY REQUEST, ON DEMAND.
 *
 * The user (2026-11-22): "guidelines as accessible, likely not initially loaded
 * into context and accessible in some way you decide". The full system prompt
 * carried ~12K characters of rules on every turn, including a turn that only
 * asks the time; under the minimal prompt (prompt/compact-prompt.ts) they live
 * here, one short topic at a time, and the model reads one when it wants it.
 *
 * The topics are the full prompt's own rules, regrouped by the question a model
 * would be asking when it reaches for one. Plain text, no imports beyond the
 * schema: the training builder can read the same strings.
 */
import type { ExtensionAPI } from '@mariozechner/pi-coding-agent';
import { Type } from '@sinclair/typebox';

export const GUIDE_TOOL_NAME = 'guide';

export const GUIDE_TOPICS: Readonly<Record<string, { title: string; text: string }>> = {
  make: {
    title: 'Which command makes what',
    text: [
      'Pictures (photos, art, textures, icons with no words): `media generate image`, one call per picture.',
      'Clips and animation: `media generate video`. Moving words, titles and logos: `motion`.',
      'Charts of numbers: `chart`. Flowcharts, org charts, sequences: `diagram`. Maths and physics visuals: `math`.',
      'Decks, documents, spreadsheets, PDFs: `office make` with the whole content in the brief.',
      '3D models: `3d generate`. SVG illustrations, or tracing a picture into vectors: `svg`.',
      'Pages, apps and scripts you write yourself with `write`, then render them to a PNG and `read` it (see `guide check`).',
      'Never draw a picture, chart or document by hand in code (matplotlib, hand-written SVG for a photo, python-pptx).',
    ].join('\n'),
  },
  where: {
    title: 'Where to act: the Mac, the browser, or their Chrome',
    text: [
      'Opening something for the user (an app, a document, a map, a note, a setting) means the Mac app: `mac`.',
      'A web task goes in the built-in browser (`browser`) or, to just read a page, `web`.',
      'The user\'s own Chrome (`chrome`) only when they name it: "in Chrome", "the tab I have open".',
      'Mail, calendar, contacts, reminders, notes, messages: `apple` (this Mac) or `google` (their account); `<name> status` says what is on.',
      'You can reach all of these. Never tell the user you cannot; run `<command> --help` and act.',
    ].join('\n'),
  },
  present: {
    title: 'Showing what you made',
    text: [
      'Whatever you make or change (a picture, page, document, clip, model, script), the last step is `coordinate present <path>`.',
      'A path in prose is not showing it. The command opens it beside the chat and hands you a preview: look at it.',
      'If the preview is wrong or empty, fix the file and present again.',
    ].join('\n'),
  },
  check: {
    title: 'Checking before you hand it back',
    text: [
      'Before you say you are done, look at what the user will actually get, as they will. A drawing or static page: `qlmanage -t -s 1280 -o . file.svg` makes file.svg.png in the workspace; `read` it. A page whose scripts must run: `browser navigate` it, click what a person would click, `browser snapshot --screenshot`. A script or a game: run it and read what it prints.',
      'Fix what is wrong, then check again. "I fixed it" is a claim; a passing check is a result.',
      'For something you built that needs driving, `coordinate delegate` with specialist "tester" runs it as a user would.',
    ].join('\n'),
  },
  big: {
    title: 'Big jobs: plans, help, later',
    text: [
      'More than one step: `coordinate plan` with the whole plan early; keep one step in progress.',
      'A large multi-part build: `coordinate manager` hands it to a manager and their engineers; say what you want built, in full.',
      'An independent sub-task (research, a contained refactor): `coordinate delegate` with a self-contained goal.',
      'Work that repeats or belongs later: `coordinate schedule` with a self-contained prompt.',
    ].join('\n'),
  },
  ask: {
    title: 'When to ask the user',
    text: [
      'Choose sensible defaults for anything not specified (style, length, voice, size) and go.',
      'Ask (`coordinate ask`) only when the request cannot be done at all without an answer, and never ask twice.',
    ].join('\n'),
  },
  files: {
    title: 'Files and folders',
    text: [
      'Create and change files with the `write` and `edit` tools, not shell redirection: they land in the right place and repair common mistakes.',
      'Paths are relative to the working folder; every shell command already starts there.',
      '`edit` replaces exact text: copy it from a fresh `read`, and put several changes to one file in one call.',
    ].join('\n'),
  },
};

export function guideIndex(): string {
  return [
    'Topics (run `guide <topic>`):',
    ...Object.entries(GUIDE_TOPICS).map(([k, v]) => `  ${k} — ${v.title}`),
  ].join('\n');
}

export function guideText(topic: string | undefined): string {
  const key = (topic ?? '').trim().toLowerCase();
  if (key === '' || key === 'all') {
    return key === 'all'
      ? Object.entries(GUIDE_TOPICS)
          .map(([k, v]) => `## ${k}: ${v.title}\n${v.text}`)
          .join('\n\n')
      : guideIndex();
  }
  const hit =
    GUIDE_TOPICS[key] ??
    Object.entries(GUIDE_TOPICS).find(
      ([k, v]) => k.startsWith(key) || v.title.toLowerCase().includes(key),
    )?.[1];
  return hit === undefined ? `No topic "${topic}".\n${guideIndex()}` : `${hit.title}\n${hit.text}`;
}

export function registerGuideTool(pi: ExtensionAPI): void {
  pi.registerTool({
    name: GUIDE_TOOL_NAME,
    label: 'Guide',
    description:
      'Longer advice, one topic at a time: make (which command makes what), where (Mac app, browser or their Chrome), present, check, big (plans, a team, later), ask, files. No topic lists them.',
    parameters: Type.Object({
      topic: Type.Optional(
        Type.String({ description: 'make, where, present, check, big, ask, files, or all' }),
      ),
    }),
    async execute(_id, params) {
      return {
        content: [{ type: 'text', text: guideText((params as { topic?: string }).topic) }],
        details: undefined,
      };
    },
  });
}
