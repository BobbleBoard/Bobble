/**
 * CLAUDE CODE, DRIVING A BOBBLE CHAT.
 *
 * The user (2026-11-22): "the harnesses page in settings currently asks users to run
 * commands … when it should be one click … running a terminal session in the
 * background and rendering outputs/tools" in Bobble's own UI.
 *
 * This stands where pi's bridge stands (pi-sessions `SessionBridge`): the chat sends
 * the same commands and gets the same events. Each message runs `claude -p` in the
 * chat's folder with `--input-format stream-json --output-format stream-json
 * --include-partial-messages`, pointed at the chat's own model (Bobble's llama-server
 * or a model on another computer — anything that answers Anthropic's `/v1/messages`),
 * and its stream is spoken as pi's events (claude-code-events.ts).
 *
 * THE CHAT IS A pi SESSION FILE. Every turn is written into the chat's file in pi's
 * format, so the sidebar lists it, reopening it rehydrates it, and switching the
 * harness back to pi carries on with the whole history. Claude Code's own session id
 * is kept beside it (claude-code-sessions.json) so the next message resumes it; a chat
 * Claude Code has not seen yet (one pi started, or an edit's fork) is handed over as a
 * transcript on its first message.
 *
 * LOCAL ONLY. Claude Code runs with its own config folder (none of the person's own
 * Claude Code login, settings or hooks), every non-essential connection off, and the
 * model's address set to the chat's model — nothing goes to Anthropic.
 */
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ExtensionUiAnswer, ImageContent, PiBridgeEvent } from '@bobble/engine';
import type { SessionBridge } from '../pi/pi-sessions';
import {
  AskBroker,
  checklistStatus,
  permissionDecision,
  permissionRequest,
  questionAnswers,
  questionRequest,
  stepStatus,
} from './agent-asks';
import {
  createClaudeCodeTranslator,
  type PiMessage,
  toolArgs,
  toolName,
} from './claude-code-events';

/** Where the chat's model answers, as Claude Code needs it. */
export interface ChatEndpoint {
  /** The server's root (no `/v1`): Claude Code adds `/v1/messages`. */
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey: string;
  readonly contextWindow: number;
  readonly maxTokens: number;
}

export interface ClaudeCodeBridgeOptions {
  /** The chat's folder: where Claude Code runs. */
  readonly cwd: string;
  /** A chat to open (a pi session file); a new one when absent. */
  readonly sessionPath?: string;
  /** pi's sessions folder (`~/.pi/agent/sessions`). */
  readonly sessionsDir: string;
  /** The `claude` executable. */
  readonly bin: string;
  /** Claude Code's own config folder, apart from the person's. */
  readonly configDir: string;
  /** The chat's model, read at each message (a switch applies to the next one). */
  readonly endpoint: (sel: { provider: string; modelId: string } | null) => ChatEndpoint | null;
  /** Where Claude Code session ids are kept, per chat file. */
  readonly idsFile: string;
  /** Extra environment (PATH under Finder, the app's own). */
  readonly env?: NodeJS.ProcessEnv;
  /** Bobble's permission mode (Settings), read when the bridge starts. */
  readonly permissionMode?: () => string;
  readonly spawnFn?: typeof spawn;
}

const hex8 = (): string => randomBytes(4).toString('hex');

/** pi's folder name for a working directory (session-manager getDefaultSessionDir). */
export function sessionDirFor(sessionsDir: string, cwd: string): string {
  return path.join(sessionsDir, `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`);
}

interface Entry {
  type: string;
  id?: string;
  parentId?: string | null;
  message?: PiMessage;
  [key: string]: unknown;
}

function readEntries(file: string): Entry[] {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .map((l) => JSON.parse(l) as Entry);
  } catch {
    return [];
  }
}

function readIds(file: string): Record<string, string> {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return raw !== null && typeof raw === 'object' ? (raw as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function textOf(m: PiMessage): string {
  const c = m.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return (c as Array<{ type?: string; text?: string }>)
    .filter((p) => p.type === 'text')
    .map((p) => p.text ?? '')
    .join('');
}

/** About 6k tokens of an earlier chat, at most. */
const TRANSCRIPT_MAX = 24_000;

/** A chat Claude Code has not seen, as words it can read on its first message. */
export function transcriptOf(messages: readonly PiMessage[]): string {
  const lines: string[] = [];
  for (const m of messages) {
    if (m.role === 'user') lines.push(`User: ${textOf(m)}`);
    else if (m.role === 'assistant') {
      const t = textOf(m).trim();
      const calls = Array.isArray(m.content)
        ? (m.content as Array<{ type?: string; name?: string }>).filter(
            (p) => p.type === 'toolCall',
          )
        : [];
      if (t !== '') lines.push(`Assistant: ${t}`);
      for (const c of calls) lines.push(`(Assistant used ${c.name ?? 'a tool'})`);
    }
  }
  // The newest part when it is long: a handover must fit the model's window.
  const text = lines.join('\n\n');
  return text.length > TRANSCRIPT_MAX ? `…\n\n${text.slice(text.length - TRANSCRIPT_MAX)}` : text;
}

export class ClaudeCodeBridge implements SessionBridge {
  readonly spawnPlan = { source: 'claude-code' };
  #alive = true;
  #exitResolve: (() => void) | null = null;
  readonly #exited: Promise<void>;
  #child: ChildProcess | null = null;
  #aborting = false;
  #cwd: string;
  #file: string;
  #lastId: string | null = null;
  #selection: { provider: string; modelId: string } | null = null;
  #permission: 'bypass' | 'ask' | 'review' = 'bypass';
  readonly #asks = new AskBroker((e) => this.#emit(e));
  #name: string | undefined;
  readonly #opts: ClaudeCodeBridgeOptions;
  readonly #onEvent: (event: PiBridgeEvent) => void;

  constructor(opts: ClaudeCodeBridgeOptions, onEvent: (event: PiBridgeEvent) => void) {
    this.#opts = opts;
    /* The mode the person chose, from the start: the app's `/harness set-mode` is sent
       when a chat opens, not again when one click restarts the chat on this agent. */
    const mode = opts.permissionMode?.() ?? 'bypass';
    this.#permission = mode === 'bypass' ? 'bypass' : mode === 'review-all' ? 'review' : 'ask';
    this.#onEvent = onEvent;
    this.#cwd = opts.cwd;
    this.#file = opts.sessionPath ?? this.#newFile();
    this.#exited = new Promise((r) => {
      this.#exitResolve = r;
    });
    this.#loadTail();
  }

  get alive(): boolean {
    return this.#alive;
  }

  get pid(): number {
    return this.#child?.pid ?? process.pid;
  }

  ready(): Promise<void> {
    return Promise.resolve();
  }

  whenExited(): Promise<void> {
    return this.#exited;
  }

  #emit(e: Record<string, unknown>): void {
    this.#onEvent(e as unknown as PiBridgeEvent);
  }

  #newFile(): string {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(
      sessionDirFor(this.#opts.sessionsDir, this.#cwd),
      `${ts}_${randomUUID()}.jsonl`,
    );
  }

  #loadTail(): void {
    const entries = readEntries(this.#file);
    const header = entries.find((e) => e.type === 'session');
    if (typeof header?.cwd === 'string' && header.cwd !== '' && fs.existsSync(header.cwd)) {
      this.#cwd = header.cwd;
    }
    const last = [...entries].reverse().find((e) => typeof e.id === 'string');
    this.#lastId = last?.id ?? null;
  }

  /** Append one entry to the chat's file (its header first, when it is new). */
  #append(entry: Entry): void {
    if (!fs.existsSync(this.#file)) {
      fs.mkdirSync(path.dirname(this.#file), { recursive: true });
      const header = {
        type: 'session',
        version: 3,
        id: path.basename(this.#file, '.jsonl').split('_').pop() ?? randomUUID(),
        timestamp: new Date().toISOString(),
        cwd: this.#cwd,
      };
      fs.writeFileSync(this.#file, `${JSON.stringify(header)}\n`);
    }
    fs.appendFileSync(this.#file, `${JSON.stringify(entry)}\n`);
  }

  #record(message: PiMessage): void {
    const id = hex8();
    this.#append({
      type: 'message',
      id,
      parentId: this.#lastId,
      timestamp: new Date().toISOString(),
      message,
    });
    this.#lastId = id;
  }

  #messages(): PiMessage[] {
    return readEntries(this.#file)
      .filter((e) => e.type === 'message' && e.message !== undefined)
      .map((e) => e.message as PiMessage);
  }

  #claudeId(): string | null {
    return readIds(this.#opts.idsFile)[this.#file] ?? null;
  }

  #saveClaudeId(id: string): void {
    const ids = readIds(this.#opts.idsFile);
    if (ids[this.#file] === id) return;
    try {
      fs.mkdirSync(path.dirname(this.#opts.idsFile), { recursive: true });
      fs.writeFileSync(
        this.#opts.idsFile,
        `${JSON.stringify({ ...ids, [this.#file]: id }, null, 2)}\n`,
      );
    } catch {
      /* the next message hands the chat over as a transcript instead */
    }
  }

  #forgetClaudeId(): void {
    const ids = readIds(this.#opts.idsFile);
    if (ids[this.#file] === undefined) return;
    delete ids[this.#file];
    try {
      fs.writeFileSync(this.#opts.idsFile, `${JSON.stringify(ids, null, 2)}\n`);
    } catch {
      /* the next message resumes, and says so again */
    }
  }

  #state(): Record<string, unknown> {
    const ep = this.#opts.endpoint(this.#selection);
    return {
      model:
        ep === null
          ? null
          : {
              id: ep.model,
              name: `${ep.model} · Claude Code`,
              api: 'anthropic-messages',
              provider: this.#selection?.provider ?? 'claude-code',
              baseUrl: ep.baseUrl,
              reasoning: true,
              input: ['text', 'image'],
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              contextWindow: ep.contextWindow,
              maxTokens: ep.maxTokens,
            },
      thinkingLevel: 'medium',
      isStreaming: this.#child !== null,
      isCompacting: false,
      steeringMode: 'all',
      followUpMode: 'all',
      sessionFile: this.#file,
      sessionId: path.basename(this.#file, '.jsonl').split('_').pop() ?? '',
      ...(this.#name !== undefined ? { sessionName: this.#name } : {}),
      autoCompactionEnabled: true,
      messageCount: this.#messages().length,
      pendingMessageCount: 0,
    };
  }

  /** An app command the chat sends as a message (`/harness …`): kept here, not sent. */
  #appCommand(message: string): boolean {
    const m = message.trim().match(/^\/harness\s+(\S+)\s*(.*)$/s);
    if (m === null) return false;
    const [, verb, rest] = m;
    if (verb === 'set-mode') {
      const v = rest?.trim() ?? '';
      this.#permission = v === 'bypass' ? 'bypass' : v === 'review-all' ? 'review' : 'ask';
    }
    if (verb === 'workspace' && rest !== undefined && rest.trim() !== '') {
      const dir = rest.trim();
      if (fs.existsSync(dir)) this.#cwd = dir;
    }
    return true;
  }

  #userLine(text: string, images: readonly ImageContent[] = []): string {
    const content: Array<Record<string, unknown>> = [{ type: 'text', text }];
    for (const img of images) {
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: img.mimeType, data: img.data },
      });
    }
    return `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;
  }

  prompt(
    message: string,
    opts?: { images?: ImageContent[]; streamingBehavior?: 'steer' | 'followUp' },
  ): Promise<unknown> {
    if (this.#appCommand(message)) return Promise.resolve({ success: true });
    // A message while a turn runs goes to the same run (Claude Code reads it next).
    if (this.#child !== null) {
      this.#child.stdin?.write(this.#userLine(message, opts?.images));
      this.#record({
        role: 'user',
        content: [{ type: 'text', text: message }, ...(opts?.images ?? [])],
        timestamp: Date.now(),
      });
      return Promise.resolve({ success: true });
    }
    return this.#run(message, opts?.images ?? []);
  }

  async #run(message: string, images: ImageContent[]): Promise<unknown> {
    const ep = this.#opts.endpoint(this.#selection);
    const resume = this.#claudeId();
    const earlier = resume === null ? this.#messages() : [];
    this.#record({
      role: 'user',
      content: [{ type: 'text', text: message }, ...images],
      timestamp: Date.now(),
    });
    const translator = createClaudeCodeTranslator({
      emit: (e) => this.#emit(e),
      record: (m) => this.#record(m),
      model: ep?.model ?? 'claude-code',
    });
    /* Say which chat file this is before the turn starts, the way pi's get_state does: a
       chat started on this agent otherwise kept pointing at the file it had before the
       one-click restart, and the sidebar showed the chat twice until the turn ended. */
    this.#emit({ type: 'response', command: 'get_state', success: true, data: this.#state() });
    translator.begin();
    if (ep === null) {
      translator.end({
        error: 'No model is running for this chat. Pick one in the model menu, then send again.',
      });
      return { success: true };
    }
    // A chat Claude Code has not seen yet is handed over with what was said.
    const text =
      earlier.length > 0
        ? `Earlier in this conversation:\n\n${transcriptOf(earlier)}\n\n---\n\n${message}`
        : message;
    /* Claude Code compacts at a share of a 200k window; set it to this model's. */
    const pct = Math.max(10, Math.min(90, Math.floor(((ep.contextWindow * 0.7) / 200_000) * 100)));
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...this.#opts.env,
      CLAUDE_CONFIG_DIR: this.#opts.configDir,
      ANTHROPIC_BASE_URL: ep.baseUrl,
      ANTHROPIC_API_KEY: ep.apiKey,
      ANTHROPIC_MODEL: ep.model,
      ANTHROPIC_SMALL_FAST_MODEL: ep.model,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: ep.model,
      ANTHROPIC_DEFAULT_SONNET_MODEL: ep.model,
      ANTHROPIC_DEFAULT_OPUS_MODEL: ep.model,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_TELEMETRY: '1',
      DISABLE_ERROR_REPORTING: '1',
      DISABLE_AUTOUPDATER: '1',
      CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: String(pct),
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(Math.min(16_000, ep.maxTokens)),
      NO_PROXY: '*',
      no_proxy: '*',
    };
    delete env.ANTHROPIC_AUTH_TOKEN;
    const args = [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      // A search that would go to Anthropic's servers is not on offer.
      '--disallowedTools',
      'WebSearch',
      /* Its questions — may I run this, which of these do you mean, is this plan right —
         come over stdio as control requests and are answered from Bobble's cards. */
      '--permission-prompt-tool',
      'stdio',
      ...(this.#permission === 'bypass'
        ? ['--dangerously-skip-permissions']
        : ['--permission-mode', this.#permission === 'review' ? 'default' : 'acceptEdits']),
      ...(resume !== null ? ['--resume', resume] : []),
    ];
    fs.mkdirSync(this.#cwd, { recursive: true });
    const child = (this.#opts.spawnFn ?? spawn)(this.#opts.bin, args, {
      cwd: this.#cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    });
    this.#child = child;
    this.#aborting = false;
    const stderr: string[] = [];
    let buf = '';
    let tooLong = false;
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      buf += chunk;
      let nl = buf.indexOf('\n');
      while (nl !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        nl = buf.indexOf('\n');
        if (line === '') continue;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (parsed.type === 'control_request') {
          void this.#control(child, parsed);
          continue;
        }
        this.#todos(parsed);
        translator.push(parsed);
        if (translator.sessionId !== null) this.#saveClaudeId(translator.sessionId);
        /* MEASURED 2026-11-23 (Flash-Next, 64k window): Claude Code's third compaction came
           back empty and the run ended "Prompt is too long". Resuming that session would
           end the same way, so the next message starts a fresh one, handed the chat. */
        if (parsed.type === 'result' && /prompt is too long/i.test(String(parsed.result ?? ''))) {
          tooLong = true;
        }
        // The run's answer is in: let it go (stdin closed ends the process).
        if (parsed.type === 'result') child.stdin?.end();
      }
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr.push(chunk);
      if (stderr.length > 40) stderr.shift();
      this.#emit({ type: '_stderr', text: chunk });
    });
    child.on('error', (err) => stderr.push(String(err)));
    child.stdin?.write(this.#userLine(text, images));
    await new Promise<void>((resolve) => {
      child.on('close', (code) => {
        this.#child = null;
        if (tooLong) this.#forgetClaudeId();
        const tail = stderr.join('').trim().split('\n').slice(-3).join(' ');
        translator.end(
          this.#aborting
            ? { aborted: true }
            : {
                error:
                  code === 0
                    ? 'Claude Code ended without an answer.'
                    : /404|not found/i.test(tail)
                      ? "This model's server does not answer Claude Code (it needs /v1/messages). Pick a llama.cpp model or one on another computer."
                      : tail || `Claude Code stopped (exit ${code ?? 'signal'}).`,
              },
        );
        resolve();
      });
    });
    return { success: true };
  }

  steer(message: string): Promise<unknown> {
    return this.prompt(message, { streamingBehavior: 'steer' });
  }

  abort(): Promise<unknown> {
    const child = this.#child;
    this.#asks.cancelAll();
    if (child === null) return Promise.resolve({ success: true });
    this.#aborting = true;
    // Its own Stop first (Esc in its terminal), then the process if it does not end.
    child.stdin?.write(
      `${JSON.stringify({ type: 'control_request', request_id: `bobble-int-${Date.now()}`, request: { subtype: 'interrupt' } })}\n`,
    );
    setTimeout(() => {
      if (this.#child === child) this.#signal(child, 'SIGINT');
    }, 1500);
    setTimeout(() => {
      if (this.#child === child) this.#signal(child, 'SIGKILL');
    }, 4500);
    return Promise.resolve({ success: true });
  }

  /** Answer one of Claude Code's control requests (`--permission-prompt-tool stdio`). */
  async #control(child: ChildProcess, msg: Record<string, unknown>): Promise<void> {
    const req = (msg.request ?? {}) as Record<string, unknown>;
    const reply = (response: Record<string, unknown>) =>
      child.stdin?.write(
        `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response } })}\n`,
      );
    if (req.subtype !== 'can_use_tool') {
      child.stdin?.write(
        `${JSON.stringify({ type: 'control_response', response: { subtype: 'error', request_id: msg.request_id, error: `Bobble does not handle ${String(req.subtype)}` } })}\n`,
      );
      return;
    }
    const tool = String(req.tool_name ?? '');
    const input = (req.input ?? {}) as Record<string, unknown>;
    // AskUserQuestion: each question on Bobble's question card; the answers go back in.
    if (tool === 'AskUserQuestion') {
      const answers: Record<string, string> = {};
      for (const q of (Array.isArray(input.questions) ? input.questions : []) as Array<
        Record<string, unknown>
      >) {
        const options = (
          (Array.isArray(q.options) ? q.options : []) as Array<Record<string, unknown>>
        ).map((o) => ({
          label: String(o.label ?? ''),
          ...(typeof o.description === 'string' ? { description: o.description } : {}),
        }));
        const picked = questionAnswers(
          await this.#asks.ask(
            questionRequest(
              this.#asks.nextId('cc-ask'),
              String(q.question ?? q.header ?? ''),
              options,
              q.multiSelect === true,
            ),
          ),
        );
        answers[String(q.question ?? '')] = picked.join(', ');
      }
      reply({ behavior: 'allow', updatedInput: { ...input, answers } });
      return;
    }
    // ExitPlanMode: the plan, for the person to approve before the work starts.
    const reason =
      tool === 'ExitPlanMode'
        ? `Claude Code's plan:\n\n${String(input.plan ?? '')}`
        : `Claude Code wants to use ${tool}.`;
    const d = permissionDecision(
      await this.#asks.ask(
        permissionRequest(
          this.#asks.nextId('cc-perm'),
          tool === 'ExitPlanMode' ? 'plan' : toolName(tool),
          reason,
          toolArgs(tool, input),
        ),
      ),
    );
    if (d === 'deny') {
      reply({ behavior: 'deny', message: 'The person did not allow this.' });
      return;
    }
    const suggestions = Array.isArray(req.permission_suggestions) ? req.permission_suggestions : [];
    reply({
      behavior: 'allow',
      updatedInput: input,
      ...(d === 'session' && suggestions.length > 0 ? { updatedPermissions: suggestions } : {}),
    });
  }

  /** TodoWrite → the chat's checklist (agent-asks checklistStatus). */
  #todos(line: Record<string, unknown>): void {
    if (line.type !== 'assistant') return;
    const content = ((line.message as { content?: unknown[] } | undefined)?.content ?? []) as Array<
      Record<string, unknown>
    >;
    for (const c of content) {
      if (c.type !== 'tool_use' || c.name !== 'TodoWrite') continue;
      const todos = ((c.input as { todos?: unknown[] } | undefined)?.todos ?? []) as Array<
        Record<string, unknown>
      >;
      this.#emit(
        checklistStatus(
          todos.map((t) => ({
            text: String(t.content ?? t.activeForm ?? ''),
            status: stepStatus(t.status),
          })),
          { working: true, cwd: this.#cwd },
        ),
      );
    }
  }

  #signal(child: ChildProcess, sig: NodeJS.Signals): void {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, sig);
    } catch {
      try {
        child.kill(sig);
      } catch {
        /* gone */
      }
    }
  }

  bash(command: string): Promise<{
    data: { output: string; exitCode: number; cancelled: boolean; truncated: boolean };
  }> {
    return new Promise((resolve) => {
      execFile(
        '/bin/zsh',
        ['-lc', command],
        { cwd: this.#cwd, maxBuffer: 4 << 20 },
        (err, stdout, stderr) => {
          const code = (err as { code?: number } | null)?.code;
          resolve({
            data: {
              output: `${stdout}${stderr}`,
              exitCode: typeof code === 'number' ? code : err === null ? 0 : 1,
              cancelled: false,
              truncated: false,
            },
          });
        },
      );
    });
  }

  respondUi(id: string, answer: ExtensionUiAnswer): boolean {
    return this.#asks.respond(id, answer);
  }

  async send(
    cmd: { type: string; [key: string]: unknown },
    _opts?: { timeoutMs?: number },
  ): Promise<{ success: boolean; data?: unknown }> {
    switch (cmd.type) {
      case 'get_state':
        return { success: true, data: this.#state() };
      case 'get_messages':
        return { success: true, data: { messages: this.#messages() } };
      case 'get_available_models': {
        const m = this.#state().model;
        return { success: true, data: { models: m === null ? [] : [m] } };
      }
      case 'set_model':
        this.#selection = { provider: String(cmd.provider), modelId: String(cmd.modelId) };
        return { success: true, data: this.#state().model };
      case 'switch_session': {
        await this.abort();
        this.#file = String(cmd.sessionPath);
        this.#loadTail();
        return { success: true, data: { cancelled: false } };
      }
      case 'new_session': {
        await this.abort();
        this.#file = this.#newFile();
        this.#lastId = null;
        this.#name = undefined;
        return { success: true, data: { cancelled: false } };
      }
      case 'set_session_name':
        this.#name = String(cmd.name ?? '');
        return { success: true };
      case 'get_fork_messages': {
        const messages = readEntries(this.#file)
          .filter((e) => e.type === 'message' && e.message?.role === 'user')
          .map((e) => ({ entryId: e.id, text: textOf(e.message as PiMessage) }));
        return { success: true, data: { messages } };
      }
      case 'fork':
        return { success: true, data: this.#fork(String(cmd.entryId)) };
      case 'get_commands':
        return { success: true, data: { commands: [] } };
      case 'abort':
        await this.abort();
        return { success: true };
      default:
        // compact, thinking level, auto-compaction…: Claude Code keeps its own.
        return { success: true };
    }
  }

  /** A new chat file holding everything before `entryId` (an edit's branch). */
  #fork(entryId: string): { text: string; cancelled: boolean } {
    const entries = readEntries(this.#file);
    const at = entries.findIndex((e) => e.id === entryId);
    const target = entries[at];
    const before =
      at < 0
        ? entries.filter((e) => e.type !== 'session')
        : entries.slice(0, at).filter((e) => e.type !== 'session');
    const parent = this.#file;
    this.#file = this.#newFile();
    fs.mkdirSync(path.dirname(this.#file), { recursive: true });
    const header = {
      type: 'session',
      version: 3,
      id: path.basename(this.#file, '.jsonl').split('_').pop(),
      timestamp: new Date().toISOString(),
      cwd: this.#cwd,
      parentSession: parent,
    };
    fs.writeFileSync(
      this.#file,
      `${[header, ...before].map((e) => JSON.stringify(e)).join('\n')}\n`,
    );
    this.#lastId = [...before].reverse().find((e) => typeof e.id === 'string')?.id ?? null;
    return { text: target?.message !== undefined ? textOf(target.message) : '', cancelled: false };
  }

  killNow(): void {
    if (this.#child !== null) this.#signal(this.#child, 'SIGKILL');
    this.#finish();
  }

  dispose(): void {
    this.#asks.cancelAll();
    if (this.#child !== null) {
      this.#aborting = true;
      this.#signal(this.#child, 'SIGTERM');
    }
    this.#finish();
  }

  #finish(): void {
    if (!this.#alive) return;
    this.#alive = false;
    this.#emit({ type: '_bridge_exit', code: 0, signal: null });
    this.#exitResolve?.();
  }
}

/** Claude Code's own config folder for Bobble (none of the person's own). */
export function claudeCodeConfigDir(home: string = os.homedir()): string {
  return path.join(home, '.bobble', 'claude-code');
}
