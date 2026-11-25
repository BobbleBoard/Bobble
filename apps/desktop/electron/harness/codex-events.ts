/**
 * CODEX'S APP-SERVER NOTIFICATIONS, SPOKEN AS pi's EVENTS.
 *
 * `codex app-server` reports a turn as items (reasoning, an agent message, a command, a
 * file change, an MCP call …) each started, streamed and completed. The chat draws pi's
 * events (packages/engine event-router), so each run of thinking and text, followed by the
 * tools it called, becomes one pi step: turn_start → message deltas → toolcall rows →
 * tool results → turn_end. The session file gets the same steps in pi's format.
 *
 * Pure: notifications in, events and finished messages out. The process lives in
 * codex-bridge.ts.
 */
import type { PiMessage } from './chat-file';

export type PiEvent = { type: string; [key: string]: unknown };
type J = Record<string, unknown>;

type Block =
  | { kind: 'thinking'; id: string; text: string }
  | { kind: 'text'; id: string; text: string }
  | { kind: 'tool'; id: string; name: string; args: Record<string, unknown>; done: boolean };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A Codex item that runs something, as a pi tool call (name + arguments the rows read). */
export function toolOf(item: J): { name: string; args: Record<string, unknown> } | null {
  switch (item.type) {
    case 'commandExecution':
      return { name: 'bash', args: { command: str(item.command), cwd: str(item.cwd) } };
    case 'fileChange': {
      const changes = (Array.isArray(item.changes) ? item.changes : []) as J[];
      const first = changes[0] ?? {};
      const kind = (first.kind as J | undefined)?.type;
      const name = kind === 'add' ? 'write' : 'edit';
      return {
        name,
        args: {
          path: str(first.path),
          ...(changes.length > 1 ? { files: changes.map((c) => str(c.path)) } : {}),
          diff: changes.map((c) => str(c.diff)).join('\n'),
        },
      };
    }
    case 'mcpToolCall':
      return { name: `${str(item.server)}.${str(item.tool)}`, args: (item.arguments as J) ?? {} };
    case 'dynamicToolCall':
      return { name: str(item.tool) || 'tool', args: (item.arguments as J) ?? {} };
    case 'webSearch':
      return { name: 'web_search', args: { query: str(item.query) } };
    case 'imageView':
      return { name: 'read', args: { path: str(item.path) } };
    default:
      return null;
  }
}

/** A completed tool item's result as pi's content parts, and whether it failed. */
function resultOf(item: J): { text: string; isError: boolean } {
  if (item.type === 'commandExecution') {
    const code = typeof item.exitCode === 'number' ? item.exitCode : null;
    const out = str(item.aggregatedOutput);
    const status = str(item.status);
    const isError = status === 'failed' || status === 'declined' || (code !== null && code !== 0);
    const tail =
      status === 'declined'
        ? '\n(Not run: it was not allowed.)'
        : code !== null && code !== 0
          ? `\n\nCommand exited with code ${code}`
          : '';
    return { text: `${out}${tail}`.trim() === '' ? '(no output)' : `${out}${tail}`, isError };
  }
  if (item.type === 'fileChange') {
    const status = str(item.status);
    const changes = (Array.isArray(item.changes) ? item.changes : []) as J[];
    const names = changes.map((c) => str(c.path)).join(', ');
    if (status === 'completed') return { text: `Changed ${names}.`, isError: false };
    return { text: `Not changed (${status || 'failed'}): ${names}.`, isError: true };
  }
  if (item.type === 'mcpToolCall' || item.type === 'dynamicToolCall') {
    const r = (item.result ?? item.contentItems ?? item.error) as unknown;
    const text = typeof r === 'string' ? r : JSON.stringify(r ?? '');
    return { text, isError: item.error !== undefined && item.error !== null };
  }
  return { text: '', isError: false };
}

export interface CodexTranslatorOptions {
  emit: (event: PiEvent) => void;
  record: (message: PiMessage) => void;
  model: string;
  now?: () => number;
}

export class CodexTranslator {
  readonly #o: CodexTranslatorOptions;
  readonly #now: () => number;
  #blocks: Block[] = [];
  #open = false;
  #results: PiMessage[] = [];
  #running = false;
  #turnId: string | null = null;
  #lastError: string | null = null;

  constructor(o: CodexTranslatorOptions) {
    this.#o = o;
    this.#now = o.now ?? Date.now;
  }

  get turnId(): string | null {
    return this.#turnId;
  }

  get running(): boolean {
    return this.#running;
  }

  begin(): void {
    this.#running = true;
    this.#lastError = null;
    this.#o.emit({ type: 'agent_start' });
  }

  #index(id: string): number {
    return this.#blocks.findIndex((b) => b.id === id);
  }

  #startStep(): void {
    this.#blocks = [];
    this.#results = [];
    this.#open = true;
    this.#o.emit({ type: 'turn_start' });
    this.#o.emit({ type: 'message_start', message: { role: 'assistant' } });
  }

  /** A new thought or text after this step's tools ran begins the next step. */
  #ensureStep(forText: boolean): void {
    if (!this.#open) {
      this.#startStep();
      return;
    }
    if (forText && this.#blocks.some((b) => b.kind === 'tool')) {
      this.#closeStep();
      this.#startStep();
    }
  }

  #content(): Array<Record<string, unknown>> {
    return this.#blocks.map((b) =>
      b.kind === 'thinking'
        ? { type: 'thinking', thinking: b.text }
        : b.kind === 'text'
          ? { type: 'text', text: b.text }
          : { type: 'toolCall', id: b.id, name: b.name, arguments: b.args },
    );
  }

  #closeStep(override?: { stopReason: string; errorMessage?: string }): void {
    if (!this.#open) return;
    this.#open = false;
    const hasTools = this.#blocks.some((b) => b.kind === 'tool');
    const message: PiMessage = {
      role: 'assistant',
      content: this.#content(),
      api: 'openai-responses',
      provider: 'codex',
      model: this.#o.model,
      stopReason: override?.stopReason ?? (hasTools ? 'toolUse' : 'stop'),
      ...(override?.errorMessage !== undefined ? { errorMessage: override.errorMessage } : {}),
      timestamp: this.#now(),
    };
    this.#o.emit({ type: 'message_end', message });
    this.#o.record(message);
    for (const r of this.#results) this.#o.record(r);
    this.#o.emit({ type: 'turn_end', message, toolResults: this.#results });
    this.#blocks = [];
    this.#results = [];
  }

  /** One app-server notification. */
  notify(method: string, params: J): void {
    const item = (params.item ?? {}) as J;
    const itemId = str(params.itemId) || str(item.id);
    switch (method) {
      case 'turn/started':
        this.#turnId = str((params.turn as J | undefined)?.id) || this.#turnId;
        return;
      case 'item/started': {
        if (item.type === 'reasoning' || item.type === 'agentMessage') {
          this.#ensureStep(true);
          const kind = item.type === 'reasoning' ? 'thinking' : 'text';
          this.#blocks.push({ kind, id: itemId, text: '' });
          this.#o.emit({
            type: 'message_update',
            assistantMessageEvent: {
              type: kind === 'thinking' ? 'thinking_start' : 'text_start',
              contentIndex: this.#blocks.length - 1,
            },
          });
          return;
        }
        const tool = toolOf(item);
        if (tool === null) return;
        this.#ensureStep(false);
        this.#blocks.push({
          kind: 'tool',
          id: itemId,
          name: tool.name,
          args: tool.args,
          done: false,
        });
        const at = this.#blocks.length - 1;
        const call = { type: 'toolCall', id: itemId, name: tool.name, arguments: tool.args };
        this.#o.emit({
          type: 'message_update',
          assistantMessageEvent: {
            type: 'toolcall_start',
            contentIndex: at,
            id: itemId,
            name: tool.name,
            arguments: tool.args,
          },
        });
        this.#o.emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'toolcall_end', contentIndex: at, toolCall: call },
        });
        this.#o.emit({
          type: 'tool_execution_start',
          toolCallId: itemId,
          toolName: tool.name,
          args: tool.args,
        });
        return;
      }
      case 'item/agentMessage/delta':
      case 'item/reasoning/textDelta':
      case 'item/reasoning/summaryTextDelta': {
        const at = this.#index(itemId);
        const b = this.#blocks[at];
        if (b === undefined || b.kind === 'tool') return;
        const delta = str(params.delta);
        b.text += delta;
        this.#o.emit({
          type: 'message_update',
          assistantMessageEvent: {
            type: b.kind === 'thinking' ? 'thinking_delta' : 'text_delta',
            contentIndex: at,
            delta,
          },
        });
        return;
      }
      case 'item/commandExecution/outputDelta': {
        const b = this.#blocks[this.#index(itemId)];
        if (b === undefined || b.kind !== 'tool') return;
        const so = ((b as unknown as { out?: string }).out ?? '') + str(params.delta);
        (b as unknown as { out?: string }).out = so;
        this.#o.emit({
          type: 'tool_execution_update',
          toolCallId: itemId,
          toolName: b.name,
          partialResult: { content: [{ type: 'text', text: so.slice(-8000) }] },
        });
        return;
      }
      case 'item/completed': {
        const at = this.#index(itemId);
        const b = this.#blocks[at];
        if (b === undefined) return;
        if (b.kind === 'text' && typeof item.text === 'string') b.text = item.text;
        if (b.kind === 'thinking') {
          const full = [
            ...((item.content as string[] | undefined) ?? []),
            ...((item.summary as string[] | undefined) ?? []),
          ].join('\n');
          if (full.trim() !== '' && b.text.trim() === '') b.text = full;
        }
        if (b.kind === 'tool' && !b.done) {
          b.done = true;
          const r = resultOf(item);
          const content = [{ type: 'text', text: r.text }];
          const result: PiMessage = {
            role: 'toolResult',
            toolCallId: itemId,
            toolName: b.name,
            content,
            isError: r.isError,
            timestamp: this.#now(),
          };
          this.#o.emit({
            type: 'tool_execution_end',
            toolCallId: itemId,
            toolName: b.name,
            result: { content, isError: r.isError },
            isError: r.isError,
          });
          this.#results.push(result);
        }
        return;
      }
      case 'error': {
        const err = (params.error ?? {}) as J;
        if (params.willRetry !== true) this.#lastError = str(err.message) || 'Codex stopped';
        return;
      }
      case 'turn/completed': {
        const turn = (params.turn ?? {}) as J;
        const status = str(turn.status);
        const message =
          str((turn.error as J | undefined)?.message) || this.#lastError || 'Codex stopped';
        this.end(
          status === 'completed'
            ? {}
            : status === 'interrupted'
              ? { aborted: true }
              : { error: message },
        );
        return;
      }
      default:
        return;
    }
  }

  /** The turn is over (completed, interrupted, failed, or the process went away). */
  end(how: { aborted?: boolean; error?: string }): void {
    if (!this.#running) return;
    this.#running = false;
    const override =
      how.aborted === true
        ? { stopReason: 'aborted' }
        : how.error !== undefined
          ? { stopReason: 'error', errorMessage: how.error }
          : undefined;
    if (this.#open) this.#closeStep(override);
    else if (override !== undefined) {
      this.#startStep();
      this.#closeStep(override);
    }
    this.#turnId = null;
    this.#o.emit({ type: 'agent_end', messages: [] });
  }
}
