/**
 * The corp ROLE-AGENT RUNTIME — runs ONE corp role as a scoped, headless pi
 * {@link AgentSession} (a real harness with file tools + a bash tool), rather
 * than the bare single-`/chat/completions` seam ({@link createLlamaCorpChat}).
 *
 * WHY: the bare completion path lets qwen "overthink" — a judgment/coding turn
 * runs away, emitting thousands of reasoning tokens with no file to show for it.
 * Wrapping the role in an agentic loop with tools + owner-tuned sampling + a
 * thinking-strip context hook + a hard step-cap + a timeout backstop eliminates
 * the runaway (validated in scratchpad/harness-modtest-spike.mjs: max turn
 * ~1.3k tok, no runaway, files written via tools).
 *
 * ELECTRON-MAIN ONLY (Node). This value-imports the pi SDK, which is fine here
 * (the RENDERER-BARREL rule forbids the renderer value-importing the harness/pi
 * runtime, not main). It is ELECTRON-FREE: it never imports `electron`, so the
 * pure bits (sampling-mode merge, result shaping, step-cap counter) are
 * unit-testable, and the AgentSession run is covered by the real-server smoke.
 *
 * This module is ADDITIVE: it does NOT touch the app's llamacpp-stream provider (it
 * registers its OWN in-process `corp-local` provider under a distinct api, running
 * provider-llamacpp's custom streamSimple so it gets the SAME tool-call repair ladder
 * as the normal chat while its `before_provider_request`/`after_provider_response`
 * hooks still carry the owner's sampling + the per-call hang watchdog — see
 * {@link createCorpModelProvider}).
 *
 * Kept as a SINGLE FILE (types + impl) with no relative value-imports so the
 * real-server smoke can load it directly under Node's TS type-stripping.
 */

import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// Type-only: the corp turn taxonomy + the neutral live-activity record (both
// stripped at runtime, so no cross-package value import — keeps this file loadable
// under Node TS type-stripping).
import type { CorpTurnPurpose, RoleAgentActivity } from '@bobble/harness/corp';
// The rule-based scary-bash DENYLIST — the SAME deterministic checker the SOLO
// agent registers (harness permissions/rules.ts). Value-imported from the
// STANDALONE `./permissions` subpath, which resolves to the zero-dependency
// rules module: it stays loadable under the smoke's Node TS type-stripping AND
// can never drag in the LLM flagger (flag-bash.ts) or the mode wiring. Spec §9:
// the permissions default is a static denylist flagged BY RULE — no LLM reviewer
// in the loop.
import { checkScaryBash } from '@bobble/harness/permissions';
// The SAME `tool_search` a solo agent gets — full-harness parity for corp roles.
// Value-imported from the zero-dependency `./tool-search` subpath (only a pi type
// + typebox), so it stays loadable under Node TS type-stripping and drags in none
// of the harness/pi barrel. A role starts with its curated tools ACTIVE, then can
// search the full registered corpus and activate what it needs mid-run.
import { registerToolSearch } from '@bobble/harness/tool-search';
import { binaryReadNote, commandAsPathNote, looksBinary } from '@bobble/harness/tools/binary-read';
import { wouldHang } from '@bobble/harness/tools/hang-guard';
// Zero-dependency subpath (no pi barrel) — see the note on writeSyntaxGate.
import {
  defaultRunSyntaxCheck,
  type RunSyntaxCheck,
  syntaxComplaint,
} from '@bobble/harness/tools/syntax-check';
import { truncateToolOutput } from '@bobble/harness/tools/tool-output-truncate';
import { autoThinkingBudget, REASONING_BUDGET_MESSAGE } from '@bobble/inference';
// TYPE-ONLY import of the pi SDK — erased at build, so it emits NO runtime code.
// `AuthStorage`/`ModelRegistry` double as VALUE constructors; they are pulled from
// the dynamic loader below at runtime, and named here only for the type positions
// (the `CorpModelHandle` shape + the `CorpModel` alias). The other value symbols
// (`createAgentSession`, `DefaultResourceLoader`, `SessionManager`, `SettingsManager`)
// are used as values ONLY, so they live solely on the dynamic loader.
import type {
  AuthStorage,
  BeforeProviderRequestEvent,
  ContextEvent,
  ExtensionAPI,
  ExtensionFactory,
  ModelRegistry,
  SessionStats,
  ToolCallEvent,
  ToolDefinition,
  ToolResultEvent,
  TurnEndEvent,
  TurnStartEvent,
} from '@mariozechner/pi-coding-agent';
import { compactionSettingsFor } from './compaction-settings';
import { cdDirBefore, shellWrites } from './shell-writes';

// ---------------------------------------------------------------------------
// LAZY pi-SDK loader — the boot-crash fix.
// ---------------------------------------------------------------------------

/**
 * Load the pi SDK via a cached dynamic `import()`. `@mariozechner/pi-coding-agent`
 * is ESM-only (`"type":"module"`, and its `exports` define ONLY the `import`
 * condition — NO `require`). The packaged electron-main bundle is CJS, so a STATIC
 * value import would compile to `require('@mariozechner/pi-coding-agent')`, which at
 * boot throws `ERR_PACKAGE_PATH_NOT_EXPORTED` → "App threw an error during load" →
 * NO WINDOW. A dynamic `import()` loads the ESM package from CJS at runtime instead
 * (Node supports `import()` from CJS), and the SDK stays EXTERNAL (never bundled).
 * The promise is cached so the module resolves once and is shared across every run.
 */
type PiModule = typeof import('@mariozechner/pi-coding-agent');
let _pi: Promise<PiModule> | undefined;
const loadPi = (): Promise<PiModule> => (_pi ??= import('@mariozechner/pi-coding-agent'));

// ---------------------------------------------------------------------------
// Sampling modes — the owner's qwen params, keyed by role behaviour.
// ---------------------------------------------------------------------------

/** The four owner-tuned qwen sampling profiles a role can run under. */
export type SamplingMode =
  | 'thinking-coding'
  | 'thinking-general'
  | 'instruct-general'
  | 'instruct-reasoning';

/** The exact generation params one sampling mode sends to the server. */
export interface SamplingParams {
  readonly temperature: number;
  readonly top_p: number;
  readonly top_k: number;
  readonly min_p: number;
  readonly presence_penalty: number;
  readonly repetition_penalty: number;
  /** DRY sequence-repetition penalty (the user anti-loop set). 0 multiplier = off. */
  readonly dry_multiplier: number;
  readonly dry_base: number;
  readonly dry_allowed_length: number;
  readonly dry_penalty_last_n: number;
}

/**
 * The DRY sampler settings shared by every role (the user, 2026-07-20): the targeted
 * anti-repetition/anti-loop tool. multiplier 1 (on), base 1.75 (>1.6), allowed
 * length 70 (short/structural repeats like `}`/`];` untouched), penalty last-n
 * 4096 (covers the last several reasoning + tool-use activities). Applied on top
 * of each role's temp/top-p/top-k so a role can loop-break without cranking temp.
 */
const DRY = {
  dry_multiplier: 1.0,
  dry_base: 1.75,
  dry_allowed_length: 70,
  dry_penalty_last_n: 4096,
} as const;

/**
 * The owner's qwen sampling params, verbatim. These are llama.cpp OpenAI-compat
 * extras (`top_k`/`min_p`/`repetition_penalty`/`dry_*` are non-standard) merged
 * onto the outgoing request body by the `before_provider_request` hook. top_k
 * widened to 50 (>40) and top_p tightened to 0.9 (<0.92) across the board — the
 * anti-repetition pool the user specified — with DRY layered on every profile.
 */
export const SAMPLING_MODES: Record<SamplingMode, SamplingParams> = {
  'thinking-general': {
    temperature: 1.0,
    top_p: 0.9,
    top_k: 50,
    min_p: 0.0,
    presence_penalty: 1.5,
    repetition_penalty: 1.0,
    ...DRY,
  },
  'thinking-coding': {
    // Coding keeps its deliberately-low temp for determinism; DRY (not temp) is
    // what breaks its repetition, so correctness isn't traded away.
    temperature: 0.6,
    top_p: 0.9,
    top_k: 50,
    min_p: 0.0,
    presence_penalty: 0.0,
    repetition_penalty: 1.0,
    ...DRY,
  },
  'instruct-general': {
    temperature: 0.7,
    top_p: 0.8,
    top_k: 50,
    min_p: 0.0,
    presence_penalty: 1.5,
    repetition_penalty: 1.0,
    ...DRY,
  },
  'instruct-reasoning': {
    temperature: 1.0,
    top_p: 0.9,
    top_k: 50,
    min_p: 0.0,
    presence_penalty: 1.5,
    repetition_penalty: 1.0,
    ...DRY,
  },
};

/**
 * Merge one sampling mode's params onto a provider request payload IN PLACE and
 * return it (the `before_provider_request` handler returns the payload to
 * replace it). Non-object payloads pass through untouched. Pure + unit-tested.
 */
export function applySamplingMode(payload: unknown, mode: SamplingMode): unknown {
  if (payload === null || typeof payload !== 'object') return payload;
  const p = payload as Record<string, unknown>;
  const params = SAMPLING_MODES[mode];
  p.temperature = params.temperature;
  p.top_p = params.top_p;
  p.top_k = params.top_k;
  p.min_p = params.min_p;
  p.presence_penalty = params.presence_penalty;
  p.repetition_penalty = params.repetition_penalty;
  // DRY sequence-repetition penalty (llama.cpp OpenAI-compat extras) — the
  // anti-loop set the user specified, carried on every corp role request.
  p.dry_multiplier = params.dry_multiplier;
  p.dry_base = params.dry_base;
  p.dry_allowed_length = params.dry_allowed_length;
  p.dry_penalty_last_n = params.dry_penalty_last_n;
  return p;
}

// ---------------------------------------------------------------------------
// Pure helpers for the context / step-cap / result-shaping hooks.
// ---------------------------------------------------------------------------

/** A minimal structural message shape the thinking-strip hook operates on. */
export interface StripMessage {
  readonly role?: string;
  readonly content?: unknown;
}

function isThinkingBlock(block: unknown): boolean {
  return (
    typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'thinking'
  );
}

/**
 * Strip prior `type:'thinking'` blocks from assistant messages (preserve-thinking
 * OFF): the model never re-reads its own scratchpad, which is a large part of why
 * the loop stops running away. Only strips when some non-thinking content remains
 * (never empties a message). Returns the rewritten list + how many blocks fell.
 * Pure + unit-tested.
 */
export function stripPriorThinking(messages: readonly StripMessage[]): {
  messages: StripMessage[];
  strippedBlocks: number;
} {
  let strippedBlocks = 0;
  const out = messages.map((m) => {
    if (m.role !== 'assistant' || !Array.isArray(m.content)) return m;
    const kept = m.content.filter((b) => !isThinkingBlock(b));
    const removed = m.content.length - kept.length;
    if (removed > 0 && kept.length > 0) {
      strippedBlocks += removed;
      return { ...m, content: kept };
    }
    return m;
  });
  return { messages: out, strippedBlocks };
}

/** A blocking decision from the step-cap, or `undefined` to allow the call. */
export interface StepCapBlock {
  readonly block: true;
  readonly reason: string;
}

/** The step-cap counter's live state (read after the run for `terminatedReason`). */
export interface StepCapCounter {
  /** Charge one tool call; returns a block decision once past `maxSteps`. Pass the
   * tool's name so the EXEMPT finishing tools are neither charged nor blocked. */
  charge(toolName?: string): StepCapBlock | undefined;
  /** How many calls have been charged. */
  readonly count: number;
  /** Whether the cap was ever hit. */
  readonly hit: boolean;
}

/** Tools that RECORD work rather than do more of it. Blocked past the cap like
 * anything else, but only after a small grace allowance — see {@link SAVE_GRACE}. */
export const SAVE_TOOLS = ['write', 'edit'] as const;

/** How many `write`/`edit` calls a role may still make after its budget runs out.
 * Enough to land the file it was in the middle of, not enough to resume working. */
export const SAVE_GRACE = 3;

/** How a role is told its budget ran out. Tools it can still reach are named,
 * because "stop" without "do this instead" leaves a small model with nowhere to
 * go — it re-tries the blocked call until the run dies. */
/**
 * WHAT RUNNING OUT SOUNDS LIKE.
 *
 * The user's framing, and it is better than a budget message: what an engineer that
 * has been heads-down too long actually needs is its manager putting a head
 * round the door — "status, ETA, what's going on down there?" — because that is
 * a question with a useful answer whether the work is nearly done, stuck, or
 * quietly building the wrong thing. A "budget exceeded" notice invites a
 * shrug; a check-in invites a report, and the report goes back up to somebody
 * who can redirect.
 *
 * Measured need: run 13 spent its last 1200 seconds with ZERO file writes while
 * an engineer resubmitted the same failing command three times. Nobody asked.
 */
export function checkInReason(spent: string, exempt: readonly string[], saveLeft = 0): string {
  const may =
    exempt.length > 0
      ? ` Reply by finishing (${exempt.join(', ')}) — not by carrying on.`
      : ` Stop calling tools and answer in text.`;
  const save =
    saveLeft > 0
      ? ` You can still write or edit ${saveLeft} more time${saveLeft === 1 ? '' : 's'} to save work already done.`
      : '';
  return (
    `MANAGER CHECKING IN — you have been at this for ${spent} without reporting back, so this ` +
    `call did not run. Where are you: what works, what does not, and how much longer? If you ` +
    `are stuck, or this is bigger than the brief, say so plainly — that is far more useful than ` +
    `another attempt.${save}${may}`
  );
}

export function stepCapReason(maxSteps: number, exempt: readonly string[], saveLeft = 0): string {
  const base = `step budget (${maxSteps} tool calls) reached — this call did not run`;
  const canSave =
    saveLeft > 0
      ? ` You may also still write or edit ${saveLeft} more time${saveLeft === 1 ? '' : 's'} — ` +
        `use that to SAVE work you have already done, not to start more.`
      : '';
  if (exempt.length === 0) {
    return `${base}.${canSave} Stop calling tools and reply in text: what works, what does not, what you need.`;
  }
  return (
    `${base}. You may still call: ${exempt.join(', ')}.${canSave} ` +
    `Finish if your work runs, otherwise say plainly what is ` +
    `blocking you. Do not retry the blocked tool.`
  );
}

/**
 * Count tool calls and refuse them past `maxSteps` (a hard stop on a model that
 * keeps calling tools forever). Pure closure — unit-tested. Default cap 20.
 *
 * WHY `exempt` EXISTS. Run 7 was lost to an engineer that made thirty-odd bash
 * calls inside a single message, rewriting the same file over and over to satisfy
 * a round-trip requirement that could not hold, and never reached the end of its
 * turn — so `submit_work` was never called, and nothing came back to the manager.
 * A budget fixes the grinding, but a budget that also blocks the FINISHING tools
 * just moves the dead end: the model is stopped with no legal way to report. So
 * the budget governs WORK (bash, read, …) while `submit_work` / `talk_to` stay
 * open forever. Running out of budget becomes a prompt to conclude.
 *
 * WHY `write`/`edit` GET A GRACE. Run 9, from the engineer's own thinking:
 *
 *     "I've hit my step budget 24 times. I need to finish by submitting my work.
 *      Let me create a simple test script that proves the converter works."
 *
 * It did exactly what the budget asked — and the `write` was blocked, because
 * only the communication tools were exempt. So "conclude" meant "conclude
 * empty-handed": it submitted with no test file, and the product gate refused it
 * for having nothing runnable, twice, while the file that would have satisfied
 * both sat unwritten in its context. The budget and the acceptance rule were
 * telling it opposite things.
 *
 * Saving is not working. A few `write`/`edit` calls stay available past the cap —
 * enough to land what is already in hand, not enough to start again.
 */
export function createStepCapCounter(
  maxSteps = 20,
  exempt: readonly string[] = [],
  saveGrace = SAVE_GRACE,
): StepCapCounter {
  let count = 0;
  let hit = false;
  let saved = 0;
  const free = new Set(exempt);
  const saves = new Set<string>(SAVE_TOOLS);
  return {
    charge(toolName?: string): StepCapBlock | undefined {
      if (toolName !== undefined && free.has(toolName)) return undefined;
      count += 1;
      if (count > maxSteps) {
        hit = true;
        // Landing work already done is not more work. Bounded, so the grace
        // cannot become a second budget.
        if (toolName !== undefined && saves.has(toolName) && saved < saveGrace) {
          saved += 1;
          return undefined;
        }
        return {
          block: true,
          reason: checkInReason(
            `${count} tool call${count === 1 ? '' : 's'}`,
            exempt,
            Math.max(0, saveGrace - saved),
          ),
        };
      }
      return undefined;
    },
    get count(): number {
      return count;
    },
    get hit(): boolean {
      return hit;
    },
  };
}

/**
 * The rule-based bash DENYLIST gate (spec §9). Returns a {@link StepCapBlock}
 * REFUSAL when a `bash` tool call's command matches the shared scary-bash
 * denylist ({@link checkScaryBash} — the SAME deterministic regex/substring rules
 * the solo agent uses, with NO LLM reviewer anywhere in the path), or `undefined`
 * to allow the call through untouched. Non-`bash` tools always pass. The `command`
 * is read from the bash tool's args (`input.command`); a missing/non-string
 * command degrades to the empty string (which the denylist treats as safe).
 *
 * Pure + synchronous (there is no model call — a returned decision is proof the
 * gate is rule-based) and unit-tested. Wired into `corpExt`'s `tool_call` handler
 * so EVERY corp role-agent that has `bash` (engineers, reviewers, CEO, consults)
 * is gated the same way, and the flagged command NEVER executes.
 */
/**
 * Refuse a `write` whose content does not parse — for CORP ROLES.
 *
 * THE GAP: the syntax fence has existed since run 3, in
 * `packages/harness/src/tools/sandbox-fs.ts`, and has never protected a single
 * corp role. It is registered by the harness EXTENSION that the main chat's pi
 * child loads; role agents are built with `createAgentSession` directly and get
 * pi's unfenced built-in `write`/`edit`. So the guard covered the one agent that
 * writes least and none of the four that write everything — "a guard on one door
 * is not a guard", again.
 *
 * MEASURED, run 15. The team produced 53 files and 4,709 lines that read
 * plausibly and do not compile:
 *   preload.js  `contextBridge.exposedInMainWorld('electronAPI' = {`
 *   main.js     `require('electron').api.context isolation = true;`
 *   images.py   invalid syntax at line 377
 *   video.py    an invisible `„` (U+201E) at line 447
 *   format_registry.py  unterminated string at line 224
 * Three of five Python files and two of the main JS files. `node --check` and
 * `python3 -m py_compile` both catch every one of them in milliseconds, and both
 * were installed and working on this machine the whole time.
 *
 * Blocking at `tool_call` means nothing reaches disk, which is the same contract
 * sandbox-fs offers ("Nothing was written"). `edit` is not covered here — its
 * result cannot be known before it runs — so it keeps the post-write rollback
 * path in sandbox-fs; this closes the larger hole, not every hole.
 */
export function writeSyntaxGate(
  toolName: string,
  input: unknown,
  run: RunSyntaxCheck,
): StepCapBlock | undefined {
  if (toolName !== 'write') return undefined;
  const arg = input as { path?: unknown; content?: unknown } | null;
  const file = typeof arg?.path === 'string' ? arg.path : '';
  const content = typeof arg?.content === 'string' ? arg.content : null;
  if (file === '' || content === null) return undefined;
  const complaint = syntaxComplaint(file, content, run);
  return complaint === null ? undefined : { block: true, reason: complaint };
}

export function bashDenylistGate(
  toolName: string,
  input: unknown,
  cwd?: string,
): StepCapBlock | undefined {
  if (toolName !== 'bash') return undefined;
  const command =
    input !== null &&
    typeof input === 'object' &&
    typeof (input as { command?: unknown }).command === 'string'
      ? (input as { command: string }).command
      : '';
  const reason = checkScaryBash(command);
  if (reason !== null) return { block: true, reason: `blocked by denylist: ${reason}` };
  // cwd so a relative script path in the command resolves to a real file.
  const hang = wouldHang(command, cwd);
  return hang !== null ? { block: true, reason: hang } : undefined;
}

/**
 * Commands that open a window and WAIT — the single most expensive failure this
 * harness has.
 *
 * FIVE runs died here, each a different spelling of the same mistake:
 * `godot --headless -e game`, a bare `godot --path .`, `godot --headless --path .`
 * without `--quit`. Each held its run hostage until the probe gave up — run 24
 * had built every scene and script the task asked for and then sat behind a
 * Godot window for twenty-two minutes.
 *
 * The per-call watchdog cannot save this: it is armed on `before_provider_request`
 * and cleared when that response arrives, so during a long TOOL call no timer is
 * armed at all. And the `timeout` shim only helps when the model remembers to
 * type it, which across five runs it did not once.
 *
 * So the gate refuses, and says what to run instead. Blocking is honest here —
 * the command genuinely cannot succeed in a headless harness, and the model gets
 * the correction immediately rather than after twenty minutes of nothing.
 */
// Moved to the shared package so the ORDINARY chat is gated too, not just corp
// roles — see tools/hang-guard.ts. Re-exported for existing importers; a bare
// `export ... from` would NOT bind the name for bashDenylistGate's own call.
export { wouldHang };

/**
 * A role that may RUN but may not WRITE — role separation made mechanical.
 *
 * The manager was given `bash` because without it, it used an engineer as a
 * remote terminal (nine "run this and paste the stderr" exchanges in run 15).
 * With it, on the user's real task, it wrote FOUR contracts to four engineers — good
 * ones, with owned files and acceptance commands — and then built the entire
 * product itself in the same turn: 52 bash calls, a GUI, an engine, an app
 * bundle, and an installer it ran against /Applications. Then it told the CEO
 * the product was "verified working", while every engineer it had briefed had
 * done nothing at all.
 *
 * Its prompt asked it not to. Prompts do not decide this; tools do — the fifth
 * time tonight. So the cut goes exactly where the role boundary is: it can run
 * anything, and it can write nothing. `shellWrites` finds the heredocs and
 * redirects; the refusal names the engineer's job so the next move is obvious.
 */
/** Where a run-only role IS allowed to write: its own scratch corner.
 *
 * Without this the rule is self-contradicting, and the simulation caught it
 * before a run did: the manager is told to test as an end user — "convert a real
 * file the way somebody actually would" — and every conversion writes a file. A
 * manager that cannot produce an output file cannot check anything, which is the
 * one thing it is for. So it may write in `.scratch/`, and nowhere else: the
 * product tree stays the engineers'. */
export const SCRATCH_DIR = '.scratch';

/** What a role is asked when its turn did work and said nothing (see promptOnce). */
export const SILENT_TURN_ASK =
  'You ended your turn without a reply, and whoever asked you is waiting on one. ' +
  'Reply now, in words and with no tool calls: what you did, what works (the ' +
  'command you ran and what it printed), and what is left.';

/**
 * The role's own corner: `.scratch/`, in any of the shapes an agent naturally
 * writes it — `.scratch/x`, `./.scratch/x`, or the absolute path, which is what
 * the workspace note hands out and therefore the one it will use.
 */
function inScratchPath(p: string): boolean {
  const norm = p.replace(/^\.\//, '');
  if (norm === SCRATCH_DIR || norm.startsWith(`${SCRATCH_DIR}/`)) return true;
  return norm.includes(`/${SCRATCH_DIR}/`) || norm.endsWith(`/${SCRATCH_DIR}`);
}

/**
 * Does a write land in the PROJECT — the tree the engineers own?
 *
 * A relative path does (the role runs in the project), and so does an absolute
 * one under it. A temp file, the user's home, `/dev/null` do not: a tester that
 * captures output in `/tmp/out.txt` is using the product, not building it.
 * MEASURED, corp run 5 of 2026-10-25: the tester and the visual specialist each
 * had `> /tmp/report_out.txt` refused as "writes … the product". Without a
 * `cwd` (older callers) every write counts, as before.
 */
export function writesIntoProject(target: string, cwd: string | undefined): boolean {
  if (cwd === undefined) return true;
  const expanded = target.startsWith('~/') ? path.join(os.homedir(), target.slice(2)) : target;
  if (!path.isAbsolute(expanded)) return true;
  const rel = path.relative(path.resolve(cwd), path.resolve(expanded));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function bashWriteGate(
  toolName: string,
  input: unknown,
  mayWrite: boolean,
  cwd?: string,
): StepCapBlock | undefined {
  if (mayWrite) return undefined;
  /*
   * THE FILE TOOLS COUNT TOO. This only ever inspected `bash`, which was enough
   * while the non-building roles had no file tools at all. They do now — every
   * role loads the app's whole tool surface, and `tool_search` can activate
   * anything in it — so the gate has to cover the direct route as well.
   *
   * MEASURED, the run that found this: the lead called `talk_to` once, then
   * `write` twice, and built the product itself; the manager spent its turn in
   * `tool_search` and never handed anything out. Four engineers sat unmessaged —
   * their session directories were never even created. The prompt told the lead
   * in capitals not to do this. Capability beat the prompt, which is the lesson
   * this codebase has now learned three times: role separation has to be enforced
   * by what a role CAN do, never by what it is told.
   */
  if (toolName === 'write' || toolName === 'edit') {
    const target = toolCallPath(input as RoleAgentToolCall['arguments']);
    if (target === undefined || inScratchPath(target) || !writesIntoProject(target, cwd)) {
      return undefined;
    }
    return {
      block: true,
      reason:
        `you tried to ${toolName} ${target}, which is the product — it did not run. ` +
        `Building it yourself is the one thing that wastes the team: you are one agent ` +
        `with one context, and while you edit, the people who could have built this in ` +
        `parallel are idle waiting to be asked. Send the work to an engineer instead — ` +
        `say what to build, which files they own, and what it must do. Your own file ` +
        `tools are for READING what comes back, and \`${SCRATCH_DIR}/\` is yours to ` +
        `write in freely.`,
    };
  }
  if (toolName !== 'bash') return undefined;
  const command =
    input !== null &&
    typeof input === 'object' &&
    typeof (input as { command?: unknown }).command === 'string'
      ? (input as { command: string }).command
      : '';
  /*
   * The path may arrive in any of the shapes an agent naturally writes, and every
   * one of them means the same directory: `.scratch/x`, `./.scratch/x`, or the
   * absolute path — which is the one the workspace note hands out, so it is the
   * one it will use. Matching only the bare prefix refused the manager access to
   * the corner it had just been told was its own.
   */
  /* Where each write LANDS: a relative path after `cd .scratch` is in the
     corner (cdDirBefore, shell-writes.ts). */
  const landsAt = (p: string): string => {
    if (cwd === undefined || path.isAbsolute(p) || p.startsWith('~/')) return p;
    const at = command.indexOf(p);
    return path.resolve(cdDirBefore(command, at < 0 ? command.length : at, cwd, os.homedir()), p);
  };
  const outside = shellWrites(command).filter((w) => {
    const where = landsAt(w.path);
    return !inScratchPath(where) && writesIntoProject(where, cwd);
  });
  if (outside.length === 0) return undefined;
  const names = outside.map((w) => w.path).join(', ');
  return {
    block: true,
    reason:
      `this command writes to ${names}, which is the product — it did not run. ` +
      `Write into \`${SCRATCH_DIR}/\` instead and it will work: that is your corner, for ` +
      `test inputs and converted outputs, so you can use the product like a user and see what ` +
      `it does. Everything else you can already do — run the product, run the tests, read an ` +
      `error. To CHANGE the product, message the engineer who owns that file with what to ` +
      `change and what you saw go wrong.`,
  };
}

/** One captured tool call the model made (esp. custom-tool / promotion calls). */
export interface RoleAgentToolCall {
  readonly name: string;
  /** The tool arguments (an object, or a raw JSON string for legacy shapes). */
  readonly arguments: Record<string, unknown> | string;
}

/** One file the role wrote (a `write`/`edit` tool call whose target now exists). */
export interface RoleAgentFile {
  readonly path: string;
  readonly bytes: number;
}

function argsRecord(args: RoleAgentToolCall['arguments']): Record<string, unknown> | undefined {
  if (typeof args === 'string') {
    try {
      const parsed: unknown = JSON.parse(args);
      return parsed !== null && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : undefined;
    } catch {
      return undefined;
    }
  }
  return args;
}

function toolCallPath(args: RoleAgentToolCall['arguments']): string | undefined {
  const rec = argsRecord(args);
  if (rec === undefined) return undefined;
  const raw = rec.path ?? rec.file_path;
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

/**
 * A write whose target CANNOT BE OPENED LATER is refused now, with the reason.
 *
 * The user, on a report a subagent wrote and handed back: "it just shows up blank in
 * the canvas sidebar… it was unable to be read or clicked on or viewed by me…
 * ensure even if paths are malformed or something it gets written somewhere /
 * reprompted to specify the path if there's error."
 *
 * The write PARSED and the +N counter climbed, so nothing looked wrong until the
 * file was wanted. Refusing at the moment of writing turns a mystery discovered
 * an hour later into a sentence the model can act on immediately — and unlike a
 * silent relocation (the bug this project already fixed once), the agent is told
 * where its file did NOT go.
 *
 * Deliberately NARROW. It rejects only paths that cannot name a real file — not
 * paths it merely dislikes — because a fence that second-guesses a legitimate
 * target is worse than no fence.
 */
export function unusableWritePath(target: string): string | undefined {
  const t = target.trim();
  if (t.length === 0) return 'the path is empty';
  // A trailing separator names a directory, not a file — this project has already
  // shipped a run whose "file" was a directory path with a dot on the end.
  if (/[/\\]$/.test(t)) return `"${target}" ends in a separator, so it names a folder, not a file`;
  if (/\n|\r/.test(target)) return 'the path contains a line break';
  // A path the model wrote as prose ("the file at src/x.ts") is not a path.
  if (/\s{2,}/.test(t) || /^[A-Za-z ]+ (at|in|to) /.test(t)) {
    return `"${target}" reads as a sentence rather than a path`;
  }
  if (t.endsWith('.')) return `"${target}" ends in a dot, which will not open`;
  return undefined;
}

/**
 * The refusal text for {@link unusableWritePath} — names the problem AND asks for
 * the one thing that fixes it, because a refusal the model cannot act on just
 * becomes a retry loop.
 */
export function unusablePathRefusal(toolName: string, _target: string, why: string): string {
  return (
    `The ${toolName} did NOT happen: ${why}. Nothing was written, and nothing was ` +
    `moved somewhere else — the file does not exist. Call ${toolName} again with an ` +
    `absolute path inside your workspace, naming the file you actually want ` +
    `(for example /path/to/workspace/report.md).`
  );
}

/** Collapse a shell command to a compact one-line summary for a live readout:
 * first non-blank line, whitespace squeezed, clipped to `max` chars. Pure. */
export function summarizeCommand(command: string, max = 60): string {
  const line =
    command
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? '';
  const squeezed = line.replace(/\s+/g, ' ');
  return squeezed.length > max ? `${squeezed.slice(0, max - 1)}…` : squeezed;
}

/** Recent-tail cap for a captured bash result (~8KB) — a noisy build streams a lot,
 * but the live terminal mirror only needs its tail, and the event must stay small. */
export const BASH_OUTPUT_CAP = 8 * 1024;

/** Join a tool result's content blocks into plain text (drops image blocks), then
 * clip to the last {@link BASH_OUTPUT_CAP} chars with a note. Pure; never throws. */
export function toolResultText(content: ToolResultEvent['content']): string {
  const joined = content.map((c) => (c.type === 'text' ? c.text : '')).join('');
  if (joined.length <= BASH_OUTPUT_CAP) return joined;
  const hidden = joined.length - BASH_OUTPUT_CAP;
  return `…(${hidden} earlier chars hidden)\n${joined.slice(-BASH_OUTPUT_CAP)}`;
}

/**
 * Extract the SHORT human arg summary + file path from a tool call's arguments at
 * the `tool_call` boundary, so the live transcript can name the ACTUAL work: a
 * web_search's query, a bash command summary, a grep pattern, a read's file. Pure
 * + best-effort — an unrecognized tool falls back to its most meaningful primary
 * arg (query / path / url / name), or nothing. The human VERB ("Searched the
 * web") is left to the coordination layer; this only surfaces the raw detail the
 * args carry. Never throws.
 */
/**
 * A coordination call's INPUT as prose — the same shape the main chat's reveal
 * uses ("To: engineer:1", "Kit: browser — to check the page renders", then the
 * body on its own lines), so a role chat and the CEO chat read identically.
 *
 * Only the corp comm tools produce anything here. A `bash` or `read` row is
 * already fully described by its `detail`, and dumping its raw args into an
 * expansion would be noise.
 */
export function corpArgsText(input: unknown): string | undefined {
  const rec = argsRecord(input as RoleAgentToolCall['arguments']);
  if (rec === undefined) return undefined;
  const s = (v: unknown): string | undefined =>
    typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
  const lines: string[] = [];
  const push = (label: string, v: unknown): void => {
    const t = s(v);
    if (t !== undefined) lines.push(`${label}: ${t}`);
  };
  push('To', rec.recipient);
  push('Specialist', rec.specialty);
  push('Testing', rec.what_you_will_test);
  push('Why a team', rec.reason);
  // request_test_tools — the user: "in that case what the tools it accessed were
  // for testting are". Each kit WITH the reason it was asked for.
  if (Array.isArray(rec.kits)) {
    for (const k of rec.kits) {
      if (typeof k === 'string') lines.push(`Kit: ${k}`);
      else if (k !== null && typeof k === 'object') {
        const kr = k as Record<string, unknown>;
        const why = s(kr.why);
        lines.push(`Kit: ${s(kr.kit) ?? '?'}${why !== undefined ? ` — ${why}` : ''}`);
      }
    }
  }
  if (Array.isArray(rec.divisions)) {
    for (const d of rec.divisions) {
      if (d === null || typeof d !== 'object') continue;
      const dr = d as Record<string, unknown>;
      const purpose = s(dr.purpose);
      lines.push(`Division: ${s(dr.name) ?? '?'}${purpose !== undefined ? ` — ${purpose}` : ''}`);
    }
  }
  const body = s(rec.message) ?? s(rec.request) ?? s(rec.plan_summary);
  if (lines.length === 0 && body === undefined) return undefined;
  if (body !== undefined) {
    if (lines.length > 0) lines.push('');
    lines.push(body);
  }
  return lines.join('\n');
}

/**
 * Push one activity record at a sink, best-effort. A misbehaving or absent sink
 * can never break the agent loop — this is a diagnostic channel, not a
 * dependency. Shared so every emit site has the same guarantee.
 */
export function safeEmit(
  sink: ((record: RoleAgentActivity) => void) | undefined,
  record: RoleAgentActivity,
): void {
  if (sink === undefined) return;
  try {
    sink(record);
  } catch {
    // a misbehaving sink can never break the agent loop
  }
}

/** The node a message went to, so its row can open that role's chat. */
export function corpRecipient(toolName: string, input: unknown): string | undefined {
  const rec = argsRecord(input as RoleAgentToolCall['arguments']);
  const to = rec?.recipient;
  if (typeof to === 'string' && to.trim().length > 0) return to.trim();
  // The merged CEO→manager channel names no recipient — it has exactly one.
  return toolName === 'talk_to_manager' || toolName === 'create_production_hierarchy'
    ? 'manager'
    : undefined;
}

export function toolCallDetail(
  toolName: string,
  input: unknown,
): { detail?: string; path?: string } {
  const rec = argsRecord(input as RoleAgentToolCall['arguments']) ?? {};
  const s = (v: unknown): string | undefined =>
    typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
  const path = toolCallPath(input as RoleAgentToolCall['arguments']);
  switch (toolName) {
    case 'read':
    case 'cat':
    case 'view':
      return path !== undefined ? { path, detail: path } : {};
    case 'web_search':
    case 'search':
    case 'search_web': {
      const q = s(rec.query) ?? s(rec.q);
      return q !== undefined ? { detail: q } : {};
    }
    case 'web_fetch':
    case 'fetch': {
      const u = s(rec.url) ?? s(rec.href) ?? s(rec.link);
      return u !== undefined ? { detail: u } : {};
    }
    case 'bash':
    case 'shell':
    case 'run':
    case 'exec': {
      const cmd = s(rec.command) ?? s(rec.cmd) ?? s(rec.script);
      return cmd !== undefined ? { detail: summarizeCommand(cmd) } : {};
    }
    case 'grep':
    case 'find':
    case 'glob':
    case 'rg': {
      const pat = s(rec.pattern) ?? s(rec.query) ?? s(rec.q);
      return pat !== undefined ? { detail: pat } : {};
    }
    default: {
      const prim = s(rec.query) ?? s(rec.q) ?? path ?? s(rec.url) ?? s(rec.name) ?? s(rec.title);
      return prim !== undefined ? { detail: prim } : {};
    }
  }
}

/**
 * Shape the files-written result from captured `write`/`edit` tool calls, using
 * an injected `statBytes` (so it is pure + unit-testable from mock events). The
 * path is resolved against `cwd`; a call whose target cannot be stat'd is
 * dropped; the last write to a path wins. Reported paths stay as the model
 * addressed them (relative to `cwd` when relative).
 */
export function collectFilesWritten(
  calls: readonly RoleAgentToolCall[],
  statBytes: (absPath: string) => number | undefined,
  cwd: string,
): RoleAgentFile[] {
  const byPath = new Map<string, number>();
  for (const call of calls) {
    if (call.name !== 'write' && call.name !== 'edit') continue;
    const rel = toolCallPath(call.arguments);
    if (rel === undefined) continue;
    const abs = path.isAbsolute(rel) ? rel : path.join(cwd, rel);
    const bytes = statBytes(abs);
    if (bytes === undefined) continue;
    byPath.set(rel, bytes);
  }
  return [...byPath.entries()].map(([p, bytes]) => ({ path: p, bytes }));
}

/**
 * Build a LIVE {@link RoleAgentActivity} `file-write` record from a finished
 * `write`/`edit` tool execution — the moment the file exists, so the situation
 * room can light the map MID-work. Returns `undefined` for a non-file tool or a
 * call with no target path. Pure aside from the injected `statBytes` (so it is
 * unit-testable from mock events): the path is reported AS the model addressed it
 * (relative to `cwd` when relative — that IS the product-tree slot), the byte
 * size is stat'd off `cwd`, and `linesAdded` is counted from the write content
 * when present. Never throws.
 */
/**
 * The file-writes a `bash` call performed — heredocs, redirects, `tee`, and
 * python heredocs that open files. Reported exactly like a `write` tool call,
 * because that is what they are.
 *
 * Run 19's manager built an entire product with `cat > converter.py << 'EOF'`
 * and the run recorded `files: []` for every agent. A shell is how people write
 * files; a ledger that only counts the tool call is a ledger that can be walked
 * around without meaning to.
 */
export function shellWriteActivities(
  toolName: string,
  args: unknown,
  cwd: string,
  statBytes: (absPath: string) => number | undefined,
): RoleAgentActivity[] {
  if (toolName !== 'bash') return [];
  const rec = argsRecord(args as RoleAgentToolCall['arguments']);
  const command = typeof rec?.command === 'string' ? rec.command : undefined;
  if (command === undefined) return [];
  return shellWrites(command).map((w) => {
    const abs = path.isAbsolute(w.path) ? w.path : path.join(cwd, w.path);
    const bytes = statBytes(abs);
    return {
      kind: 'file-write' as const,
      toolName: w.append ? 'bash(append)' : 'bash',
      path: w.path,
      ...(bytes !== undefined ? { bytes } : {}),
      // A heredoc's body, on the same field the tool writes use, so a file
      // written by shell streams into the live canvas exactly like one written
      // by `write`. Previously this carried no text at all and the tab opened
      // blank on the most common write path in a corp run.
      ...(w.body !== undefined ? { text: w.body, linesAdded: w.body.split('\n').length } : {}),
    };
  });
}

export function fileWriteActivity(
  toolName: string,
  args: unknown,
  cwd: string,
  statBytes: (absPath: string) => number | undefined,
  readText?: (absPath: string) => string | undefined,
): RoleAgentActivity | undefined {
  if (toolName !== 'write' && toolName !== 'edit') return undefined;
  const rec = argsRecord(args as RoleAgentToolCall['arguments']);
  const rel = toolCallPath(args as RoleAgentToolCall['arguments']);
  if (rel === undefined) return undefined;
  const abs = path.isAbsolute(rel) ? rel : path.join(cwd, rel);
  const bytes = statBytes(abs);
  // The new file body, when the write tool carried it (write: `content`; edit:
  // the replacement text) — used only for the live +N line readout.
  const body =
    rec !== undefined
      ? typeof rec.content === 'string'
        ? rec.content
        : typeof rec.new_text === 'string'
          ? rec.new_text
          : typeof rec.text === 'string'
            ? rec.text
            : undefined
      : undefined;
  /*
   * AN EDIT IS NOT ITS REPLACEMENT TEXT. `write` carries the whole file, so its
   * body is the file; `edit` carries only the fragment it swapped in, and
   * threading that to the live canvas rendered a snippet where the document
   * should be. Read the file back so "live edit" shows the file the edit
   * produced. Falls back to the fragment when the read is unavailable — a
   * fragment beats nothing, and nothing is what a blank pane says.
   */
  const settled = toolName === 'edit' ? readText?.(abs) : undefined;
  const liveBody = settled ?? body;
  const linesAdded = body !== undefined ? body.split('\n').length : undefined;
  return {
    kind: 'file-write',
    toolName,
    path: rel,
    ...(bytes !== undefined ? { bytes } : {}),
    ...(linesAdded !== undefined ? { linesAdded } : {}),
    // Carry the WHOLE written body on the record's generic `text` field (the
    // structured-write completion has the full file) so coordination can thread it
    // to the live file canvas — the tab renders the ACTUAL content, not a blank
    // peek. Reuses the existing field; no new activity shape.
    ...(liveBody !== undefined ? { text: liveBody } : {}),
  };
}

/** Why the role-agent run ended. */
export type RoleTerminatedReason = 'stop' | 'step-cap' | 'timeout' | 'error';

/**
 * Collapse the backstop flags into one terminal reason. Timeout wins (an abort
 * usually also surfaces a prompt error), then the step-cap, then a genuine
 * error, else a clean stop. Pure + unit-tested.
 */
export function deriveTerminatedReason(flags: {
  timedOut: boolean;
  stepCapHit: boolean;
  promptError: boolean;
}): RoleTerminatedReason {
  if (flags.timedOut) return 'timeout';
  if (flags.stepCapHit) return 'step-cap';
  if (flags.promptError) return 'error';
  return 'stop';
}

/**
 * The LIVE-activity records to emit when a run ends ABNORMALLY — a per-call
 * network abort / watchdog timeout ({@link timedOut}) or a thrown/aborted prompt
 * ({@link promptError}). A hung/aborted/errored call CUTS the model stream, so the
 * provider's `thinking_end` / `text_end` / `turn_end` never fire and the pane's
 * live line (a "Thinking…" block or a streaming message) would stay frozen
 * `streaming:true` until the whole task ends. Emitting a synthetic `turn-end`
 * settles any OPEN streaming line for the node — exactly the record a clean
 * `turn_end` emits, which the coordination layer maps to `closeStream` (its live
 * flag off). Fabricates NO content. Returns [] on a clean stop (the real end
 * events already settled the line). Pure + unit-tested. */
export function settleActivitiesOnEnd(flags: {
  readonly promptError: boolean;
  readonly timedOut: boolean;
}): RoleAgentActivity[] {
  return flags.promptError || flags.timedOut ? [{ kind: 'turn-end' }] : [];
}

/** A minimal structural message shape for turn/token roll-ups. */
interface UsageMessage {
  readonly role?: string;
  readonly usage?: { readonly output?: number };
}

/** Count assistant turns in the final message list. Pure. */
export function countAssistantTurns(messages: readonly UsageMessage[]): number {
  return messages.filter((m) => m.role === 'assistant').length;
}

/**
 * The largest single-turn output-token count across assistant turns — the
 * runaway detector (the smoke asserts this stays well under the context). Pure.
 */
export function maxTurnOutputTokens(messages: readonly UsageMessage[]): number {
  let max = 0;
  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    const out = m.usage?.output ?? 0;
    if (out > max) max = out;
  }
  return max;
}

// ---------------------------------------------------------------------------
// createCorpModelProvider — the in-process keyless local provider + model.
// ---------------------------------------------------------------------------

/** A resolved corp model + the registry/auth it lives in, passed to runs. */
export interface CorpModelHandle {
  readonly registry: ModelRegistry;
  readonly auth: AuthStorage;
  readonly model: CorpModel;
}

/** The concrete resolved-model type, derived without importing pi-ai directly. */
type CorpModel = NonNullable<ReturnType<ModelRegistry['find']>>;

/** Config for {@link createCorpModelProvider}. */
export interface CorpModelProviderConfig {
  /** OpenAI-compat base URL ending in `/v1` (the local llama-server). */
  readonly baseUrl: string;
  /** The served model id. */
  readonly model: string;
  /** Context window to advertise (default 16384, matching the corp server). */
  readonly contextWindow?: number;
  /** Max output tokens to advertise (default 8192). */
  readonly maxTokens?: number;
  /**
   * Whether the server can read an image (llm-main's getInferenceVisionReady).
   * It was always registered `['text']`, so every role on a model that SEES was
   * told "Current model does not support images" and could not look at what it
   * built. Absent: text only, as before.
   */
  readonly vision?: boolean;
  /**
   * INJECTABLE fetch (tests only). Threaded into `createLlamaCppStream`'s
   * `deps.fetchImpl` so a unit test can feed a mock SSE `ReadableStream` (and
   * capture the outgoing request body) without a live llama-server. Absent → the
   * provider's default global `fetch` (production).
   */
  readonly fetchImpl?: typeof fetch;
}

/** The tools whose output a role sees cut to head and tail (the chat's set). */
const ROLE_TRUNCATE_TOOLS = new Set(['bash', 'grep', 'find', 'ls']);

/**
 * A role's tool result as the model should read it, or undefined to leave it
 * as it is (see the tool_result hook in runRoleAgent). Pure.
 */
export function roleResultContent<C extends { type: string; text?: string }>(
  toolName: string,
  input: unknown,
  content: readonly C[],
  isError: boolean,
): { content: C[] } | undefined {
  /*
   * A COMMAND HANDED TO `read`, ANSWERED AS ONE — here, because the manager
   * is the role that does not load the harness extension (see mesh-host's
   * additionalExtensionPaths), so the harness's own check at the call never
   * reaches it. And it is the one role with no shell. MEASURED, corp run 3 of
   * 2026-10-25: `read "command -v godot"` came back a bare ENOENT.
   */
  if (toolName === 'read' && isError) {
    const p = (input as { path?: unknown } | undefined)?.path;
    const note = typeof p === 'string' ? commandAsPathNote(p, () => false) : null;
    if (note !== null) return { content: [{ type: 'text', text: note } as unknown as C] };
    return undefined;
  }
  if (toolName === 'read' && !isError) {
    const text = content.map((c) => (c.type === 'text' ? (c.text ?? '') : '')).join('');
    if (looksBinary(text)) {
      const p = (input as { path?: unknown } | undefined)?.path;
      const note = binaryReadNote(typeof p === 'string' ? p : '', text.length);
      return { content: [{ type: 'text', text: note } as unknown as C] };
    }
    return undefined;
  }
  if (!ROLE_TRUNCATE_TOOLS.has(toolName)) return undefined;
  let changed = false;
  const next = content.map((c) => {
    if (c.type !== 'text' || c.text === undefined) return c;
    const cut = truncateToolOutput(c.text);
    if (!cut.truncated) return c;
    changed = true;
    return { ...c, text: cut.text };
  });
  return changed ? { content: next } : undefined;
}

/** The registered provider name — corp-local, distinct from the app provider. */
export const CORP_LOCAL_PROVIDER = 'corp-local';

/**
 * The pi `api` the corp's `streamSimple` registers under. DISTINCT from the app's
 * `llamacpp-stream` (provider-llamacpp/index.ts) on purpose: pi-ai's api registry is
 * a MODULE-GLOBAL `Map` keyed by the `api` string (last-write-wins), so reusing
 * `llamacpp-stream` here could clobber the normal chat's handler if both ever share
 * a process. A unique id binds the corp's handler to ONLY the corp's model.
 */
export const CORP_LOCAL_API = 'corp-local-stream';

const DEFAULT_CONTEXT_WINDOW = 16384;
const DEFAULT_MAX_TOKENS = 8192;

/**
 * Build a fresh in-memory {@link AuthStorage} + {@link ModelRegistry} and register
 * a keyless `corp-local` provider against `baseUrl`, then resolve the model.
 *
 * The provider runs provider-llamacpp's custom `streamSimple` ({@link
 * createLlamaCppStream}) — the SAME tool-call repair ladder the normal chat uses, so
 * a call the model writes as raw `<tool_call>` XML in its content is salvaged (RUNG 0)
 * into a STRUCTURED, executed call instead of rendering as inert text. It registers
 * under a DISTINCT api ({@link CORP_LOCAL_API}) so it can never clobber the app's
 * `llamacpp-stream` handler in pi-ai's module-global api registry.
 *
 * The owner's per-purpose sampling AND the per-call hang watchdog are NOT lost: they
 * still ride `corpExt`'s `before_provider_request` / `after_provider_response` hooks
 * (see {@link runRoleAgent}), which `createLlamaCppStream` now fires via pi's
 * `onPayload` / `onResponse` seam — so sampling is merged onto the outgoing body and
 * the watchdog is armed/disarmed exactly as before, per SESSION (concurrency-safe;
 * each role's session carries its own hooks). The model keeps `apiKey:'none'` keyless
 * auth and `compat.thinkingFormat:'qwen-chat-template'`.
 */
export async function createCorpModelProvider(
  config: CorpModelProviderConfig,
): Promise<CorpModelHandle> {
  const { AuthStorage, ModelRegistry } = await loadPi();
  const auth = AuthStorage.inMemory();
  const registry = ModelRegistry.create(auth);
  registry.registerProvider(CORP_LOCAL_PROVIDER, {
    baseUrl: config.baseUrl,
    apiKey: 'none',
    // Stock `openai-completions` handler (in pi-ai, loaded via pi-coding-agent).
    // NB the RUNG-0 tool-call EXECUTION repair (provider-llamacpp/createLlamaCppStream)
    // was reverted: bundling provider-llamacpp (source-only, ESM) into the CJS main
    // dead-ended pi-ai at runtime (empty turns). Tool-call-as-text still renders as a
    // proper activity via the renderer-side reconstruction; execution-repair needs a
    // runtime-viable approach (deferred).
    api: 'openai-completions',
    models: [
      {
        id: config.model,
        name: 'Corp Local',
        reasoning: true,
        input: config.vision === true ? ['text', 'image'] : ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: config.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
        maxTokens: config.maxTokens ?? DEFAULT_MAX_TOKENS,
        compat: { thinkingFormat: 'qwen-chat-template' },
      },
    ],
  });
  // Belt-and-suspenders for the keyless streamFn (the SDK still resolves a request
  // key via getApiKeyAndHeaders before dispatching, even when the endpoint needs none).
  auth.setRuntimeApiKey(CORP_LOCAL_PROVIDER, 'none');
  const model = registry.find(CORP_LOCAL_PROVIDER, config.model);
  if (model === undefined) {
    throw new Error(
      `createCorpModelProvider: model "${config.model}" not found after registering ${CORP_LOCAL_PROVIDER}`,
    );
  }
  return { registry, auth, model };
}

// ---------------------------------------------------------------------------
// runRoleAgent — run one role as a scoped AgentSession.
// ---------------------------------------------------------------------------

/** The inputs to one role-agent run. */
/**
 * How much of a project's instruction files a corp role will carry.
 *
 * Every role pays this out of a window that is already tight, so it is capped
 * rather than trusted. A truncated instruction beats a role with no room to
 * work, and the truncation says so rather than ending mid-sentence.
 */
const ROLE_INSTRUCTIONS_MAX_CHARS = 4000;

/**
 * The project's own AGENTS.md chain, as a block to append to a role's prompt.
 *
 * Null when there is nothing — an empty header would read as an instruction
 * that the project has no instructions.
 */
async function readProjectInstructions(cwd: string): Promise<string | null> {
  let files: Array<{ path: string; content: string }>;
  try {
    // Through the cached dynamic loader: a STATIC value import of the ESM-only
    // SDK compiles to `require()` in the CJS main bundle and kills boot before
    // a window exists. See `loadPi`.
    const { loadProjectContextFiles } = await loadPi();
    files = loadProjectContextFiles({ cwd, agentDir: path.join(os.homedir(), '.pi', 'agent') });
  } catch {
    return null;
  }
  if (files.length === 0) return null;
  let body = files.map((f) => `# ${f.path}\n\n${f.content.trim()}`).join('\n\n');
  if (body.length > ROLE_INSTRUCTIONS_MAX_CHARS) {
    body = `${body.slice(0, ROLE_INSTRUCTIONS_MAX_CHARS)}\n\n[…truncated]`;
  }
  return `PROJECT INSTRUCTIONS. The user wrote these down for this project; they apply to your work here.\n\n${body}`;
}

export interface RoleAgentConfig {
  /** The corp turn this role plays (or a free-form label). Recorded, not routed. */
  readonly purpose: CorpTurnPurpose | string;
  /** The role's system prompt (the resource loader's base system prompt). */
  readonly systemPrompt: string;
  /** The task/contract the role is asked to do (the first user turn). */
  readonly userPrompt: string;
  /** Built-in tool allowlist (e.g. `['read','write','edit','bash','grep','find','ls']`). */
  readonly tools: string[];
  /** Extra SDK custom tools (e.g. a promotion tool) registered for this run. */
  readonly customTools?: ToolDefinition[];
  /** The per-run workspace root (produced files land here). */
  readonly cwd: string;
  /**
   * Messages that arrived for this role while it was mid-turn, taken (and
   * cleared) at each tool result and added to it — see the tool_result hook.
   * Empty string: nothing waiting.
   */
  readonly waitingMessages?: () => string;
  /** Whether the role runs with model "thinking" on. */
  readonly thinking: boolean;
  /** Which owner-tuned sampling profile to send every turn. */
  readonly samplingMode: SamplingMode;
  /** Optional per-turn output cap (sent as `max_tokens`/`max_completion_tokens`). */
  readonly maxTokens?: number;
  /** Optional budget on WORK tool calls PER MESSAGE. UNSET → unbounded: the role
   * runs until it stops on its own. That was the run-7 failure — an engineer made
   * thirty-odd bash calls inside one message and never reached the end of its turn,
   * so it never submitted and the manager never heard back. Set this together with
   * {@link freeTools} so running out of budget pushes the role to CONCLUDE rather
   * than simply stopping it dead. */
  readonly maxSteps?: number;
  /** Tools the budget never charges and never blocks — the ways a role FINISHES
   * (`submit_work`, `talk_to`). See {@link createStepCapCounter}. */
  readonly freeTools?: readonly string[];
  /** May this role create or change files? Default true. `false` makes a role
   * run-only: bash still works, but a command that writes is refused. */
  readonly mayWriteFiles?: boolean;
  /** Injected syntax runner (tests). Default: the real spawnSync parser. */
  readonly runSyntaxCheck?: RunSyntaxCheck;
  /** Per-individual-CALL network-abort (spec §197): the max time ONE provider HTTP
   * request may take to return a response before it is treated as a hung socket and
   * aborted (degraded to empty). This is a network-hang guard on a SINGLE request —
   * NOT a limit on how long or how much the agent works; a responding request clears
   * it immediately, and the agent then streams/works freely. Default 10 minutes. */
  readonly perCallTimeoutMs?: number;
  /**
   * BUMP-TO-CONTINUE (spec "Run safety & budgets" — the completeness backstop). When
   * set, after the agent's `prompt` loop ends, {@link BumpConfig.nextPrompt} is asked
   * whether to RE-PROMPT the SAME session to continue (returning the user turn to
   * append) or to stop (returning `undefined` — a terminal decision was reached),
   * bounded to {@link BumpConfig.maxBumps} re-prompts. This prevents a PREMATURE stop
   * (an engineer that quit without producing its deliverable); it is NOT a per-agent
   * work cap. Absent → the session runs once, exactly as before. */
  readonly bump?: BumpConfig;
  /**
   * Extra pi extension factories to install alongside the built-in `corpExt`
   * (sampling + thinking-strip + tool capture). The seam uses this to register the
   * web-tools extension (web_search / web_fetch) for the CEO vision turn — the
   * tools still only fire when their names are in {@link RoleAgentConfig.tools}, so
   * a role without them in its allowlist can never call them. Absent → just corpExt.
   */
  readonly extensionFactories?: ExtensionFactory[];
  /**
   * Extension PACKAGES to load into this role's session — the same dirs the chat's
   * pi child loads via `-e`, so a subagent's tool surface is the chat's tool
   * surface rather than a hand-picked subset.
   *
   * The user: "why don't we treat each subagent as a new individual chat exactly the
   * same, allowing the same tools". Before this, the corp seam injected two
   * registrars (web + browser) and everything else a role's allowlist named —
   * `mcp_call`, the connectors, generation — resolved to nothing. Two tool
   * surfaces meant every parity bug had to be found and fixed twice.
   */
  readonly additionalExtensionPaths?: readonly string[];
  /**
   * LIVE ACTIVITY sink (spec §11). When set, `corpExt` forwards this run's pi
   * lifecycle events as neutral {@link RoleAgentActivity} records the MOMENT they
   * happen: `turn-start`/`turn-end` (the per-turn node pulse) and, on each finished
   * `write`/`edit`, a `file-write` (the mid-work file-touch). Best-effort — a
   * throwing sink is swallowed so it can never break the run. Absent → nothing
   * streams (unchanged behaviour). */
  readonly onActivity?: (record: RoleAgentActivity) => void;
  /**
   * Full-harness parity (the user 2026-07-20): when true (the DEFAULT), the role gets
   * the same `tool_search` a solo agent has. Its {@link RoleAgentConfig.tools} +
   * customTools become the INITIAL ACTIVE set, but the whole registered corpus
   * (all builtins + extension tools) stays discoverable, so the role can
   * `tool_search` and activate anything it needs mid-run instead of being boxed
   * into a hard allowlist. Set false (tests / a deliberately sandboxed role) to
   * keep the old hard-allowlist behaviour. */
  readonly enableToolSearch?: boolean;
}

/** The name of the tool-search tool (matches {@link registerToolSearch}'s default). */
export const TOOL_SEARCH_NAME = 'tool_search';

/**
 * The INITIAL active tool set for a role: its curated tools, plus `tool_search`
 * when enabled (default). Pure — the single source of truth the session narrows
 * to after creation, and the unit-test seam for the parity change.
 */
export function roleActiveTools(tools: readonly string[], enableToolSearch = true): string[] {
  const active = [...tools];
  if (enableToolSearch && !active.includes(TOOL_SEARCH_NAME)) active.push(TOOL_SEARCH_NAME);
  return active;
}

/** The BUMP-TO-CONTINUE policy for a run (see {@link RoleAgentConfig.bump}). */
export interface BumpConfig {
  /** Max times the SAME session is re-prompted to continue (spec bound: 2). */
  readonly maxBumps: number;
  /** Given the run's current final assistant text, return the user turn to append to
   * CONTINUE the same session, or `undefined` to stop (deliverable present, or a
   * terminal "unfulfillable" decision).
   *
   * MAY BE ASYNC. The evidence stapled to a bump is not always something we
   * already know: a blind critic has to actually go and run the product before it
   * can say anything, which is a model call. Awaiting a plain string is free, so
   * synchronous implementations are unaffected. */
  readonly nextPrompt: (ctx: {
    readonly finalText: string;
  }) => string | undefined | Promise<string | undefined>;
}

/** The recorded terminal state of one role-agent run. */
export interface RoleAgentResult {
  /** The final assistant text (empty string when there is none). */
  readonly finalText: string;
  /** Files the role wrote, via its `write`/`edit` tool calls. */
  readonly filesWritten: readonly RoleAgentFile[];
  /** Every tool call the role made (esp. custom-tool / promotion calls). */
  readonly toolCalls: readonly RoleAgentToolCall[];
  /** Session stats (`session.getSessionStats()`), or undefined if unavailable. */
  readonly stats: SessionStats | undefined;
  /** How many assistant turns ran. */
  readonly turns: number;
  /** BUMP-TO-CONTINUE: how many times the SAME session was re-prompted to continue
   * after ending without its deliverable (0 when none / no bump policy). */
  readonly bumps: number;
  /** Largest single-turn output tokens (the runaway detector). */
  readonly maxTurnOutputTokens: number;
  /** Why the run ended. */
  readonly terminatedReason: RoleTerminatedReason;
  /**
   * Stop reason of the role's LAST assistant turn (`'length'` when it was cut
   * off at the output cap, `'stop'`/`'toolUse'` otherwise).
   *
   * Exposed because the caller was GUESSING. mesh-host answered every empty
   * reply with "ran out of steps after N tool calls" — a cause it had never
   * observed, and one that cannot happen in a mesh run at all (nothing
   * configures a step cap). The real cause, measured repeatedly, is `length`.
   */
  readonly lastStopReason: string | undefined;
  /** How many provider requests the sampling hook stamped (proof it fired). */
  readonly samplingCalls: number;
  /** The sampling params the hook last sent (proof of what the server saw). */
  readonly sentSampling: SamplingParams | undefined;
}

const DEFAULT_PER_CALL_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * The SESSION-scoped half of {@link RoleAgentConfig} — everything that describes
 * WHO this role is, as opposed to what it is being asked right now.
 *
 * The split exists so a role can be a PERSON rather than a series of strangers.
 * Until now every turn built a whole new AgentSession, so an engineer talked to
 * twice had no idea it had ever been talked to once; the mesh papered over that
 * by replaying an 8,000-character transcript tail into a fresh prompt. With the
 * session kept open, the second message is simply the next thing said to someone
 * who was already in the room — full history, real KV reuse, its own tool calls
 * still in context.
 */
export type RoleSessionConfig = Omit<RoleAgentConfig, 'userPrompt' | 'bump' | 'onActivity'> & {
  /**
   * Where this role's conversation is stored.
   *  - a PATH to an existing session file → resume it (the role remembers);
   *  - a directory + `create` → a new persisted session in that directory;
   *  - omitted → in-memory, discarded on dispose (tests, one-shot callers).
   */
  readonly session?:
    | { readonly kind: 'resume'; readonly file: string }
    | { readonly kind: 'create'; readonly dir: string };
};

/** What changes from one turn to the next on a live role session. */
export interface RoleTurnOptions {
  readonly bump?: BumpConfig;
  readonly onActivity?: (record: RoleAgentActivity) => void;
  readonly maxSteps?: number;
  /** Tools the budget never charges and never blocks — the ways a role FINISHES
   * (`submit_work`, `talk_to`). See {@link createStepCapCounter}. */
  readonly freeTools?: readonly string[];
  /** May this role create or change files? Default true. `false` makes a role
   * run-only: bash still works, but a command that writes is refused. */
  readonly mayWriteFiles?: boolean;
  /** Injected syntax runner (tests). Default: the real spawnSync parser. */
  readonly runSyntaxCheck?: RunSyntaxCheck;
}

/** A role session that stays OPEN between turns. */
export interface OpenRoleSession {
  /** Say something to this role and wait for it to finish responding. */
  prompt(userPrompt: string, options?: RoleTurnOptions): Promise<RoleAgentResult>;
  /** The session file backing this role, or undefined when in-memory. */
  readonly sessionFile: string | undefined;
  /** How full this role's context is (0..100), when readable. */
  contextPercent(): number | undefined;
  /**
   * Cut this role's turn short RIGHT NOW.
   *
   * The mesh's own abort only refuses NEW talks — it cannot reach inside an
   * agent that is already mid-turn, and an agent loop is deliberately unbounded
   * (it runs until it submits). MEASURED: a tester specialist churned for three
   * more turns after the run's budget was spent, writing a new differently-named
   * test file each time. Something has to be able to reach in.
   */
  abort(): void;
  /**
   * Make more tools ACTIVE in this open session, from its next model call on —
   * inside the turn under way too, the way tool_search activates what it finds.
   * False when the session was opened with a hard allowlist and cannot take
   * them. Optional so a stand-in session (tests) need not have it.
   */
  addTools?(names: readonly string[]): boolean;
  /** Close the session and clean up its agent dir. */
  dispose(): void;
}

/** Per-TURN mutable state the session's extension writes through. Reset on every
 * prompt so one turn's tool calls and timings never leak into the next. */
interface TurnState {
  toolCalls: RoleAgentToolCall[];
  onActivity: ((record: RoleAgentActivity) => void) | undefined;
  stepCap: ReturnType<typeof createStepCapCounter> | undefined;
  samplingCalls: number;
  sentSampling: SamplingParams | undefined;
  callTimedOut: boolean;
  /** Stop reason of the most recent assistant message, so the prompt loop can
   * tell a turn that ran out of OUTPUT budget from one that finished. */
  lastStopReason: string | undefined;
  /**
   * The text of this turn's most recent assistant message, as it ended — the
   * turn's reply. Read from the event, not from the session afterwards: pi can
   * compact at the end of a turn, and the context it rebuilds does not yet hold
   * the newest message, so `getLastAssistantText()` returned the turn BEFORE's
   * reply, or nothing. MEASURED, corp run 6 of 2026-10-25: every engineer reply
   * reached the manager one job late — job A came back "ended its turn without
   * writing a reply" over a 1,908-character answer, and job B came back with
   * job A's.
   */
  lastAssistantText: string | undefined;
}

function newTurnState(
  options: RoleTurnOptions,
  fallbackSteps?: number,
  fallbackFree?: readonly string[],
): TurnState {
  const steps = options.maxSteps ?? fallbackSteps;
  const free = options.freeTools ?? fallbackFree ?? [];
  return {
    toolCalls: [],
    onActivity: options.onActivity,
    stepCap: steps !== undefined ? createStepCapCounter(steps, free) : undefined,
    samplingCalls: 0,
    sentSampling: undefined,
    callTimedOut: false,
    lastStopReason: undefined,
    lastAssistantText: undefined,
  };
}

/**
 * Run ONE corp role as a headless {@link AgentSession}: a `corpExt` extension
 * installs the owner's sampling on `before_provider_request`, strips prior thinking
 * on `context`, and captures `tool_call`s. The role runs FULLY AUTONOMOUSLY — any
 * tools, as much as it wants, for as long as it wants — until IT stops (its submit
 * tool) or the GLOBAL RunBudget (owned by the harness) stops the run. There is NO
 * per-agent step cap and NO per-agent total timeout. The ONLY per-run guard is a
 * per-individual-CALL network abort: a single provider HTTP request that fails to
 * return a response within `perCallTimeoutMs` is treated as a hung socket and the
 * session is aborted (degraded to empty) — a network-hang guard on ONE request, not
 * a limit on the agent's work (a responding request clears it, and generation then
 * streams freely). Never throws for a misbehaving model — a caught turn returns a
 * recorded {@link RoleAgentResult}. Disposes the session + its temp dir in `finally`.
 */
export async function openRoleSession(
  handle: CorpModelHandle,
  config: RoleSessionConfig,
): Promise<OpenRoleSession> {
  const agentDir = mkdtempSync(path.join(os.tmpdir(), 'corp-role-agent-'));

  // --- per-TURN capture state (the extension writes THROUGH this holder) ---
  // A holder rather than closure locals because the extension is installed ONCE,
  // at session creation, but the session now serves many turns: each prompt swaps
  // in a fresh TurnState so one turn's tool calls never bleed into the next.
  let turn: TurnState = newTurnState({});

  // --- per-CALL network abort (the ONLY per-run guard) ---
  const perCallMs = config.perCallTimeoutMs ?? DEFAULT_PER_CALL_TIMEOUT_MS;
  let callTimer: ReturnType<typeof setTimeout> | undefined;
  // Set after the session exists; the timer's abort closes over this holder.
  let sessionRef: { abort: () => void | Promise<void> } | undefined;
  const clearCallTimer = (): void => {
    if (callTimer !== undefined) {
      clearTimeout(callTimer);
      callTimer = undefined;
    }
  };

  // Live context reading for turn-boundary activity records: set once the session
  // exists (turn events only fire after that), read best-effort per emit. Percent
  // is 0..100 (or null right after compaction) — null/errors surface as undefined.
  let readContextPercent: () => number | undefined = () => undefined;

  const corpExt: ExtensionFactory = (pi: ExtensionAPI) => {
    // FULL-HARNESS PARITY: give the role the same `tool_search` a solo agent has,
    // so it can discover + activate any registered tool mid-run rather than being
    // boxed into its starting allowlist. Registered here (extension-load time);
    // the role's curated set is narrowed to ACTIVE after the session is built
    // (see the setActiveToolsByName call below). tool_search's own
    // `pi.setActiveTools` union then works because we no longer pass a hard
    // `tools` allowlist to createAgentSession (which would force-activate and
    // filter the searchable corpus down to the allowlist).
    if (config.enableToolSearch !== false) registerToolSearch(pi);

    // LIVE ACTIVITY sink (spec §11) — forward this run's tool/turn lifecycle AND the
    // model's live stream (streaming assistant text + reasoning) the MOMENT it
    // happens, so the situation room shows the model actually working, not "working…".
    // Best-effort + a no-op when no sink is wired: a throwing/absent sink can never
    // break the agent loop. Hoisted here so the `tool_call` gate (below) can name the
    // tool as it STARTS without a second handler racing the denylist return.
    const emit = (record: RoleAgentActivity): void => safeEmit(turn.onActivity, record);

    // Owner-tuned sampling, merged onto every outgoing request body. This also arms
    // the per-CALL watchdog: THIS request must return a response within perCallMs or
    // it is a hung socket → abort. (A responding request clears the timer below.)
    pi.on('before_provider_request', (e: BeforeProviderRequestEvent) => {
      clearCallTimer();
      callTimer = setTimeout(() => {
        turn.callTimedOut = true;
        void sessionRef?.abort();
      }, perCallMs);
      const payload = applySamplingMode(e.payload, config.samplingMode);
      if (payload !== null && typeof payload === 'object') {
        const p = payload as Record<string, unknown>;
        if (config.maxTokens !== undefined) {
          p.max_tokens = config.maxTokens;
          p.max_completion_tokens = config.maxTokens;
        }
        /*
         * THE STEP'S THINKING BUDGET, as the chat sends it (provider-llamacpp).
         * MEASURED (corp run 1 of 2026-10-25, Spark as the manager): without it
         * the server's launch budget, 16,384 tokens, applied to a role capped at
         * 8,192 output tokens, so the thought ran into `length` first — 33k
         * characters on whether to split the task, no call, no reply — and the
         * end message that turns a thought into an action never came.
         */
        const cap = typeof p.max_tokens === 'number' ? p.max_tokens : DEFAULT_MAX_TOKENS;
        p.thinking_budget_tokens = autoThinkingBudget({
          contextWindow: handle.model.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
          maxTokens: cap,
          promptChars:
            JSON.stringify(p.messages ?? []).length + JSON.stringify(p.tools ?? []).length,
        });
        p.reasoning_budget_message = REASONING_BUDGET_MESSAGE;
        turn.samplingCalls += 1;
        turn.sentSampling = { ...SAMPLING_MODES[config.samplingMode] };
      }
      return payload;
    });

    // The provider responded → this request is not a hung socket; disarm the guard
    // so the (legitimately long) response stream + the agent's work run unbounded.
    pi.on('after_provider_response', () => {
      clearCallTimer();
      return undefined;
    });

    // Preserve-thinking OFF: drop prior thinking blocks from outgoing context.
    pi.on('context', (e: ContextEvent) => {
      const { messages } = stripPriorThinking(e.messages as unknown as readonly StripMessage[]);
      return { messages: messages as unknown as ContextEvent['messages'] };
    });

    // Capture calls, enforce the rule-based bash DENYLIST (spec §9 — a
    // known-dangerous shell command is refused deterministically, NO LLM in the
    // loop, so the agent gets a refusal it can adapt to and the command NEVER
    // runs), then the step-cap ONLY when one was explicitly requested. This is the
    // SAME `tool_call` handler the live-activity forwarding and submit gates
    // compose around — the denylist gate slots in without clobbering the capture
    // sink or the step-cap.
    /*
     * WHEN each call started, keyed by its OWN id — not its name. A role that
     * runs `bash` three times has three calls in flight by name and only the id
     * pairs each result with the right start. Feeds the row's duration, which is
     * what turns a bare "Worked" into "Worked for 2m 5s".
     */
    const startedAt = new Map<string, number>();
    /*
     * DID THE TURN THAT PRODUCED THIS CALL FINISH GENERATING IT?
     *
     * `message_end` carries the assistant message and fires BEFORE the loop
     * executes its tool calls (pi-agent-core agent-loop.js: streamAssistantResponse
     * emits message_end, then executeToolCalls runs), so the stop reason is known
     * in time to refuse.
     */
    let lastStopReason: string | undefined;
    pi.on(
      'message_end',
      (e: { message?: { role?: string; stopReason?: string; content?: unknown } }) => {
        if (e.message?.role !== 'assistant') return;
        lastStopReason = e.message.stopReason;
        const parts = Array.isArray(e.message.content) ? e.message.content : [];
        turn.lastAssistantText = parts
          .map((p) =>
            p !== null && typeof p === 'object' && (p as { type?: unknown }).type === 'text'
              ? String((p as { text?: unknown }).text ?? '')
              : '',
          )
          .join('')
          .trim();
        /* Also on the TURN, so the prompt loop (a different closure) can see that
         a turn died at the output ceiling — see the steer after session.prompt. */
        turn.lastStopReason = lastStopReason;
      },
    );
    pi.on('tool_call', (e: ToolCallEvent) => {
      /*
       * A TRUNCATED CALL IS NOT A CALL.
       *
       * MEASURED, run 4: an engineer's turn spent its output budget and was cut
       * mid-tool-call. The harness ran it anyway, so `write` landed 359 bytes into
       * main.js, ending at `preload: path.join(__`. The team then spent an auditor
       * round discovering it, and the CEO later reported the file as built.
       *
       * `stopReason === 'length'` means the final content block is incomplete by
       * definition — the arguments are a prefix of what the model meant to send.
       * Executing a prefix of a file write is how a half-file reaches disk looking
       * like a whole one. Refuse, and say why, so the model rewrites rather than
       * wondering what happened.
       */
      if (lastStopReason === 'length') {
        return {
          block: true,
          reason:
            `This ${e.toolName} call was CUT OFF — the turn ran out of output budget ` +
            'part-way through generating it, so its arguments are incomplete and it ' +
            'was not run. Nothing was changed. Send it again, smaller: split a long ' +
            'file into more than one write, or shorten your reasoning before the call.',
        };
      }
      startedAt.set(e.toolCallId, Date.now());
      turn.toolCalls.push({ name: e.toolName, arguments: e.input });
      // LIVE: name the tool the MOMENT it starts — the NAMED call + a short arg
      // summary (web_search → the query, read → the file, bash → the command) so
      // the transcript/feed show "Searching the web: …" / "Reading …" as the
      // CURRENT action, not a generic "Used a tool".
      if (e.toolName !== 'write' && e.toolName !== 'edit') {
        const { detail, path } = toolCallDetail(e.toolName, e.input);
        // The call's INPUT travels with it. A coordination row's args ARE its
        // content, and they used to stop at this boundary — so "Messaged" and
        // "Requested test tools" reached the UI as headers that opened onto
        // nothing.
        const argsText = corpArgsText(e.input);
        const recipient = corpRecipient(e.toolName, e.input);
        emit({
          kind: 'tool',
          toolName: e.toolName,
          ...(detail !== undefined ? { detail } : {}),
          ...(path !== undefined ? { path } : {}),
          ...(argsText !== undefined ? { argsText } : {}),
          ...(recipient !== undefined ? { recipient } : {}),
        });
      } else {
        // write/edit: the file is still being PRODUCED, but name it the moment the
        // call starts — a "Writing <path>" row + the canvas file tab opening
        // immediately (streaming) — instead of waiting for `tool_result`. A
        // phase:'start' file-write carries only the path (no line counts yet); the
        // paired `tool_result` adds the authoritative +N and settles the row.
        const startPath = toolCallPath(e.input as RoleAgentToolCall['arguments']);
        if (startPath !== undefined) {
          emit({ kind: 'file-write', toolName: e.toolName, path: startPath, phase: 'start' });
        }
      }
      /*
       * REFUSE AN UNOPENABLE TARGET BEFORE it becomes a file nobody can find.
       * Runs ahead of the other gates because it is about the ARGUMENTS being
       * usable at all, not about whether this agent is allowed to write.
       */
      if (e.toolName === 'write' || e.toolName === 'edit') {
        const target = toolCallPath(e.input as RoleAgentToolCall['arguments']);
        const why = target === undefined ? 'no path was given' : unusableWritePath(target);
        if (why !== undefined) {
          return { block: true, reason: unusablePathRefusal(e.toolName, target ?? '', why) };
        }
      }
      const denied = bashDenylistGate(e.toolName, e.input, config.cwd);
      if (denied !== undefined) return denied;
      const cannotWrite = bashWriteGate(
        e.toolName,
        e.input,
        config.mayWriteFiles !== false,
        config.cwd,
      );
      if (cannotWrite !== undefined) return cannotWrite;
      /* Parse it before it lands — the guard the corp roles never had. */
      const unparseable = writeSyntaxGate(
        e.toolName,
        e.input,
        config.runSyntaxCheck ?? defaultRunSyntaxCheck,
      );
      if (unparseable !== undefined) return unparseable;
      return turn.stepCap?.charge(e.toolName);
    });
    // Turn boundaries carry the session's live context fullness (when readable)
    // so the app's context ring fills from the RUN's real usage.
    pi.on('turn_start', (e: TurnStartEvent) => {
      const contextPercent = readContextPercent();
      emit({
        kind: 'turn-start',
        turnIndex: e.turnIndex,
        ...(contextPercent !== undefined ? { contextPercent } : {}),
      });
    });
    pi.on('turn_end', (e: TurnEndEvent) => {
      const contextPercent = readContextPercent();
      emit({
        kind: 'turn-end',
        turnIndex: e.turnIndex,
        ...(contextPercent !== undefined ? { contextPercent } : {}),
      });
    });
    // A finished write/edit → the file now exists → a file-touch record (the
    // moment to light the file map). Non-file tools already streamed at
    // `tool_call` (start), so they are NOT re-emitted here. `tool_result` fires
    // after execution and carries the tool args (`input`) + `isError`.
    pi.on('tool_result', (e: ToolResultEvent) => {
      /*
       * SETTLE the row this result answers. Steps forward at `tool_call`, so
       * without this pairing every corp tool row rendered as finished the instant
       * it appeared — and a BLOCKING talk_to, which waits on the whole downstream
       * agent, left the chain looking idle for minutes under a premature "Done".
       * Emitted first, and for every tool, so it happens even on an error result
       * (the isError early-out below returns before the file handling).
       */
      const began = startedAt.get(e.toolCallId);
      startedAt.delete(e.toolCallId);
      emit({
        kind: 'tool',
        toolName: e.toolName,
        settled: true,
        ...(began !== undefined ? { durationMs: Date.now() - began } : {}),
      });
      // A bash command's RESULT text → mirror it into the live terminal tab. This
      // is a SECOND `tool` record paired with the command's own step (same
      // toolName + detail), so coordination folds the output onto that row instead
      // of adding a duplicate. Captured even on a NON-zero exit (a failed build's
      // output is the point) — so it runs BEFORE the isError early-out below.
      if (e.toolName === 'bash') {
        const { detail } = toolCallDetail('bash', e.input);
        emit({
          kind: 'tool',
          toolName: 'bash',
          ...(detail !== undefined ? { detail } : {}),
          output: toolResultText(e.content),
        });
      }
      /*
       * WHAT THE ROLE READS BACK, kept to what it can use — the chat's own rules
       * (the harness extension's tool_result hook), which a role session never
       * loads: a binary file read as text is one line saying so (binary-read.ts;
       * MEASURED, the manager read the Godot executable: 36k tokens of noise),
       * and a shell, grep, find or ls dump is cut to its head and tail
       * (tool-output-truncate.ts).
       */
      const shaped = roleResultContent(e.toolName, e.input, e.content, e.isError === true);
      /*
       * A MESSAGE THAT ARRIVED MID-TURN, READ AT THE NEXT STEP. The mesh queues
       * a message for a busy role until its next turn; an engineer inside one
       * long turn never had one. MEASURED, corp run 4 of 2026-10-25: the
       * manager's corrections sat unread behind a 166-call turn for over half
       * an hour, and it re-sent them about forty times.
       */
      const waiting = config.waitingMessages?.() ?? '';
      const replaced =
        waiting === ''
          ? shaped
          : {
              content: [
                ...(shaped?.content ?? e.content),
                {
                  type: 'text',
                  text: `\n\n[A message arrived while you were working — read it before your next step]\n${waiting.trim()}`,
                } as unknown as (typeof e.content)[number],
              ],
            };
      if (e.isError) return replaced;
      const fileWrite = fileWriteActivity(
        e.toolName,
        e.input,
        config.cwd,
        safeStatBytes,
        safeReadText,
      );
      if (fileWrite !== undefined) emit(fileWrite);
      // A heredoc IS a file write. Emitted after the bash record above, so the
      // transcript shows the command and then what it produced.
      for (const w of shellWriteActivities(e.toolName, e.input, config.cwd, safeStatBytes)) {
        emit(w);
      }
      return replaced;
    });
    // THE LIVE STREAM — the model producing text / reasoning token by token.
    // `message_update` carries an `assistantMessageEvent` delta; we forward the
    // streaming assistant text (`assistant-text`) and the reasoning block
    // (`thinking`) as start/delta/end so the pane grows the transcript in real
    // time and can show a genuine "thinking…" state, rather than "working…".
    // `e` is inferred as the extension `message_update` event from the `pi.on`
    // overload (the `MessageUpdateEvent` type is not re-exported from the barrel,
    // so we rely on inference rather than importing it). It carries the streaming
    // `assistantMessageEvent` delta.
    pi.on('message_update', (e) => {
      const ev = e.assistantMessageEvent;
      switch (ev.type) {
        case 'text_start':
          emit({ kind: 'assistant-text', phase: 'start' });
          break;
        case 'text_delta':
          emit({ kind: 'assistant-text', phase: 'delta', delta: ev.delta });
          break;
        case 'text_end':
          emit({ kind: 'assistant-text', phase: 'end', text: ev.content });
          break;
        case 'thinking_start':
          emit({ kind: 'thinking', phase: 'start' });
          break;
        case 'thinking_delta':
          emit({ kind: 'thinking', phase: 'delta', delta: ev.delta });
          break;
        case 'thinking_end':
          emit({ kind: 'thinking', phase: 'end', text: ev.content });
          break;
        default:
          break;
      }
      return undefined;
    });
  };

  // Pull the pi-SDK value constructors from the cached dynamic loader (boot-crash
  // fix — see `loadPi`). The module is already resolved after the first run.
  const { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } =
    await loadPi();

  /*
   * COMPACTION SIZED TO THIS ROLE'S ACTUAL WINDOW.
   *
   * This was a bare `SettingsManager.inMemory()`, which means every role has
   * always run pi's DEFAULTS — reserve 16384 / keepRecent 20000. Those are fine
   * on the 200k cloud window they were written for and actively harmful on ours;
   * see compaction-settings.ts for the measured dead band and why it costs a
   * full re-prefill every time it fires. Seed the settings instead of accepting
   * whatever pi ships.
   */
  const settings = SettingsManager.inMemory({
    compaction: compactionSettingsFor(handle.model.contextWindow),
  });
  /*
   * THE USER'S PROJECT INSTRUCTIONS REACH THE TEAM TOO.
   *
   * `noContextFiles: true` stays — pi's loader is all-or-nothing, and turning
   * it on would also pull skills, prompt templates and themes into every role,
   * none of which a role charter wants. But leaving it at that meant a project's
   * AGENTS.md applied to the ordinary chat and silently to NOBODY on a corp run:
   * the user writes down how their project works, hires a team, and the team has
   * never heard of it.
   *
   * So the project chain — and only that — is appended to the role's own prompt,
   * where its cost is visible and its position is known. Capped, because every
   * role pays it out of a window that is already tight, and a truncated
   * instruction is better than a role with no room to work.
   */
  const projectInstructions = await readProjectInstructions(config.cwd);
  const systemPrompt =
    projectInstructions === null
      ? config.systemPrompt
      : `${config.systemPrompt}\n\n${projectInstructions}`;
  const loader = new DefaultResourceLoader({
    cwd: config.cwd,
    agentDir,
    settingsManager: settings,
    systemPrompt,
    noContextFiles: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    // corpExt first (sampling + thinking-strip + tool capture), then any extra
    // factories the seam supplies (e.g. web-tools for the CEO vision turn). Extra
    // tools still only fire when their name is in `config.tools` (the allowlist).
    extensionFactories: [corpExt, ...(config.extensionFactories ?? [])],
    // The chat's own tool extensions, loaded into this role's session (see
    // `additionalExtensionPaths`). Nothing here activates a tool by itself — the
    // role's allowlist still decides what it may use.
    ...(config.additionalExtensionPaths !== undefined && config.additionalExtensionPaths.length > 0
      ? { additionalExtensionPaths: [...config.additionalExtensionPaths] }
      : {}),
  });
  await loader.reload();

  /*
   * WHERE THIS ROLE'S CONVERSATION LIVES.
   *
   * This was `SessionManager.inMemory()` for every role, always — which is why no
   * corp role has ever left a trace on disk and why nothing could be resumed. A
   * role is a person on a project, not a scratch buffer: `create` gives it a real
   * session file under the project, `resume` re-opens the one it already had (so
   * "improve the SFX" months later reaches the same engineer, mid-conversation),
   * and in-memory remains for one-shot callers and tests that want no artifacts.
   */
  const sessionManager =
    config.session === undefined
      ? SessionManager.inMemory(config.cwd)
      : config.session.kind === 'resume'
        ? SessionManager.open(config.session.file, undefined, config.cwd)
        : SessionManager.create(config.cwd, config.session.dir);
  // TOOL PARITY: when tool_search is on we DON'T pass a hard `tools` allowlist —
  // that would filter the searchable corpus (getAllTools) down to the allowlist
  // AND force-activate every listed tool, defeating both discovery and a curated
  // starting set. Instead we register the full corpus (no allowlist) and narrow
  // the ACTIVE set to the role's curated tools + tool_search right after creation
  // (session.setActiveToolsByName). With tool_search off we keep the old hard
  // allowlist (a deliberately sandboxed role / deterministic tests).
  const useToolSearch = config.enableToolSearch !== false;
  const { session } = await createAgentSession({
    cwd: config.cwd,
    agentDir,
    model: handle.model,
    modelRegistry: handle.registry,
    authStorage: handle.auth,
    thinkingLevel: config.thinking ? 'medium' : 'off',
    tools: useToolSearch ? undefined : config.tools,
    customTools: config.customTools,
    resourceLoader: loader,
    sessionManager,
    settingsManager: settings,
  });
  /*
   * Narrow the active set to the role's curated tools (+ tool_search). The full
   * registered corpus stays discoverable via tool_search; this is just the
   * STARTING active set the model sees, keeping its prompt focused.
   *
   * THE CUSTOM TOOLS MUST SURVIVE THAT NARROWING. `config.tools` is the role's
   * FILE/SHELL kit — the manager's is ['read','ls','write'] — while everything
   * that makes it a team member (talk_to, commission_specialist,
   * ready_to_delegate, request_test_tools, wait, raise_hand) arrives as
   * customTools. Narrowing to `config.tools` alone registered those and then
   * deactivated them, so the manager was fenced out of building AND had nobody
   * to hand to. Measured from the manager's own reasoning, mid-run: "the
   * available tools show only python3, node, pytest, git — no talk_to or
   * commission_specialist active", followed by it deciding "there are no
   * engineers available on this machine" and writing the product itself.
   *
   * That is the third time today a tool was registered but not advertised. The
   * union is taken HERE, at the one place the active set is decided.
   */
  if (useToolSearch) {
    const customNames = (config.customTools ?? []).map(
      (t) => (t as { name?: unknown }).name as string,
    );
    session.setActiveToolsByName(roleActiveTools([...config.tools, ...customNames]));
  }
  /*
   * COMPACTION SIZED AROUND WHAT IT CANNOT FREE — this role's own prompt and
   * tools, known only now that the session exists (compaction-settings.ts).
   * pi reads the settings at each compaction, so this takes effect at once.
   */
  try {
    const tools = session.state.tools.map((t) => ({
      n: t.name,
      d: t.description,
      p: t.parameters,
    }));
    const fixedTokens = Math.ceil((session.systemPrompt.length + JSON.stringify(tools).length) / 4);
    settings.applyOverrides({
      compaction: compactionSettingsFor(handle.model.contextWindow, fixedTokens),
    });
  } catch {
    // Unreadable: the window-only settings above still hold.
  }

  // --- run: fully autonomous, guarded ONLY by the per-CALL network abort ---
  sessionRef = session; // arm the watchdog's abort target
  readContextPercent = () => {
    try {
      const percent = session.getContextUsage()?.percent;
      return typeof percent === 'number' && Number.isFinite(percent) ? percent : undefined;
    } catch {
      return undefined;
    }
  };
  const lastText = (): string => {
    // This turn's own last message when it has one (see lastAssistantText).
    if (turn.lastAssistantText !== undefined) return turn.lastAssistantText;
    try {
      return session.getLastAssistantText() ?? '';
    } catch {
      return '';
    }
  };

  /** Say one thing to this role and wait for it to finish. The session STAYS OPEN
   * afterwards — its history, its tool calls and the server's KV for that prefix
   * are all still there for the next thing said to it. */
  const promptOnce = async (
    userPrompt: string,
    options: RoleTurnOptions = {},
  ): Promise<RoleAgentResult> => {
    turn = newTurnState(options, config.maxSteps, config.freeTools);
    // Message-count BEFORE this turn: the session accumulates across turns now, so
    // "how many turns ran" and "the biggest single turn" must be measured over the
    // NEW tail, not the whole conversation.
    const before = (session.state.messages as unknown as readonly UsageMessage[]).length;
    let promptError = false;
    let bumps = 0;
    /** One output-limit steer per role run — see the note below. */
    let nudgedLength = false;
    /*
     * THE BRIEF, on the record. Every turn a role is given — the opening
     * contract and each follow-up — lands here first, so its chat opens with
     * what it was ASKED to do instead of starting mid-monologue. This is the
     * only place that sees all of them, which is why it goes here rather than at
     * a call site. The user: "I still don't see the blue left aligned bubble I asked
     * for showing the actual task/follow up messages the subagents were given."
     */
    safeEmit(turn.onActivity, { kind: 'briefing', text: userPrompt });
    try {
      await session.prompt(userPrompt);
      /*
       * A TURN THAT SPENT ITS WHOLE OUTPUT BUDGET AND CALLED NOTHING.
       *
       * MEASURED, run 16 (Qwen3.8-27B). The manager did this FOUR times in a
       * row — `stop=length` at exactly 8,192 output tokens, no tool call, ~15
       * minutes of wall clock each at 16 tok/s. Forty-five minutes and three
       * dead turns before it finally wrote a file. The CEO had done the same
       * thing in the previous attempt (20,541 tokens, no call, run over).
       *
       * The neighbouring guard (`lastStopReason === 'length'` in `tool_call`)
       * only refuses a call that was CUT OFF — it has nothing to say about a
       * turn that made no call at all, which is this. Raising the cap would be
       * the obvious fix and the wrong one: it buys a longer monologue, not a
       * file.
       *
       * ONE re-prompt, and only when the turn produced nothing, so a role that
       * is legitimately mid-stride is never interrupted.
       */
      if (turn.lastStopReason === 'length' && turn.toolCalls.length === 0 && !nudgedLength) {
        nudgedLength = true;
        /*
         * Say only what is KNOWN. This used to assert "You were writing content
         * into the reply" outright, matching the harness-side OUTPUT_LIMIT_NUDGE
         * it was modelled on. Both were written from run 16, where it happened to
         * be true, and both stated it unconditionally — while the firing condition
         * here is just "hit the cap and called nothing", which a long piece of
         * reasoning satisfies equally. Telling a role it did something it did not
         * do makes it correct behaviour it never had.
         */
        const steer =
          'That turn hit the output limit and was cut off mid-sentence, so none of it ' +
          'counted and nothing was saved. It made no tool call.\n\n' +
          'If you were writing content into the reply: a reply is not a file, and ' +
          'printing one spends the whole budget without producing anything. Use ' +
          '`write` to put it where it belongs, ONE call per file, and keep the reply ' +
          'itself to a sentence.\n\n' +
          'Either way, make the next concrete action your first move.';
        safeEmit(turn.onActivity, { kind: 'briefing', text: steer });
        await session.prompt(steer);
      }
      /*
       * WORK, BUT NO WORDS.
       *
       * MEASURED, corp run 6 of 2026-10-25 (Spark-X2.6 4B): the engineer ended
       * two turns — 49 calls, then 3 — without writing a reply. The mesh can only
       * hand its caller a note saying so ("Ask it directly…"), so the manager
       * asked, and asked, a dozen times in one turn, while the one agent who knew
       * what had happened had already stopped. Asked here instead, ONCE, on the
       * same session and within the same job, the caller gets an answer rather
       * than a reason to send another message.
       */
      if (
        lastText().trim() === '' &&
        turn.toolCalls.length > 0 &&
        !turn.callTimedOut &&
        turn.lastStopReason !== 'length' &&
        turn.lastStopReason !== 'aborted' &&
        turn.lastStopReason !== 'error'
      ) {
        const ask = SILENT_TURN_ASK;
        safeEmit(turn.onActivity, { kind: 'briefing', text: ask });
        await session.prompt(ask);
      }
      // BUMP-TO-CONTINUE: if the loop ended without the deliverable, re-prompt the SAME
      // session to reach a terminal decision — bounded to `bump.maxBumps`. Each bump is
      // an ordinary user turn on the live session (its context preserved), NOT a fresh
      // run and NOT a work cap.
      while (options.bump !== undefined && bumps < options.bump.maxBumps) {
        const next = await options.bump.nextPrompt({ finalText: lastText() });
        if (next === undefined) break; // deliverable present or unfulfillable declared
        bumps += 1;
        // A bump is an ordinary user turn on the live session, so it is a
        // briefing like any other — it must not be the one message that stays
        // invisible.
        safeEmit(turn.onActivity, { kind: 'briefing', text: next });
        await session.prompt(next);
      }
    } catch {
      promptError = true;
    } finally {
      clearCallTimer();
    }

    // A hung/aborted/errored call CUT the model stream, so its `thinking_end` /
    // `text_end` / `turn_end` never fired — leaving the pane's live line a frozen
    // "Thinking…" until the whole task ends. Settle it now with the SAME synthetic
    // turn-end a clean turn emits (coordination's closeStream flips the live flag
    // off). Fabricates NO content. Best-effort — a throwing sink can never break
    // teardown, mirroring the corpExt `emit` swallow.
    for (const record of settleActivitiesOnEnd({
      promptError,
      timedOut: turn.callTimedOut,
    })) {
      try {
        options.onActivity?.(record);
      } catch {
        // a misbehaving sink can never break the run
      }
    }

    const messages = session.state.messages as unknown as readonly UsageMessage[];
    const fresh = messages.slice(before);
    let stats: SessionStats | undefined;
    try {
      stats = session.getSessionStats();
    } catch {
      stats = undefined;
    }
    return {
      finalText: lastText(),
      filesWritten: collectFilesWritten(turn.toolCalls, safeStatBytes, config.cwd),
      toolCalls: turn.toolCalls,
      stats,
      turns: countAssistantTurns(fresh),
      bumps,
      maxTurnOutputTokens: maxTurnOutputTokens(fresh),
      // `timeout` here means a per-CALL network abort fired (a hung request), NOT a
      // per-agent work limit — those no longer exist.
      terminatedReason: deriveTerminatedReason({
        timedOut: turn.callTimedOut,
        stepCapHit: turn.stepCap?.hit ?? false,
        promptError,
      }),
      lastStopReason: turn.lastStopReason,
      samplingCalls: turn.samplingCalls,
      sentSampling: turn.sentSampling,
    };
  };

  return {
    prompt: promptOnce,
    sessionFile: sessionManager.getSessionFile(),
    contextPercent: () => readContextPercent(),
    addTools: (names) => {
      if (!useToolSearch) return false;
      const now = session.getActiveToolNames();
      const missing = names.filter((n) => !now.includes(n));
      if (missing.length > 0) session.setActiveToolsByName([...now, ...missing]);
      return true;
    },
    abort: () => {
      try {
        void session.abort();
      } catch {
        // aborting an idle session is a no-op, never an error
      }
    },
    dispose: () => {
      try {
        session.dispose();
      } finally {
        try {
          rmSync(agentDir, { recursive: true, force: true });
        } catch {
          // best-effort temp cleanup
        }
      }
    },
  };
}

/**
 * Run ONE role turn and close the session — the original one-shot shape, now a
 * thin wrapper over {@link openRoleSession}. Every existing caller keeps working
 * unchanged; callers that want a role to REMEMBER hold the open session instead.
 */
export async function runRoleAgent(
  handle: CorpModelHandle,
  config: RoleAgentConfig,
): Promise<RoleAgentResult> {
  const { userPrompt, bump, onActivity, ...sessionConfig } = config;
  const open = await openRoleSession(handle, sessionConfig);
  try {
    return await open.prompt(userPrompt, {
      ...(bump !== undefined ? { bump } : {}),
      ...(onActivity !== undefined ? { onActivity } : {}),
    });
  } finally {
    open.dispose();
  }
}

/** Stat a file's size, or undefined if it cannot be read (used for filesWritten). */
function safeStatBytes(absPath: string): number | undefined {
  try {
    return statSync(absPath).size;
  } catch {
    return undefined;
  }
}

/**
 * The file AS IT NOW STANDS, read back after a write.
 *
 * An `edit` carries only its REPLACEMENT text, so threading that to the canvas
 * showed a fragment where the file should be — live edit that renders three
 * changed lines and calls itself the document. Reading the file back is the only
 * way to show what the edit actually produced.
 *
 * Bounded: a large artifact is not something to stream into a chat pane, and the
 * agent's own writes are the only files this ever touches.
 */
const LIVE_BODY_MAX_BYTES = 256 * 1024;

function safeReadText(absPath: string): string | undefined {
  try {
    const size = statSync(absPath).size;
    if (size > LIVE_BODY_MAX_BYTES) return undefined;
    return readFileSync(absPath, 'utf8');
  } catch {
    return undefined;
  }
}
