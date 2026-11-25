/**
 * CLAUDE CODE'S STREAM, SPOKEN AS pi's EVENTS.
 *
 * The user (2026-11-22): Claude Code and Codex should be one click in Bobble, "running a
 * terminal session in the background and rendering outputs/tools" in Bobble's own UI.
 * The chat already renders pi's RPC events (packages/engine event-router): thinking,
 * text, tool rows, results, pictures. So Claude Code's `--output-format stream-json`
 * (with `--include-partial-messages`) is translated into exactly those events, and the
 * chat, the canvas and the session file do not need to know which agent ran the turn.
 *
 * Pure: lines in, events and finished messages out. The process lives in
 * claude-code-bridge.ts.
 */

/** A pi RPC event, as the renderer's router reads it. */
export type PiEvent = { type: string; [key: string]: unknown };

/** A finished message in pi's session format (what the session file holds). */
export type PiMessage = { role: string; [key: string]: unknown };

type Block =
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; id: string; name: string; json: string };

/** Claude Code's tool names → the ones the chat draws rows for (pi's). */
const TOOL_NAMES: Record<string, string> = {
  Bash: 'bash',
  Read: 'read',
  Write: 'write',
  Edit: 'edit',
  MultiEdit: 'edit',
  Glob: 'find',
  Grep: 'grep',
  LS: 'ls',
  WebFetch: 'web_fetch',
  NotebookEdit: 'edit',
  TodoWrite: 'todo',
  Task: 'subagent',
};

export function toolName(name: string): string {
  return TOOL_NAMES[name] ?? name.toLowerCase();
}

/** Claude Code's argument names → pi's, so a row shows its path or command. */
export function toolArgs(name: string, input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...input };
  if (typeof input.file_path === 'string') out.path = input.file_path;
  if (typeof input.notebook_path === 'string') out.path = input.notebook_path;
  if (name === 'Edit') {
    if (typeof input.old_string === 'string') out.oldText = input.old_string;
    if (typeof input.new_string === 'string') out.newText = input.new_string;
  }
  if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    out.edits = (input.edits as Array<Record<string, unknown>>).map((e) => ({
      oldText: e.old_string,
      newText: e.new_string,
    }));
  }
  return out;
}

const STOP: Record<string, string> = {
  end_turn: 'stop',
  stop_sequence: 'stop',
  tool_use: 'toolUse',
  max_tokens: 'length',
  pause_turn: 'stop',
  refusal: 'stop',
};

/** A tool result's content in pi's parts (text, and pictures as base64). */
function resultParts(content: unknown): Array<Record<string, unknown>> {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  if (!Array.isArray(content)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const c of content as Array<Record<string, unknown>>) {
    if (c?.type === 'text' && typeof c.text === 'string') out.push({ type: 'text', text: c.text });
    const src = c?.source as { type?: string; data?: string; media_type?: string } | undefined;
    if (c?.type === 'image' && src?.type === 'base64' && typeof src.data === 'string') {
      out.push({ type: 'image', data: src.data, mimeType: src.media_type ?? 'image/png' });
    }
  }
  return out;
}

export interface TranslatorOptions {
  /** One event for the chat. */
  emit: (event: PiEvent) => void;
  /** One finished message for the session file. */
  record: (message: PiMessage) => void;
  /** The model name the turn's messages carry. */
  model: string;
  now?: () => number;
}

export interface Translator {
  /** The run began (the person's message was handed over). */
  begin(): void;
  /** One parsed line of Claude Code's stream-json output. */
  push(line: Record<string, unknown>): void;
  /**
   * The process ended. `aborted`: a Stop or a pause. Otherwise an end without a
   * `result` line is a failure, said in `error`.
   */
  end(how: { aborted?: boolean; error?: string }): void;
  /** Claude Code's own session id, once it has said it. */
  readonly sessionId: string | null;
  /** Whether a `result` line arrived (the run finished on its own terms). */
  readonly finished: boolean;
}

export function createClaudeCodeTranslator(opts: TranslatorOptions): Translator {
  const now = opts.now ?? Date.now;
  let sessionId: string | null = null;
  let finished = false;
  let running = false;
  /** The assistant message being streamed: its blocks by index, and how it stopped. */
  let blocks = new Map<number, Block>();
  let inMessage = false;
  let stopReason: string | null = null;
  let usage: Record<string, unknown> | undefined;
  /** A finished assistant message whose tools are running: results gather here. */
  let openTurn: {
    message: PiMessage;
    toolCalls: Map<string, string>;
    results: PiMessage[];
  } | null = null;

  const assistantContent = (): Array<Record<string, unknown>> =>
    [...blocks.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, b]) => {
        if (b.kind === 'text') return { type: 'text', text: b.text };
        if (b.kind === 'thinking') return { type: 'thinking', thinking: b.text };
        let input: Record<string, unknown> = {};
        try {
          input = b.json.trim() === '' ? {} : (JSON.parse(b.json) as Record<string, unknown>);
        } catch {
          input = {};
        }
        return {
          type: 'toolCall',
          id: b.id,
          name: toolName(b.name),
          arguments: toolArgs(b.name, input),
        };
      });

  const closeTurn = (): void => {
    if (openTurn === null) return;
    opts.emit({ type: 'turn_end', message: openTurn.message, toolResults: openTurn.results });
    openTurn = null;
  };

  const startMessage = (): void => {
    closeTurn();
    blocks = new Map();
    inMessage = true;
    stopReason = null;
    usage = undefined;
    opts.emit({ type: 'turn_start' });
    opts.emit({ type: 'message_start', message: { role: 'assistant' } });
  };

  const finishMessage = (override?: { stopReason: string; errorMessage?: string }): void => {
    if (!inMessage) return;
    inMessage = false;
    const content = assistantContent();
    const message: PiMessage = {
      role: 'assistant',
      content,
      api: 'anthropic-messages',
      provider: 'claude-code',
      model: opts.model,
      stopReason: override?.stopReason ?? stopReason ?? 'stop',
      ...(override?.errorMessage !== undefined ? { errorMessage: override.errorMessage } : {}),
      ...(usage !== undefined ? { usage } : {}),
      timestamp: now(),
    };
    opts.emit({ type: 'message_end', message });
    opts.record(message);
    const toolCalls = new Map<string, string>();
    for (const c of content) {
      if (c.type === 'toolCall') toolCalls.set(String(c.id), String(c.name));
    }
    openTurn = { message, toolCalls, results: [] };
    // A message that asked for no tool ends its turn here.
    if (toolCalls.size === 0 || override !== undefined) closeTurn();
  };

  const onStreamEvent = (ev: Record<string, unknown>): void => {
    const type = ev.type;
    const index = typeof ev.index === 'number' ? ev.index : -1;
    if (type === 'message_start') {
      startMessage();
      const msg = ev.message as { usage?: Record<string, unknown> } | undefined;
      if (msg?.usage !== undefined) usage = msg.usage;
      return;
    }
    if (!inMessage) return;
    if (type === 'content_block_start') {
      const cb = ev.content_block as Record<string, unknown> | undefined;
      if (cb?.type === 'text') {
        blocks.set(index, { kind: 'text', text: '' });
        opts.emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'text_start', contentIndex: index },
        });
      } else if (cb?.type === 'thinking' || cb?.type === 'redacted_thinking') {
        blocks.set(index, { kind: 'thinking', text: '' });
        opts.emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'thinking_start', contentIndex: index },
        });
      } else if (cb?.type === 'tool_use') {
        const id = String(cb.id ?? `cc-${index}`);
        const name = String(cb.name ?? 'tool');
        blocks.set(index, { kind: 'tool', id, name, json: '' });
        opts.emit({
          type: 'message_update',
          assistantMessageEvent: {
            type: 'toolcall_start',
            contentIndex: index,
            id,
            name: toolName(name),
            arguments: {},
          },
        });
      }
      return;
    }
    if (type === 'content_block_delta') {
      const d = ev.delta as Record<string, unknown> | undefined;
      const b = blocks.get(index);
      if (d === undefined || b === undefined) return;
      if (d.type === 'text_delta' && b.kind === 'text') {
        const delta = String(d.text ?? '');
        b.text += delta;
        opts.emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', contentIndex: index, delta },
        });
      } else if (d.type === 'thinking_delta' && b.kind === 'thinking') {
        const delta = String(d.thinking ?? '');
        b.text += delta;
        opts.emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'thinking_delta', contentIndex: index, delta },
        });
      } else if (d.type === 'input_json_delta' && b.kind === 'tool') {
        const delta = String(d.partial_json ?? '');
        b.json += delta;
        opts.emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'toolcall_delta', contentIndex: index, id: b.id, delta },
        });
      }
      return;
    }
    if (type === 'content_block_stop') {
      const b = blocks.get(index);
      if (b?.kind !== 'tool') return;
      const content = assistantContent().find((c) => c.type === 'toolCall' && c.id === b.id);
      if (content === undefined) return;
      opts.emit({
        type: 'message_update',
        assistantMessageEvent: { type: 'toolcall_end', contentIndex: index, toolCall: content },
      });
      opts.emit({
        type: 'tool_execution_start',
        toolCallId: b.id,
        toolName: content.name,
        args: content.arguments,
      });
      return;
    }
    if (type === 'message_delta') {
      const d = ev.delta as { stop_reason?: string } | undefined;
      if (d?.stop_reason !== undefined) stopReason = STOP[d.stop_reason] ?? 'stop';
      const u = ev.usage as Record<string, unknown> | undefined;
      if (u !== undefined) usage = { ...(usage ?? {}), ...u };
      return;
    }
    if (type === 'message_stop') finishMessage();
  };

  /** A full `assistant` line: used when no stream events came for it (an API error). */
  const onAssistant = (line: Record<string, unknown>): void => {
    const msg = line.message as { content?: unknown[]; stop_reason?: string } | undefined;
    if (inMessage || msg === undefined) return;
    const apiError =
      line.error !== undefined || (line as { isApiErrorMessage?: boolean }).isApiErrorMessage;
    if (!apiError) return;
    const text = (msg.content ?? [])
      .map((c) =>
        (c as { type?: string }).type === 'text' ? String((c as { text?: string }).text) : '',
      )
      .join('');
    startMessage();
    finishMessage({ stopReason: 'error', errorMessage: text || String(line.error) });
  };

  const onUser = (line: Record<string, unknown>): void => {
    const msg = line.message as { content?: unknown } | undefined;
    if (!Array.isArray(msg?.content)) return;
    for (const c of msg.content as Array<Record<string, unknown>>) {
      if (c?.type !== 'tool_result') continue;
      const id = String(c.tool_use_id ?? '');
      const name = openTurn?.toolCalls.get(id) ?? 'tool';
      const isError = c.is_error === true;
      const content = resultParts(c.content);
      const result: PiMessage = {
        role: 'toolResult',
        toolCallId: id,
        toolName: name,
        content,
        isError,
        timestamp: now(),
      };
      opts.emit({
        type: 'tool_execution_end',
        toolCallId: id,
        toolName: name,
        result: { content, isError },
        isError,
      });
      opts.record(result);
      openTurn?.results.push(result);
    }
    if (openTurn !== null && openTurn.results.length >= openTurn.toolCalls.size) closeTurn();
  };

  return {
    get sessionId() {
      return sessionId;
    },
    get finished() {
      return finished;
    },
    begin() {
      running = true;
      finished = false;
      opts.emit({ type: 'agent_start' });
    },
    push(line) {
      if (typeof line.session_id === 'string') sessionId = line.session_id;
      // A subagent's own stream (the Task tool) is not this chat's turn.
      if (line.parent_tool_use_id !== undefined && line.parent_tool_use_id !== null) return;
      switch (line.type) {
        case 'stream_event':
          onStreamEvent((line.event ?? {}) as Record<string, unknown>);
          break;
        case 'assistant':
          onAssistant(line);
          break;
        case 'user':
          onUser(line);
          break;
        case 'result': {
          finished = true;
          if (line.is_error === true && !inMessage && openTurn === null) {
            startMessage();
            finishMessage({
              stopReason: 'error',
              errorMessage: String(line.result ?? line.subtype ?? 'Claude Code stopped'),
            });
          }
          break;
        }
        default:
          break;
      }
    },
    end(how) {
      if (!running) return;
      running = false;
      if (inMessage) {
        finishMessage(
          how.aborted === true
            ? { stopReason: 'aborted' }
            : { stopReason: 'error', errorMessage: how.error ?? 'Claude Code stopped' },
        );
      } else if (!finished && openTurn === null) {
        startMessage();
        finishMessage(
          how.aborted === true
            ? { stopReason: 'aborted' }
            : { stopReason: 'error', errorMessage: how.error ?? 'Claude Code stopped' },
        );
      }
      closeTurn();
      opts.emit({ type: 'agent_end', messages: [] });
    },
  };
}
