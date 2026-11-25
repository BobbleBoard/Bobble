/**
 * AN EXTERNAL AGENT'S QUESTIONS, ON BOBBLE'S OWN CARDS.
 *
 * The user (2026-11-25): Claude Code and Codex in Bobble "with full support for whatever
 * TUI controls they may have". In their terminals they stop to ask: may I run this, may
 * I write that, which of these do you mean. Here the same questions become the cards the
 * chat already draws for pi (chat/AskCard.tsx): the permission card (Allow once / Allow
 * for this chat / Don't allow) and the question card. They ride pi's `input` dialog with
 * the sentinels the router decodes (@bobble/engine rpc.ts), so nothing in the renderer
 * knows which agent asked.
 */
import {
  type ExtensionUiAnswer,
  HARNESS_ASK_USER_SENTINEL,
  HARNESS_PERMISSION_SENTINEL,
  type HarnessAskUserSpec,
} from '@bobble/engine';

export type PermissionDecision = 'once' | 'session' | 'deny';

/** A permission card for `toolName` with these arguments. */
export function permissionRequest(
  id: string,
  toolName: string,
  reason: string,
  args: Record<string, unknown>,
): Record<string, unknown> {
  return {
    type: 'extension_ui_request',
    id,
    method: 'input',
    title: 'Allow this?',
    placeholder: `${HARNESS_PERMISSION_SENTINEL}${JSON.stringify({ v: 1, toolName, reason, args })}`,
  };
}

/** The person's answer to a permission card. Anything unrecognised is a refusal. */
export function permissionDecision(answer: ExtensionUiAnswer): PermissionDecision {
  if ('cancelled' in answer) return 'deny';
  if ('confirmed' in answer) return answer.confirmed ? 'once' : 'deny';
  const v = answer.value.trim().toLowerCase();
  if (v === 'once' || v === 'allow' || v === 'yes' || v === 'y') return 'once';
  if (v === 'session' || v === 'always') return 'session';
  return 'deny';
}

/** A question card: choices when there are options, a text field when there are none. */
export function questionRequest(
  id: string,
  question: string,
  options: ReadonlyArray<{ label: string; description?: string }>,
  multi = false,
): Record<string, unknown> {
  const spec: HarnessAskUserSpec =
    options.length > 0
      ? {
          v: 1,
          mode: multi ? 'multi' : 'choice',
          question,
          options: options.map((o) => ({
            value: o.label,
            label: o.label,
            ...(o.description !== undefined ? { info: o.description } : {}),
          })),
        }
      : { v: 1, mode: 'free', question };
  return {
    type: 'extension_ui_request',
    id,
    method: 'input',
    title: 'A question',
    placeholder: `${HARNESS_ASK_USER_SENTINEL}${JSON.stringify(spec)}`,
  };
}

/** The question card's answer as plain strings (the chosen labels, or the typed text). */
export function questionAnswers(answer: ExtensionUiAnswer): string[] {
  if (!('value' in answer)) return [];
  try {
    const parsed = JSON.parse(answer.value) as {
      mode?: string;
      values?: unknown;
      text?: unknown;
      value?: unknown;
    };
    if (Array.isArray(parsed.values)) return parsed.values.map(String);
    if (typeof parsed.text === 'string') return [parsed.text];
    if (parsed.value !== undefined) return [String(parsed.value)];
  } catch {
    /* a plain string */
  }
  return answer.value.trim() === '' ? [] : [answer.value];
}

/**
 * The open asks of one bridge: each card's id waits for its answer. `ask` returns a
 * promise the bridge awaits; `respond` (pi-sessions' respondUi) settles it.
 */
export class AskBroker {
  readonly #pending = new Map<string, (a: ExtensionUiAnswer) => void>();
  readonly #emit: (e: Record<string, unknown>) => void;
  #seq = 0;

  constructor(emit: (e: Record<string, unknown>) => void) {
    this.#emit = emit;
  }

  nextId(prefix: string): string {
    this.#seq += 1;
    return `${prefix}-${Date.now().toString(36)}-${this.#seq}`;
  }

  ask(request: Record<string, unknown>): Promise<ExtensionUiAnswer> {
    const id = String(request.id);
    return new Promise((resolve) => {
      this.#pending.set(id, resolve);
      this.#emit(request);
    });
  }

  respond(id: string, answer: ExtensionUiAnswer): boolean {
    const done = this.#pending.get(id);
    if (done === undefined) return false;
    this.#pending.delete(id);
    done(answer);
    return true;
  }

  /** Every open card answered "no" (a Stop, a chat switch). */
  cancelAll(): void {
    for (const [id, done] of [...this.#pending]) {
      this.#pending.delete(id);
      done({ cancelled: true });
    }
  }
}

/**
 * AN AGENT'S TODO LIST, AS BOBBLE'S CHECKLIST.
 *
 * Claude Code's TodoWrite and Codex's plan updates are the same thing as pi's
 * `update_plan`: the steps and where the work is. The chat draws pi's checklist from the
 * harness status (chat/harness-status.ts), so the external agent publishes the same
 * shape on the same key, with neutral values for the fields only pi's harness fills.
 */
export function checklistStatus(
  steps: ReadonlyArray<{ text: string; status: 'pending' | 'in_progress' | 'done' }>,
  opts: { working: boolean; cwd: string; title?: string },
): Record<string, unknown> {
  const status = {
    mode: 'bypass',
    effort: 'medium',
    loadingCapability: null,
    title: null,
    activeTools: [],
    model: null,
    modelParams: null,
    contextPercent: null,
    runningTaskMs: null,
    repairFailures: {},
    plan:
      steps.length === 0
        ? null
        : steps.map((s, i) => ({ id: `step-${i}`, text: s.text, status: s.status })),
    planTitle: opts.title ?? null,
    stage: opts.working ? 'working' : 'idle',
    changedFiles: [],
    workspaceRoot: opts.cwd,
  };
  return {
    type: 'extension_ui_request',
    id: `status-${Date.now()}`,
    method: 'setStatus',
    statusKey: 'harness',
    statusText: JSON.stringify(status),
  };
}

/** Claude Code's TodoWrite items / Codex's plan steps, in the checklist's three states. */
export function stepStatus(raw: unknown): 'pending' | 'in_progress' | 'done' {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'completed' || s === 'done') return 'done';
  if (s === 'in_progress' || s === 'inprogress' || s === 'active') return 'in_progress';
  return 'pending';
}
