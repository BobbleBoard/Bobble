/**
 * THE `motion` COMMANDS — HeyGen's HyperFrames, sealed, for the model.
 *
 * The user (2026-10-25): "why don't we use the actual hyperframes
 * framework/project", then "ensure absolute zero telemetry at all occurring,
 * everything is headless and it's adapted to CLI". So these are five small
 * commands over the real CLI, each run through {@link runSealed} (no network
 * but localhost, its own HOME, every opt-out on), registered only where the
 * module is installed — in bash-CLI mode `motion blocks`, `motion make`, …
 *
 * The model WRITES the video (the user, 2026-11-07: blocks "trend toward everything
 * looking like a template, let's allow them to essentially just use hyperframes").
 * `motion new` makes an empty project in the chat's folder and says the render
 * contract (project.ts); the model writes its page; `motion check` lints it,
 * `motion look` shows frames, `motion render` renders the MP4 — the result names
 * the file, so the thread mounts it in the video card and the viewer. A BLOCK, a
 * finished piece whose words, colours and numbers are variables, is a helper for a
 * common part: `motion blocks` finds one, `motion make` renders it on its own.
 *
 * Never offered: HyperFrames' cloud, lambda, publish or usage commands, and
 * `add` (it copies to the clipboard by default and wants an https registry).
 * `snapshot` is always run with `--describe false`: it would otherwise send
 * frames to Gemini whenever an API key is set — the seal's environment carries
 * none and its network reaches nothing, and the flag says so a third time.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { homedir, totalmem } from 'node:os';
import path from 'node:path';
import { shareTool } from '@bobble/tool-bus';
import type { AgentToolResult, ExtensionAPI } from '@mariozechner/pi-coding-agent';
import { Type } from '@sinclair/typebox';
import {
  type BlockInfo,
  describeBlock,
  loadBlocks,
  prepareBlockProject,
  searchBlocks,
} from './blocks.js';
import { readFontPack } from './fonts.js';
import type { MotionInstall } from './manifest.js';
import {
  BUNDLED_FONTS,
  filmVerdict,
  judgeFrames,
  LOCAL_LIBRARIES,
  localizeProject,
  prepareNewProject,
  RENDER_CONTRACT,
} from './project.js';
import { type NodeRuntime, runSealed } from './seal.js';

export const MOTION_NEW_TOOL = 'motion_new';
export const MOTION_BLOCKS_TOOL = 'motion_blocks';
export const MOTION_MAKE_TOOL = 'motion_make';
export const MOTION_RENDER_TOOL = 'motion_render';
export const MOTION_LOOK_TOOL = 'motion_look';
export const MOTION_CHECK_TOOL = 'motion_check';
export const MOTION_TOOLS = [
  MOTION_NEW_TOOL,
  MOTION_BLOCKS_TOOL,
  MOTION_MAKE_TOOL,
  MOTION_RENDER_TOOL,
  MOTION_LOOK_TOOL,
  MOTION_CHECK_TOOL,
] as const;

/** A render is minutes of Chrome and FFmpeg on a long piece; never forever. */
const RENDER_TIMEOUT_MS = 15 * 60_000;
const LOOK_TIMEOUT_MS = 3 * 60_000;

/** One finding of HyperFrames' `check --json`, as much of it as is read here. */
interface CheckFinding {
  readonly severity?: string;
  readonly message?: string;
  readonly line?: number;
}

/**
 * THE PAGE'S SCRIPT, RUN IN THE RENDERER, IN WORDS.
 *
 * MEASURED 2026-11-26 (a 9-second ad, QFN): the page threw before its timeline was
 * registered (getTotalLength of a null). `lint` reads the file and found nothing,
 * `snapshot` answered "ok" with blank frames, and the render was stopped before it
 * could say why: the model spent 90 calls bisecting its page for an error HyperFrames
 * names in two seconds. `check` runs the page in headless Chrome; its runtime part is
 * what is read here. Errors, and the warnings that mean a tween has no target, which is
 * how a missing element shows. Not its layout, contrast or craft opinions (a nano model
 * rewrote a page four times over the Studio's advice, 2026-11-13).
 */
export function describeRuntime(findings: readonly CheckFinding[]): {
  text: string;
  errors: number;
} | null {
  const errors = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter(
    (f) =>
      f.severity === 'warning' &&
      /\bnot found\b|\bnull\b|\bundefined\b|error|failed/i.test(f.message ?? ''),
  );
  if (errors.length === 0 && warnings.length === 0) return null;
  const grouped = (list: readonly CheckFinding[], kind: string): string[] => {
    const by = new Map<string, { n: number; line?: number }>();
    for (const f of list) {
      const m = (f.message ?? '').trim();
      const had = by.get(m);
      by.set(m, { n: (had?.n ?? 0) + 1, ...(f.line !== undefined ? { line: f.line } : {}) });
    }
    return [...by]
      .slice(0, 4)
      .map(
        ([m, { n, line }]) =>
          `- ${kind}${n > 1 ? ` ×${n}` : ''}: ${m}${line !== undefined && line > 0 ? ` (line ${line})` : ''}`,
      );
  };
  const lines = [
    "The page's script, run in the renderer:",
    ...grouped(errors, 'error'),
    ...grouped(warnings, 'warning'),
  ];
  if (errors.length > 0) {
    lines.push(
      'A script that throws before window.__timelines["main"] is set leaves the page without its animation: frames come out blank or still, and a render stops. Fix this first.',
    );
  }
  return { text: lines.join('\n'), errors: errors.length };
}

/** `check --json` stdout → its runtime findings (null when it said nothing readable). */
export function runtimeFindings(stdout: string): CheckFinding[] | null {
  const at = stdout.indexOf('{');
  if (at < 0) return null;
  try {
    const parsed = JSON.parse(stdout.slice(at)) as { runtime?: { findings?: unknown } };
    const f = parsed.runtime?.findings;
    return Array.isArray(f) ? (f as CheckFinding[]) : null;
  } catch {
    return null;
  }
}

type Result = AgentToolResult<Record<string, unknown>>;

const text = (t: string, isError = false, details: Record<string, unknown> = {}): Result =>
  ({
    content: [{ type: 'text', text: t }],
    details: { ok: !isError, ...details },
    ...(isError ? { isError: true } : {}),
  }) as Result;

/** The folder a tool call works in: pi's session cwd. */
function cwdOf(ctx: unknown): string {
  const c = (ctx as { cwd?: unknown } | undefined)?.cwd;
  return typeof c === 'string' && c !== '' ? c : process.cwd();
}

/** A path the model gave, against the working folder (`~` is home). */
function resolveIn(cwd: string, p: string): string {
  return path.resolve(cwd, p.replace(/^~(?=$|\/)/, homedir()));
}

/** A folder name from what the model called it. */
export function slugOf(name: string): string {
  const s = name
    .replace(/\.(mp4|mov|webm|gif|png)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return s === '' ? 'motion' : s;
}

/**
 * The block's values as the model wrote them: an object (schemas mode), JSON,
 * or `key=value` pairs split on `;` or new lines (`--set "title=Tidewell;
 * accent=#0f766e"`, the form a small model types on a command line).
 */
export function parseValues(raw: unknown): Record<string, unknown> {
  if (raw === undefined || raw === null || raw === '') return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== 'string') return {};
  const t = raw.trim();
  if (t.startsWith('{')) {
    try {
      const o = JSON.parse(t);
      if (o !== null && typeof o === 'object' && !Array.isArray(o)) return o;
    } catch {
      /* not JSON after all: read it as pairs */
    }
  }
  const out: Record<string, unknown> = {};
  for (const part of t.split(/;|\n/)) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    out[part.slice(0, i).trim()] = cleanValue(part.slice(i + 1));
  }
  return out;
}

/**
 * A value as the model meant it: its own quotes off, a typed `\n` a line
 * break. MEASURED, Bolt E4B 2026-10-25: `--set "text=\"Tidewell\\nStop
 * leaks…\"; color=\"#008080\""` — quotes inside the pair, and a newline
 * typed as two characters.
 */
function cleanValue(v: string): string {
  const t = v.trim();
  const unq = /^(["'])(.*)\1$/s.exec(t)?.[2] ?? t;
  return unq.replace(/\\n/g, '\n');
}

/**
 * `--set text "Tidewell" --set color "#008080"`, AS A COMMAND LINE READS IT.
 *
 * The natural way to type two values — and the CLI cannot: each `--set` took
 * only its key, the values fell to the positionals, and the positionals filled
 * `block`. MEASURED, Bolt E4B 2026-10-25: "There is no block called
 * "weight-wave Tidewell\nStop leaks before they start #008080"". So when
 * `block` is a known name followed by words, the words are the values: a
 * colour goes to the block's colour variable (the key named, when it is one),
 * a number to its number, the rest to its headline.
 */
export function recoverSpilledValues(
  blockArg: string,
  setArg: unknown,
  blocks: readonly BlockInfo[],
): { block: BlockInfo; values: Record<string, unknown> } | null {
  const t = blockArg.trim();
  const sp = t.search(/\s/);
  if (sp < 0) return null;
  const block = blocks.find((b) => b.name === t.slice(0, sp));
  if (block === undefined) return null;
  let rest = t.slice(sp + 1).trim();
  const values: Record<string, unknown> = {};
  const named = typeof setArg === 'string' && /^[A-Za-z_]\w*$/.test(setArg) ? setArg : undefined;
  const of = (type: string) => block.variables.filter((v) => v.type === type).map((v) => v.id);
  const colours = rest.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
  rest = rest.replace(/#[0-9a-f]{3,8}\b/gi, ' ').trim();
  const colourSlots = of('color');
  const ordered =
    named !== undefined && colourSlots.includes(named)
      ? [named, ...colourSlots.filter((c) => c !== named)]
      : colourSlots;
  colours.forEach((c, i) => {
    if (ordered[i] !== undefined) values[ordered[i] as string] = c;
  });
  if (rest !== '') {
    const words = textVariables(block);
    const slot = named !== undefined && words.includes(named) ? named : words[0];
    if (slot !== undefined) values[slot] = cleanValue(rest);
  }
  return Object.keys(values).length > 0 ? { block, values } : null;
}

/** The MP4 a render wrote, or a sentence saying why there is none. */
function renderOutcome(
  dir: string,
  out: string,
  run: { code: number | null; stderr: string; stdout: string; timedOut: boolean },
): { ok: true; file: string } | { ok: false; why: string } {
  const file = path.join(dir, out);
  if (run.code === 0 && existsSync(file)) return { ok: true, file };
  if (run.timedOut)
    return { ok: false, why: 'The render ran past its time limit and was stopped.' };
  const said = `${run.stderr}\n${run.stdout}`
    .split('\n')
    .filter((l) => /error|fail|cannot|not found|invalid/i.test(l))
    .slice(0, 8)
    .join('\n');
  return {
    ok: false,
    why: `The render did not produce a video${said === '' ? '.' : `:\n${said}`}`,
  };
}

export interface MotionToolsOptions {
  readonly install: MotionInstall;
  /** Which Node runs the CLI (tests; default: this process's own). */
  readonly runtime?: NodeRuntime;
  /** A model that writes the video from a brief, where it is on this Mac (compose-tool.ts). */
  readonly compose?: (input: {
    prompt: string;
    cwd: string;
    signal?: AbortSignal;
  }) => Promise<Result>;
}

/** Render a project's page to `renders/<name>.mp4`, sealed. */
async function renderProject(
  options: MotionToolsOptions,
  dir: string,
  entry: string,
  variables: Record<string, unknown>,
  name: string,
  signal?: AbortSignal,
) {
  const out = path.join('renders', `${slugOf(name)}.mp4`);
  mkdirSync(path.join(dir, 'renders'), { recursive: true });
  localize(options, dir);
  const args = ['render', '--quiet', '-c', entry, '-o', out, '--workers', String(renderWorkers())];
  if (Object.keys(variables).length > 0) args.push('--variables', JSON.stringify(variables));
  const run = await runSealed(options.install, args, {
    cwd: dir,
    timeoutMs: RENDER_TIMEOUT_MS,
    ...(signal !== undefined ? { signal } : {}),
    ...(options.runtime !== undefined ? { runtime: options.runtime } : {}),
  });
  return renderOutcome(dir, out, run);
}

/**
 * HOW MANY CHROMES A RENDER STARTS. HyperFrames' `auto` sizes by cores and goes to its
 * low-memory profile only at 8 GB or less. MEASURED 2026-11-26 (a 45-second halftone
 * film on a 24 GB, 15-core Mac, beside the app, its reviewer model and a music model):
 * the final render swapped the Mac at 37,882 pages/s, and the freeze guard killed the
 * run in its 64th minute. One worker per 8 GB of memory, 1 to 6
 * (BOBBLE_MOTION_WORKERS to choose).
 */
export function renderWorkers(
  env: Record<string, string | undefined> = process.env,
  memBytes: number = totalmem(),
): number {
  const asked = Number(env.BOBBLE_MOTION_WORKERS);
  if (Number.isInteger(asked) && asked >= 1) return asked;
  return Math.max(1, Math.min(6, Math.floor(memBytes / 2 ** 30 / 8)));
}

/**
 * The project a call means: the one it names, else the latest under `<cwd>/motion/` with a
 * page. LFM3 called check and render with no project (the visual suite, 2026-11-08).
 */
export function projectOf(cwd: string, named: string | undefined): string | null {
  if (named !== undefined && named.trim() !== '') {
    const dir = resolveIn(cwd, named.trim());
    /* A project named the way `motion new` named it (MEASURED 2026-11-26: `--project
       inspector-launch` for motion/inspector-launch answered a raw ENOENT). */
    const underMotion = resolveIn(cwd, path.join('motion', named.trim()));
    return !existsSync(dir) && existsSync(underMotion) ? underMotion : dir;
  }
  const root = path.join(cwd, 'motion');
  let best: { dir: string; at: number } | null = null;
  try {
    for (const e of readdirSync(root, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const page = path.join(root, e.name, 'index.html');
      if (!existsSync(page)) continue;
      const at = statSync(page).mtimeMs;
      if (best === null || at > best.at) best = { dir: path.join(root, e.name), at };
    }
  } catch {
    return null;
  }
  return best?.dir ?? null;
}

/** Small grey frames across a rendered film, from near its start (project.ts judgeFrames). */
export function filmNote(install: MotionInstall, file: string): string | null {
  try {
    const dur = Number(
      execFileSync(
        install.ffprobe,
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
        { timeout: 15_000 },
      )
        .toString()
        .trim(),
    );
    if (!(dur > 0)) return null;
    const at = [0.03, 0.3, 0.6, 0.9].map((f) => Math.round(dur * f * 10) / 10);
    const frames = at.map(
      (t) =>
        new Uint8Array(
          execFileSync(
            install.ffmpeg,
            [
              '-v',
              'error',
              '-ss',
              String(t),
              '-i',
              file,
              '-frames:v',
              '1',
              '-vf',
              'scale=64:36,format=gray',
              '-f',
              'rawvideo',
              '-',
            ],
            { timeout: 15_000 },
          ),
        ),
    );
    return filmVerdict(judgeFrames(frames), `${at.join(', ')} s`);
  } catch {
    return null;
  }
}

/** A page the model wrote, made to load with no network (project.ts); what stays remote. */
function localize(options: MotionToolsOptions, dir: string): string[] {
  const pack = options.install.fonts !== undefined ? readFontPack(options.install.fonts) : null;
  const r = localizeProject({
    dir,
    vendorDir: options.install.vendor,
    ...(pack !== null && options.install.fonts !== undefined
      ? { fonts: { dir: options.install.fonts, pack } }
      : {}),
  });
  return r.unvendored;
}

/** Set a block up in `<cwd>/motion/<name>/` and render it — `motion_make`'s whole job. */
export async function makeBlock(
  options: MotionToolsOptions,
  input: {
    block: BlockInfo;
    values: Record<string, unknown>;
    name: string;
    cwd: string;
    signal?: AbortSignal;
    /** A line above the result saying how the block was chosen, when it was not named. */
    lead?: string;
  },
): Promise<Result> {
  const { block, name } = input;
  const dir = path.join(input.cwd, 'motion', slugOf(name));
  const pack = options.install.fonts !== undefined ? readFontPack(options.install.fonts) : null;
  const p = prepareBlockProject({
    block,
    values: input.values,
    dir,
    vendorDir: options.install.vendor,
    ...(pack !== null && options.install.fonts !== undefined
      ? { fonts: { dir: options.install.fonts, pack } }
      : {}),
  });
  const notes: string[] = [];
  if (p.unknownVariables.length > 0) {
    notes.push(
      `Not variables of ${block.name}, so left out: ${p.unknownVariables.join(', ')}. ` +
        `It takes: ${block.variables.map((v) => v.id).join(', ') || 'none'}.`,
    );
  }
  if (p.unvendored.length > 0) {
    notes.push(
      `It loads ${p.unvendored.join(', ')} from the internet, which the renderer cannot ` +
        'reach, so that part will be missing.',
    );
  }
  /*
   * A VALUE THE BLOCK CANNOT USE, SAID BEFORE ANYONE WATCHES IT. MEASURED, Bolt
   * E4B 2026-10-25: `color="#008080"` arrived with its quotes, was not a
   * colour, and the title was drawn near-black on black; its 40-character
   * headline ran off the frame.
   */
  for (const v of block.variables) {
    const val = p.variables[v.id];
    if (val === undefined) continue;
    if (v.type === 'color' && !/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(val))) {
      notes.push(`${v.id} "${String(val)}" is not a colour (#rrggbb), so the block falls back.`);
    }
    if (v.type === 'string' && v.maxLength !== undefined && String(val).length > v.maxLength) {
      notes.push(
        `${v.id} is ${String(val).length} characters; the block is made for ${v.maxLength}, so it ` +
          'will not fit. Shorten it, or choose a block with a second line for the rest.',
      );
    }
  }
  /*
   * THE BLOCK'S OWN WORDS ARE NOT THE USER'S. MEASURED: a channel intro made
   * with a three-line block showed "so we made them in hf" — its demo copy —
   * because only the headline was set. Say which words are still the block's,
   * so they get set or the block gets changed before anyone sees the video.
   */
  const leftover = block.variables.filter(
    (v) =>
      v.type === 'string' &&
      !(v.id in p.variables) &&
      typeof v.default === 'string' &&
      v.default.trim() !== '',
  );
  if (leftover.length > 0) {
    notes.push(
      `Still showing the block's own words: ${leftover
        .map((v) => `${v.id} ("${String(v.default).slice(0, 40)}")`)
        .join(
          ', ',
        )}. Set them (motion_make … set "${leftover[0]?.id}=…") or they are in the video.`,
    );
  }
  const r = await renderProject(options, dir, p.entry, p.variables, name, input.signal);
  if (!r.ok) return text([r.why, ...notes, `Project: ${dir}`].join('\n\n'), true);
  return text(
    [
      ...(input.lead !== undefined ? [input.lead] : []),
      `Rendered ${block.title} (${block.width}x${block.height}, ${block.duration} s):`,
      r.file,
      ...notes,
      `Project: ${dir} — its page is ${p.entry}. To change more than its variables, edit ` +
        'that file, then motion_render. motion_look shows frames of it.',
    ].join('\n'),
    false,
    { file: r.file, project: dir, block: block.name },
  );
}

/** A block's words, headline first: the one it calls text/title/headline, then the rest. */
function textVariables(b: BlockInfo): string[] {
  const strings = b.variables.filter((v) => v.type === 'string').map((v) => v.id);
  const head = strings.find((id) => /^(text|title|headline|heading|name|label|words?)$/i.test(id));
  return head === undefined ? strings : [head, ...strings.filter((id) => id !== head)];
}

/**
 * A MOTION-GRAPHICS PROMPT, MADE — `generate_video --model hyperframes` on the
 * real thing. Its guideline already tells the model to put the words to show in
 * quotes, so: the best block for the rest of the prompt that has somewhere to
 * put words, the quoted words in its headline, one render. The result names the
 * block and the motion commands, so a second attempt can choose differently.
 */
export async function makeFromPrompt(
  options: MotionToolsOptions,
  input: { prompt: string; cwd: string; signal?: AbortSignal },
): Promise<Result> {
  const all = loadBlocks(options.install.registry);
  const quoted = [...input.prompt.matchAll(/["“]([^"”]{1,80})["”]/g)].map((m) => m[1] as string);
  const rest = input.prompt.replace(/["“][^"”]{1,80}["”]/g, ' ');
  // Only blocks every one of whose words the prompt supplies: a block with more
  // lines than that would show its own demo copy in the rest (see makeBlock).
  const fits = (b: BlockInfo) => {
    const n = textVariables(b).length;
    return n >= 1 && n <= Math.max(1, quoted.length);
  };
  const pool = all.filter(fits);
  const block = searchBlocks(pool, rest, 1)[0] ?? searchBlocks(pool, 'title kinetic', 1)[0];
  if (block === undefined) {
    return text('No motion block can take words. Run motion_blocks to see what there is.', true);
  }
  const slots = textVariables(block);
  const values: Record<string, unknown> = {};
  slots.forEach((id, i) => {
    if (quoted[i] !== undefined) values[id] = quoted[i];
  });
  const words = quoted[0];
  return makeBlock(options, {
    block,
    values,
    name: words ?? block.name,
    cwd: input.cwd,
    ...(input.signal !== undefined ? { signal: input.signal } : {}),
    lead:
      `Made with the ${block.name} block` +
      (words !== undefined ? `, "${words}" as its ${slots[0]}.` : ' (no quoted words to set).') +
      ' For another look, motion_blocks lists the others; motion_make sets any of their values.',
  });
}

/** What `generate_video` says to a motion-graphics request: the video is written, not picked. */
export function writeItYourself(): Result {
  return text(
    'Motion graphics are written as a HyperFrames page, not generated: start the project with ' +
      'motion_new (it says the render contract), write its index.html, then motion_check, ' +
      'motion_render and motion_look.',
    true,
  );
}

export function registerMotionTools(pi: ExtensionAPI, options: MotionToolsOptions): void {
  const { install } = options;
  let cache: BlockInfo[] | null = null;
  const blocks = (): BlockInfo[] => {
    cache ??= loadBlocks(install.registry);
    return cache;
  };
  const sealed = (args: string[], cwd: string, timeoutMs: number, signal?: AbortSignal) =>
    runSealed(install, args, {
      cwd,
      timeoutMs,
      ...(signal !== undefined ? { signal } : {}),
      ...(options.runtime !== undefined ? { runtime: options.runtime } : {}),
    });
  /** The page run in headless Chrome (HyperFrames `check`): its script errors, in words. */
  const runtimeOf = async (dir: string, signal?: AbortSignal) => {
    const run = await sealed(['check', '.', '--json'], dir, LOOK_TIMEOUT_MS, signal).catch(
      () => null,
    );
    const findings = run === null ? null : runtimeFindings(run.stdout);
    return findings === null ? null : describeRuntime(findings);
  };

  shareTool(pi, {
    name: MOTION_NEW_TOOL,
    label: 'Motion New',
    description:
      'Start a motion-graphics video you write yourself: an empty HyperFrames project in the ' +
      'working folder (motion/<name>/) whose index.html you then write — HTML and CSS animated ' +
      'by a GSAP timeline, or three.js / canvas drawn from the time. Says the render contract ' +
      'and the libraries and fonts that work offline. Then motion_check, motion_render, motion_look.',
    promptSnippet: 'Start a motion-graphics video project to write',
    parameters: Type.Object({
      name: Type.Optional(
        Type.String({
          description: 'What to call the video (its folder and file name; default "video").',
        }),
      ),
      seconds: Type.Optional(Type.Number({ description: 'How long the video is (default 10).' })),
      format: Type.Optional(
        Type.String({
          description: '16:9 (default, 1920×1080), 9:16 (1080×1920) or 1:1 (1080×1080).',
        }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx): Promise<Result> {
      const [width, height] =
        params.format === '9:16'
          ? [1080, 1920]
          : params.format === '1:1'
            ? [1080, 1080]
            : [1920, 1080];
      const seconds =
        typeof params.seconds === 'number' && params.seconds > 0
          ? Math.min(params.seconds, 300)
          : 10;
      // LFM3 called it with no name more often than not (the visual suite, 2026-11-08).
      const name = params.name?.trim() || 'video';
      const dir = path.join(cwdOf(ctx), 'motion', slugOf(name));
      const r = prepareNewProject({ dir, vendorDir: install.vendor, width, height, seconds });
      const page = path.join(dir, r.entry);
      return text(
        [
          r.existed
            ? `The project is already there; its page is kept: ${page}`
            : `Made an empty project (${width}×${height}, ${seconds} s). Write its page: ${page}`,
          '',
          RENDER_CONTRACT,
          '',
          `Libraries already in the project, no download needed: ${LOCAL_LIBRARIES.map((l) => `${l.name} ${l.local ?? l.url}`).join('; ')}.`,
          `Fonts by name: ${BUNDLED_FONTS}.`,
          '',
          `Then motion_check and motion_render with project "motion/${slugOf(name)}", and motion_look at the frames before saying it is done. motion_blocks has ready pieces for common parts.`,
        ].join('\n'),
        false,
        { project: dir, page },
      );
    },
  });

  /* With the composer there is no block to find: MEASURED 2026-10-31, offered both, Spark
     4B searched blocks 12 to 15 times a brief and never wrote one. */
  if (options.compose === undefined) {
    shareTool(pi, {
      name: MOTION_BLOCKS_TOOL,
      label: 'Motion Blocks',
      description:
        'Find a ready-made piece for a common part of a video (a lower third, a counter, a ' +
        'logo sting, a chart race…) and what can be set in it, to render on its own with ' +
        'motion_make or to borrow from. The video itself is yours to write (motion_new).',
      promptSnippet: 'Find a ready-made motion piece for a common part',
      parameters: Type.Object({
        query: Type.Optional(Type.String({ description: 'A few words: what the video is.' })),
      }),
      async execute(_id, params): Promise<Result> {
        const found = searchBlocks(blocks(), params.query ?? '', 8);
        if (found.length === 0) {
          return text(
            `No block matches "${params.query ?? ''}". Try broader words (title, chart, logo, ` +
              'quote, countdown, map).',
          );
        }
        return text(
          `${found.map(describeBlock).join('\n\n')}\n\nMake one with motion_make: the block's name ` +
            'and the values to set.',
        );
      },
    });
  }

  shareTool(pi, {
    name: MOTION_MAKE_TOOL,
    label: 'Motion Make',
    description: options.compose
      ? 'Make a motion-graphics video from a brief: a model trained for this writes and renders ' +
        'it to an MP4, offline, in the working folder (motion/<name>/). Give the whole brief in ' +
        "`brief`, in the person's own words, with any exact wording in quotes. One call."
      : 'Render one ready-made block (motion_blocks) on its own as a short video, in the ' +
        'working folder (motion/<name>/). `set` gives it its words, colours and numbers ' +
        '(key=value pairs separated by ";", or a JSON object). To make the video itself, write ' +
        'it: motion_new.',
    promptSnippet: options.compose
      ? 'Make a motion-graphics video from a brief'
      : 'Render a ready-made motion block on its own',
    parameters: Type.Object({
      brief: Type.Optional(
        Type.String({ description: 'What the video shows and says, as the person asked.' }),
      ),
      block: Type.Optional(
        Type.String({ description: "The block's name, as motion_blocks printed it." }),
      ),
      set: Type.Optional(
        Type.Unknown({
          description: 'Values for its variables: "title=Tidewell; accent=#0f766e" or JSON.',
        }),
      ),
      name: Type.Optional(Type.String({ description: 'What to call the video (its file name).' })),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const brief = (params.brief ?? '').trim();
      if (options.compose !== undefined && brief !== '') {
        return options.compose({
          prompt: brief,
          cwd: cwdOf(ctx),
          ...(signal !== undefined ? { signal } : {}),
        });
      }
      if (params.block === undefined) {
        return text(
          options.compose !== undefined
            ? 'Give the brief: what the video shows and says.'
            : 'Give a block (motion_blocks finds them), or write the video yourself: motion_new.',
          true,
        );
      }
      const all = blocks();
      const spilled = recoverSpilledValues(params.block, params.set, all);
      if (spilled !== null) {
        return makeBlock(options, {
          block: spilled.block,
          values: spilled.values,
          name: params.name ?? spilled.block.name,
          cwd: cwdOf(ctx),
          ...(signal !== undefined ? { signal } : {}),
          lead: `Read your values as ${Object.entries(spilled.values)
            .map(([k, v]) => `${k}="${String(v).replace(/\n/g, '\\n')}"`)
            .join(', ')} (next time: set "key=value; key=value").`,
        });
      }
      const block = all.find((b) => b.name === params.block.trim());
      if (block === undefined) {
        const near = searchBlocks(all, params.block, 3).map((b) => b.name);
        return text(
          `There is no block called "${params.block}".` +
            (near.length > 0 ? ` Closest: ${near.join(', ')}.` : ' Run motion_blocks to find one.'),
          true,
        );
      }
      return makeBlock(options, {
        block,
        values: parseValues(params.set),
        name: params.name ?? block.name,
        cwd: cwdOf(ctx),
        ...(signal !== undefined ? { signal } : {}),
      });
    },
  });

  shareTool(pi, {
    name: MOTION_RENDER_TOOL,
    label: 'Motion Render',
    description:
      'Render a motion project (motion/<name>) to an MP4, offline, after writing or editing ' +
      'its page. Libraries from the offline list become local files first.',
    promptSnippet: 'Render a motion project to an MP4',
    parameters: Type.Object({
      project: Type.Optional(
        Type.String({
          description: 'The project folder (motion/<name>; default: the latest one here).',
        }),
      ),
      composition: Type.Optional(
        Type.String({ description: 'Which page to render (default: index.html).' }),
      ),
      name: Type.Optional(Type.String({ description: 'The video file name.' })),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const dir = projectOf(cwdOf(ctx), params.project);
      if (dir === null) return text('No motion project here yet: start one with motion_new.', true);
      const entry = params.composition ?? 'index.html';
      if (!existsSync(path.join(dir, entry))) {
        return text(`No ${entry} in ${dir}. Pass the page to render as composition.`, true);
      }
      const r = await renderProject(
        options,
        dir,
        entry,
        {},
        params.name ?? path.basename(dir),
        signal,
      );
      if (!r.ok) return text(r.why, true);
      // Rendered is not done: a film of one flat colour, or one that never moves, says so.
      const note = filmNote(install, r.file);
      return text(`Rendered:\n${r.file}${note === null ? '' : `\n\n${note}`}`, false, {
        file: r.file,
        project: dir,
        ...(note !== null ? { unfinished: true } : {}),
      });
    },
  });

  shareTool(pi, {
    name: MOTION_LOOK_TOOL,
    label: 'Motion Look',
    description:
      'Pictures of a motion project at given moments, to check it before or after rendering. ' +
      '`at` is seconds, comma-separated (default: five frames across it).',
    promptSnippet: 'See frames of a motion project',
    parameters: Type.Object({
      project: Type.Optional(
        Type.String({
          description: 'The project folder (motion/<name>; default: the latest one here).',
        }),
      ),
      at: Type.Optional(Type.String({ description: 'Seconds, e.g. "0.5,2,4.5".' })),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const dir = projectOf(cwdOf(ctx), params.project);
      if (dir === null) return text('No motion project here yet: start one with motion_new.', true);
      localize(options, dir);
      const outDir = path.join(dir, 'snapshots');
      const args = ['snapshot', '.', '-o', outDir, '--describe', 'false', '--json'];
      if (params.at !== undefined && params.at.trim() !== '')
        args.push('--at', params.at.trim(), '--no-end');
      const run = await sealed(args, dir, LOOK_TIMEOUT_MS, signal);
      const files = [...`${run.stdout}`.matchAll(/"([^"]+\.(?:png|jpg))"/g)].map(
        (m) => m[1] as string,
      );
      if (run.code !== 0 || files.length === 0) {
        return text(`No frames came back.\n${run.stderr.split('\n').slice(-6).join('\n')}`, true);
      }
      const shown = [...new Set(files)].filter((f) => !/sheet|contact/i.test(f)).slice(0, 6);
      // Blank frames from a page whose script threw say nothing on their own.
      const runtime = await runtimeOf(dir, signal);
      if (runtime !== null && runtime.errors > 0) {
        return text(`${runtime.text}\n\nFrames, as the page stands:\n${shown.join('\n')}`, false, {
          frames: shown,
        });
      }
      return text(`Frames:\n${shown.join('\n')}`, false, { frames: shown });
    },
  });

  shareTool(pi, {
    name: MOTION_CHECK_TOOL,
    label: 'Motion Check',
    description:
      'Check a motion project for the mistakes that break a render: lint, and its script run in the renderer.',
    promptSnippet: 'Lint a motion project',
    parameters: Type.Object({
      project: Type.Optional(
        Type.String({
          description: 'The project folder (motion/<name>; default: the latest one here).',
        }),
      ),
    }),
    async execute(_id, params, signal, _onUpdate, ctx): Promise<Result> {
      const dir = projectOf(cwdOf(ctx), params.project);
      if (dir === null) return text('No motion project here yet: start one with motion_new.', true);
      const remote = localize(options, dir);
      const run = await sealed(['lint', '.'], dir, LOOK_TIMEOUT_MS, signal);
      /* The Studio's own advice (editable ids, tracks) is not about the video. Raon-1 nano
         (2026-11-13) rewrote its page four times over `studio_missing_editable_id` and never
         rendered; the composer's review already drops these (compose.ts reviewOf). */
      const said = `${run.stdout}\n${run.stderr}`
        .split('\n')
        .filter((l) => !/\bstudio_[a-z_]+:/.test(l))
        .join('\n')
        .trim();
      const offline =
        remote.length > 0
          ? `\nThese load from the internet, which the renderer cannot reach: ${remote.join(', ')}. Use a library from the offline list, or draw it yourself.`
          : '';
      // lint reads the file; the page's script only fails when it runs.
      const runtime = await runtimeOf(dir, signal);
      const found = [said, runtime?.text ?? ''].filter((x) => x !== '').join('\n\n');
      return text(
        (found === '' ? 'No problems found.' : found) + offline,
        run.code !== 0 || (runtime?.errors ?? 0) > 0,
      );
    },
  });
}
