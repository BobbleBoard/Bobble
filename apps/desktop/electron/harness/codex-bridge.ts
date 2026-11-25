/**
 * CODEX, DRIVING A BOBBLE CHAT.
 *
 * The user (2026-11-25): Codex and Claude Code should be "a one click install and setup
 * from the settings panel to have the full codex / cc harnesses working in bobble with
 * full support for whatever TUI controls they may have".
 *
 * Codex's own client protocol is `codex app-server` (JSON-RPC over stdio, what its IDE
 * extension speaks): threads, turns, streamed items, and the questions its terminal asks
 * — may I run this command, may I change these files, which of these do you mean. This
 * bridge stands where pi's does (pi-sessions SessionBridge):
 *   - each message is a `turn/start` on the chat's thread; a message mid-turn steers it
 *     (`turn/steer`); Stop is `turn/interrupt`; `/compact` compacts the thread;
 *   - approvals and questions become Bobble's permission and question cards (agent-asks.ts);
 *   - the stream is spoken as pi's events (codex-events.ts) and the chat is a pi session file
 *     (chat-file.ts), its Codex thread id kept beside it so the next message resumes it.
 *
 * THE MODEL IS THE CHAT'S, AND NOTHING LEAVES THE MAC FOR OPENAI. Codex speaks only the
 * Responses API; it is pointed at responses-shim.ts on 127.0.0.1, which serves it from the
 * chat's model (Bobble's llama-server or a model on another computer). Its own home is
 * `~/.bobble/codex` (none of the person's Codex login or config), and loopback is kept off
 * the Mac's system proxy (Codex otherwise sends even 127.0.0.1 through it).
 */
import { type ChildProcess, execFile, spawn } from 'node:child_process';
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
import { ChatFile, ExternalIds, transcriptOf } from './chat-file';
import type { ChatEndpoint } from './claude-code-bridge';
import { CodexTranslator } from './codex-events';
import { startResponsesShim } from './responses-shim';

type J = Record<string, unknown>;

export interface CodexBridgeOptions {
  readonly cwd: string;
  readonly sessionPath?: string;
  readonly sessionsDir: string;
  /** The `codex` executable. */
  readonly bin: string;
  /** Codex's own home for Bobble (CODEX_HOME). */
  readonly home: string;
  readonly endpoint: (sel: { provider: string; modelId: string } | null) => ChatEndpoint | null;
  /** chat file → Codex thread id. */
  readonly idsFile: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly spawnFn?: typeof spawn;
  /** Bobble's permission mode (Settings), read when the bridge starts. */
  readonly permissionMode?: () => string;
}

/** Bobble's permission modes, as Codex's approval policy and sandbox. */
function policyFor(mode: 'bypass' | 'ask' | 'review'): { approvalPolicy: string; sandbox: string } {
  if (mode === 'bypass') return { approvalPolicy: 'never', sandbox: 'danger-full-access' };
  if (mode === 'review') return { approvalPolicy: 'untrusted', sandbox: 'workspace-write' };
  return { approvalPolicy: 'on-request', sandbox: 'workspace-write' };
}

export class CodexBridge implements SessionBridge {
  readonly spawnPlan = { source: 'codex' };
  readonly #o: CodexBridgeOptions;
  readonly #onEvent: (e: PiBridgeEvent) => void;
  readonly #chat: ChatFile;
  readonly #ids: ExternalIds;
  readonly #asks: AskBroker;
  #alive = true;
  #exitResolve: (() => void) | null = null;
  readonly #exited: Promise<void>;
  #child: ChildProcess | null = null;
  #shim: { url: string; close: () => void } | null = null;
  #serverKey = '';
  #rpcSeq = 0;
  readonly #pending = new Map<number, { resolve: (v: J) => void; reject: (e: Error) => void }>();
  #loadedThreads = new Set<string>();
  #translator: CodexTranslator | null = null;
  #turnDone: (() => void) | null = null;
  #threadId: string | null = null;
  #selection: { provider: string; modelId: string } | null = null;
  #mode: 'bypass' | 'ask' | 'review' = 'ask';
  #name: string | undefined;

  constructor(opts: CodexBridgeOptions, onEvent: (e: PiBridgeEvent) => void) {
    this.#o = opts;
    this.#onEvent = onEvent;
    const mode = opts.permissionMode?.() ?? 'reviewer';
    this.#mode = mode === 'bypass' ? 'bypass' : mode === 'review-all' ? 'review' : 'ask';
    this.#chat = new ChatFile(opts.sessionsDir, opts.cwd, opts.sessionPath);
    this.#ids = new ExternalIds(opts.idsFile);
    this.#asks = new AskBroker((e) => this.#emit(e));
    this.#exited = new Promise((r) => {
      this.#exitResolve = r;
    });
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

  // ── the app-server process ────────────────────────────────────────────────

  async #server(ep: ChatEndpoint): Promise<void> {
    const key = `${ep.baseUrl}|${ep.model}`;
    if (this.#child !== null && this.#serverKey === key) return;
    this.#stopServer();
    this.#serverKey = key;
    // A model switch changes the key above, and the server starts again on the new one.
    this.#shim = await startResponsesShim(() => ep);
    fs.mkdirSync(this.#o.home, { recursive: true });
    const args = [
      'app-server',
      '-c',
      'model_provider="bobble"',
      '-c',
      'model_providers.bobble.name="Bobble"',
      '-c',
      `model_providers.bobble.base_url="${this.#shim.url}"`,
      '-c',
      'model_providers.bobble.wire_api="responses"',
      '-c',
      'model_providers.bobble.supports_websockets=false',
      '-c',
      'model_providers.bobble.requires_openai_auth=false',
      '-c',
      'model_providers.bobble.experimental_bearer_token="local"',
      '-c',
      `model="${ep.model}"`,
      '-c',
      `model_context_window=${ep.contextWindow}`,
      '-c',
      'check_for_update_on_startup=false',
      '-c',
      'analytics.enabled=false',
    ];
    const child = (this.#o.spawnFn ?? spawn)(this.#o.bin, args, {
      cwd: this.#chat.cwd,
      env: {
        ...process.env,
        ...this.#o.env,
        CODEX_HOME: this.#o.home,
        // Codex sends even 127.0.0.1 through the Mac's system proxy unless told not to.
        NO_PROXY: '127.0.0.1,localhost',
        no_proxy: '127.0.0.1,localhost',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    });
    this.#child = child;
    this.#loadedThreads = new Set();
    let buf = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      buf += chunk;
      let nl = buf.indexOf('\n');
      while (nl !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        nl = buf.indexOf('\n');
        if (line !== '') this.#onLine(line);
      }
    });
    child.stderr?.on('data', () => {
      /* Codex logs to stderr; the chat hears it through its notifications */
    });
    child.on('close', () => {
      if (this.#child !== child) return;
      this.#child = null;
      for (const [, p] of this.#pending) p.reject(new Error('Codex stopped'));
      this.#pending.clear();
      this.#asks.cancelAll();
      this.#translator?.end({ error: 'Codex stopped.' });
      this.#turnDone?.();
    });
    await this.#rpc('initialize', {
      clientInfo: { name: 'bobble', title: 'Bobble', version: '0.1.0' },
      capabilities: null,
    });
    this.#send({ method: 'initialized' });
  }

  #stopServer(): void {
    if (this.#child !== null) {
      const c = this.#child;
      this.#child = null;
      try {
        if (c.pid !== undefined) process.kill(-c.pid, 'SIGTERM');
      } catch {
        c.kill('SIGTERM');
      }
    }
    this.#shim?.close();
    this.#shim = null;
  }

  #send(m: J): void {
    this.#child?.stdin?.write(`${JSON.stringify(m)}\n`);
  }

  #rpc(method: string, params: J): Promise<J> {
    const id = ++this.#rpcSeq;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#send({ id, method, params });
    });
  }

  #onLine(line: string): void {
    let m: J;
    try {
      m = JSON.parse(line) as J;
    } catch {
      return;
    }
    if (m.id !== undefined && m.method === undefined) {
      const p = this.#pending.get(Number(m.id));
      if (p === undefined) return;
      this.#pending.delete(Number(m.id));
      if (m.error !== undefined) p.reject(new Error(String((m.error as J).message ?? 'error')));
      else p.resolve((m.result ?? {}) as J);
      return;
    }
    if (m.id !== undefined && typeof m.method === 'string') {
      void this.#serverRequest(m.id, m.method, (m.params ?? {}) as J);
      return;
    }
    if (typeof m.method === 'string') {
      // Its plan → the chat's checklist.
      if (m.method === 'turn/plan/updated') {
        const plan = ((m.params as J | undefined)?.plan ?? []) as J[];
        this.#emit(
          checklistStatus(
            plan.map((p) => ({ text: String(p.step ?? ''), status: stepStatus(p.status) })),
            { working: true, cwd: this.#chat.cwd },
          ),
        );
      }
      this.#translator?.notify(m.method, (m.params ?? {}) as J);
      if (m.method === 'turn/completed') {
        this.#translator = null;
        this.#turnDone?.();
      }
    }
  }

  /** Codex asks the person something: a card in the chat, the answer back to Codex. */
  async #serverRequest(id: unknown, method: string, params: J): Promise<void> {
    const reply = (result: J) => this.#send({ id, result });
    if (method === 'item/commandExecution/requestApproval' || method === 'execCommandApproval') {
      const command = Array.isArray(params.command)
        ? (params.command as string[]).join(' ')
        : String(params.command ?? '');
      const d = permissionDecision(
        await this.#asks.ask(
          permissionRequest(
            this.#asks.nextId('codex-run'),
            'bash',
            String(params.reason ?? 'Codex wants to run a command.'),
            { command },
          ),
        ),
      );
      if (method === 'execCommandApproval')
        reply({
          decision: d === 'once' ? 'approved' : d === 'session' ? 'approved_for_session' : 'denied',
        });
      else
        reply({
          decision: d === 'once' ? 'accept' : d === 'session' ? 'acceptForSession' : 'decline',
        });
      return;
    }
    if (method === 'item/fileChange/requestApproval' || method === 'applyPatchApproval') {
      const d = permissionDecision(
        await this.#asks.ask(
          permissionRequest(
            this.#asks.nextId('codex-edit'),
            'edit',
            String(params.reason ?? 'Codex wants to change files.'),
            {
              path: String(params.grantRoot ?? this.#chat.cwd),
            },
          ),
        ),
      );
      if (method === 'applyPatchApproval')
        reply({
          decision: d === 'once' ? 'approved' : d === 'session' ? 'approved_for_session' : 'denied',
        });
      else
        reply({
          decision: d === 'once' ? 'accept' : d === 'session' ? 'acceptForSession' : 'decline',
        });
      return;
    }
    if (method === 'item/permissions/requestApproval') {
      const d = permissionDecision(
        await this.#asks.ask(
          permissionRequest(
            this.#asks.nextId('codex-perm'),
            'permissions',
            String(params.reason ?? 'Codex asks for more access.'),
            params,
          ),
        ),
      );
      reply({
        decision: d === 'once' ? 'accept' : d === 'session' ? 'acceptForSession' : 'decline',
      });
      return;
    }
    if (method === 'item/tool/requestUserInput') {
      const answers: Record<string, { answers: string[] }> = {};
      for (const q of (Array.isArray(params.questions) ? params.questions : []) as J[]) {
        const options = ((Array.isArray(q.options) ? q.options : []) as J[]).map((o) => ({
          label: String(o.label ?? ''),
          ...(typeof o.description === 'string' ? { description: o.description } : {}),
        }));
        const a = questionAnswers(
          await this.#asks.ask(
            questionRequest(
              this.#asks.nextId('codex-ask'),
              String(q.question ?? q.header ?? ''),
              options,
            ),
          ),
        );
        answers[String(q.id)] = { answers: a };
      }
      reply({ answers });
      return;
    }
    // MCP elicitations, dynamic tools, sign-in refreshes: nothing here answers those.
    this.#send({ id, error: { code: -32601, message: `Bobble does not handle ${method}` } });
  }

  // ── messages ──────────────────────────────────────────────────────────────

  #appCommand(message: string): boolean {
    const m = message.trim().match(/^\/harness\s+(\S+)\s*(.*)$/s);
    if (m === null) return false;
    const [, verb, rest] = m;
    if (verb === 'set-mode') {
      const v = rest?.trim() ?? '';
      this.#mode = v === 'bypass' ? 'bypass' : v === 'review-all' ? 'review' : 'ask';
    }
    if (verb === 'workspace' && rest !== undefined && fs.existsSync(rest.trim()))
      this.#chat.cwd = rest.trim();
    return true;
  }

  async #thread(ep: ChatEndpoint): Promise<{ id: string; handover: string | null }> {
    const known = this.#ids.get(this.#chat.file);
    const pol = policyFor(this.#mode);
    if (known !== null) {
      if (!this.#loadedThreads.has(known)) {
        try {
          await this.#rpc('thread/resume', { threadId: known, cwd: this.#chat.cwd, ...pol });
          this.#loadedThreads.add(known);
        } catch {
          this.#ids.forget(this.#chat.file);
          return this.#thread(ep);
        }
      }
      return { id: known, handover: null };
    }
    const earlier = this.#chat.messages();
    const r = await this.#rpc('thread/start', {
      cwd: this.#chat.cwd,
      model: ep.model,
      modelProvider: 'bobble',
      ...pol,
    });
    const id = String((r.thread as J | undefined)?.id ?? '');
    this.#ids.set(this.#chat.file, id);
    this.#loadedThreads.add(id);
    return { id, handover: earlier.length > 0 ? transcriptOf(earlier) : null };
  }

  #input(text: string, images: readonly ImageContent[]): J[] {
    return [
      { type: 'text', text, text_elements: [] },
      ...images.map((i) => ({ type: 'image', url: `data:${i.mimeType};base64,${i.data}` })),
    ];
  }

  async prompt(
    message: string,
    opts?: { images?: ImageContent[]; streamingBehavior?: 'steer' | 'followUp' },
  ): Promise<unknown> {
    if (this.#appCommand(message)) return { success: true };
    const images = opts?.images ?? [];
    // Mid-turn: the message joins the running turn.
    if (this.#translator !== null && this.#threadId !== null && this.#translator.turnId !== null) {
      this.#chat.record({
        role: 'user',
        content: [{ type: 'text', text: message }, ...images],
        timestamp: Date.now(),
      });
      await this.#rpc('turn/steer', {
        threadId: this.#threadId,
        input: this.#input(message, images),
        expectedTurnId: this.#translator.turnId,
      }).catch(() => undefined);
      return { success: true };
    }
    const ep = this.#o.endpoint(this.#selection);
    this.#chat.record({
      role: 'user',
      content: [{ type: 'text', text: message }, ...images],
      timestamp: Date.now(),
    });
    const translator = new CodexTranslator({
      emit: (e) => this.#emit(e),
      record: (m) => this.#chat.record(m),
      model: ep?.model ?? 'codex',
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
    try {
      await this.#server(ep);
      const { id, handover } = await this.#thread(ep);
      this.#threadId = id;
      // Slash commands Codex's terminal has, done through its protocol.
      if (/^\/compact\b/.test(message.trim())) {
        await this.#rpc('thread/compact/start', { threadId: id });
        translator.end({});
        return { success: true };
      }
      this.#translator = translator;
      const done = new Promise<void>((r) => {
        this.#turnDone = r;
      });
      const text =
        handover !== null
          ? `Earlier in this conversation:\n\n${handover}\n\n---\n\n${message}`
          : message;
      await this.#rpc('turn/start', {
        threadId: id,
        input: this.#input(text, images),
        cwd: this.#chat.cwd,
        approvalPolicy: policyFor(this.#mode).approvalPolicy,
      });
      await done;
    } catch (e) {
      translator.end({ error: String(e instanceof Error ? e.message : e) });
      this.#translator = null;
    }
    return { success: true };
  }

  steer(message: string): Promise<unknown> {
    return this.prompt(message, { streamingBehavior: 'steer' });
  }

  async abort(): Promise<unknown> {
    this.#asks.cancelAll();
    const t = this.#translator;
    if (t !== null && this.#threadId !== null && t.turnId !== null) {
      await this.#rpc('turn/interrupt', { threadId: this.#threadId, turnId: t.turnId }).catch(
        () => undefined,
      );
    }
    return { success: true };
  }

  bash(command: string): Promise<{
    data: { output: string; exitCode: number; cancelled: boolean; truncated: boolean };
  }> {
    return new Promise((resolve) => {
      execFile(
        '/bin/zsh',
        ['-lc', command],
        { cwd: this.#chat.cwd, maxBuffer: 4 << 20 },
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

  #state(): Record<string, unknown> {
    const ep = this.#o.endpoint(this.#selection);
    return {
      model:
        ep === null
          ? null
          : {
              id: ep.model,
              name: `${ep.model} · Codex`,
              api: 'openai-responses',
              provider: this.#selection?.provider ?? 'codex',
              baseUrl: ep.baseUrl,
              reasoning: true,
              input: ['text', 'image'],
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              contextWindow: ep.contextWindow,
              maxTokens: ep.maxTokens,
            },
      thinkingLevel: 'medium',
      isStreaming: this.#translator !== null,
      isCompacting: false,
      steeringMode: 'all',
      followUpMode: 'all',
      sessionFile: this.#chat.file,
      sessionId: this.#chat.id,
      ...(this.#name !== undefined ? { sessionName: this.#name } : {}),
      autoCompactionEnabled: true,
      messageCount: this.#chat.messages().length,
      pendingMessageCount: 0,
    };
  }

  async send(
    cmd: { type: string; [key: string]: unknown },
    _opts?: { timeoutMs?: number },
  ): Promise<{ success: boolean; data?: unknown }> {
    switch (cmd.type) {
      case 'get_state':
        return { success: true, data: this.#state() };
      case 'get_messages':
        return { success: true, data: { messages: this.#chat.messages() } };
      case 'get_available_models': {
        const m = this.#state().model;
        return { success: true, data: { models: m === null ? [] : [m] } };
      }
      case 'set_model':
        this.#selection = { provider: String(cmd.provider), modelId: String(cmd.modelId) };
        return { success: true, data: this.#state().model };
      case 'switch_session':
        await this.abort();
        this.#chat.open(String(cmd.sessionPath));
        this.#threadId = null;
        return { success: true, data: { cancelled: false } };
      case 'new_session':
        await this.abort();
        this.#chat.fresh();
        this.#threadId = null;
        this.#name = undefined;
        return { success: true, data: { cancelled: false } };
      case 'set_session_name':
        this.#name = String(cmd.name ?? '');
        return { success: true };
      case 'get_fork_messages':
        return { success: true, data: { messages: this.#chat.forkMessages() } };
      case 'fork':
        this.#threadId = null;
        return { success: true, data: this.#chat.fork(String(cmd.entryId)) };
      case 'compact':
        if (this.#threadId !== null)
          await this.#rpc('thread/compact/start', { threadId: this.#threadId }).catch(
            () => undefined,
          );
        return { success: true };
      case 'get_commands':
        return { success: true, data: { commands: [] } };
      case 'abort':
        await this.abort();
        return { success: true };
      default:
        return { success: true };
    }
  }

  killNow(): void {
    this.#stopServer();
    this.#finish();
  }

  dispose(): void {
    this.#asks.cancelAll();
    this.#stopServer();
    this.#finish();
  }

  #finish(): void {
    if (!this.#alive) return;
    this.#alive = false;
    this.#emit({ type: '_bridge_exit', code: 0, signal: null });
    this.#exitResolve?.();
  }
}

/** Codex's own home for Bobble (none of the person's own). */
export function codexHomeDir(home: string = os.homedir()): string {
  return path.join(home, '.bobble', 'codex');
}
