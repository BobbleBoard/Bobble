/**
 * Permission modes: bypass / reviewer / review-all / accept-edits / plan.
 *
 * - `bypass`       — allow every tool call (fastest; trusted).
 * - `reviewer`     — allow everything except "scary" bash commands, which require
 *                    user confirmation. Scary is decided by the seeded regex rules
 *                    (permissions/rules.ts) plus an optional injectable
 *                    classifier-model hook. The app calls it Auto.
 * - `review-all`   — confirm every tool call before it runs (Manual).
 * - `accept-edits` — file edits go through without asking; every command asks
 *                    first (the app's own commands are gated where they run).
 * - `plan`         — nothing changes: read-only tools run, a shell line runs only
 *                    when its text provably writes nothing (shell-effects.ts), and
 *                    everything else is refused with a note telling the model to
 *                    reply with its plan instead.
 *
 * The app's bottom-bar menu (the user, 2026-11-23: "permission mode in the bottom bar,
 * like Claude's menu") offers them as Auto · Manual · Accept edits · Plan · Bypass.
 *
 * The policy decision is a pure, synchronous function ({@link evaluateToolCall})
 * so it is trivially unit-tested; {@link registerPermissions} wires it to pi's
 * `tool_call` event and performs the actual `ctx.ui.confirm` / `{ block }`.
 */

import { homedir } from 'node:os';
import type { ExtensionAPI, ToolCallEvent } from '@mariozechner/pi-coding-agent';
import { isToolCallEventType } from '@mariozechner/pi-coding-agent';
import { readSubagentDepth } from '../subagent/types.js';
import { encodePermission, parsePermissionAnswer, permissionKey } from './prompt.js';
import { checkScaryBash, type ScaryBashRules } from './rules.js';
import { shellEffects } from './shell-effects.js';

export type PermissionMode = 'bypass' | 'reviewer' | 'review-all' | 'accept-edits' | 'plan';

export const PERMISSION_MODES: readonly PermissionMode[] = [
  'bypass',
  'reviewer',
  'review-all',
  'accept-edits',
  'plan',
];

/**
 * Tools that only read or ask: what plan mode lets run. Anything not here (write,
 * edit, an app tool that makes a file) is refused while planning.
 */
export const PLAN_SAFE_TOOLS: ReadonlySet<string> = new Set([
  'read',
  'ls',
  'find',
  'grep',
  'glob',
  'guide',
  'web_search',
  'web_fetch',
  'update_plan',
  'ask_user',
  'capability',
]);

/** What the model is told when plan mode refuses a call. */
export const PLAN_REFUSAL =
  'Plan mode: nothing is changed yet. Read what you need, then reply with your plan; the person switches the mode to let you act.';

export function isPermissionMode(v: string): v is PermissionMode {
  return (PERMISSION_MODES as readonly string[]).includes(v);
}

/** The policy outcome for a single tool call. */
export type ToolCallDecision =
  | { readonly action: 'allow' }
  | { readonly action: 'block'; readonly reason: string }
  | { readonly action: 'confirm'; readonly reason: string };

export interface EvaluateInput {
  readonly mode: PermissionMode;
  readonly toolName: string;
  /** Command text for bash calls (used by reviewer mode). */
  readonly bashCommand?: string;
  /**
   * Pre-computed scary reason for a bash command (from rules and/or the model
   * hook). `null`/undefined = not flagged. When provided, it overrides the
   * built-in rule check so async model flagging can be folded in by the caller.
   */
  readonly scaryReason?: string | null;
  /** Rule set for the built-in check when `scaryReason` is not supplied. */
  readonly rules?: ScaryBashRules;
  /** The bash line is one of the app's own commands (gated where it runs). */
  readonly ownCommand?: boolean;
  /**
   * Plan mode: the bash line provably writes nothing (shell-effects read it all
   * the way through and found no write). Undefined or false: it may write.
   */
  readonly readOnlyBash?: boolean;
}

/**
 * Pure permission policy. Decides allow / block / confirm for one tool call.
 * No UI, no async — the caller turns `confirm` into an actual dialog.
 */
/**
 * Tools that ask the person themselves, every time (tool-bus confirmOutward):
 * the gate lets them through in every mode so nobody is asked twice.
 */
export const SELF_CONFIRMING_TOOLS: ReadonlySet<string> = new Set([
  'messages_send',
  'apple_messages_send',
  'google_mail_send',
]);

export function evaluateToolCall(input: EvaluateInput): ToolCallDecision {
  if (SELF_CONFIRMING_TOOLS.has(input.toolName)) return { action: 'allow' };
  switch (input.mode) {
    case 'bypass':
      return { action: 'allow' };

    case 'review-all':
      return { action: 'confirm', reason: 'review-all mode: confirm every tool call' };

    case 'accept-edits': {
      if (input.toolName !== 'bash' || input.ownCommand === true) return { action: 'allow' };
      return { action: 'confirm', reason: 'accept-edits mode: commands ask first' };
    }

    case 'plan': {
      if (input.toolName === 'bash') {
        return input.readOnlyBash === true
          ? { action: 'allow' }
          : { action: 'block', reason: PLAN_REFUSAL };
      }
      return PLAN_SAFE_TOOLS.has(input.toolName)
        ? { action: 'allow' }
        : { action: 'block', reason: PLAN_REFUSAL };
    }

    case 'reviewer': {
      if (input.toolName !== 'bash') return { action: 'allow' };
      const reason =
        input.scaryReason !== undefined
          ? input.scaryReason
          : checkScaryBash(input.bashCommand ?? '', input.rules);
      if (reason) return { action: 'confirm', reason: `reviewer mode: ${reason}` };
      return { action: 'allow' };
    }
  }
}

/** Injectable classifier-model hook: flag a bash command as scary (or not). */
export type BashFlagger = (command: string) => Promise<string | null>;

export interface PermissionController {
  getMode(): PermissionMode;
  setMode(mode: PermissionMode): void;
}

export interface RegisterPermissionsOptions {
  /** Initial mode (default "reviewer"). */
  readonly initialMode?: PermissionMode;
  /** Extra/overridden scary-bash rules. */
  readonly rules?: ScaryBashRules;
  /** Optional utility-model bash flagger, layered on top of the regex rules. */
  readonly flagBash?: BashFlagger;
  /** A bash line that is only one of the app's own commands: never reviewed. */
  readonly ownCommand?: (command: string) => boolean;
  /** Where bash starts (plan mode reads a line's writes against it). Default: process.cwd(). */
  readonly cwd?: () => string;
  /** Notified whenever a call is blocked (for status/telemetry). */
  readonly onBlock?: (info: { readonly toolName: string; readonly reason: string }) => void;
  /**
   * A call the harness refuses whatever the person would say (a trim marker
   * copied back as a command, say): refused here, BEFORE any review or card.
   * This gate's handler runs first, so without it such a call reached the
   * reviewer and a person was asked about a command that could never run.
   * MEASURED 2026-10-14 (FLIP run 11): `[701 chars elided to fit context]` as
   * a bash command → "flagged by model … elided and cannot be verified" →
   * a card. Returns the refusal reason, or undefined to go on.
   */
  readonly refusedAnyway?: (toolName: string, input: unknown) => string | undefined;
}

/**
 * Wire the permission gate to pi's `tool_call` event. Returns a controller the
 * `/harness` command uses to switch modes at runtime.
 */
export function registerPermissions(
  pi: ExtensionAPI,
  opts: RegisterPermissionsOptions = {},
): PermissionController {
  let mode: PermissionMode = opts.initialMode ?? 'reviewer';

  /*
   * "ALLOW FOR THIS CHAT" — AND ONLY THIS CHAT.
   *
   * This set lives in the closure of a PI CHILD, and the child outlives a chat:
   * neither a new chat nor a session switch respawns it. So a grant kept here
   * and never cleared would silently apply to every chat the user opens
   * afterwards — the user allows a destructive command in a scratch project and
   * it stays allowed in their real one.
   *
   * `session_start` is the boundary: pi fires it on a new session AND on a
   * switch, so clearing there makes the scope actually mean what the button
   * says.
   */
  const sessionGrants = new Set<string>();
  pi.on('session_start', () => {
    sessionGrants.clear();
  });

  pi.on('tool_call', async (event: ToolCallEvent, ctx) => {
    const refusal = opts.refusedAnyway?.(event.toolName, event.input);
    if (refusal !== undefined) {
      opts.onBlock?.({ toolName: event.toolName, reason: refusal });
      return { block: true, reason: refusal };
    }
    // Resolve a scary reason for bash up front (rules + optional model hook).
    let scaryReason: string | null | undefined;
    if (mode === 'reviewer' && isToolCallEventType('bash', event)) {
      const command = event.input.command ?? '';
      // One of our own commands and nothing else is known, and gated where it runs.
      const own = opts.ownCommand?.(command) === true;
      scaryReason = own ? null : checkScaryBash(command, opts.rules);
      if (!own && scaryReason === null && opts.flagBash !== undefined) {
        try {
          scaryReason = await opts.flagBash(command);
        } catch {
          scaryReason = null;
        }
      }
    }

    const bashCommand = isToolCallEventType('bash', event)
      ? (event.input.command ?? '')
      : undefined;
    const own = bashCommand !== undefined && opts.ownCommand?.(bashCommand) === true;
    /* Plan mode: a line runs only when its text provably writes nothing. An app
       command may make a file, so only its help and the guide count as reading. */
    const readOnlyBash =
      mode === 'plan' && bashCommand !== undefined
        ? own
          ? /(^|\s)--help(\s|$)/.test(bashCommand) || /^\s*guide\b/.test(bashCommand)
          : (shellEffects(bashCommand, {
              cwd: opts.cwd?.() ?? process.cwd(),
              home: homedir(),
            })?.writes.length ?? 1) === 0
        : undefined;
    const decision = evaluateToolCall({
      mode,
      toolName: event.toolName,
      bashCommand,
      scaryReason,
      rules: opts.rules,
      ownCommand: own,
      ...(readOnlyBash !== undefined ? { readOnlyBash } : {}),
    });

    if (decision.action === 'allow') return;

    if (decision.action === 'block') {
      opts.onBlock?.({ toolName: event.toolName, reason: decision.reason });
      return { block: true, reason: decision.reason };
    }

    // confirm
    // A spawned child pi reports ctx.hasUI === true but has NO human to answer,
    // so awaiting ctx.ui.confirm would hang it forever. Treat headless OR
    // subagent contexts alike: fail safe (block) rather than silently run or hang.
    if (!ctx.hasUI || readSubagentDepth(process.env) > 0) {
      // No UI available (print mode / subagent) → block rather than silently run.
      opts.onBlock?.({ toolName: event.toolName, reason: decision.reason });
      return { block: true, reason: `${decision.reason} (no UI to confirm)` };
    }
    /*
     * ALREADY ALLOWED IN THIS CHAT?
     *
     * The grant is keyed by tool + its salient argument, so allowing
     * `rm -rf build` once does not also allow `rm -rf /`.
     */
    const args = (event.input ?? {}) as Record<string, unknown>;
    const key = permissionKey(event.toolName, args);
    if (sessionGrants.has(key)) return;

    /*
     * THREE ANSWERS, NOT TWO. `ctx.ui.confirm` returns a boolean, and "allow
     * once" and "allow for this chat" are different decisions: collapsing them
     * means either re-asking about the same command every turn or granting
     * something permanently on a single click. The spec rides the sentinel
     * (see prompt.ts) through `input`, which is the one open-ended blocking
     * method pi emits, and the renderer decodes it.
     *
     * The RAW arguments cross, not a rendered preview: this package cannot
     * import the app's UI, and the renderer already knows how to draw a diff.
     */
    const answered = await ctx.ui.input(
      `Allow ${event.toolName}?`,
      encodePermission({
        v: 1,
        toolName: event.toolName,
        reason: decision.reason,
        args,
        ...(event.toolCallId !== undefined ? { toolCallId: event.toolCallId } : {}),
      }),
    );
    const answer = parsePermissionAnswer(answered);
    if (answer === 'deny') {
      opts.onBlock?.({ toolName: event.toolName, reason: decision.reason });
      return { block: true, reason: `declined: ${decision.reason}` };
    }
    if (answer === 'session') sessionGrants.add(key);
    return;
  });

  return {
    getMode: () => mode,
    setMode: (m: PermissionMode) => {
      mode = m;
    },
  };
}
