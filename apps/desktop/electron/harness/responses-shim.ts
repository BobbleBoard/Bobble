/**
 * OPENAI'S RESPONSES API, SERVED FROM ANY CHAT-COMPLETIONS MODEL.
 *
 * Codex speaks only the Responses API (`wire_api = "chat"` was removed: "is no longer
 * supported"). The bundled llama-server has `/v1/responses`, but the box's Strata does
 * not (404), nor do the MLX engines. So Codex is pointed at this small local server,
 * which turns each Responses request into a `/v1/chat/completions` stream on the chat's
 * own model and its stream back into Responses events. One path for every engine.
 *
 * Pure translation (requestToChat, ChatToResponses) plus a tiny HTTP server.
 * 127.0.0.1 only; the request goes nowhere but the chat's model.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

type J = Record<string, unknown>;

export interface ShimTarget {
  /** The model server's root, without `/v1`. */
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A Responses content array (or string) as chat content. */
function chatContent(content: unknown): string | J[] {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: J[] = [];
  for (const c of content as J[]) {
    const t = c?.type;
    if (t === 'input_text' || t === 'output_text' || t === 'text') {
      parts.push({ type: 'text', text: text(c.text) });
    } else if (t === 'input_image') {
      const url = typeof c.image_url === 'string' ? c.image_url : text((c.image_url as J)?.url);
      if (url !== '') parts.push({ type: 'image_url', image_url: { url } });
    }
  }
  if (parts.every((p) => p.type === 'text')) return parts.map((p) => text(p.text)).join('');
  return parts;
}

/** Tools: functions pass through; a custom (freeform) tool becomes one string argument. */
export function chatTools(tools: unknown): { tools: J[]; custom: Set<string> } {
  const out: J[] = [];
  const custom = new Set<string>();
  for (const t of (Array.isArray(tools) ? tools : []) as J[]) {
    if (t?.type === 'function') {
      out.push({
        type: 'function',
        function: {
          name: t.name,
          description: t.description ?? '',
          parameters: t.parameters ?? { type: 'object', properties: {} },
        },
      });
    } else if (t?.type === 'custom') {
      custom.add(String(t.name));
      const format = t.format as J | undefined;
      const grammar =
        typeof format?.definition === 'string' ? `\n\nFormat:\n${format.definition}` : '';
      out.push({
        type: 'function',
        function: {
          name: t.name,
          description: `${text(t.description)}${grammar}`,
          parameters: {
            type: 'object',
            properties: { input: { type: 'string', description: 'The raw input for this tool.' } },
            required: ['input'],
          },
        },
      });
    }
    // web_search, local_shell, image_generation: not offered to a local model.
  }
  return { tools: out, custom };
}

/** A Responses request body as a chat-completions body. */
export function requestToChat(body: J, model: string): { chat: J; custom: Set<string> } {
  const messages: J[] = [];
  if (typeof body.instructions === 'string' && body.instructions !== '') {
    messages.push({ role: 'system', content: body.instructions });
  }
  const input =
    typeof body.input === 'string'
      ? [{ type: 'message', role: 'user', content: body.input }]
      : body.input;
  let pendingCalls: J[] = [];
  const flushCalls = (): void => {
    if (pendingCalls.length === 0) return;
    messages.push({ role: 'assistant', content: null, tool_calls: pendingCalls });
    pendingCalls = [];
  };
  for (const item of (Array.isArray(input) ? input : []) as J[]) {
    const type = item?.type ?? (item?.role !== undefined ? 'message' : '');
    if (type === 'function_call' || type === 'custom_tool_call') {
      const args =
        type === 'function_call'
          ? text(item.arguments) || '{}'
          : JSON.stringify({ input: text(item.input) });
      pendingCalls.push({
        id: text(item.call_id) || text(item.id),
        type: 'function',
        function: { name: item.name, arguments: args },
      });
      continue;
    }
    flushCalls();
    if (type === 'message') {
      const role = item.role === 'developer' ? 'system' : String(item.role ?? 'user');
      messages.push({ role, content: chatContent(item.content) });
    } else if (type === 'function_call_output' || type === 'custom_tool_call_output') {
      const out = item.output;
      const content =
        typeof out === 'string'
          ? out
          : Array.isArray(out)
            ? chatContent(out)
            : text((out as J)?.content) || JSON.stringify(out ?? '');
      messages.push({ role: 'tool', tool_call_id: text(item.call_id), content });
    }
    // reasoning items: the model's own thinking, not sent back.
  }
  flushCalls();
  const { tools, custom } = chatTools(body.tools);
  const chat: J = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(tools.length > 0
      ? { tools, tool_choice: body.tool_choice === 'none' ? 'none' : 'auto' }
      : {}),
    ...(typeof body.max_output_tokens === 'number' ? { max_tokens: body.max_output_tokens } : {}),
    ...(typeof body.temperature === 'number' ? { temperature: body.temperature } : {}),
  };
  return { chat, custom };
}

/** One SSE event. */
export const sse = (type: string, data: J): string =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

/**
 * The chat stream's chunks, turned into Responses events. Feed each parsed chunk to
 * `push`; `finish` closes every open item and says `response.completed`.
 */
export class ChatToResponses {
  readonly id = `resp_${randomUUID().replace(/-/g, '')}`;
  readonly #emit: (chunk: string) => void;
  readonly #custom: Set<string>;
  readonly #model: string;
  readonly #output: J[] = [];
  #seq = 0;
  #reasoning: { id: string; index: number; text: string } | null = null;
  #message: { id: string; index: number; text: string } | null = null;
  readonly #calls = new Map<
    number,
    { id: string; callId: string; name: string; args: string; index: number }
  >();
  #usage: J | undefined;

  constructor(emit: (chunk: string) => void, custom: Set<string>, model: string) {
    this.#emit = emit;
    this.#custom = custom;
    this.#model = model;
    this.#send('response.created', { response: this.#response('in_progress') });
    this.#send('response.in_progress', { response: this.#response('in_progress') });
  }

  #send(type: string, data: J): void {
    this.#emit(sse(type, { sequence_number: this.#seq++, ...data }));
  }

  #response(status: string): J {
    return {
      id: this.id,
      object: 'response',
      created_at: Math.floor(Date.now() / 1000),
      status,
      model: this.#model,
      output: status === 'completed' ? this.#output : [],
      ...(this.#usage !== undefined && status === 'completed' ? { usage: this.#usage } : {}),
    };
  }

  #nextIndex(): number {
    return (
      this.#output.length + (this.#reasoning ? 1 : 0) + (this.#message ? 1 : 0) + this.#calls.size
    );
  }

  #closeReasoning(): void {
    const r = this.#reasoning;
    if (r === null) return;
    const item = {
      type: 'reasoning',
      id: r.id,
      summary: [],
      content: [{ type: 'reasoning_text', text: r.text }],
    };
    this.#send('response.reasoning_text.done', {
      item_id: r.id,
      output_index: r.index,
      content_index: 0,
      text: r.text,
    });
    this.#send('response.output_item.done', { output_index: r.index, item });
    this.#output.push(item);
    this.#reasoning = null;
  }

  #closeMessage(): void {
    const m = this.#message;
    if (m === null) return;
    const part = { type: 'output_text', text: m.text, annotations: [] };
    this.#send('response.output_text.done', {
      item_id: m.id,
      output_index: m.index,
      content_index: 0,
      text: m.text,
    });
    this.#send('response.content_part.done', {
      item_id: m.id,
      output_index: m.index,
      content_index: 0,
      part,
    });
    const item = {
      type: 'message',
      id: m.id,
      role: 'assistant',
      status: 'completed',
      content: [part],
    };
    this.#send('response.output_item.done', { output_index: m.index, item });
    this.#output.push(item);
    this.#message = null;
  }

  push(chunk: J): void {
    if (chunk.usage !== undefined && chunk.usage !== null) {
      const u = chunk.usage as J;
      this.#usage = {
        input_tokens: u.prompt_tokens ?? 0,
        output_tokens: u.completion_tokens ?? 0,
        total_tokens: u.total_tokens ?? 0,
        input_tokens_details: { cached_tokens: (u.prompt_tokens_details as J)?.cached_tokens ?? 0 },
        output_tokens_details: { reasoning_tokens: 0 },
      };
    }
    const choice = (chunk.choices as J[] | undefined)?.[0];
    const delta = (choice?.delta ?? {}) as J;
    const thinking = text(delta.reasoning_content) || text(delta.reasoning);
    if (thinking !== '') {
      if (this.#reasoning === null) {
        this.#reasoning = {
          id: `rs_${randomUUID().slice(0, 12)}`,
          index: this.#nextIndex(),
          text: '',
        };
        this.#send('response.output_item.added', {
          output_index: this.#reasoning.index,
          item: { type: 'reasoning', id: this.#reasoning.id, summary: [], content: [] },
        });
      }
      this.#reasoning.text += thinking;
      this.#send('response.reasoning_text.delta', {
        item_id: this.#reasoning.id,
        output_index: this.#reasoning.index,
        content_index: 0,
        delta: thinking,
      });
    }
    const said = text(delta.content);
    if (said !== '') {
      this.#closeReasoning();
      if (this.#message === null) {
        this.#message = {
          id: `msg_${randomUUID().slice(0, 12)}`,
          index: this.#nextIndex(),
          text: '',
        };
        this.#send('response.output_item.added', {
          output_index: this.#message.index,
          item: {
            type: 'message',
            id: this.#message.id,
            role: 'assistant',
            status: 'in_progress',
            content: [],
          },
        });
        this.#send('response.content_part.added', {
          item_id: this.#message.id,
          output_index: this.#message.index,
          content_index: 0,
          part: { type: 'output_text', text: '', annotations: [] },
        });
      }
      this.#message.text += said;
      this.#send('response.output_text.delta', {
        item_id: this.#message.id,
        output_index: this.#message.index,
        content_index: 0,
        delta: said,
      });
    }
    for (const tc of (Array.isArray(delta.tool_calls) ? delta.tool_calls : []) as J[]) {
      this.#closeReasoning();
      this.#closeMessage();
      const at = typeof tc.index === 'number' ? tc.index : 0;
      let call = this.#calls.get(at);
      const fn = (tc.function ?? {}) as J;
      if (call === undefined) {
        call = {
          id: `fc_${randomUUID().slice(0, 12)}`,
          callId: text(tc.id) || `call_${randomUUID().slice(0, 12)}`,
          name: text(fn.name),
          args: '',
          index: this.#nextIndex(),
        };
        this.#calls.set(at, call);
        const custom = this.#custom.has(call.name);
        this.#send('response.output_item.added', {
          output_index: call.index,
          item: custom
            ? {
                type: 'custom_tool_call',
                id: call.id,
                call_id: call.callId,
                name: call.name,
                input: '',
              }
            : {
                type: 'function_call',
                id: call.id,
                call_id: call.callId,
                name: call.name,
                arguments: '',
              },
        });
      } else if (call.name === '' && text(fn.name) !== '') {
        call.name = text(fn.name);
      }
      const more = text(fn.arguments);
      if (more !== '') {
        call.args += more;
        if (!this.#custom.has(call.name)) {
          this.#send('response.function_call_arguments.delta', {
            item_id: call.id,
            output_index: call.index,
            delta: more,
          });
        }
      }
    }
  }

  finish(): void {
    this.#closeReasoning();
    this.#closeMessage();
    for (const call of [...this.#calls.values()].sort((a, b) => a.index - b.index)) {
      let item: J;
      if (this.#custom.has(call.name)) {
        let input = call.args;
        try {
          const parsed = JSON.parse(call.args) as J;
          if (typeof parsed.input === 'string') input = parsed.input;
        } catch {
          /* the raw text is the input */
        }
        item = {
          type: 'custom_tool_call',
          id: call.id,
          call_id: call.callId,
          name: call.name,
          input,
          status: 'completed',
        };
      } else {
        this.#send('response.function_call_arguments.done', {
          item_id: call.id,
          output_index: call.index,
          arguments: call.args || '{}',
        });
        item = {
          type: 'function_call',
          id: call.id,
          call_id: call.callId,
          name: call.name,
          arguments: call.args || '{}',
          status: 'completed',
        };
      }
      this.#send('response.output_item.done', { output_index: call.index, item });
      this.#output.push(item);
    }
    this.#calls.clear();
    this.#send('response.completed', { response: this.#response('completed') });
  }

  fail(message: string): void {
    this.#send('response.failed', {
      response: { ...this.#response('failed'), error: { code: 'server_error', message } },
    });
  }
}

async function readBody(req: IncomingMessage): Promise<J> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as J;
  } catch {
    return {};
  }
}

/** Serve `/v1/responses` (and `/v1/models`) for `target()` on 127.0.0.1. */
export async function startResponsesShim(
  target: () => ShimTarget | null,
  fetchFn: typeof fetch = fetch,
): Promise<{ url: string; close: () => void }> {
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const t = target();
      if (t === null) {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'No model is running for this chat.' } }));
        return;
      }
      const path = (req.url ?? '').split('?')[0] ?? '';
      if (req.method === 'GET' && /\/models$/.test(path)) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            object: 'list',
            data: [{ id: t.model, object: 'model', owned_by: 'bobble' }],
          }),
        );
        return;
      }
      if (req.method !== 'POST' || !/\/responses$/.test(path)) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'not found' } }));
        return;
      }
      const body = await readBody(req);
      const { chat, custom } = requestToChat(body, t.model);
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      const out = new ChatToResponses((s) => res.write(s), custom, t.model);
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      try {
        const upstream = await fetchFn(`${t.baseUrl}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${t.apiKey}` },
          body: JSON.stringify(chat),
          signal: abort.signal,
        });
        if (!upstream.ok || upstream.body === null) {
          out.fail(
            `The model answered ${upstream.status}: ${(await upstream.text()).slice(0, 300)}`,
          );
          res.end();
          return;
        }
        const decoder = new TextDecoder();
        let buf = '';
        for await (const part of upstream.body as unknown as AsyncIterable<Uint8Array>) {
          buf += decoder.decode(part, { stream: true });
          let nl = buf.indexOf('\n');
          while (nl !== -1) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            nl = buf.indexOf('\n');
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (data === '[DONE]') continue;
            try {
              out.push(JSON.parse(data) as J);
            } catch {
              /* a partial line: the next read completes it */
            }
          }
        }
        out.finish();
      } catch (e) {
        if (!abort.signal.aborted) out.fail(String(e instanceof Error ? e.message : e));
      }
      res.end();
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/v1`, close: () => server.close() };
}
