/**
 * NAMED STEPS: the high-level timeline over a turn's tool calls.
 *
 * The user (2026-11-23): "Ran a command / used the browser / read the page" says
 * almost nothing. Each working block should name the subtask it serves ("Solving
 * problem 8", then "Solved problem 8" once it is over), as a timeline of high-level
 * steps that opens into the calls under each. They had held off for the model
 * overhead and now want it.
 *
 * A step is a run of tool calls that serve one subtask. Two sources name it,
 * cheapest first:
 *
 *  1. The model's own plan. While an `update_plan` item is in progress, the calls
 *     belong to it and take its words ("Solve problem 8" → "Solving problem 8" /
 *     "Solved problem 8"). No model call at all.
 *  2. A one-line ask, piggybacked on the conversation the slot already holds
 *     (the same trick as the conversation title, title/conversation-title.ts):
 *     the request is [the bytes on the wire + the reply just generated] plus a
 *     short instruction, so only the instruction and a ~20-token JSON answer are
 *     new. It goes out the moment the model has written its calls, so it runs
 *     while the tools do, and only at a step's likely edge (step-wiring.ts):
 *     every other call joins the current step with no model call.
 *
 * Groups are kept in the session as custom entries (never sent to the model) and
 * republished on a status key of their own, so a chat opened later shows the same
 * timeline.
 */

import type { CallModel, UtilityMessage } from '../model-call/call-model.js';
import { harnessTag } from '../state.js';

/** One step: the calls that served one subtask, and its name in both tenses. */
export interface StepGroup {
  /** The first call's id: stable for the life of the step. */
  readonly id: string;
  /** While it runs: "Solving problem 8". */
  readonly doing: string;
  /** Once it is over: "Solved problem 8". */
  readonly done: string;
  /** Tool-call ids, in order. */
  readonly calls: readonly string[];
  /** Where the name came from. */
  readonly source: 'plan' | 'model';
}

/** The status key the groups are published on (not the 1 s harness status). */
export const STEPS_STATUS_KEY = 'harness-steps';
/** The session entry each assignment is kept as. */
export const HARNESS_STEPS_ENTRY = 'harness-steps';
/** At most this many groups are published (the oldest fall off the status, not the session). */
export const MAX_PUBLISHED_STEPS = 300;
/** A name longer than this is cut at a word. */
const NAME_MAX_CHARS = 60;

/** What one assignment records: these calls joined the current step, or began a new one. */
export interface StepAssignment {
  readonly calls: readonly string[];
  readonly same: boolean;
  readonly doing?: string;
  readonly done?: string;
  readonly source?: 'plan' | 'model';
}

/* ------------------------------------------------------------------------- */
/* Plan items, in both tenses                                                  */
/* ------------------------------------------------------------------------- */

/** Past tenses that are not "+ed". */
const IRREGULAR_PAST: Readonly<Record<string, string>> = {
  be: 'was',
  become: 'became',
  begin: 'began',
  bring: 'brought',
  build: 'built',
  buy: 'bought',
  catch: 'caught',
  choose: 'chose',
  come: 'came',
  cut: 'cut',
  do: 'did',
  draw: 'drew',
  feed: 'fed',
  find: 'found',
  get: 'got',
  give: 'gave',
  go: 'went',
  have: 'had',
  hold: 'held',
  keep: 'kept',
  know: 'knew',
  lay: 'laid',
  lead: 'led',
  leave: 'left',
  let: 'let',
  make: 'made',
  meet: 'met',
  pay: 'paid',
  put: 'put',
  read: 'read',
  rebuild: 'rebuilt',
  redo: 'redid',
  remake: 'remade',
  rerun: 'reran',
  reread: 'reread',
  rewrite: 'rewrote',
  run: 'ran',
  say: 'said',
  see: 'saw',
  seek: 'sought',
  sell: 'sold',
  send: 'sent',
  set: 'set',
  shut: 'shut',
  sit: 'sat',
  speak: 'spoke',
  spend: 'spent',
  split: 'split',
  stand: 'stood',
  take: 'took',
  teach: 'taught',
  tell: 'told',
  think: 'thought',
  throw: 'threw',
  understand: 'understood',
  undo: 'undid',
  upset: 'upset',
  win: 'won',
  write: 'wrote',
};

/** Verbs that double their last letter before -ing / -ed. */
const DOUBLES = new Set([
  'admit',
  'beg',
  'begin',
  'chat',
  'chop',
  'clip',
  'commit',
  'cut',
  'debug',
  'dim',
  'drag',
  'drop',
  'fit',
  'flag',
  'get',
  'grab',
  'hit',
  'jog',
  'let',
  'log',
  'map',
  'nod',
  'omit',
  'pad',
  'pin',
  'plan',
  'plot',
  'prefer',
  'put',
  'refer',
  'rerun',
  'rig',
  'run',
  'scan',
  'scrub',
  'set',
  'ship',
  'shop',
  'shut',
  'sit',
  'skip',
  'slip',
  'snap',
  'split',
  'spin',
  'step',
  'stop',
  'strip',
  'submit',
  'swap',
  'tag',
  'tap',
  'trim',
  'wrap',
  'zip',
]);

/** Imperative verbs a plan item is likely to start with (beyond the tables above). */
const COMMON_VERBS = new Set([
  ...Object.keys(IRREGULAR_PAST),
  ...DOUBLES,
  'add',
  'adjust',
  'align',
  'analyse',
  'analyze',
  'answer',
  'apply',
  'ask',
  'assemble',
  'attach',
  'audit',
  'bake',
  'benchmark',
  'browse',
  'calculate',
  'call',
  'change',
  'check',
  'clean',
  'clear',
  'collect',
  'combine',
  'compare',
  'compile',
  'compose',
  'compute',
  'configure',
  'confirm',
  'connect',
  'convert',
  'copy',
  'correct',
  'count',
  'create',
  'crop',
  'decide',
  'define',
  'delete',
  'deploy',
  'describe',
  'design',
  'detect',
  'download',
  'draft',
  'edit',
  'enable',
  'estimate',
  'evaluate',
  'explain',
  'explore',
  'export',
  'extract',
  'fetch',
  'fill',
  'finish',
  'fix',
  'format',
  'gather',
  'generate',
  'group',
  'handle',
  'identify',
  'implement',
  'import',
  'improve',
  'include',
  'inspect',
  'install',
  'investigate',
  'label',
  'launch',
  'list',
  'load',
  'locate',
  'look',
  'match',
  'measure',
  'merge',
  'migrate',
  'model',
  'move',
  'name',
  'note',
  'open',
  'optimise',
  'optimize',
  'organise',
  'organize',
  'outline',
  'paint',
  'parse',
  'pick',
  'place',
  'play',
  'polish',
  'prepare',
  'present',
  'preview',
  'print',
  'process',
  'prove',
  'publish',
  'query',
  'record',
  'reduce',
  'refactor',
  'refine',
  'remove',
  'rename',
  'render',
  'reorder',
  'repair',
  'replace',
  'report',
  'reproduce',
  'research',
  'resize',
  'resolve',
  'restore',
  'retry',
  'review',
  'revise',
  'rotate',
  'save',
  'scale',
  'score',
  'search',
  'select',
  'share',
  'shorten',
  'show',
  'simplify',
  'sketch',
  'solve',
  'sort',
  'start',
  'study',
  'summarise',
  'summarize',
  'test',
  'tidy',
  'trace',
  'train',
  'translate',
  'try',
  'tune',
  'turn',
  'type',
  'update',
  'upload',
  'use',
  'validate',
  'verify',
  'visit',
  'watch',
  'wire',
  'work',
]);

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

function gerund(verb: string): string {
  if (verb === 'be') return 'being';
  if (verb.endsWith('ie')) return `${verb.slice(0, -2)}ying`;
  if (verb.endsWith('ee') || verb.endsWith('ye') || verb.endsWith('oe')) return `${verb}ing`;
  if (verb.endsWith('e') && verb.length > 2) return `${verb.slice(0, -1)}ing`;
  if (DOUBLES.has(verb)) return `${verb}${verb.at(-1)}ing`;
  return `${verb}ing`;
}

function past(verb: string): string {
  const irregular = IRREGULAR_PAST[verb];
  if (irregular !== undefined) return irregular;
  if (verb.endsWith('e')) return `${verb}d`;
  if (verb.endsWith('y') && verb.length > 1 && !VOWELS.has(verb.at(-2) ?? '')) {
    return `${verb.slice(0, -1)}ied`;
  }
  if (DOUBLES.has(verb)) return `${verb}${verb.at(-1)}ed`;
  return `${verb}ed`;
}

/** The known verb an -ing word comes from, if it is one of ours. */
const FROM_GERUND: ReadonlyMap<string, string> = new Map(
  [...COMMON_VERBS].map((v) => [gerund(v), v] as const),
);

function capitalise(s: string): string {
  return s.length === 0 ? s : s[0]?.toUpperCase() + s.slice(1);
}

function lowerFirst(s: string): string {
  // Leave an acronym or a name alone ("API", "README"): only a capital followed
  // by a lowercase letter is a sentence capital.
  return /^[A-Z][a-z]/.test(s) ? s[0]?.toLowerCase() + s.slice(1) : s;
}

/**
 * A plan item in both tenses: "Solve problem 8" → "Solving problem 8" /
 * "Solved problem 8". An item already in -ing form keeps it; one that does not
 * start with a verb we know reads "Working on …" / "Finished …".
 */
export function inflectStep(text: string): { doing: string; done: string } {
  const clean = tidyName(text.replace(/[.!:;]+$/, ''));
  const match = /^(\S+)(\s.*)?$/.exec(clean);
  if (match === null) return { doing: 'Working', done: 'Done' };
  const word = (match[1] ?? '').toLowerCase();
  const rest = match[2] ?? '';
  if (COMMON_VERBS.has(word)) {
    return { doing: capitalise(gerund(word)) + rest, done: capitalise(past(word)) + rest };
  }
  const stem = FROM_GERUND.get(word);
  if (stem !== undefined)
    return { doing: capitalise(word) + rest, done: capitalise(past(stem)) + rest };
  if (word.endsWith('ing')) return { doing: clean, done: `Finished ${lowerFirst(clean)}` };
  return { doing: `Working on ${lowerFirst(clean)}`, done: `Finished ${lowerFirst(clean)}` };
}

/** One line, no markup, cut at a word under the cap. */
export function tidyName(text: string): string {
  const one = text
    .replace(/[`*_#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, '');
  if (one.length <= NAME_MAX_CHARS) return one;
  const cut = one.slice(0, NAME_MAX_CHARS);
  const at = cut.lastIndexOf(' ');
  return `${(at > 20 ? cut.slice(0, at) : cut).replace(/[,;:\s]+$/, '')}…`;
}

/* ------------------------------------------------------------------------- */
/* The ask                                                                      */
/* ------------------------------------------------------------------------- */

/** The model's answer: still the same step, or a new one with its two names. */
export interface StepAnswer {
  readonly same: boolean;
  readonly doing: string;
  readonly done: string;
}

/**
 * The instruction appended after the shared conversation. Tagged, so it reads
 * as the harness and never as the person (state.ts harnessTag), and short, so
 * only a handful of new tokens follow the reused prefix.
 */
export function stepAsk(current: { readonly doing: string } | null): string {
  const lines = [
    'For the progress timeline the person sees: name the part of the task your last tool calls serve, as a short step in 2-6 words.',
    current === null
      ? 'This is the first step of the turn, so answer {"same": false, ...}.'
      : `The current step is "${current.doing}". Answer {"same": true, "doing": "", "done": ""} only if your last calls continue exactly that; a different kind of work (making something, then changing it; reading, then writing; building, then checking) is a new step.`,
    'Otherwise answer {"same": false, "doing": "<the step as it happens, e.g. Solving problem 8>", "done": "<the same once finished, e.g. Solved problem 8>"}.',
    'Name the subtask, not the tool ("Checking the totals", not "Running a command"). JSON only.',
  ];
  return harnessTag(lines.join('\n'));
}

/** Constrains the reply to exactly `{same, doing, done}` (compiled to a grammar by llama-server). */
export function stepResponseFormat(): Record<string, unknown> {
  return {
    type: 'json_schema',
    json_schema: {
      name: 'bobble_step_name',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          same: { type: 'boolean' },
          doing: { type: 'string', maxLength: NAME_MAX_CHARS },
          done: { type: 'string', maxLength: NAME_MAX_CHARS },
        },
        required: ['same', 'doing', 'done'],
      },
    },
  };
}

/** Names that say nothing about the subtask: a tool's own verb, or the ask's words handed back. */
const EMPTY_NAMES =
  /^(?:(?:ran|running|run) (?:a )?commands?|(?:used|using) (?:a |the )?tools?|working|done|step|the step|subtask|calling tools?|tool calls?|e\.?g\.? .*)$/i;

/** Parse the reply; undefined when it is not usable (fail open: no name). */
export function parseStepAnswer(text: string): StepAnswer | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return undefined;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const same = obj.same === true;
  const doing = typeof obj.doing === 'string' ? tidyName(obj.doing) : '';
  const done = typeof obj.done === 'string' ? tidyName(obj.done) : '';
  if (same) return { same: true, doing: '', done: '' };
  if (doing.length === 0 || EMPTY_NAMES.test(doing)) return undefined;
  /* A small model often hands the same words back for both ("Writing the script"
     twice, SEEN with Spark 4B); the past tense of a verb we know is ours to make. */
  const finished =
    done.length > 0 && done.toLowerCase() !== doing.toLowerCase() ? done : pastOf(doing);
  return { same: false, doing: capitalise(doing), done: capitalise(finished) };
}

/** "Writing the script" → "Wrote the script", when it starts with an -ing verb we know. */
function pastOf(doing: string): string {
  const word = (/^(\S+)/.exec(doing)?.[1] ?? '').toLowerCase();
  const stem = FROM_GERUND.get(word);
  return stem === undefined ? doing : capitalise(past(stem)) + doing.slice(word.length);
}

/** What the namer needs: the conversation the slot holds, the turn's tools, the current step. */
export interface StepNameInput {
  /** [system, …conversation, the assistant message that made the calls]. */
  readonly priorMessages: readonly UtilityMessage[];
  readonly tools?: readonly {
    readonly name: string;
    readonly description?: string;
    readonly parameters?: unknown;
  }[];
  readonly current: { readonly doing: string } | null;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export type StepNamer = (input: StepNameInput) => Promise<StepAnswer | undefined>;

const NO_THINKING = { chat_template_kwargs: { enable_thinking: false } } as const;

/** A {@link StepNamer} on the shared slot. Resolves undefined on any failure. */
export function createStepNamer(callModel: CallModel): StepNamer {
  return async (input) => {
    try {
      const text = await callModel({
        messages: [...input.priorMessages, { role: 'user', content: stepAsk(input.current) }],
        temperature: 0,
        maxTokens: 96,
        responseFormat: stepResponseFormat(),
        extraBody: NO_THINKING,
        ...(input.tools !== undefined && input.tools.length > 0 ? { tools: input.tools } : {}),
        timeoutMs: input.timeoutMs ?? 20_000,
        ...(input.signal !== undefined ? { signal: input.signal } : {}),
      });
      return parseStepAnswer(text);
    } catch {
      return undefined;
    }
  };
}

/* ------------------------------------------------------------------------- */
/* The groups                                                                   */
/* ------------------------------------------------------------------------- */

/**
 * Apply one assignment. `same` joins the calls to the last step (a new step when
 * there is none); otherwise they begin a new step under the given names. A call
 * already placed is never moved.
 */
export function applyAssignment(groups: readonly StepGroup[], a: StepAssignment): StepGroup[] {
  const placed = new Set(groups.flatMap((g) => g.calls));
  const calls = a.calls.filter((c) => !placed.has(c));
  if (calls.length === 0) return [...groups];
  const last = groups.at(-1);
  if (a.same && last !== undefined) {
    return [...groups.slice(0, -1), { ...last, calls: [...last.calls, ...calls] }];
  }
  const doing = a.doing !== undefined && a.doing.length > 0 ? a.doing : 'Working';
  const done = a.done !== undefined && a.done.length > 0 ? a.done : doing;
  return [...groups, { id: calls[0] as string, doing, done, calls, source: a.source ?? 'model' }];
}

/** Rebuild the groups from the session's entries, oldest first. */
export function replaySteps(
  entries: readonly {
    readonly type?: string;
    readonly customType?: string;
    readonly data?: unknown;
  }[],
): StepGroup[] {
  let groups: StepGroup[] = [];
  for (const e of entries) {
    if (e.customType !== HARNESS_STEPS_ENTRY) continue;
    const d = e.data as Partial<StepAssignment> | undefined;
    if (d === undefined || !Array.isArray(d.calls)) continue;
    groups = applyAssignment(groups, {
      calls: d.calls.filter((c): c is string => typeof c === 'string'),
      same: d.same === true,
      ...(typeof d.doing === 'string' ? { doing: d.doing } : {}),
      ...(typeof d.done === 'string' ? { done: d.done } : {}),
      ...(d.source === 'plan' || d.source === 'model' ? { source: d.source } : {}),
    });
  }
  return groups;
}

/** The in-progress plan item, if the model keeps a plan and one is in progress. */
export function planStep(
  plan: readonly { readonly text: string; readonly status?: string }[] | null,
): { doing: string; done: string } | null {
  if (plan === null) return null;
  const item = plan.find((p) => p.status === 'in_progress');
  return item === undefined ? null : inflectStep(item.text);
}
